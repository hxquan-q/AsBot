from __future__ import annotations

import datetime

import langbot_plugin.api.definition.abstract.platform.adapter as abstract_platform_adapter
from langbot_plugin.api.entities.builtin.platform import message as platform_message
from langbot_plugin.api.entities.builtin.platform.errors import NotSupportedError

from langbot.pkg.platform.adapters.bizsystem.types import BizSystemMessage


class BizSystemMessageConverter(abstract_platform_adapter.AbstractMessageConverter):
    """The embedded chat exchanges Markdown text only."""

    @staticmethod
    async def yiri2target(message_chain: platform_message.MessageChain) -> str:
        parts: list[str] = []
        for component in message_chain:
            if isinstance(component, platform_message.Plain):
                parts.append(component.text)
            elif not isinstance(component, platform_message.Source):
                raise NotSupportedError(f'reply_message:{type(component).__name__}')
        return ''.join(parts)

    @staticmethod
    async def target2yiri(message: BizSystemMessage) -> platform_message.MessageChain:
        return platform_message.MessageChain(
            [
                platform_message.Source(id=message.message_id, time=datetime.datetime.fromtimestamp(message.timestamp)),
                platform_message.Plain(text=message.text),
            ]
        )


def transcript_text(item: dict) -> str:
    """Text of one conversation record.

    ``content`` is a preview the store cuts at 4000 characters; ``content_json``
    keeps the whole message as the model saw it.
    """
    content = (item.get('content_json') or {}).get('content')
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return ''.join(
            str(part.get('text') or '') for part in content if isinstance(part, dict) and part.get('type') == 'text'
        )
    return item.get('content') or ''
