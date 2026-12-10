from __future__ import annotations

import datetime
import re

import langbot_plugin.api.definition.abstract.platform.adapter as abstract_platform_adapter
from langbot_plugin.api.entities.builtin.platform import message as platform_message
from langbot_plugin.api.entities.builtin.platform.errors import NotSupportedError

from langbot.pkg.platform.adapters.bizsystem.types import BizSystemMessage

# A run gives the model a marker where each attachment of the message sat (``InputMedia.marker``).
ATTACHMENT_MARKER = re.compile(r'\[attachment att-\d+: [^\]]*\]')


class BizSystemMessageConverter(abstract_platform_adapter.AbstractMessageConverter):
    """Translate embedded chat questions and Markdown replies."""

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
                *([platform_message.Plain(text=message.text)] if message.text else []),
                *([platform_message.Image(base64=message.image, image_id=message.image_id)] if message.image else []),
            ]
        )


def transcript_text(item: dict) -> str:
    """Text of one conversation record, without its attachment markers.

    ``content`` is a preview the store cuts at 4000 characters; ``content_json``
    keeps the whole message as the model saw it.
    """
    content = (item.get('content_json') or {}).get('content')
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        texts = (
            str(part.get('text') or '') for part in content if isinstance(part, dict) and part.get('type') == 'text'
        )
        return ''.join(text for text in texts if not ATTACHMENT_MARKER.fullmatch(text))
    return item.get('content') or ''
