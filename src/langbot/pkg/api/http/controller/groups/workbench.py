"""Tasks of the employee workbench: NDJSON streams of the run each task is answering with."""

from __future__ import annotations

import asyncio
import json
import typing

import quart

from .. import group
from ...service.workbench_run import FINAL_KINDS, WorkbenchError, WorkbenchStream

# A blank line keeps proxies from closing a stream while the model thinks.
KEEPALIVE_SECONDS = 15
ACCOUNT = group.AuthType.ACCOUNT_TOKEN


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

        @self.route('/tasks/<task_uuid>/messages', methods=['POST'], auth_type=ACCOUNT)
        async def send_message(account, task_uuid: str):
            payload = await quart.request.get_json(silent=True)
            return await self._serve(
                account,
                lambda employee: self.ap.workbench_task_service.send(employee, task_uuid, payload),
                _stream_response,
            )

        @self.route('/tasks/<task_uuid>/stream', methods=['GET'], auth_type=ACCOUNT)
        async def stream(account, task_uuid: str):
            after = quart.request.args.get('after')
            return await self._serve(
                account,
                lambda employee: self.ap.workbench_task_service.stream(employee, task_uuid, after),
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
