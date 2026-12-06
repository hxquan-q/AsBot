"""Scheduled tasks of the employee workbench: each sends its instruction into its task at preset times."""

from __future__ import annotations

import typing

import quart

from .. import group
from ...service.workbench_run import WorkbenchError

ACCOUNT = group.AuthType.ACCOUNT_TOKEN


@group.group_class('workbench_schedule', '/api/v1/workbench/schedules')
class WorkbenchScheduleRouterGroup(group.RouterGroup):
    async def initialize(self) -> None:
        @self.route('', methods=['GET', 'POST'], auth_type=ACCOUNT)
        async def schedules(account):
            service = self.ap.workbench_schedule_service
            if quart.request.method == 'GET':
                return await self._serve(account, service.list_schedules)
            payload = await quart.request.get_json(silent=True)
            return await self._serve(account, lambda employee: service.create(employee, payload))

        @self.route('/preview', methods=['POST'], auth_type=ACCOUNT)
        async def preview(account):
            payload = await quart.request.get_json(silent=True)
            return await self._serve(
                account, lambda employee: self.ap.workbench_schedule_service.preview(employee, payload)
            )

        @self.route('/<schedule_uuid>', methods=['GET', 'PATCH', 'DELETE'], auth_type=ACCOUNT)
        async def schedule(account, schedule_uuid: str):
            service = self.ap.workbench_schedule_service
            if quart.request.method == 'GET':
                return await self._serve(account, lambda employee: service.get(employee, schedule_uuid))
            if quart.request.method == 'DELETE':
                return await self._serve(account, lambda employee: service.delete(employee, schedule_uuid))
            payload = await quart.request.get_json(silent=True)
            return await self._serve(account, lambda employee: service.update(employee, schedule_uuid, payload))

        @self.route('/<schedule_uuid>/pause', methods=['POST'], auth_type=ACCOUNT)
        async def pause(account, schedule_uuid: str):
            return await self._serve(
                account, lambda employee: self.ap.workbench_schedule_service.pause(employee, schedule_uuid)
            )

        @self.route('/<schedule_uuid>/resume', methods=['POST'], auth_type=ACCOUNT)
        async def resume(account, schedule_uuid: str):
            return await self._serve(
                account, lambda employee: self.ap.workbench_schedule_service.resume(employee, schedule_uuid)
            )

        @self.route('/<schedule_uuid>/runs', methods=['GET'], auth_type=ACCOUNT)
        async def runs(account, schedule_uuid: str):
            return await self._serve(
                account, lambda employee: self.ap.workbench_schedule_service.runs(employee, schedule_uuid)
            )

    async def _serve(self, account: typing.Any, call: typing.Callable[[typing.Any], typing.Awaitable[typing.Any]]):
        """Answer for the employee the signed-in account is, or with the workbench error."""
        try:
            employee = await self.ap.workbench_account_service.current_employee(account)
            result = await call(employee)
        except WorkbenchError as exc:
            return self.http_status(exc.status, exc.code, exc.message)
        return self.success(result)
