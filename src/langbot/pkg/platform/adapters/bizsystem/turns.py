"""Reply streams of the embedded chat.

Each user has one channel. A message opens a turn, the HTTP response that
carries the replies. Replies are addressed to the user, so a run that is still
working when the user writes again keeps answering on the newest turn.
"""

from __future__ import annotations

import asyncio
import time
import typing

from langbot.pkg.platform.adapters.bizsystem.types import (
    KEEPALIVE_SECONDS,
    QUEUED_START_TIMEOUT_SECONDS,
    TURN_IDLE_TIMEOUT_SECONDS,
)

Frame = tuple[str, dict]


class Turn:
    """One response stream.

    It ends when the event listener has returned, no processor is working for
    the user and no message of the user still waits for its Pipeline lane.
    """

    def __init__(self, channel: Channel, message_id: str):
        self.channel = channel
        self.message_id = message_id
        self.closed = False
        self._pending: dict[str, dict] = {}
        self._error: dict | None = None
        self._wake = asyncio.Event()
        self._listener_done_at: float | None = None
        self._last_frame_at = time.monotonic()

    def reply(self, reply_id: str, text: str, final: bool) -> None:
        """Publish the latest snapshot of one reply; an unsent older snapshot is replaced."""
        self._pending[reply_id] = {'reply_id': reply_id, 'text': text, 'final': final}
        self._last_frame_at = time.monotonic()
        self._wake.set()

    def fail(self, code: str, message: str) -> None:
        if not self.closed:
            self._error = {'code': code, 'message': message}
            self.close()

    def close(self) -> None:
        self.closed = True
        self._wake.set()

    def listener_finished(self) -> None:
        self._listener_done_at = time.monotonic()
        self.settle()

    def settle(self) -> None:
        """Close once nothing can reply any more."""
        if self._listener_done_at is None or self.channel.processing or self.channel.awaiting_lane:
            return
        self.close()

    def _overdue(self) -> bool:
        """End a turn that nothing will close."""
        now = time.monotonic()
        if (
            self.channel.awaiting_lane
            and self._listener_done_at is not None
            and not self.channel.processing
            and now - max(self._listener_done_at, self.channel.idle_since) >= QUEUED_START_TIMEOUT_SECONDS
        ):
            # Answered before the Pipeline lane (a command, a discard), or the lane is saturated.
            self.channel.awaiting_lane = 0
            self.close()
            return True
        if now - self._last_frame_at >= TURN_IDLE_TIMEOUT_SECONDS:
            self.fail('timeout', 'no reply within the time limit')
            return True
        return False

    async def frames(self) -> typing.AsyncIterator[Frame | None]:
        """Yield reply frames, ``None`` as a keepalive, then one terminal ``done`` or ``error``."""
        while True:
            try:
                await asyncio.wait_for(self._wake.wait(), timeout=KEEPALIVE_SECONDS)
            except asyncio.TimeoutError:
                if not self._overdue():
                    yield None
                    continue
            self._wake.clear()
            pending, self._pending = self._pending, {}
            for snapshot in pending.values():
                yield 'reply', snapshot
            if self.closed:
                yield ('error', self._error) if self._error else ('done', {})
                return


class Channel:
    """Reply sink of one user: the newest open turn and the processors working for the user."""

    def __init__(self) -> None:
        self.turn: Turn | None = None
        self.processing = 0
        # Messages the listener only queued for a Pipeline and whose lane has not started. Core
        # does not say which message a lane works on, so they are counted: lanes of one user
        # start in the order the messages arrived.
        self.awaiting_lane = 0
        self.idle_since = time.monotonic()

    def open(self, message_id: str, queued: bool) -> Turn:
        """Start the turn of a new message; an older open turn ends and hands over."""
        if self.turn is not None:
            self.turn.close()
        if queued:
            self.awaiting_lane += 1
        self.turn = Turn(self, message_id)
        return self.turn

    def release(self, turn: Turn) -> None:
        """The response stream of ``turn`` is gone."""
        turn.closed = True
        if self.turn is turn:
            self.turn = None

    @property
    def open_turn(self) -> Turn | None:
        """The turn whose response stream is still connected, if any."""
        return self.turn if self.turn is not None and not self.turn.closed else None

    def enter_processing(self) -> None:
        self.processing += 1
        if self.awaiting_lane:
            self.awaiting_lane -= 1

    def exit_processing(self) -> None:
        self.processing -= 1
        self.idle_since = time.monotonic()
        if self.turn is not None:
            self.turn.settle()

    @property
    def idle(self) -> bool:
        return self.turn is None and not self.processing and not self.awaiting_lane
