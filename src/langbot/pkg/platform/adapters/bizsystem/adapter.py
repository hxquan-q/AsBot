from __future__ import annotations

import asyncio
import base64
import contextlib
import contextvars
import dataclasses
import io
import json
import os
import time
import traceback
import typing
from urllib.parse import unquote
import httpx
import uuid

import pydantic
import quart
from PIL import Image

import langbot_plugin.api.definition.abstract.platform.adapter as abstract_platform_adapter
import langbot_plugin.api.definition.abstract.platform.event_logger as abstract_platform_logger
from langbot_plugin.api.entities.builtin.platform import events as platform_events
from langbot_plugin.api.entities.builtin.platform import message as platform_message
from langbot_plugin.api.entities.builtin.platform.errors import NotSupportedError

from langbot.pkg.agent.runner.run_ledger_store import RunLedgerStore
from langbot.pkg.agent.runner.transcript_store import PERSONAL_LIBRARY_MESSAGE, TranscriptStore
from langbot.pkg.api.http.service.bizsystem_assistant import AssistantError, admits_everyone
from langbot.pkg.api.http.service.personal_knowledge import PersonalKnowledge
from langbot.libs.weknora_api.errors import WeKnoraAPIError
from langbot.pkg.platform.adapters.bizsystem.auth import TokenError, TokenVerifier
from langbot.pkg.platform.adapters.bizsystem.event_converter import BizSystemEventConverter
from langbot.pkg.platform.adapters.bizsystem.message_converter import BizSystemMessageConverter, transcript_text
from langbot.pkg.platform.adapters.bizsystem.turns import Channel, Turn
from langbot.pkg.platform.adapters.bizsystem.types import (
    ADAPTER_NAME,
    HISTORY_DEFAULT_LIMIT,
    HISTORY_MAX_LIMIT,
    MAX_BODY_BYTES,
    MAX_IMAGE_BYTES,
    MAX_IMAGE_PIXELS,
    MAX_TEXT_LENGTH,
    BizSystemMessage,
    Caller,
)

PRIVATE_TARGET_TYPES = ('person', 'private', 'friend')

