# 员工工作台八期：部门

> 已被 [employee-roles.md](employee-roles.md) 取代的部分：部门不再授权数字员工，单独分配也已删除，数字员工只通过员工角色授权。下文 D1 的 `bizsystem_department_bots`、D2 的访问规则、D3 的 `bot.departments.*` 和部门对象的 `bots`、删部门时“分配一并删除”的说法都已失效，由迁移 `0074_bizsystem_roles` 转成角色。部门的增删改、员工的部门、按部门统计用量和批量开号的部门列不变。

## 结论

管理端加“部门”：员工归属一个部门，数字员工可以按部门分配。设为“仅已分配的员工”的数字员工，回复两类员工：单独分配了它的员工，以及所在部门分配了它的员工。用量页可以按部门汇总，批量开号可以多填一列部门。

部门只有一层，没有上下级；一位员工最多属于一个部门。员工身份仍以业务系统的工号为准，部门由管理员在 AsBot 里维护，不从业务系统令牌读取。

## D1 数据

| 表 | 内容 | 约束 |
| --- | --- | --- |
| `bizsystem_departments` | `id`、`workspace_uuid`、`name`（1 到 100 字）、`created_at` | `(workspace_uuid, name)` 唯一 |
| `bizsystem_department_bots` | `id`、`workspace_uuid`、`department_id`、`bot_uuid`、`created_at` | `(department_id, bot_uuid)` 唯一；删部门、删机器人时级联删除 |
| `bizsystem_employees.department_id` | 新列，可空 | 删部门时置空 |

- Alembic `0073_bizsystem_departments`：建两张表并开 RLS（同 0070 的策略）；SQLite 上加列用 `ALTER TABLE ... ADD COLUMN`，不用 batch 重建，原因同 0069（重建会把删表级联到分配和个人助手）。
- SQLite 降级要删 `department_id`，只能 batch 重建员工表。SQLAlchemy 反射这类行内外键时会丢掉约束名和 `ON DELETE`，所以降级用 `reflect_args` 把 0069 的 `account_uuid` 外键（`fk_bizsystem_employees_account`，`SET NULL`）原样给回去。`tests/unit_tests/persistence/test_bizsystem_departments_migration.py` 在升级、降级、再升级后检查员工表每条外键的指向和 `ON DELETE`。以后再有迁移 batch 重建这张表，同样要给回 `account_uuid` 和 `department_id` 两条外键。
- 已知限制：SQLite 的部门 id 是普通整数主键，删掉 id 最大的部门后新建的部门会复用这个 id，别的管理员页面上留着的旧 id 会指向新部门。PostgreSQL 不复用。改成 `AUTOINCREMENT` 要重建表，暂不做。
- 两张新表登记进 `persistence/mgr.py` 的业务表清单和 `tenant_uow.py` 的 RLS 表清单。

## D2 访问规则

`employee_access` 为 `assigned` 的数字员工，员工满足任一条件即可使用：

1. `bizsystem_employee_bots` 里有这位员工和这个机器人；
2. 员工的 `department_id` 在 `bizsystem_department_bots` 里分配了这个机器人。

三处判断都按这条规则改，不另写一套：

- `BotService.is_bizsystem_employee_assigned`（适配器收消息、个人助手页）；
- `WorkbenchAccountService.usable_bots`（工作台的数字员工列表、发消息和建任务前的 `may_use`）；
- `WorkbenchAccountService.list_employees` 返回的 `bots`（单独分配和部门分配的并集，按名称排序、去重）。

## D3 接口

管理端接口沿用 S10 的鉴权（`USER_TOKEN`，权限 `MEMBER_INVITE`，云模式 400 `not_supported`），都登记为 Workspace 操作，exposure 为 `none`。和 S10 的 `workbench.accounts.*` 一样，这些操作没有限定主体，带 `MEMBER_INVITE` 的 API key 也能经通用的 `POST /api/v1/operations/<operation_id>` 调用；API key 本来就能调用 `bot.departments.*`，不因此多出权限。

| 方法和路径 | 请求 | 响应 | 操作 |
| --- | --- | --- | --- |
| `GET /api/v1/workbench/admin/departments` | — | `{"departments": [部门]}`，按名称排序 | `workbench.departments.list` |
| `POST /api/v1/workbench/admin/departments` | `{"name": "..."}` | 部门 | `workbench.departments.create` |
| `PUT /api/v1/workbench/admin/departments/<id>` | `{"name": "..."}` | 部门 | `workbench.departments.rename` |
| `DELETE /api/v1/workbench/admin/departments/<id>` | — | `{}` | `workbench.departments.delete` |
| `PUT /api/v1/workbench/admin/employees/<user_id>/department` | `{"department_id": 3}` 或 `{"department_id": null}` | `{"department": {"id", "name"} \| null}` | `workbench.employees.set_department` |

