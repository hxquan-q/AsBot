"""Employee workbench accounts: the admin creates them, employees sign in and list their bots."""

from __future__ import annotations

import quart

from .. import group
from ...authz import Permission
from ...context import RequestContext
from ...service.workbench_run import WorkbenchError

# Binding a LangBot Account would give an employee account an identity outside the workbench.
BIND_AUTHORIZE_URL_PATH = '/api/v1/user/space/bind-authorize-url'
ACCOUNT_FIELDS = ('user_name', 'password')


@group.group_class('workbench_account', '/api/v1/workbench')
class WorkbenchAccountRouterGroup(group.RouterGroup):
    async def initialize(self) -> None:
        @self.route('/admin/employees/<path:user_id>/account', methods=['POST'], permission=Permission.MEMBER_INVITE)
        async def create_account(user_id: str, request_context: RequestContext):
            payload = await quart.request.get_json(silent=True)
            if not isinstance(payload, dict):
                return self.http_status(400, 'bad_request', 'body must be a JSON object')
            fields = {key: payload[key] for key in ACCOUNT_FIELDS if payload.get(key) is not None}
            if not all(isinstance(value, str) for value in fields.values()):
                return self.http_status(400, 'bad_request', 'user_name and password must be strings')
            data = await self.ap.application_api.execute(
                'workbench.accounts.create', request_context, {'user_id': user_id, **fields}
            )
            response = self.success(data)
            # The response may carry the generated password.
            response.headers['Cache-Control'] = 'no-store'
            return response

        @self.route('/auth/login', methods=['POST'], auth_type=group.AuthType.NONE)
        async def login():
            try:
                data = await self.ap.workbench_account_service.login(await quart.request.get_json(silent=True))
            except WorkbenchError as exc:
                response, status = self.http_status(exc.status, exc.code, exc.message)
                if status == 503:
                    response.headers['Retry-After'] = '1'
                return response, status
            return self.success(data)

        @self.route('/me', methods=['GET'], auth_type=group.AuthType.ACCOUNT_TOKEN)
        async def me(account):
            try:
                employee = await self.ap.workbench_account_service.current_employee(account)
            except WorkbenchError as exc:
                return self.http_status(exc.status, exc.code, exc.message)
            return self.success({'user_id': employee.user_id, 'user_name': employee.user_name})

        @self.route('/bots', methods=['GET'], auth_type=group.AuthType.ACCOUNT_TOKEN)
        async def bots(account):
            service = self.ap.workbench_account_service
            try:
                employee = await service.current_employee(account)
            except WorkbenchError as exc:
                return self.http_status(exc.status, exc.code, exc.message)
            return self.success({'bots': await service.usable_bots(employee)})

        @self.quart_app.before_request
        async def refuse_employee_bind():
            if quart.request.path != BIND_AUTHORIZE_URL_PATH:
                return None
            token = quart.request.headers.get('Authorization', '').removeprefix('Bearer ')
            if not token:
                return None
            try:
                account, _ = await self._authenticate_account(token)
            except Exception:
                # The upstream route answers tokens it cannot authenticate.
                return None
            try:
                await self.ap.workbench_account_service.current_employee(account)
            except WorkbenchError:
                return None
            return self.http_status(403, 'not_allowed', 'employee accounts cannot bind a LangBot Account')
