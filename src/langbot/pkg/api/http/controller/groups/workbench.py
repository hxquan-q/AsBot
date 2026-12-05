"""Tasks of the employee workbench: one NDJSON stream per message of a task."""

from __future__ import annotations

import asyncio
import contextlib
import json
import typing

import quart

from .. import group
from ...service.workbench_run import WorkbenchError
from ...service.workbench_task import WorkbenchTaskService

# A blank line keeps proxies from closing a stream while the model thinks.
KEEPALIVE_SECONDS = 15
ACCOUNT = group.AuthType.ACCOUNT_TOKEN


@group.group_class('workbench', '/api/v1/workbench')
class WorkbenchRouterGroup(group.RouterGroup):
    async def initialize(self) -> None:
        # Runs in progress are known only to this one service.
        self.service = WorkbenchTaskService(self.ap)

        @self.route('/tasks', methods=['GET', 'POST'], auth_type=ACCOUNT)
        async def tasks(account):
            if quart.request.method == 'GET':
                return await self._serve(account, self.service.list_tasks)
            payload = await quart.request.get_json(silent=True)
            return await self._serve(account, lambda employee: self.service.create(employee, payload))

        @self.route('/tasks/<task_uuid>', methods=['GET', 'PATCH', 'DELETE'], auth_type=ACCOUNT)
        async def task(account, task_uuid: str):
            if quart.request.method == 'GET':
                return await self._serve(account, lambda employee: self.service.get(employee, task_uuid))
            if quart.request.method == 'DELETE':
                return await self._serve(account, lambda employee: self.service.delete(employee, task_uuid))
            payload = await quart.request.get_json(silent=True)
            return await self._serve(account, lambda employee: self.service.rename(employee, task_uuid, payload))

        @self.route('/tasks/<task_uuid>/messages', methods=['POST'], auth_type=ACCOUNT)
        async def send_message(account, task_uuid: str):
            payload = await quart.request.get_json(silent=True)
            return await self._serve(
                account, lambda employee: self.service.send(employee, task_uuid, payload), _stream_response
            )

        @self.route('/tasks/<task_uuid>/cancel', methods=['POST'], auth_type=ACCOUNT)
        async def cancel(account, task_uuid: str):
            return await self._serve(account, lambda employee: self.service.cancel(employee, task_uuid))

        @self.route('/tasks/<task_uuid>/history', methods=['GET'], auth_type=ACCOUNT)
        async def history(account, task_uuid: str):
            before = quart.request.args.get('before')
            limit = quart.request.args.get('limit')
            return await self._serve(account, lambda employee: self.service.history(employee, task_uuid, before, limit))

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