IMAGE_FORMATS = {'image/png': 'PNG', 'image/jpeg': 'JPEG', 'image/webp': 'WEBP'}
# Base64 length of the largest image a question may carry.
MAX_IMAGE_BASE64_CHARS = 4 * ((MAX_IMAGE_BYTES + 2) // 3)

# Set in the task that runs the event listener for a message. A processor that starts inside that
# call answers the message directly; one that starts anywhere else is the Pipeline lane of a
# message the listener only queued.
_in_listener: contextvars.ContextVar[bool] = contextvars.ContextVar('bizsystem_in_listener', default=False)


class BizSystemAdapter(abstract_platform_adapter.AbstractPlatformAdapter):
    """Chat endpoint for a business system that signs its own users in.

    The host system (an MES, ERP, ...) issues a short-lived RS256 token for the
    signed-in user. Its page, or the embedded chat page, calls the routes below
    under ``/bots/<bot_uuid>/`` with that token as a bearer credential:

    * ``GET  session``         who the token names and which bot answers
    * ``POST messages``        send a question, with an image if any; the response is the SSE reply stream
    * ``GET  messages``        the user's current conversation, oldest first
    * ``POST reset``           start a new conversation
    * ``GET  available-bots``  the Business System bots of this Workspace the user may open

    When ``personal_assistant`` is on, the user also configures their own assistant here
    (see ``BizSystemAssistantService``):

    * ``GET  assistant``               the user's assistant, the company models and skills, usage
    * ``POST assistant``               create the assistant or change its model, prompt and skills
    * ``POST assistant/wechat/login``  start binding a WeChat account; returns the QR code
    * ``GET  assistant/wechat/login``  the state of that login
    * ``POST assistant/wechat/cancel`` stop it
    * ``POST assistant/wechat/unbind`` forget the WeChat account and stop the assistant
    * ``POST assistant/mcp``           connect a remote MCP server
    * ``POST assistant/mcp/delete``    remove one

    Every verified user is registered as an employee of the Workspace. When
    ``employee_access`` is ``assigned``, the bot answers only the employees holding
    an employee role that grants it; any other user gets 403 ``not_assigned``.
    """

    message_converter: BizSystemMessageConverter = BizSystemMessageConverter()
    event_converter: BizSystemEventConverter = BizSystemEventConverter()

    verifier: typing.Any = pydantic.Field(exclude=True)
    runtime: typing.Any = pydantic.Field(default=None, exclude=True)
    listeners: dict = pydantic.Field(default_factory=dict, exclude=True)
    channels: dict = pydantic.Field(default_factory=dict, exclude=True)
    listener_tasks: set = pydantic.Field(default_factory=set, exclude=True)

    def __init__(self, config: dict, logger: abstract_platform_logger.AbstractEventLogger):
        super().__init__(
            config=config,
            logger=logger,
            bot_account_id=ADAPTER_NAME,
            verifier=TokenVerifier(config),
            listeners={},
            channels={},
            listener_tasks=set(),
        )

    def bind_runtime(self, runtime) -> None:
        """Called by the bot manager with the RuntimeBot that owns this adapter."""
        self.runtime = runtime

    def get_supported_events(self) -> list[str]:
        return ['message.received']

    def get_supported_apis(self) -> list[str]:
        return ['reply_message', 'send_message']

    def register_listener(
        self,
        event_type: typing.Type[platform_events.Event],
        callback: typing.Callable[
            [platform_events.Event, abstract_platform_adapter.AbstractMessagePlatformAdapter], None
        ],
    ):
        self.listeners[event_type] = callback

    def unregister_listener(
        self,
        event_type: typing.Type[platform_events.Event],
        callback: typing.Callable[
            [platform_events.Event, abstract_platform_adapter.AbstractMessagePlatformAdapter], None
        ],
    ):
        if self.listeners.get(event_type) is callback:
            self.listeners.pop(event_type, None)

    # -- inbound --------------------------------------------------------------

    async def handle_unified_webhook(self, bot_uuid: str, path: str, request) -> typing.Any:
        route = (request.method, path.strip('/'))
        handler = {
            ('GET', 'session'): self._get_session,
            ('GET', 'personal-knowledge'): self._personal_knowledge,
            ('POST', 'personal-knowledge'): self._personal_knowledge,
            ('POST', 'personal-knowledge/disconnect'): self._personal_knowledge,
            ('POST', 'messages'): self._post_message,
            ('GET', 'messages'): self._get_messages,
            ('POST', 'reset'): self._post_reset,
            ('GET', 'available-bots'): self._get_available_bots,
            ('GET', 'assistant'): self._get_assistant,
            ('POST', 'assistant'): self._post_assistant,
            ('POST', 'assistant/wechat/login'): self._post_wechat_login,
            ('GET', 'assistant/wechat/login'): self._get_wechat_login,
            ('POST', 'assistant/wechat/cancel'): self._post_wechat_cancel,
            ('POST', 'assistant/wechat/unbind'): self._post_wechat_unbind,
            ('POST', 'assistant/mcp'): self._post_assistant_mcp,
            ('POST', 'assistant/mcp/delete'): self._post_assistant_mcp_delete,
        }.get(route)
        if handler is None:
            return _error(404, 'not_found', f'unknown route: {request.method} {path}')
        try:
            caller = self.verifier.verify(request.headers.get('Authorization'))
        except TokenError as exc:
            await self.logger.warning(f'bizsystem request rejected: {exc}')
            return _error(401, 'unauthorized', str(exc))
        expected_employee = request.headers.get('X-AsBot-Employee-ID')
        if expected_employee is not None and unquote(expected_employee) != caller.user_id:
            return _error(409, 'identity_changed', 'Reload the employee session')
        await self.runtime.ap.bot_service.register_bizsystem_employee(
            self.runtime.execution_context, caller.user_id, caller.user_name
        )
        # Listing the bots a user may open is allowed through any bot that accepts the token.
        if route != ('GET', 'available-bots') and not await self._admits(
            self.runtime.bot_entity.uuid, self.config, caller.user_id
        ):
            return _error(403, 'not_assigned', 'this bot is not assigned to the user')
        return await handler(request, caller)

    async def _personal_knowledge(self, request, caller: Caller):
        if not request.headers.get('X-AsBot-Employee-ID'):
            return _error(409, 'identity_changed', 'Reload the employee session')
        endpoint = self.config.get('weknora_origin')
        if not endpoint:
            return _error(404, 'unavailable', 'Personal knowledge is unavailable')
        try:
            service = PersonalKnowledge(self.runtime, endpoint, caller.user_id)
            if request.path.rstrip('/').endswith('/personal-knowledge/disconnect'):
                await service.disconnect()
                return _ok({})
            if request.method == 'POST':
                data, failure = await _read_json(request)
                if failure is not None:
                    return failure
                libraries = await service.bind(data.get('token') if isinstance(data, dict) else None)
            else:
                libraries = await service.libraries()
            return _ok({'libraries': [lib.model_dump() for lib in libraries]})
        except ValueError:
            return _error(400, 'bad_request', 'Invalid personal connection')
        except PermissionError:
            return _error(403, 'grant_required', 'Personal authorization is required')
        except (httpx.HTTPError, WeKnoraAPIError):
            return _error(502, 'unavailable', 'Knowledge service unavailable')

    async def _admits(self, bot_uuid: str, config: dict, user_id: str) -> bool:
        """Whether the bot with this adapter config answers the user."""
        if admits_everyone(config):
            return True
        return await self.runtime.ap.bot_service.is_bizsystem_employee_assigned(
            self.runtime.execution_context, bot_uuid, user_id
        )

    async def _get_available_bots(self, request, caller: Caller):
        bots = []
        service = self.runtime.ap.bot_service
        for bot in await service.get_bots(self.runtime.execution_context, include_secret=True):
            if bot['adapter'] != ADAPTER_NAME or not bot['enable']:
                continue
            # A bot is usable only if it accepts this very token: another bot may trust
            # a different business system, or name the user by another claim.
            try:
                user = TokenVerifier(bot['adapter_config']).verify(f'Bearer {caller.token}')
            except (ValueError, TokenError):
                continue
            if await self._admits(bot['uuid'], bot['adapter_config'], user.user_id):
                bots.append({'uuid': bot['uuid'], 'name': bot['name'], 'description': bot['description']})
        return _ok({'bots': bots})

    # -- personal assistant ---------------------------------------------------

    async def _assistant_call(self, operation: str, caller: Caller, *args):
        """Run a ``BizSystemAssistantService`` operation for the caller under this host bot."""
        # The assistant's own bot and Pipeline are resolved under this context, which a
        # context bound to this host bot would refuse.
        context = dataclasses.replace(self.runtime.execution_context, bot_uuid=None)
        service = self.runtime.ap.bizsystem_assistant_service
        try:
            data = await getattr(service, operation)(
                context, self.runtime.bot_entity.uuid, self.config, caller.user_id, *args
            )
        except AssistantError as exc:
            return _error(exc.status, exc.code, exc.message)
        return _ok(data if data is not None else {})

    async def _get_assistant(self, request, caller: Caller):
        return await self._assistant_call('overview', caller)

    async def _post_assistant(self, request, caller: Caller):
        data, failure = await _read_json(request)
        if failure is not None:
            return failure
        if not isinstance(data, dict):
            return _error(400, 'bad_request', 'body must be a JSON object')
        return await self._assistant_call('save', caller, caller.user_name, data)

    async def _post_wechat_login(self, request, caller: Caller):
        return await self._assistant_call('start_wechat_login', caller)

    async def _get_wechat_login(self, request, caller: Caller):
        return await self._assistant_call('wechat_login_status', caller)

    async def _post_wechat_cancel(self, request, caller: Caller):
        return await self._assistant_call('cancel_wechat_login', caller)

    async def _post_wechat_unbind(self, request, caller: Caller):
        return await self._assistant_call('unbind_wechat', caller)

    async def _post_assistant_mcp(self, request, caller: Caller):
        data, failure = await _read_json(request)
        if failure is not None:
            return failure
        if not isinstance(data, dict):
            return _error(400, 'bad_request', 'body must be a JSON object')
        return await self._assistant_call('add_mcp_server', caller, data)

    async def _post_assistant_mcp_delete(self, request, caller: Caller):
        data, failure = await _read_json(request)
        if failure is not None:
            return failure
        server_id = data.get('id') if isinstance(data, dict) else None
        if not isinstance(server_id, int) or isinstance(server_id, bool):
            return _error(400, 'bad_request', 'id must be an integer')
        return await self._assistant_call('delete_mcp_server', caller, server_id)

    async def _get_session(self, request, caller: Caller):
        return _ok(
            {
                'bot': {'name': self.runtime.bot_entity.name},
                'user': {'id': caller.user_id, 'name': caller.user_name},
                **({'personal_knowledge': True} if self.config.get('weknora_origin') else {}),
                **(
                    {'knowledge_answer': True}
                    if self.config.get('weknora_origin') and self.config.get('weknora_answer_model')
                    else {}
                ),
            }
        )

    async def _post_message(self, request, caller: Caller):
        data, failure = await _read_json(request, with_image=True)
        if failure is not None:
            return failure
        text = data.get('text', '') if isinstance(data, dict) else None
        image = data.get('image') if isinstance(data, dict) else None
        if not isinstance(text, str) or not (text.strip() or image):
            return _error(400, 'bad_request', 'text or an image is required')
        if len(text) > MAX_TEXT_LENGTH:
            return _error(413, 'too_large', f'text exceeds {MAX_TEXT_LENGTH} characters')
        decoded = None if image is None else await asyncio.to_thread(_decode_image, image)
        if image is not None and decoded is None:
            return _error(422, 'invalid_image', 'image must be a PNG, JPEG or WebP data URL of at most 4 MiB')
        model_answer = data.get('model_answer') is True
        if model_answer and not (
            isinstance(data.get('library_id'), str)
            and data['library_id']
            and self.config.get('weknora_answer_model')
            and self.config.get('weknora_origin')
        ):
            return _error(400, 'bad_request', 'Personal library model answers are unavailable')
        library = data.get('library_id')
        if 'library_id' in data and (
            not isinstance(library, str) or not library or not self.config.get('weknora_origin')
        ):
            return _error(400, 'bad_request', 'Select a personal library')
        if library and not request.headers.get('X-AsBot-Employee-ID'):
            return _error(409, 'identity_changed', 'Reload the employee session')
        listener = self.listeners.get(platform_events.EBAEvent)
        if listener is None:
            return _error(503, 'unavailable', 'the bot is not ready')

        image_id = None
        if decoded is not None:
            # The media cache serves the image again when the user reopens the conversation. Persistent
            # content storage publishes media only inside a Workspace: the bot's, as for its history.
            async with self.runtime.ap.persistence_mgr.tenant_scope(self.runtime.execution_context.workspace_uuid):
                _, storage_key, _ = await self.runtime.ap.storage_mgr.media_cache.save_media(*decoded)
            image_id = os.path.basename(storage_key)
        message = BizSystemMessage(
            message_id=f'in_{uuid.uuid4().hex}',
            text=text,
            image=image,
            image_id=image_id,
            caller=caller,
            timestamp=time.time(),
            personal_library=library,
            library_model_consent=model_answer,
        )
        event = await self.event_converter.target2yiri(message)
        # Core sets this when it dispatches the event; a binding filter may already read it here.
        event.bot_uuid = self.runtime.bot_entity.uuid
        route, _ = self.runtime.diagnose_eba_event_binding(event, event.type)
        if library and (not route or route.get('target_type') != 'agent'):
            return _error(409, 'unavailable', 'Select a LocalAgent digital employee for model answers')
        channel = self.channels.setdefault(caller.user_id, Channel())
        turn = channel.open(
            message.message_id,
            queued=bool(route) and route.get('target_type') == 'pipeline',
            private_library=bool(library),
        )
        task = asyncio.create_task(self._run_listener(listener, event, turn))
        self.listener_tasks.add(task)
        task.add_done_callback(self.listener_tasks.discard)

        response = quart.Response(self._stream(caller.user_id, channel, turn), content_type='text/event-stream')
        response.headers['Cache-Control'] = 'no-cache, no-store'
        response.headers['X-Accel-Buffering'] = 'no'
        # A reply can take longer than Quart's default response timeout.
        response.timeout = None
        return response

    async def _run_listener(self, listener, event: platform_events.MessageReceivedEvent, turn: Turn) -> None:
        _in_listener.set(True)
        try:
            await listener(event, self)
        except Exception:
            await self.logger.error(f'bizsystem event handling failed: {traceback.format_exc()}')
            turn.fail('internal', 'the message could not be processed')
        finally:
            turn.listener_finished()

    def fail_personal_request(self, event, code: str, message: str):
        request = event.source_platform_object
        turn = self._open_turn(request.caller.user_id)
        if turn is not None and turn.message_id == request.message_id:
            turn.fail(code, message)

    async def personal_answer_context(self, event, question: str):
        request = event.source_platform_object
        service = PersonalKnowledge(self.runtime, self.config['weknora_origin'], request.caller.user_id)
        try:
            results = await service.search(request.personal_library, question)
        except PermissionError:
            self.fail_personal_request(event, 'grant_required', 'Personal library unavailable')
            raise
        return {
            'model': self.config.get('weknora_answer_model') if request.library_model_consent else None,
            'question': question,
            'sources': [
                dict(entry.metadata['weknora_source'], content=entry.content[0].text) for entry in results.results
            ],
        }

    async def _stream(self, user_id: str, channel: Channel, turn: Turn) -> typing.AsyncIterator[str]:
        try:
            yield _sse('accepted', {'message_id': turn.message_id})
            async for frame in turn.frames():
                yield ': keepalive\n\n' if frame is None else _sse(*frame)
        finally:
            # Also reached when the client disconnects: later replies have nowhere to go.
            channel.release(turn)
            self._drop_idle_channel(user_id)

    async def _get_messages(self, request, caller: Caller):
        try:
            limit = int(request.args.get('limit', HISTORY_DEFAULT_LIMIT))
        except ValueError:
            limit = 0
        if not 1 <= limit <= HISTORY_MAX_LIMIT:
            return _error(400, 'bad_request', f'limit must be between 1 and {HISTORY_MAX_LIMIT}')
        engine = self.runtime.ap.persistence_mgr.get_db_engine()
        # Employee-visible history also includes personal turns withheld from future model requests.
        items, *_ = await TranscriptStore(engine).page_transcript(
            _conversation_id(caller),
            limit=limit,
            include_personal_library=True,
            bot_id=self.runtime.bot_entity.uuid,
            workspace_id=self.runtime.execution_context.workspace_uuid,
            include_attachments=True,
        )
        ledger = RunLedgerStore(engine)
        messages = []
        # Records arrive newest first; the chat reads oldest first. Tool calls and their results are not shown.
        for item in reversed(items):
            if item['item_type'] not in ('message', PERSONAL_LIBRARY_MESSAGE) or item['role'] not in (
                'user',
                'assistant',
            ):
                continue
            run_id = item['metadata'].get('run_id') if item['role'] == 'assistant' else None
            replies = await _sent_replies(ledger, run_id) if run_id else []
            messages.extend(
                {
                    'id': f'{item["transcript_id"]}-{index}',
                    'role': 'assistant',
                    'text': reply,
                    'time': item['created_at'] * 1000,
                }
                for index, reply in enumerate(replies)
                if reply
            )
            # The record is the run's last message, which the model keeps. Once a run has replied through
            # event_reply, only a Pipeline still sends it: an Agent's automatic reply stops, and other
            # processors do not send it on their own.
            if replies and (await ledger.get_run_authorization(run_id)).get('processor_type') != 'pipeline':
                continue
            text = transcript_text(item)
            # The image a user sent keeps the media cache file name the adapter gave it.
            image = next(
                (ref['id'] for ref in item['attachment_refs'] if ref.get('type') == 'image' and ref.get('id')), None
            )
            if text or image:
                messages.append(
                    {
                        'id': item['transcript_id'],
                        'role': item['role'],
                        'text': text,
                        # The files route serves every cached image without credentials.
                        **({'image': f'/api/v1/files/media/{image}'} if image else {}),
                        **({'excerpt': True} if item['item_type'] == PERSONAL_LIBRARY_MESSAGE else {}),
                        'time': item['created_at'] * 1000,
                    }
                )
        # A record that became several replies may push the oldest entries past the limit.
        return _ok({'messages': messages[-limit:]})

    async def _post_reset(self, request, caller: Caller):
        try:
            await self.runtime.ap.monitoring_service.reset_session_context(
                self.runtime.execution_context, self.runtime.bot_entity.uuid, _conversation_id(caller)
            )
        except LookupError:
            # The user has not talked to this bot yet.
            return _ok({'reset': False})
        except RuntimeError as exc:
            # reset_session_context refuses while a run of this conversation is in flight.
            return _error(409, 'busy', str(exc))
        return _ok({'reset': True})

    # -- outbound -------------------------------------------------------------

    def _open_turn(self, user_id: typing.Any) -> Turn | None:
        """The reply stream of a user whose page is still connected."""
        channel = self.channels.get(str(user_id))
        return channel.open_turn if channel is not None else None

    def _drop_idle_channel(self, user_id: str) -> None:
        channel = self.channels.get(user_id)
        if channel is None:
            return
        if channel.idle:
            del self.channels[user_id]
        elif channel.turn is None and not channel.processing:
            # Only a queued message keeps the channel, and nothing may ever start its lane
            # (the Pipeline was deleted, the message was dropped): look again when that wait is over.
            asyncio.get_running_loop().call_later(channel.lane_wait_seconds, self._drop_idle_channel, user_id)

    def _reply_turn(self, event: platform_events.MessageEvent) -> Turn | None:
        turn = self._open_turn(event.sender.id)
        if turn is not None and (
            turn.private_library or getattr(event.source_platform_object, 'personal_library', None)
        ):
            if getattr(event.source_platform_object, 'message_id', None) != turn.message_id:
                return None
        return turn

    async def reply_message(
        self,
        message_source: platform_events.MessageEvent,
        message: platform_message.MessageChain,
        quote_origin: bool = False,
    ) -> platform_events.MessageResult:
        reply_id = f'out_{uuid.uuid4().hex}'
        text = await self.message_converter.yiri2target(message)
        turn = self._reply_turn(message_source)
        # A user who left the page finds this reply in the conversation history (GET messages)
        # when they return, so the run that produced it goes on instead of failing.
        if turn is not None:
            turn.reply(reply_id, text, final=True)
        return platform_events.MessageResult(message_id=reply_id)

    async def is_stream_output_supported(self) -> bool:
        return True

    async def create_message_card(self, message_id, event: platform_events.MessageEvent) -> bool:
        # The reply stream needs no placeholder: the first chunk opens the reply.
        return True

    async def reply_message_chunk(
        self,
        message_source: platform_events.MessageEvent,
        bot_message,
        message: platform_message.MessageChain,
        quote_origin: bool = False,
        is_final: bool = False,
    ) -> None:
        field = bot_message.get if isinstance(bot_message, dict) else lambda name: getattr(bot_message, name, None)
        text = await self.message_converter.yiri2target(message)
        turn = self._reply_turn(message_source)
        if turn is not None:
            # A chunk that ends with tool calls is followed by more text for the same reply.
            turn.reply(str(field('resp_message_id')), text, final=is_final and not field('tool_calls'))

    async def send_message(
        self,
        target_type: str,
        target_id: str,
        message: platform_message.MessageChain,
    ) -> platform_events.MessageResult:
        """Push a message to a user who currently has a reply stream open.

        Unlike a reply, a pushed message belongs to no run that records it, so it is refused
        rather than dropped when nobody is connected to read it.
        """
        if target_type not in PRIVATE_TARGET_TYPES:
            raise NotSupportedError(f'send_message:{target_type}')
        text = await self.message_converter.yiri2target(message)
        turn = self._open_turn(target_id)
        if turn is None or turn.private_library:
            raise NotSupportedError('send_message: the user has no open reply stream')
        reply_id = f'out_{uuid.uuid4().hex}'
        turn.reply(reply_id, text, final=True)
        return platform_events.MessageResult(message_id=reply_id)

    def get_caller_identity(self, message_event: platform_events.MessageEvent) -> dict | None:
        """The host user behind a message and the token the host system signed for them.

        Core passes it to the MCP servers an administrator marked as receiving the caller's identity,
        so a business MCP server can verify the token and act with that user's permissions.
        """
        request = message_event.source_platform_object
        # A run retried or resumed from the monitoring page gets a rebuilt event: the request that
        # carried the token is gone, so there is no identity to pass on.
        if request is None:
            return None
        caller = request.caller
        return {'user_id': caller.user_id, 'user_name': caller.user_name, 'token': caller.token}

    @contextlib.asynccontextmanager
    async def processing_indicator(self, target_type: str, target_id: str):
        """Core wraps every processor run for a chat in this hook; it keeps the turn open."""
        channel = self.channels.get(target_id) if target_type == 'person' else None
        if channel is None:
            yield
            return
        channel.enter_processing(lane=not _in_listener.get())
        try:
            yield
        finally:
            channel.exit_processing()
            self._drop_idle_channel(target_id)

    # -- lifecycle ------------------------------------------------------------

    async def is_muted(self, group_id: int | None = None) -> bool:
        return False

    async def run_async(self):
        await self.logger.info(f'{ADAPTER_NAME} adapter serving under the unified webhook route')
        while True:
            await asyncio.sleep(3600)

    async def kill(self) -> bool:
        tasks = list(self.listener_tasks)
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        for channel in self.channels.values():
            if channel.turn is not None:
                channel.turn.close()
        self.channels.clear()
        return True


def _ok(data: dict):
    return quart.jsonify({'code': 0, 'msg': 'ok', 'data': data})


def _error(status: int, code: str, message: str):
    return quart.jsonify({'code': code, 'msg': message, 'data': None}), status


def _decode_image(value: object) -> tuple[bytes, str] | None:
    """The bytes and MIME type of an image sent as a ``data:`` URL, or None if the chat does not accept it."""
    if not isinstance(value, str) or not value.startswith('data:'):
        return None
    mime_type, _, encoded = value.removeprefix('data:').partition(';base64,')
    if mime_type not in IMAGE_FORMATS or len(encoded) > MAX_IMAGE_BASE64_CHARS:
        return None
    try:
        raw = base64.b64decode(encoded, validate=True)
        with Image.open(io.BytesIO(raw), formats=[IMAGE_FORMATS[mime_type]]) as image:
            # Decoding the whole image proves a model can read it; the pixel cap bounds that work.
            if image.width * image.height > MAX_IMAGE_PIXELS:
                return None
            image.load()
    except (ValueError, OSError, SyntaxError, Image.DecompressionBombError):
        return None
    return raw, mime_type


async def _read_json(request, *, with_image: bool = False) -> tuple[typing.Any, typing.Any]:
    """The request's JSON body and None, or None and the error response.

    With ``with_image`` a body that carries an ``image`` may exceed the usual limit by that image.
    """
    body = await request.get_data()
    # JSON encoders may escape the image's '/' as '\/', so allow twice its base64 length.
    if len(body) > MAX_BODY_BYTES + (2 * MAX_IMAGE_BASE64_CHARS if with_image else 0):
        return None, _error(413, 'too_large', 'request body is too large')
    try:
        data = await asyncio.to_thread(json.loads, body)
    except ValueError:
        return None, _error(400, 'bad_request', 'body is not valid JSON')
    carries_image = with_image and isinstance(data, dict) and isinstance(data.get('image'), str)
    if len(body) > MAX_BODY_BYTES and not carries_image:
        return None, _error(413, 'too_large', f'request body exceeds {MAX_BODY_BYTES} bytes')
    return data, None


def _sse(event: str, data: dict) -> str:
    return f'event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n'


async def _sent_replies(ledger: RunLedgerStore, run_id: str) -> list[str]:
    """The texts of the replies a run sent through ``event_reply``, oldest first, from its recorded tool events.

    A reply whose events carry no text is an empty string.
    """
    parameters: dict[str, dict] = {}
    sent: list[str] = []
    after = None
    while True:
        events, after, _, has_more = await ledger.page_run_events(run_id=run_id, after_sequence=after, limit=100)
        for event in events:
            data = event['data']
            if data.get('tool_name') != 'event_reply':
                continue
            call_id = str(data.get('tool_call_id'))
            if event['type'] == 'tool.call.started':
                parameters[call_id] = data.get('parameters') or {}
            elif event['type'] == 'tool.call.completed' and not data.get('error'):
                called = parameters.pop(call_id, {})
                # A reply stream reports its text in the result, after the message policy when it streamed
                # the reply. A Runner that replied with a message chain recorded only the chain.
                chain_text = ''.join(
                    part.get('text') or '' for part in called.get('message') or [] if part.get('type') == 'Plain'
                )
                sent.append((data.get('result') or {}).get('text') or called.get('text') or chain_text)
        if not has_more:
            return sent


def _conversation_id(caller: Caller) -> str:
    """Core keys a private chat by its launcher: the host user."""
    return f'person_{caller.user_id}'