- 部门对象：`{"id": 3, "name": "质量部", "employee_count": 12, "bots": [{"uuid", "name"}]}`。`bots` 是分配给这个部门的数字员工。
- 名称去掉首尾空白后为 1 到 100 字，且不含控制字符、零宽等格式字符和换行（Unicode 类别 C、Zl、Zp；各种宽度的空格允许），否则 400 `bad_request`；同名 409 `department_exists`；部门不存在 404 `department_not_found`；员工不存在 404 `employee_not_found`。
- 部门在查到之后、写入之前被别人删除（改员工部门、按部门分配机器人、改名后重读）也返回 404 `department_not_found`，不是 500。
- 员工列表、机器人的员工列表和用量关联部门时都限定同一工作区，跨工作区引用的部门显示为未分配。
- 删部门：员工的部门置空，部门的数字员工分配一并删除，员工本人的单独分配不受影响。

数字员工这一侧沿用 `bot.employees.*` 的鉴权（查看 `RESOURCE_VIEW`，分配 `RESOURCE_MANAGE`），只对业务系统机器人有效：

| 方法和路径 | 响应 | 操作 |
| --- | --- | --- |
| `GET /api/v1/platform/bots/<bot_uuid>/departments` | `{"departments": [{"id", "name", "employee_count", "assigned"}]}` | `bot.departments.list` |
| `PUT /api/v1/platform/bots/<bot_uuid>/departments/<id>` | `{}` | `bot.departments.assign` |
| `DELETE /api/v1/platform/bots/<bot_uuid>/departments/<id>` | `{}` | `bot.departments.unassign` |

已有接口加字段：

- `GET /admin/employees` 的员工对象加 `"department": {"id", "name"} | null`。
- `GET /platform/bots/<bot_uuid>/employees` 的员工对象加 `"department": {"id", "name"} | null`。
- `GET /admin/usage` 的 `employees` 每行加 `"department": "质量部" | null`（部门名称），以及 `likes`、`dislikes`（这位员工的任务收到的评价，原来只在机器人一行里有），供按部门汇总。

各消费方：只做 HTTP 和管理端界面。MCP、工作区助手、插件和工作流都不开放（exposure `none`，同其他工作台管理操作）；`lbctl` 不涉及。

## D4 界面

管理端 `/home/employees`：

- 新增“部门”标签：列出部门（名称、人数、分配的数字员工），可新建、改名、删除（删除前确认，并说明员工会变成“未分配部门”）。
- “员工”标签：表格加“部门”列，单元格是下拉框，直接改员工的部门（含“未分配部门”）；搜索框旁加部门筛选。
- 批量开号：每行“工号,姓名,部门”，部门可以不填。预览表加部门列。开号前先建好列表里还不存在的部门；每行开号后（包括“已有账号”的行），填了部门的再设置部门。
- “用量”标签：“按员工”之外加“按部门”汇总（员工数、任务、运行、失败、令牌、点赞、点踩），没有部门的员工汇总为“未分配部门”。
- 批量开号的部门规则：名称去掉首尾空白后按原样匹配已有部门；读不到已有部门时整批不开号；某个部门建不成时照常开号，相关行在结果里注明“部门未设置”和原因；开号失败的行不设部门。

数字员工详情的“员工”标签：

- 员工表加“部门”列；员工所在部门已分配这个数字员工时，在开关旁标注“通过部门”。
- 员工表上方加“按部门分配”：每个部门一个开关，显示人数。

## 文档

- `docs/{zh,en,ja}/usage/platforms/bizsystem.mdx`：开通账号一节加部门、按部门分配和批量开号的部门列；用量加按部门。
- `workbench.md`：S10 加部门接口和访问规则，S11 加 `department`，“不在第 1 步”去掉部门。
- `dev-docs/event-based-agents/adapters/bizsystem.md` 和适配器 manifest 的 `employee_access` 说明：加“或所在部门分配了它”。

## 检查

全部在开发容器里跑：后端 ruff、模块图和存储门禁、`tests/unit_tests -k "workbench or bizsystem"`；前端 prettier、tsc、i18n、单测、eslint 和构建；CI 跑完整的门禁、测试和端到端。
