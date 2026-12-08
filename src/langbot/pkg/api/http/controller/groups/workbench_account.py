"""Employee workbench accounts: the admin creates them, employees sign in and list their bots."""

from __future__ import annotations

import quart

from .. import group
from .workbench import content_response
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

        @self.route('/admin/employees', methods=['GET'], permission=Permission.MEMBER_INVITE)
        async def list_employees(request_context: RequestContext):
            return self.success(await self.ap.application_api.execute('workbench.employees.list', request_context, {}))

        @self.route(
            '/admin/employees/<path:user_id>/account/password', methods=['POST'], permission=Permission.MEMBER_INVITE
        )
        async def reset_password(user_id: str, request_context: RequestContext):
            payload = await quart.request.get_json(silent=True)
            if payload is None:
                payload = {}
            if not isinstance(payload, dict):
                return self.http_status(400, 'bad_request', 'body must be a JSON object')
            password = payload.get('password')
            if password is not None and not isinstance(password, str):
                return self.http_status(400, 'bad_request', 'password must be a string')
            data = await self.ap.application_api.execute(
                'workbench.accounts.reset_password', request_context, {'user_id': user_id, 'password': password}
            )
            response = self.success(data)
            # The response may carry the generated password.
            response.headers['Cache-Control'] = 'no-store'
            return response

        @self.route(
            '/admin/employees/<path:user_id>/account/status', methods=['PUT'], permission=Permission.MEMBER_INVITE
        )
        async def set_account_status(user_id: str, request_context: RequestContext):
            payload = await quart.request.get_json(silent=True)
            status = payload.get('status') if isinstance(payload, dict) else None
            if not isinstance(status, str):
                return self.http_status(400, 'bad_request', 'status must be a string')
            return self.success(
                await self.ap.application_api.execute(
                    'workbench.accounts.set_status', request_context, {'user_id': user_id, 'status': status}
                )
            )

        @self.route('/admin/employees/<path:user_id>/department', methods=['PUT'], permission=Permission.MEMBER_INVITE)
        async def set_employee_department(user_id: str, request_context: RequestContext):
            payload = await quart.request.get_json(silent=True)
            if not isinstance(payload, dict) or 'department_id' not in payload:
                return self.http_status(400, 'bad_request', 'department_id is required')
            department_id = payload['department_id']
            if department_id is not None and type(department_id) is not int:
                return self.http_status(400, 'bad_request', 'department_id must be an integer or null')
            return self.success(
                await self.ap.application_api.execute(
                    'workbench.employees.set_department',
                    request_context,
                    {'user_id': user_id, 'department_id': department_id},
                )
            )

        @self.route('/admin/departments', methods=['GET'], permission=Permission.MEMBER_INVITE)
        async def list_departments(request_context: RequestContext):
            return self.success(
                await self.ap.application_api.execute('workbench.departments.list', request_context, {})
            )

        @self.route('/admin/departments', methods=['POST'], permission=Permission.MEMBER_INVITE)
        async def create_department(request_context: RequestContext):
            payload = await quart.request.get_json(silent=True)
            name = payload.get('name') if isinstance(payload, dict) else None
            if not isinstance(name, str):
                return self.http_status(400, 'bad_request', 'name must be a string')
            return self.success(
                await self.ap.application_api.execute('workbench.departments.create', request_context, {'name': name})
            )

        @self.route('/admin/departments/<int:department_id>', methods=['PUT'], permission=Permission.MEMBER_INVITE)
        async def rename_department(department_id: int, request_context: RequestContext):
            payload = await quart.request.get_json(silent=True)
            name = payload.get('name') if isinstance(payload, dict) else None
            if not isinstance(name, str):
                return self.http_status(400, 'bad_request', 'name must be a string')
            return self.success(
                await self.ap.application_api.execute(
                    'workbench.departments.rename', request_context, {'department_id': department_id, 'name': name}
                )
            )

        @self.route('/admin/departments/<int:department_id>', methods=['DELETE'], permission=Permission.MEMBER_INVITE)
        async def delete_department(department_id: int, request_context: RequestContext):
            return self.success(
                await self.ap.application_api.execute(
                    'workbench.departments.delete', request_context, {'department_id': department_id}
                )
            )

        @self.route('/admin/employees/<path:user_id>/roles', methods=['PUT'], permission=Permission.MEMBER_INVITE)
        async def set_employee_roles(user_id: str, request_context: RequestContext):
            payload = await quart.request.get_json(silent=True)
            role_ids = payload.get('role_ids') if isinstance(payload, dict) else None
            if not isinstance(role_ids, list) or not all(type(role_id) is int for role_id in role_ids):
                return self.http_status(400, 'bad_request', 'role_ids must be a list of integers')
            return self.success(
                await self.ap.application_api.execute(
                    'workbench.employees.set_roles', request_context, {'user_id': user_id, 'role_ids': role_ids}
                )
            )

        @self.route('/admin/roles', methods=['GET'], permission=Permission.MEMBER_INVITE)
        async def list_roles(request_context: RequestContext):
            return self.success(await self.ap.application_api.execute('workbench.roles.list', request_context, {}))

        @self.route('/admin/roles', methods=['POST'], permission=Permission.MEMBER_INVITE)
        async def create_role(request_context: RequestContext):
            payload = await quart.request.get_json(silent=True)
            name = payload.get('name') if isinstance(payload, dict) else None
            if not isinstance(name, str):
                return self.http_status(400, 'bad_request', 'name must be a string')
            return self.success(
                await self.ap.application_api.execute('workbench.roles.create', request_context, {'name': name})
            )

        @self.route('/admin/roles/<int:role_id>', methods=['PUT'], permission=Permission.MEMBER_INVITE)
        async def rename_role(role_id: int, request_context: RequestContext):
            payload = await quart.request.get_json(silent=True)
            name = payload.get('name') if isinstance(payload, dict) else None
            if not isinstance(name, str):
                return self.http_status(400, 'bad_request', 'name must be a string')
            return self.success(
                await self.ap.application_api.execute(
                    'workbench.roles.rename', request_context, {'role_id': role_id, 'name': name}
                )
            )

        @self.route('/admin/roles/<int:role_id>', methods=['DELETE'], permission=Permission.MEMBER_INVITE)
        async def delete_role(role_id: int, request_context: RequestContext):
            return self.success(
                await self.ap.application_api.execute('workbench.roles.delete', request_context, {'role_id': role_id})
            )

        @self.route('/admin/roles/<int:role_id>/bots', methods=['PUT'], permission=Permission.MEMBER_INVITE)
        async def set_role_bots(role_id: int, request_context: RequestContext):
            payload = await quart.request.get_json(silent=True)
            bot_uuids = payload.get('bot_uuids') if isinstance(payload, dict) else None
            if not isinstance(bot_uuids, list) or not all(isinstance(bot_uuid, str) for bot_uuid in bot_uuids):
                return self.http_status(400, 'bad_request', 'bot_uuids must be a list of strings')
            return self.success(
                await self.ap.application_api.execute(
                    'workbench.roles.set_bots', request_context, {'role_id': role_id, 'bot_uuids': bot_uuids}
                )
            )

        @self.route('/admin/usage', methods=['GET'], permission=Permission.MEMBER_INVITE)
        async def usage(request_context: RequestContext):
            days = quart.request.args.get('days', '7')
            if not days.isdigit():
                return self.http_status(400, 'bad_request', 'days must be 7 or 30')
            return self.success(
                await self.ap.application_api.execute('workbench.usage.read', request_context, {'days': int(days)})
            )

        @self.route('/admin/activity', methods=['GET'], permission=Permission.MEMBER_INVITE)
        async def activity(request_context: RequestContext):
            args = quart.request.args
            try:
                numbers = {
                    name: int(value)
                    for name in ('days', 'department_id', 'before', 'limit')
                    if (value := args.get(name))
                }
            except ValueError:
                return self.http_status(400, 'bad_request', 'days, department_id, before and limit must be integers')
            texts = {name: value for name in ('user_id', 'bot_uuid', 'status') if (value := args.get(name))}
            return self.success(
                await self.ap.application_api.execute('workbench.activity.list', request_context, {**numbers, **texts})
            )

        @self.route('/admin/employees/<path:user_id>/tasks', methods=['GET'], permission=Permission.MEMBER_INVITE)
        async def employee_tasks(user_id: str, request_context: RequestContext):
            return self.success(
                await self.ap.application_api.execute(
                    'workbench.employee_tasks.list', request_context, {'user_id': user_id}
                )
            )

        @self.route(
            '/admin/employees/<path:user_id>/tasks/<task_uuid>/history',
            methods=['GET'],
            permission=Permission.MEMBER_INVITE,
        )
        async def employee_task_history(user_id: str, task_uuid: str, request_context: RequestContext):
            try:
                page = {name: int(value) for name in ('before', 'limit') if (value := quart.request.args.get(name))}
            except ValueError:
                return self.http_status(400, 'bad_request', 'before and limit must be integers')
            return self.success(
                await self.ap.application_api.execute(
                    'workbench.employee_tasks.history',
                    request_context,
                    {'user_id': user_id, 'task_uuid': task_uuid, **page},
                )
            )

        @self.route(
            '/admin/employees/<path:user_id>/tasks/<task_uuid>/artifacts',
            methods=['GET'],
            permission=Permission.MEMBER_INVITE,
        )
        async def employee_task_artifacts(user_id: str, task_uuid: str, request_context: RequestContext):
            return self.success(
                await self.ap.application_api.execute(
                    'workbench.employee_tasks.artifacts', request_context, {'user_id': user_id, 'task_uuid': task_uuid}
                )
            )

        @self.route(
            '/admin/employees/<path:user_id>/tasks/<task_uuid>/artifacts/<artifact_id>/content',
            methods=['GET'],
            permission=Permission.MEMBER_INVITE,
        )
        async def employee_task_artifact_content(
            user_id: str, task_uuid: str, artifact_id: str, request_context: RequestContext
        ):
            result = await self.ap.application_api.execute(
                'workbench.employee_tasks.artifact_content',
                request_context,
                {'user_id': user_id, 'task_uuid': task_uuid, 'artifact_id': artifact_id},
            )
            return content_response(result, quart.request.args.get('inline') == '1')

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
