from __future__ import annotations

import typing

import langbot_plugin.api.definition.abstract.platform.adapter as abstract_platform_adapter
from langbot_plugin.api.entities.builtin.platform import entities as platform_entities
from langbot_plugin.api.entities.builtin.platform import events as platform_events

from langbot.pkg.platform.adapters.bizsystem.message_converter import BizSystemMessageConverter
from langbot.pkg.platform.adapters.bizsystem.types import ADAPTER_NAME, BizSystemMessage


class BizSystemEventConverter(abstract_platform_adapter.AbstractEventConverter):
    """Every inbound message is a private chat between one host user and the bot."""

    @staticmethod
    async def yiri2target(event: platform_events.Event) -> typing.Any:
        return getattr(event, 'source_platform_object', None)

    @staticmethod
    async def target2yiri(message: BizSystemMessage) -> platform_events.MessageReceivedEvent:
        caller = message.caller
        return platform_events.MessageReceivedEvent(
            adapter_name=ADAPTER_NAME,
            timestamp=message.timestamp,
            # Host-only: the native object keeps the user token and is never serialized.
            source_platform_object=message,
            message_id=message.message_id,
            message_chain=await BizSystemMessageConverter.target2yiri(message),
            sender=platform_entities.User(id=caller.user_id, nickname=caller.user_name),
            chat_type=platform_entities.ChatType.PRIVATE,
            chat_id=caller.user_id,
        )
