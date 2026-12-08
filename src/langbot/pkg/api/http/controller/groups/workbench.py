"""Tasks of the employee workbench: NDJSON streams of the run each task is answering with."""

from __future__ import annotations

import asyncio
import json
import typing
from urllib.parse import quote

import quart

from .. import group
from ...service.workbench_run import FINAL_KINDS, WorkbenchError, WorkbenchFile, WorkbenchStream

# A blank line keeps proxies from closing a stream while the model thinks.
KEEPALIVE_SECONDS = 15
ACCOUNT = group.AuthType.ACCOUNT_TOKEN
# Types a browser shows without running anything; every other file downloads.
INLINE_TYPES = frozenset(
    {'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf', 'text/csv', 'text/plain'}
)


@group.group_class('workbench', '/api/v1/workbench')
class WorkbenchRouterGroup(group.RouterGroup):
    async def initialize(self) -> None:
        @self.route('/tasks', methods=['GET', 'POST'], auth_type=ACCOUNT)
        async def tasks(account):
            if quart.request.method == 'GET':
                return await self._serve(account, self.ap.workbench_task_service.list_tasks)
            payload = await quart.request.get_json(silent=True)
            return await self._serve(account, lambda employee: self.ap.workbench_task_service.create(employee, payload))

        @self.route('/tasks/<task_uuid>', methods=['GET', 'PATCH', 'DELETE'], auth_type=ACCOUNT)
        async def task(account, task_uuid: str):
            service = self.ap.workbench_task_service
            if quart.request.method == 'GET':
                return await self._serve(account, lambda employee: service.get(employee, task_uuid))
            if quart.request.method == 'DELETE':
                return await self._serve(account, lambda employee: service.delete(employee, task_uuid))
            payload = await quart.request.get_json(silent=True)
            return await self._serve(account, lambda employee: service.rename(employee, task_uuid, payload))

        @self.route('/tasks/<task_uuid>/pin', methods=['PUT', 'DELETE'], auth_type=ACCOUNT)
        async def pin(account, task_uuid: str):
            pinned = quart.request.method == 'PUT'
            return await self._serve(
                account, lambda employee: self.ap.workbench_task_service.pin(employee, task_uuid, pinned)
            )

        @self.route('/tasks/<task_uuid>/read', methods=['POST'], auth_type=ACCOUNT)
        async def read(account, task_uuid: str):
            return await self._serve(
                account, lambda employee: self.ap.workbench_task_service.mark_read(employee, task_uuid)
            )

        @self.route('/tasks/<task_uuid>/messages', methods=['POST'], auth_type=ACCOUNT)
        async def send_message(account, task_uuid: str):
            files = []
            if quart.request.mimetype == 'multipart/form-data':
                # A message with files: its text is a form field next to them.
                payload = {'text': (await quart.request.form).get('text', '')}
                for upload in (await quart.request.files).getlist('files'):
                    content = await asyncio.to_thread(upload.stream.read)
                    files.append(WorkbenchFile(upload.filename or '', upload.content_type, content))
            else:
                payload = await quart.request.get_json(silent=True)
            return await self._serve(
                account,
                lambda employee: self.ap.workbench_task_service.send(employee, task_uuid, payload, files),
                _stream_response,
            )

        @self.route('/tasks/<task_uuid>/feedback', methods=['POST'], auth_type=ACCOUNT)
        async def feedback(account, task_uuid: str):
            payload = await quart.request.get_json(silent=True)
            return await self._serve(
                account, lambda employee: self.ap.workbench_task_service.feedback(employee, task_uuid, payload)
            )

        @self.route('/tasks/<task_uuid>/stream', methods=['GET'], auth_type=ACCOUNT)
        async def stream(account, task_uuid: str):
            after = quart.request.args.get('after')
            run_id = quart.request.args.get('run_id')
            return await self._serve(
                account,
                lambda employee: self.ap.workbench_task_service.stream(employee, task_uuid, after, run_id),
                _stream_response,
            )

        @self.route('/tasks/<task_uuid>/cancel', methods=['POST'], auth_type=ACCOUNT)
        async def cancel(account, task_uuid: str):
            return await self._serve(
                account, lambda employee: self.ap.workbench_task_service.cancel(employee, task_uuid)
            )

        @self.route('/tasks/<task_uuid>/history', methods=['GET'], auth_type=ACCOUNT)
        async def history(account, task_uuid: str):
            before = quart.request.args.get('before')
            limit = quart.request.args.get('limit')
            return await self._serve(
                account, lambda employee: self.ap.workbench_task_service.history(employee, task_uuid, before, limit)
            )

        @self.route('/bots/<bot_uuid>/capabilities', methods=['GET'], auth_type=ACCOUNT)
        async def capabilities(account, bot_uuid: str):
            return await self._serve(
                account, lambda employee: self.ap.workbench_task_service.capabilities(employee, bot_uuid)
            )

        @self.route('/bots/<bot_uuid>/avatar', methods=['GET'], auth_type=ACCOUNT)
        async def avatar(account, bot_uuid: str):
            return await self._serve(
                account,
                lambda employee: self.ap.workbench_task_service.avatar(employee, bot_uuid),
                _avatar_response,
            )

        @self.route('/artifacts', methods=['GET'], auth_type=ACCOUNT)
        async def all_artifacts(account):
            return await self._serve(account, self.ap.workbench_task_service.list_all_artifacts)

        @self.route('/tasks/<task_uuid>/artifacts', methods=['GET'], auth_type=ACCOUNT)
        async def artifacts(account, task_uuid: str):
            return await self._serve(
                account, lambda employee: self.ap.workbench_task_service.list_artifacts(employee, task_uuid)
            )

        @self.route('/tasks/<task_uuid>/artifacts/<artifact_id>/content', methods=['GET'], auth_type=ACCOUNT)
        async def artifact_content(account, task_uuid: str, artifact_id: str):
            inline = quart.request.args.get('inline') == '1'
            return await self._serve(
                account,
                lambda employee: self.ap.workbench_task_service.artifact_content(employee, task_uuid, artifact_id),
                lambda result: content_response(result, inline),
            )

    async def _serve(
        self,
        account: typing.Any,
        call: typing.Callable[[typing.Any], typing.Awaitable[typing.Any]],
        respond: typing.Callable[[typing.Any], typing.Any] | None = None,
    ):
        """Answer for the employee the signed-in account is, or with the workbench error."""
        try:
            employee = await self.ap.workbench_account_service.current_employee(account)
            result = await call(employee)
        except WorkbenchError as exc:
            return self.http_status(exc.status, exc.code, exc.message)
        return (respond or self.success)(result)


