# 员工角色

## 结论

业务系统员工（`bizsystem_employees`，不是工作区成员）能用哪些数字员工，只由**员工角色**决定：

- 一个工作区有多个角色，名称在工作区内唯一；一位员工可以有多个角色；数字员工（`bizsystem` 机器人）授权给角色。
- 员工能用的数字员工 = `employee_access` 为 `all` 的机器人 + 他所有角色授权的机器人。
- 角色只控制能用哪些数字员工，不开关其他功能，不设额度。
- 部门只用于展示：分组、筛选、按部门统计用量和批量开号的部门列。部门的增删改和 `set_department` 保留，但部门不再授权任何东西。
- 单独分配（员工直接分配机器人）整个删除。
- 适配器自动登记的员工（`register_bizsystem_employee`）没有角色。

取代 [workbench-phase8.md](workbench-phase8.md) 里的部门授权和个人分配。

## 数据

| 表 | 列 | 约束 |
| --- | --- | --- |
| `bizsystem_roles` | `id`、`workspace_uuid`、`name`（1 到 100 字）、`created_at` | `(workspace_uuid, name)` 唯一（`uq_bizsystem_role`）；`(workspace_uuid, id)` 唯一（`uq_bizsystem_role_workspace`，供子表复合引用）；SQLite 上 `AUTOINCREMENT`，删掉的 id 不再分配 |
| `bizsystem_employee_roles` | `id`、`workspace_uuid`、`user_id`、`role_id`、`created_at` | `(workspace_uuid, user_id, role_id)` 唯一；`(workspace_uuid, user_id)` → 员工、`(workspace_uuid, role_id)` → 角色，都级联删除 |
| `bizsystem_role_bots` | `id`、`workspace_uuid`、`role_id`、`bot_uuid`、`created_at` | `(workspace_uuid, role_id, bot_uuid)` 唯一；`(workspace_uuid, role_id)` → 角色、`(workspace_uuid, bot_uuid)` → 机器人，都级联删除 |

- 三张表都是租户表，PostgreSQL 上开 RLS（策略 `langbot_workspace_isolation`），登记在 `tenant_uow.py` 的 `TENANT_TABLE_COLUMNS` 和 `mgr.py` 的 `_ALEMBIC_TENANT_TABLES`。
- 复合外键保证授权行只能引用本工作区的员工、角色和机器人；查询也都按工作区限定。
- 删除了 `bizsystem_employee_bots` 和 `bizsystem_department_bots`。没有其他表引用这两张表（`workbench_tasks` 直接引用员工和机器人）。

## 迁移 `0074_bizsystem_roles`

ORM 的 `create_all` 在 Alembic 之前运行（SQLite 之后还会再跑一次），所以 0074 运行时新表可能已经存在：建表各自判断是否存在，搬数据不放在建表分支里，并且可以重复执行（角色按名称查找或新建，成员和授权只补缺的行）。缺 `workspaces`、`bots` 或 `bizsystem_employees` 的部分 schema 直接返回，同 0073。只建表、删表，不重建 `bizsystem_employees`，所以 SQLite 上不需要关外键（重建员工表会把删表级联到个人助手和任务，见 0069）。

升级时每位员工能用的机器人不变，映射如下：

1. 每个有机器人的部门变成一个同名角色，成员是这个部门的员工（员工与部门授权行同一工作区，和旧的读取逻辑一致），授权是部门的机器人。没有成员的部门也建角色。
2. 每位员工的单独分配减去他所在部门角色已经覆盖的机器人，剩下的非空集合按“工作区 + 同一组机器人”分组，每组一个生成的角色：名称是机器人名称排序后用 ` + ` 连接，超过 100 字截断并以 `…` 结尾，和已规划的名称重复时加 ` (2)`、` (3)`……（加上后缀也不超过 100 字）。
3. 删除两张旧表。

降级：重建两张旧表，把每位员工所有角色授权的机器人展开成单独分配（能用的机器人不变），部门分配为空；然后删除三张新表。再升级时所有授权都是单独分配，按上面第 2 步生成角色。

PostgreSQL 上迁移账号拥有这些表，但没有超级用户和 BYPASSRLS，强制 RLS 下看不到任何行。搬数据前对涉及的表 `NO FORCE ROW LEVEL SECURITY`，结束后恢复保留下来的表（`bots`、`bizsystem_employees`、`bizsystem_departments`）的强制；新表或重建的旧表由迁移重新开启 RLS 和策略。失败时整个迁移回滚，这些语句一起回滚。

测试：`tests/unit_tests/persistence/test_bizsystem_roles_migration.py` 在 SQLite（外键开启）上造部门授权、无成员部门、与部门重叠的单独分配、相同集合的单独分配、与部门同名的生成名称和第二个工作区，检查升级前后、降级后、再升级后每位员工能用的机器人完全相同，以及角色名称和成员。

## 读取规则

