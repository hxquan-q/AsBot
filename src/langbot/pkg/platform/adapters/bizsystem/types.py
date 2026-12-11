from __future__ import annotations

import pydantic

ADAPTER_NAME = 'bizsystem'

# One inbound request body without an image; a chat question never needs more than this.
MAX_BODY_BYTES = 64 * 1024

# A single user message is capped so one request cannot flood the model context.
MAX_TEXT_LENGTH = 8000
# An image sent with a question: its size and the most pixels it may decode to.
MAX_IMAGE_BYTES = 4 * 1024 * 1024
MAX_IMAGE_PIXELS = 16_000_000

# SSE comment interval that keeps reverse proxies from closing a quiet reply stream.
KEEPALIVE_SECONDS = 15

# A turn with no reply frame for this long is closed so its state cannot leak.
TURN_IDLE_TIMEOUT_SECONDS = 600

# A Pipeline lane that has not started this long after routing will not reply to this turn.
QUEUED_START_TIMEOUT_SECONDS = 30

# Page size limits for GET /messages; the conversation store returns at most 100 records.
HISTORY_DEFAULT_LIMIT = 50
HISTORY_MAX_LIMIT = 100


class Caller(pydantic.BaseModel):
    """End user verified from the token signed by the host business system."""

    model_config = pydantic.ConfigDict(frozen=True)

    user_id: str
    user_name: str
    # Events carry this object in ``source_platform_object``. Excluding the token
    # here keeps it out of every dump and repr of such an event, whoever makes it.
    token: str = pydantic.Field(exclude=True, repr=False)


class BizSystemMessage(pydantic.BaseModel):
    """Native inbound message: one question typed by a signed-in host user."""

    model_config = pydantic.ConfigDict(frozen=True)

    message_id: str
    text: str
    # An image sent with the question, as a ``data:`` URL, and its file name in the media cache.
    image: str | None = pydantic.Field(default=None, exclude=True, repr=False)
    image_id: str | None = None
    caller: Caller
    timestamp: float
    library_model_consent: bool = pydantic.Field(default=False, exclude=True, repr=False)
    personal_library: str | None = pydantic.Field(default=None, exclude=True, repr=False)
