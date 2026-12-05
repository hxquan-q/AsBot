"""Run channel of the employee workbench: one NDJSON stream per message of a task."""

from __future__ import annotations

import asyncio
import contextlib
import json

import quart

from .. import group
from ...service.workbench_run import WorkbenchError, WorkbenchRunService

# A blank line keeps proxies from closing a stream while the model thinks.
KEEPALIVE_SECONDS = 15


@group.group_class('workbench', '/api/v1/workbench')
class WorkbenchRouterGroup(group.RouterGroup):
    async def initialize(self) -> None:
        # Runs in progress are known only to this one service.
        self.service = WorkbenchRunService(self.ap)

        # The business system token in Authorization signs the employee in, not a LangBot login.
        @self.route('/tasks/<task_uuid>/messages', methods=['POST'], auth_type=group.AuthType.NONE)
        async def send_message(task_uuid: str):
            try:
                run = await self.service.send(
                    quart.request.headers.get('Authorization'), task_uuid, await quart.request.get_json(silent=True)
                )
            except WorkbenchError as exc:
                return self.http_status(exc.status, exc.code, exc.message)
            return _stream_response(run)

        @self.route('/tasks/<task_uuid>/cancel', methods=['POST'], auth_type=group.AuthType.NONE)
        async def cancel(task_uuid: str):
            try:
                cancelled = await self.service.cancel(
                    quart.request.headers.get('Authorization'), task_uuid, await quart.request.get_json(silent=True)
                )
            except WorkbenchError as exc:
                return self.http_status(exc.status, exc.code, exc.message)
            return self.success({'cancelled': cancelled})


def _stream_response(run) -> quart.Response:
    async def stream():
        try:
            while True:
                try:
                    frame = await asyncio.wait_for(run.frames.get(), timeout=KEEPALIVE_SECONDS)
                except asyncio.TimeoutError:
                    yield '\n'
                    continue
                yield json.dumps(frame, ensure_ascii=False) + '\n'
                if frame['kind'] in {'completed', 'error'}:
                    return
        finally:
            # The employee closed the stream: nobody is left to read the answer.
            run.task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await run.task

    response = quart.Response(stream(), content_type='application/x-ndjson; charset=utf-8')
    response.timeout = None
    response.headers['Cache-Control'] = 'no-store'
    response.headers['X-Accel-Buffering'] = 'no'
    return response