`bizsystem_assistant.employee_assignments(workspace_uuid, user_id=None, bot_uuid=None)` 是唯一的规则查询，返回 `(user_id, bot_uuid)`：员工角色与角色授权按工作区和角色 id 连接，去重。调用方不变：

- `BotService.is_bizsystem_employee_assigned`（适配器收消息、个人助手页、`RequireAssistantQuota`）；
- `WorkbenchAccountService.usable_bots` / `may_use`（工作台）；
- `WorkbenchAccountService.list_employees` 的 `bots`（只列 `employee_access` 不是 `all` 的机器人）。

## 接口

管理端沿用部门的鉴权（`USER_TOKEN`，权限 `MEMBER_INVITE`，云模式 400 `not_supported`），都登记为 Workspace 操作，exposure `none`，不需要 OperationDoc（同 `workbench.departments.*`）。HTTP 外壳和部门路由相同：`{code, msg, data}`。

| 方法和路径（前缀 `/api/v1/workbench/admin`） | 请求 | 响应 `data` | 操作 |
| --- | --- | --- | --- |
| `GET /roles` | — | `{"roles": [角色]}`，按名称排序 | `workbench.roles.list` |
| `POST /roles` | `{"name": "..."}` | `{"role": 角色}` | `workbench.roles.create` |
| `PUT /roles/<id>` | `{"name": "..."}` | `{"role": 角色}` | `workbench.roles.rename` |
| `DELETE /roles/<id>` | — | `{}` | `workbench.roles.delete` |
| `PUT /roles/<id>/bots` | `{"bot_uuids": ["..."]}`，整体替换 | `{"role": 角色}` | `workbench.roles.set_bots` |
| `PUT /employees/<user_id>/roles` | `{"role_ids": [1, 2]}`，整体替换 | `{"roles": [{"id", "name"}]}`，按名称排序 | `workbench.employees.set_roles` |

- 角色对象：`{"id": 1, "name": "质检员", "bots": [{"uuid", "name"}], "members": 3}`。`bots` 是角色授权的全部机器人，按名称排序，包括全员开放的机器人（授权与否对它们不起作用）；`members` 是持有人数。
- 名称规则同部门（`_name`）：去掉首尾空白后 1 到 100 字，不含控制字符、零宽等格式字符和换行，否则 400 `bad_request`；同名 409 `role_exists`。
- 角色不存在或属于别的工作区 404 `role_not_found`；员工不存在 404 `employee_not_found`；`bot_uuids` 里有不是本工作区业务系统机器人的 400 `invalid_bot`。请求体类型不对（不是整数列表、不是字符串列表、缺 `name`）400 `bad_request`。
- 并发：角色在检查之后、写入之前被删除，返回 404 `role_not_found`（改名后重读、设机器人、设员工角色）；员工被删除返回 404 `employee_not_found`；机器人被删除返回 400 `invalid_bot`。替换在一个写事务里完成。已知限制：PostgreSQL 的 READ COMMITTED 下，两个管理员同时替换同一员工的角色（或同一角色的机器人）时，结果可能是两次集合的并集，而不是后提交的那次；SQLite 的写入是串行的，没有这个问题。
- 授权给角色的机器人改成其他适配器后，角色不再列出它，下次替换机器人集合时会删掉这条授权。
- `GET /employees` 的员工对象多 `"roles": [{"id", "name"}]`；`bots` 仍是“通过角色可用、不含全员开放”的机器人；`department` 不变。
- `GET /departments` 的部门对象去掉 `bots`：`{"id", "name", "employee_count"}`；`POST`/`PUT` 同。

机器人一侧只读：`GET /api/v1/platform/bots/<bot_uuid>/employees`（`bot.employees.list`，`RESOURCE_VIEW`）返回

```json
{
  "employees": [
    {"user_id": "demo-0001", "user_name": "演示员工甲", "first_seen_at": "...", "last_seen_at": "...",
     "assigned": true, "roles": [{"id": 1, "name": "质检员"}], "department": null, "assistant": null}
  ],
  "roles": [{"id": 1, "name": "质检员", "members": 3}]
}
```

`assigned` 表示有角色授权了这个机器人；员工的 `roles` 是他持有的、授权了这个机器人的角色；顶层 `roles` 是授权了这个机器人的角色及人数，按名称排序。删除了 `PUT`/`DELETE .../employees/<user_id>`、`GET`/`PUT`/`DELETE .../departments...` 以及操作 `bot.employees.assign`、`bot.employees.unassign`、`bot.departments.list`、`bot.departments.assign`、`bot.departments.unassign`。

各消费方：只有 HTTP 和管理端界面。MCP、工作区助手、插件和工作流都不开放（exposure `none`），插件可见的目录不变，不需要重新生成 SDK 代理；`lbctl` 不涉及。

## 适配器配置

`employee_access` 的取值不变（`all`、`assigned`），四种语言的说明和 `assigned` 选项的名称改为“角色授权的员工”。403 的错误码仍是 `not_assigned`，内嵌对话页的提示不变。