def _stream_response(stream: WorkbenchStream) -> quart.Response:
    async def body():
        try:
            while True:
                try:
                    frame = await asyncio.wait_for(stream.next(), timeout=KEEPALIVE_SECONDS)
                except asyncio.TimeoutError:
                    yield '\n'
                    continue
                yield json.dumps(frame, ensure_ascii=False) + '\n'
                if frame['kind'] in FINAL_KINDS:
                    return
        finally:
            # The run goes on without this stream; only cancelling the task stops it.
            stream.close()

    response = quart.Response(body(), content_type='application/x-ndjson; charset=utf-8')
    response.timeout = None
    response.headers['Cache-Control'] = 'no-store'
    response.headers['X-Accel-Buffering'] = 'no'
    return response


def _avatar_response(result: dict) -> quart.Response:
    return quart.Response(
        result['content'],
        content_type=result['mime_type'],
        headers={'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff'},
    )


def content_response(result: dict, inline: bool) -> quart.Response:
    """A task's file as a download, or shown in place when asked for and of a type safe to show.

    HTML and every other type always download; the workbench previews HTML in a sandboxed frame.
    """
    metadata = result['metadata']
    disposition = 'inline' if inline and metadata['mime_type'] in INLINE_TYPES else 'attachment'
    return quart.Response(
        result['content'],
        content_type=metadata['mime_type'],
        headers={
            'Content-Disposition': f"{disposition}; filename*=UTF-8''" + quote(metadata['name'], safe=''),
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
        },
    )
