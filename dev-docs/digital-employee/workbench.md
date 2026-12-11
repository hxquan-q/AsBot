# 员工工作台：运行通道契约

读者：维护 AsBot 的开发者和代码代理。本文记录第 0 步定下的运行通道：员工在工作台的一个任务里发一条消息，Core 跑一次所选机器人的处理器，把运行事件逐行流回同一个 HTTP 请求。

第 1 步（员工账号、任务和历史、前端数据层）的接口见文末“第 1 步契约”。第 1 步合并后，下面“接口”一节的请求头、请求体和错误码，以及 A2 的业务系统令牌入口，都以该节为准。二期的产物见 A7 和 S8。

代码：

- 服务：`src/langbot/pkg/api/http/service/workbench_run.py`（运行）、`workbench_task.py`（任务、历史和接上，挂在 `ap.workbench_task_service`）
- 接口：`src/langbot/pkg/api/http/controller/groups/workbench.py`
- 单测：`tests/unit_tests/api/test_workbench_run.py`、`test_workbench_task.py`；产物的存储行为见 `tests/integration/storage/test_artifact_workbench_task.py`
- 样例事件流：`tests/fixtures/workbench/*.ndjson`

第 0 步没有改上游文件；二期 C3 只改了上游 `storage/artifacts.py`（保留和释放两个方法）和 `plugin/handler.py`（工作台交付文件的分支），见 A7。运行直接调用 `agent_run_orchestrator.run`，不经过消息平台，也不要求目标机器人在运行。

## 接口

### 发消息

`POST /api/v1/workbench/tasks/<task_uuid>/messages`

- 请求头 `Authorization: Bearer <业务系统令牌>`。
- 请求体：`{"host_bot_uuid": "...", "bot_uuid": "...", "text": "..."}`。
  - `host_bot_uuid`：员工登录所用的 `业务系统内嵌` 机器人，用它的配置验签。
  - `bot_uuid`：要回答的机器人，可以是分配给该员工的数字员工，也可以是员工自己的个人助手。
  - `task_uuid` 由客户端生成。第 1 步改为从任务表校验归属。
- 成功：`200`，`Content-Type: application/x-ndjson`，见下方“事件流”。
- 失败：普通 JSON `{"code": "<错误码>", "msg": "<英文说明>"}`，HTTP 状态码见下表。前端按错误码显示文案。

### 停止

`POST /api/v1/workbench/tasks/<task_uuid>/cancel`

- 请求头和 `host_bot_uuid` 同上。
- 返回 `{"code": 0, "data": {"cancelled": true|false}}`。只有任务的主人能停掉它；任务没有在跑时返回 `false`。

### 发起前的错误码

| HTTP | code | 原因 |
| --- | --- | --- |
| 400 | `bad_request` | 请求体不是对象、`text` 为空或过长、缺 `bot_uuid`、`task_uuid` 不是 uuid |
| 401 | `unauthorized` | 令牌缺失或验签失败 |
| 404 | `host_not_found` | `host_bot_uuid` 不是启用中的业务系统机器人 |
| 404 | `bot_not_found` | `bot_uuid` 不存在 |
| 403 | `not_assigned` | 宿主机器人或目标机器人没有分配给这位员工 |
| 422 | `no_route` | 目标机器人没有把私聊 `message.received` 路由到 Agent 或 Pipeline |
| 422 | `processor_not_found` | 路由指向的 Agent 或 Pipeline 不存在或不可用 |
| 429 | `assistant_monthly_tokens_exhausted` | 个人助手本月额度用完 |
| 403 | `assistant_owner_not_assigned` / `assistant_disabled` | 个人助手的主人已失去分配，或个人助手功能已关闭 |
| 409 | `task_busy` | 这个任务还在回答上一条消息 |

额度相关的三个错误码与个人助手自己的 `RequireAssistantQuota` 阶段一致。

## A1 运行身份

| 字段 | 值 |
| --- | --- |
| `launcher_type` / `launcher_id` | `person` / `wb_<工号>_<task_uuid>` |
| `conversation_id` | `person_wb_<工号>_<task_uuid>` |
| `event_id` | `wb:<task_uuid>:<uuid4>` |
| `event_type` / `source_event_type` | 都是 `message.received` |
| `source` | `api` |
| `delivery.surface` | `workbench` |
| `actor` | 令牌里的工号和姓名 |
| `bot_id` | 目标机器人 |

- 工号来自令牌，客户端只能指定 `task_uuid`。另一位员工拿同一个 `task_uuid` 发消息，会落到另一段对话。
- `source` 用 `api`：Runner 只接受 SDK `AgentTrigger.source` 的固定取值，`webui` 会被当成调试运行。工作台由 `delivery.surface='workbench'` 区分；运行恢复（重试、续跑）只把 `surface='platform'` 的运行重新投递到平台，工作台运行不会被投递出去。
- 处理器按目标机器人的事件绑定选：从库里读 `event_bindings`，用 `RuntimeBot._get_event_bindings_from_value` 和 `_evaluate_eba_event_bindings` 对一条私聊探测事件求值，和路由诊断接口的做法相同。
  - 指向 `agent`：用 `RuntimeBot._agent_product_to_binding` 得到绑定，绑定 id 是 `bot:<bot_uuid>:<route.id>`，每轮不变。Query 用 `build_execution_query` 建，作为 `_entry_query` 交给 orchestrator，由 orchestrator 补 Agent 的提示词。
  - 指向 `pipeline`（个人助手）：用 `build_pipeline_query`，作为 `_query` 交给 orchestrator。运行前先调 `check_quota`，因为这条路径跳过了流水线阶段。
- 运行上下文：宿主机器人的工作区执行上下文，`bot_uuid` 换成目标机器人，每次运行新建 `query_uuid`。
- 监控判断“调试运行”看 `binding_id`、`conversation_id` 是否以 `debug:` 开头和是否为代理机器人。工作台运行都不满足，算正式运行。

## A2 调用者适配器和业务系统令牌

- 每次运行新建一个 `WorkbenchCaller`（SDK `AbstractMessagePlatformAdapter` 的子类），只挂在 Query 上，不注册成机器人。
  - 支持的平台接口为空；`send_message`、`reply_message` 抛 `NotSupportedError`。
  - `get_caller_identity` 返回 `None`，原因和影响见 S3。第 0 步这里返回过 `{user_id, user_name, token}`。
- 令牌只在这次运行的内存里，不写库、不进日志、不进运行事件，也不出现在适配器的 `repr` 和序列化结果里。
- 第 0 步员工只能用业务系统令牌经宿主机器人进入。第 1 步删除这个入口，改用员工账号，见 S3；第 2 步“从 MES 进入工作台”再把令牌换成员工会话。

## A3 平台工具和投递

- `delivery.platform_capabilities = {"supported_apis": []}`，不生成任何平台工具。
- 绑定的 `enable_reply`、`enable_interactions` 都设为 `false`，回复只走工作台事件流。
- 目标机器人停用、或者是没有绑定的微信机器人，都不影响运行。

## A4 写什么，从哪读

- orchestrator 照常写运行记录 `agent_run`、运行事件 `agent_run_event` 和对话记录 `transcript`；模型调用照常记监控和个人助手用量。
- 不写 `monitoring_sessions`、`monitoring_messages`：它们只来自消息平台的处理路径。管理员在监控的“执行”视图看得到工作台运行，在“会话/消息”视图看不到。
- 两条硬约束：事件类型固定为 `message.received`（员工的话只在这个类型下写进对话记录）；运行时不带 `_host_writes_transcript`（带了就不写助手回复）。
- 第 1 步读历史分三处：

  | 显示什么 | 从哪读 |
  | --- | --- |
  | 员工的话、助手的最终回复 | `TranscriptStore.page_transcript(conversation_id, ...)` |
  | 每次运行的状态，含失败和取消 | `list_runs` |
  | 展开某次运行的工具步骤 | `page_run_events`，每页最多 100 条 |

- 员工那条对话记录不带 `run_id`。第 1 步用两边都有的 `event_id` 对上，见 S4。

## A5 并发

- 同一员工的同一任务同时只有一个运行，再发一条返回 `409 task_busy`。这由 Core 进程内的记录保证，前提是只部署一个 Core 进程。
- 不同任务、不同员工的同名任务可以同时跑。
- 运行结束（流里出现 `completed` 或 `error`）后，任务立即可以接下一条。

## A6 事件流

每行一个 JSON，空行是保活（每 15 秒），客户端跳过。

```text
{"kind": "result", "data": {"type": "message.delta", "data": {...}, "sequence": 5, "timestamp": null, "run_id": "...", "usage": null}}
{"kind": "artifact", "data": {"artifact_id": "art_...", "name": "demo-inspection.csv", "mime_type": "text/csv", "size": 216, "run_id": "...", "created_at": "..."}}
{"kind": "completed", "data": {"run_id": "..."}}
{"kind": "error", "code": "cancelled", "msg": "the run was cancelled"}
```

- `result` 原样带上游运行事件，只保留 `type`、`data`、`sequence`、`timestamp`、`run_id`、`usage`，形状和运行历史接口一致。没有自定义事件类型。
- `artifact`：任务保留下一个文件时发一帧，紧跟在导出它的那个 `tool.call.completed` 之后，见 A7。`data` 和 S8 列表里的一项同形。它不进运行账本，所以接上时的回放（S3）和历史（S4）里都没有；前端以 S8 的列表为准。
- 转发的类型：`message.delta`、`message.completed`、`tool.call.started`、`tool.call.completed`、`run.completed`、`run.failed`。
- 最后一行一定是 `completed`（带 `run_id`）或 `error`。唯一的例外是接上运行的接口在任务没有运行时只返回一行 `{"kind": "idle"}`，见 S3。`error` 的 `code`：
  - `cancelled`：员工调停止接口；
  - Runner 报的错误码，如 `runner.llm_error`；
  - `runner_not_found`、`runner_not_authorized`、`runner_protocol_error`、`invalid_request`、`runner_error`，与 Agent 调试流相同。
- 员工流只带错误码，不带报错原文。Runner 的报错可能含接入地址或配置片段，而工作台的读者是员工，不是管理员：
  - `run.failed` 的 `data` 只留 `code` 和 `retryable`，去掉 `error`；
  - `error` 行的 `msg` 是按错误码给的固定英文句子，前端仍按错误码显示文案。只有 Application API 的错误保留自己的说明，那本来就是写给客户端的；
  - 原文看执行视图里的运行记录；其他异常另记 Core 日志；
  - 工具调用的结果和错误照常转发，那是员工用自己的身份调出来的业务内容。
- 前端约定：
  - `message.delta` 的 `chunk.content` 是累计快照，不是增量，合并逻辑复用 `web/src/app/home/agents/components/debug-execution.ts`。
  - 断开连接不停止运行，只有停止接口能停。刷新、关页或切到别的任务后，用 `GET /tasks/<task_uuid>/stream` 接上，见 S3 和 S7。
- `tests/fixtures/workbench/` 里有录制的事件流，身份都换成了编造的值，可直接用作前端样例：`agent_run`（调工具后回答）、`cancelled_run`（中途停止）、`failed_run`（模型失败）、`artifact_run`（导出一个 CSV，带一帧 `artifact`）、`idle_stream`（接上时没有运行）。单测会检查前四段只含本节列出的内容。

## A7 沙箱和产物（二期 C3）

- 每个任务一个 Box 会话：Agent 配置 `box-session-id-template = {conversation_id}`，要显式设置，因为默认模板在对话带 `session_id` 时会改用它。
- 空闲回收时间默认 300 秒，建议设 1800 秒；这是工作区级设置，会影响同工作区的其他 Agent。沙箱会话上限默认 64 个。回收后文件即删除。
- 产物只来自 Box 导出：LocalAgent 的 `export_box_files` 导出时，上游建一行 `Artifact`（`owner_type = run_output`，`owner_id = run_id`）。MCP 工具返回的文件只交给模型，不是产物。单个文件上限沿用上游的 10 MiB。
- 保留：工作台的结果观察者每收到一个 `tool.call.completed`，就调 `artifact_service.retain_run_outputs`，把这次运行里还没被这个任务保留的运行产物各加一条引用（`holder_type = workbench_task`，`holder_id = task_uuid`），并清空 `expires_at`；每保留一个发一帧 A6 的 `artifact`。编排器先等观察者再往下走，所以保留一定早于运行结束时的过期。有引用的文件，运行结束的过期和存储维护的回收都会跳过，停止的运行也一样。
- 释放：删除任务（S2）时调 `artifact_service.release_holder` 删掉这个任务的全部引用。没有其他持久引用的文件，`expires_at` 设为当前时间，不给上游 `release` 的 24 小时宽限，由下一轮存储维护（`storage.cleanup.check_interval_hours`，默认 1 小时）回收。
- 读取：员工不是工作区成员，读文件时用工作区执行绑定建的系统身份上下文，授权就是“任务属于本人，且文件被这个任务引用”，见 S8。
- Agent 交付文件：LocalAgent 导出后会调 `reply_files`，走 `CALL_PLATFORM_API`（`context_tool = event_reply`、`action = send_message`，只有 `file_ids`）。运行冻结的投递信息里 `surface` 是 `workbench` 时，Core 的 `call_run_platform_api` 只标记这些文件已交付并返回成功，不调用任何平台；文件已经按上面的规则进了任务。带文字的调用和其他 `surface` 的运行仍走原路径。

## A8 员工账号能用的上游账号接口（第 1 步实现）

员工是不属于任何工作区的账号，工作台接口在 Application API 目录之外。

| 接口 | 处理 |
| --- | --- |
| `/user/auth`、`check-token`、`info` | 保留，员工登录用 |
| `change-password`、`set-password` | 保留，受实例设置 `allow_modify_login_info` 控制 |
| passkey、TOTP 自助设置 | 保留，只影响本人，工作台不展示 |
| `/workspaces/bootstrap`、`GET /workspaces` | 保留，对非成员返回空列表 |
| `/user/space/bind-authorize-url` | 在 fork 接口里拦截，不改 `user.py`，见 S1 |
| 其余需要工作区权限的接口 | 上游已拒绝非成员 |

**修改密码（三期 W4）**：工作台账号菜单的“设置”对话框直接调上游 `POST /api/v1/user/change-password`，请求体 `{"current_password": "...", "new_password": "..."}`，带员工令牌即可（这个路由的鉴权是 `ACCOUNT_TOKEN`，按令牌里的邮箱找账号，不要求工作区成员身份）。

- 实例关闭 `allow_modify_login_info` 时上游返回 403，界面显示“管理员已关闭修改密码”。
- 当前密码不对返回 400，界面显示“当前密码不正确”。上游所有失败的 `code` 都是 -1，前端按 HTTP 状态区分；员工账号总有本地密码，400 都按当前密码不对处理。
- 新密码 8 到 128 位、两次输入一致，由前端先校验，不发请求。上游路由对员工账号（邮箱域名为 `employee.invalid`）也按 8 到 128 位校验，不合规则返回 400；其他账号仍按上游规则，不受影响。
- 改成功后当前令牌仍然有效，下次登录用新密码。管理员在管理端重置密码（S10）不受 `allow_modify_login_info` 影响。
- 同一对话框还能切换界面语言：8 种语言，立即生效，存在浏览器 localStorage 的 `langbot_language`，与管理端共用同一个键和 i18next 检测逻辑。

## 实测结果（2026-12-05，开发栈）

开发栈上唯一的模型是为 IQC 演示写好脚本的模拟模型，只会按固定步骤调工具。个人助手、记忆和停止这几项改用一个临时的本地模拟模型（固定回复、可放慢、记录请求），测完已删除。

| 项 | 结论 |
| --- | --- |
| B1 Agent 型数字员工 | 通过：流里有工具开始和结束、文字增量，最后是带 `run_id` 的 `completed` |
| B1 个人助手 | 通过：文字增量和 `completed`。开发栈的个人助手没有接 MCP，助手调工具未测 |
| B2 员工身份传到 MCP | 通过：模拟 MES 用请求里的令牌验签，两次工具调用都记在这位员工名下 |
| B2 令牌不落盘 | 通过：测试后在全部数据表、Core 和插件运行时日志、模型请求里查这次的令牌，均为 0 处 |
| B3 监控 | 通过：运行挂在各自的机器人下，出现在执行视图的正式运行里、不在调试运行里；对话 id 为 `person_wb_<工号>_<task_uuid>`；个人助手本月用量增加 |
| B4 个人助手的任务隔离 | 通过：同一任务第二轮的模型请求带上了第一轮内容，另一个任务的请求没有 |
| B4 Agent 的任务隔离 | 通过：对话记录按对话 id 分开；另一位员工用同一个 `task_uuid` 落到另一段对话，看不到原内容 |
| B4 每个任务一个沙箱 | 未测：开发栈没有开 Box，放到第 3 步 |
| B5 停用的微信机器人 | 通过：个人助手的机器人未启用且未绑定微信，运行照常完成；提供给模型的工具里没有平台工具，流里没有工具调用 |
| 并发和停止 | 通过：运行中再发返回 `409 task_busy`；其他员工停止返回 `false`，主人停止返回 `true`；流以 `error/cancelled` 结束，运行记录为已取消；之后同一任务可以继续发 |
| B6 | 上游文件改动 0 个；单测、ruff 和门禁检查通过。推送后的 CI 结果以 CI 为准 |

## 第 1 步契约（实现中）

第 1 步分三条线并行：账号与登录（A）、任务与历史（B）、工作台前端（C）。本节是三条线共同的约定，要改先改这里。

第 1 步先做到页面在开发栈上跑通。本节提到的单测、PostgreSQL 迁移和 RLS 用例、CI 接线，以及两项风险实测（PostgreSQL 上在工作区事务里新建账号；拦截钩子只拦绑定接口），都放到统一测试阶段补。补完之前，这些都不算已验证。

### 通用约定

- 基础路径 `/api/v1/workbench`。
- 成功返回上游 `success` 的格式 `{"code": 0, "msg": "ok", "data": ...}`；发消息成功仍是 A6 的 NDJSON 流。
- 失败返回 `{"code": "<错误码>", "msg": "<按错误码给的固定英文句>"}` 和对应的 HTTP 状态码，前端按错误码显示文案。
- 除登录外，员工接口都用 `ACCOUNT_TOKEN`，请求头 `Authorization: Bearer <JWT>`。
  - 令牌缺失、无效、过期或账号已停用，由上游返回 401（`code` 可能是 `-1`，也可能是上游的错误码）。前端收到任何 401 都清掉令牌，回共用登录页 `/login`。
  - 上游鉴权暂时不可用时返回 503 `authentication_unavailable` 和 `Retry-After`。前端提示稍后重试，不清令牌。
  - 每次请求都按账号找员工：本地工作区里 `account_uuid` 等于这个账号的员工记录，找不到返回 403 `not_employee`。不缓存，所以停用账号从下一次请求起生效；已经打开的流不中断。
- 只支持本地模式（单工作区）。云模式下开账号和登录都返回 400 `not_supported`。
- 时间是 ISO 8601 格式的 UTC 字符串。
- 下文的 `demo-0001`、`演示员工甲` 都是编的。仓库里新增的样例数据都用一眼能看出是编的值，不用真实工号和姓名。

### S1 账号与登录（A）

- 员工记录 `bizsystem_employees` 加一列 `account_uuid`：可空、唯一，外键指向 `users.uuid`，账号删除时置空。
- 员工账号是上游账号，但不是任何工作区的成员，能用的上游账号接口见 A8。账号邮箱是随机的 `<uuid4>@employee.invalid`，不含工号；密码用上游的 argon2 哈希存。
- 仓库里没有默认密码或初始密码，单测用的密码也在运行时生成。明文密码不进日志、异常信息、操作日志和运行记录。

**管理员开账号**：`POST /admin/employees/<user_id>/account`

- 鉴权 `USER_TOKEN`，权限 `MEMBER_INVITE`（owner 和 admin 有）。登记为 Workspace 操作 `workbench.accounts.create`，exposure 为 `none`，同 `bot.employees.*`。
- 请求 `{"user_name": "演示员工甲", "password": "<可选>"}`：
  - 给了 `password` 就用它，8 到 128 位；没给就随机生成，不以 `-` 开头（贴进表格不会被当成公式）。
  - 员工记录不存在时新建，这时 `user_name` 必填；已有记录就用它，不改姓名。
- 响应 `{"user_id": "demo-0001", "user_name": "演示员工甲", "password": "<只有自动生成时出现>"}`，响应头带 `Cache-Control: no-store`。
- 账号行和员工行在同一个事务里写。

| HTTP | code | 原因 |
| --- | --- | --- |
| 400 | `bad_request` | 请求体不是对象；新建员工时缺 `user_name`；密码少于 8 位或多于 128 位；工号或姓名为空或超过 255 字 |
| 409 | `account_exists` | 这位员工已经有账号 |
| 400 | `not_supported` | 云模式 |

**登录**：`POST /auth/login`，不鉴权

- 请求 `{"user_id": "demo-0001", "password": "<员工输入>"}`。
- 响应 `{"token": "<JWT>", "employee": {"user_id": "demo-0001", "user_name": "演示员工甲"}}`。令牌就是上游的账号 JWT，有效期按上游设置（7 天）。
- 做法：按工号找本地工作区的员工记录和它的账号，调 `user_service.authenticate(账号邮箱, 密码, None)`。
- 退出没有接口，前端删掉令牌即可。

| HTTP | code | 原因 |
| --- | --- | --- |
| 400 | `bad_request` | 请求体不是对象，或 `user_id`、`password` 不是非空字符串 |
| 401 | `invalid_credentials` | 工号不存在、没开账号、密码错、账号停用，都返回这一个码 |
| 403 | `second_factor_unsupported` | 账号开了 TOTP。只有密码正确时才会出现 |
| 429 | `too_many_attempts` | 同一工号 15 分钟内失败满 5 次，窗口过完之前再登录都返回这个码，不再校验密码 |
| 503 | `busy` | 上游密码校验正忙（`BlockingWorkCapacityError`），带 `Retry-After: 1` |
| 400 | `not_supported` | 云模式 |

限流按工号计，工号不存在也计数，只计失败，记在 Core 进程内存里（同 A5，只部署一个 Core 进程）。

**当前员工**：`GET /me`，返回 `{"user_id": "demo-0001", "user_name": "演示员工甲"}`。

**能用的机器人**：`GET /bots`

```json
{"bots": [
  {"uuid": "...", "name": "...", "description": "...", "kind": "digital_employee",
   "category": "质量", "starter_prompts": ["汇总昨天的来料检验结果"], "avatar": "preset:qa"},
  {"uuid": "...", "name": "...", "description": "", "kind": "assistant",
   "category": null, "starter_prompts": [], "avatar": null}
]}
```

- `digital_employee`：启用中的业务系统机器人，并且全员开放或这位员工的角色授权了它。
- `assistant`：这位员工自己的个人助手（`bizsystem_assistants` 里本人的记录），并且宿主机器人还启用着、个人助手功能还开着、宿主机器人仍接纳本人。
- 数字员工排在前，个人助手在后，各自按名称排序。
- `category` 和 `starter_prompts`（三期 W5）取自业务系统机器人适配器配置的 `workbench_category` 和 `starter_prompts`，管理员在机器人配置里填：
  - `category`：去掉首尾空白，空的或没填返回 `null`。
  - `starter_prompts`：每条去掉首尾空白，丢掉空的和不是字符串的，每条截到 200 个字符，最多取前 4 条；没填返回空数组。
  - 限制在读配置时执行，保存时不校验，所以配置里多填的不报错，只是不返回。
  - 个人助手两项总是 `null` 和 `[]`。
- `avatar`（数字员工头像）取自适配器配置的 `workbench_avatar`，和上面两项一样存在 `adapter_config` 里，不加列、不加迁移。管理端用自定义表单类型 `employee-avatar` 渲染成头像选择器。读配置时（`workbench_account.workbench_avatar`）去掉首尾空白，只认两种形式，其他一律返回 `null`：
  - `preset:<id>`，`id` 是 `ops`、`qa`、`rd`、`supply`、`finance`、`admin`、`maint`、`support` 之一，前端画对应的预置头像；
  - `image:<key>`，`key` 是 `POST /api/v1/files/images` 返回的 `file_key`，即 `StorageMgr.scoped_object_key` 生成的 `v1/<实例摘要>/<工作区>/<代次>/upload_image/<属主摘要>/<键摘要>.<扩展名>`，扩展名为 png、jpg、jpeg、gif、webp（不分大小写，返回时转小写）。整串按固定格式全匹配，`..`、其他属主类型和其他扩展名都不通过。
  - 返回 `null`（没填、填错或个人助手）时，前端按机器人自己选一张预置头像。
- 工作台首页在输入框下方显示所选数字员工的开场建议，点一条把文字填进输入框，不直接发送；数字员工列表按 `category` 分组，没有分类的排最后，归到“其他”；详情页列出开场建议，点一条带着 `?bot=<uuid>&prompt=<文字>` 回到首页，首页用 `prompt` 预填输入框。
- “全员开放”以前指持有这台机器人所在 MES 有效令牌的人，现在指这个工作区的所有员工账号。单客户部署下两者相同。

**头像图片**：`GET /bots/<bot_uuid>/avatar`

- 员工能用这个机器人（在 `/bots` 里）并且 `avatar` 是 `image:<key>` 时，按 `storage_mgr.resolve_public_object(key, expected_owner_type='upload_image')` 读出图片返回，`Content-Type` 按扩展名给出（`image/png`、`image/jpeg`、`image/gif`、`image/webp`；不用 `mimetypes`，Python 3.12 在没有系统 mime.types 时猜不出 `.webp`），`Cache-Control: private, max-age=3600`，`X-Content-Type-Options: nosniff`。
- 机器人不在 `/bots` 里返回 403 `not_assigned`；`avatar` 是预置头像、为空，或存储里找不到这张图，返回 404 `avatar_not_found`。
- 员工账号不能调管理端的 `/api/v1/files/image/...`（只认管理员令牌），所以工作台显示上传的头像走这个接口；它只读员工能用的机器人当前配置里的那张图。实现在 `WorkbenchTaskService.avatar`，单测 `tests/unit_tests/api/test_workbench_avatar.py`。

**能力清单**（四期 P1）：`GET /bots/<bot_uuid>/capabilities`

```json
{"skills": [{"name": "...", "display_name": "...", "description": "..."}],
 "knowledge_bases": [{"name": "..."}],
 "tools": [{"name": "...", "description": "...", "source": "builtin|skill|platform|mcp|plugin", "group": "..."}],
 "month_tokens": {"used": 0, "limit": 0}}
```

- 机器人不在 `/bots` 里返回 403 `not_assigned`；路由和 Runner 不可用时的错误码同 S3（422 `no_route`、`processor_not_found`、`runner_*`）。
- 清单与真实运行一致：`WorkbenchRunService.capabilities` 走发消息的准备步骤（同一个路由、执行绑定和 Runner 描述，临时的 `query_uuid`），再调 `resource_builder.build_resources_from_binding`。准备时 `admit=False`：不查两种额度，不启动运行，不写数据库记录；建资源时会像真实运行一样重新加载一次技能。
- 只给名称和说明：`description` 截到 300 个字符；不返回参数结构、来源 id 和模型。三类各自排序：技能、知识库按名称，工具按 `(source, group, name)`。
- `group` 取工具目录条目的 `source_name`，只对 `mcp` 和 `plugin` 有值，是 MCP 服务器名或插件名。工具按 `(名称, source, source_id)` 对回目录条目，两个服务器的同名工具各归各组。没有 `source_id` 的目录条目（MCP 资源的合成工具，`source_name` 为 `MCP resources`）不属于任何服务器，`group` 为空串，界面归到“MCP 服务器”这一组。
- `month_tokens` 见 S3 的“每月令牌上限”，`limit` 为 0 表示不限。机器人在检查之后被删时 `limit` 为 0。
- 前端：数字员工详情页的“能力”标签（`components/bot-capabilities.tsx`，行样式改编自 paperclip `AgentSkillRow` 的只读版，用量条改编自 `QuotaBar`），每次打开标签时加载。个人助手不显示用量这一行：它的额度是宿主的 `assistant_monthly_tokens`，还包括微信里的用量，这里的数只是工作台部分。

**拦截 bind-authorize-url**：A 在自己的路由组里用 `quart_app.before_request` 注册钩子。路径精确等于 `/api/v1/user/space/bind-authorize-url`、并且令牌属于有员工记录的账号时，返回 403 `not_allowed`。其他路径只做一次字符串比较，不查库。

### S2 任务（B）

- 新表 `workbench_tasks`：`uuid`、`workspace_uuid`、`user_id`、`bot_uuid`、`title`、`created_at`、`updated_at`，索引 `(workspace_uuid, user_id, updated_at)`。它是租户表，PostgreSQL 上有 RLS。两条复合外键 `(workspace_uuid, user_id)` 指向员工、`(workspace_uuid, bot_uuid)` 指向机器人（写法同当时的 `bizsystem_employee_bots`，那张表已在 0074 删除），员工记录或机器人删除时，任务级联删除；任务表不引用任何授权表。迁移 0072 加了两列可空的 `pinned_at`（置顶时间）和 `read_at`（员工上次打开任务的时间），见下文的置顶和未读。
- 任务对象：`{"uuid": "...", "bot_uuid": "...", "title": "", "created_at": "...", "updated_at": "..."}`。

| 方法和路径 | 请求 | 响应 | 说明 |
| --- | --- | --- | --- |
| `POST /tasks` | `{"bot_uuid": "..."}` | 任务对象 | uuid 由服务端生成。缺 `bot_uuid` 返回 400 `bad_request`；机器人不在 `/bots` 里返回 403 `not_assigned` |
| `GET /tasks` | — | `{"tasks": [...]}` | 本人的任务，置顶的在前，各自按 `updated_at` 倒序，最多 200 个，不分页。每个任务另带 `status`、`last_run_at`、`pinned` 和 `unread`，见下文 |
| `GET /tasks/<task_uuid>` | — | 任务对象 | |
| `PATCH /tasks/<task_uuid>` | `{"title": "..."}` | 任务对象 | 去掉首尾空白后 1–100 字，否则 400 `bad_request` |
| `PUT /tasks/<task_uuid>/pin` | — | `{"pinned": true}` | 置顶，`pinned_at` 设为当时 |
| `DELETE /tasks/<task_uuid>/pin` | — | `{"pinned": false}` | 取消置顶，`pinned_at` 清空 |
| `POST /tasks/<task_uuid>/read` | — | `{"unread": false}` | 员工看过了，`read_at` 设为当时 |
| `DELETE /tasks/<task_uuid>` | — | `{"deleted": true}` | 先删往这个任务发指令的定时任务（S9），再停掉在跑的运行。删任务行并释放任务保留的文件（A7），之后下载返回 404；对话记录和运行记录留着，管理员在监控里仍看得到 |

- 新建任务的标题为空。第一条消息开始运行后，标题设为这条消息去掉首尾空白后的前 30 个字，只有文件没有文字时取第一个文件名的前 30 个字；员工可以改。
- 每开始一次运行，`updated_at` 更新为当时。
- 任务的机器人不在 `/bots` 里了，任务照样能看、能改名、能删，发消息返回 403 `not_assigned`。
- 列表里每个任务的 `status` 和 `last_run_at` 取自最近一次运行，其他接口返回的任务对象不带这两个字段：
  - `status`：`running`、`completed`、`failed`、`cancelled`，还没运行过是 `null`。
  - `running` 只看 Core 进程里正在跑的运行，不查库。其余状态取任务对话（`person_wb_<工号>_<task_uuid>`）最近一条 `agent_run` 的状态：`completed`、`failed`、`cancelled` 原样返回；`timeout` 记作 `failed`；其余非终态而进程里没有在跑的，是 Core 重启时中断的运行，也记作 `failed`。
  - `last_run_at`：这条运行的开始时间，没运行过是 `null`。
  - 整个列表用一条查询取出所有任务的最近一条运行，SQL 条数不随任务数增加。`agent_run` 没有 RLS，查询在 `tenant_scope` 之外，靠显式的 `workspace_id` 条件只取本工作区的运行。
  - 发消息时就被拒绝的请求（如 `no_route`、`processor_not_found`）还没建运行记录，不改变状态。运行记录建好之前就被停止的运行同样没有记录，停止后列表保持原来的状态，新任务仍是 `null`。
  - 运行刚开始、运行记录还没建时，`status` 已是 `running`，`last_run_at` 仍是上一次运行的时间或 `null`。
- 列表里的 `pinned` 和 `unread` 同样只在列表里有：
  - `pinned`：`pinned_at` 不为空。置顶的排序在 SQL 里做，200 个的上限不会截掉置顶的任务。
  - `unread`：最近一次运行已结束（不是 `running`），它的 `finished_at` 晚于 `read_at`。定时任务在员工不在时跑完的结果也算。
  - 新建任务时 `read_at` 设为创建时间。0072 之前建的任务 `read_at` 为空，算已读，打开一次之后才开始判断。不用数据迁移回填：租户表开了强制 RLS，迁移里的 UPDATE 在 PostgreSQL 上改不到行。
  - 置顶、取消置顶和标记已读都不改 `updated_at`，任务在分组里的位置不变。
  - 前端每次打开任务（页面可见、列表里有这个任务）调一次 `/read`，0072 之前的任务由此开始判断；之后列表说它未读、并且页面可见时再调。任务开着时跑完的回复，下次刷新列表后同样立即标记。页面在后台时不标记，员工切回来才标记（七期 W11）。
  - 管理员看员工任务（`GET /admin/employees/<user_id>/tasks`，见 S12）用同一个列表，顺序和字段一样。
- 所有带 `<task_uuid>` 的接口：任务不存在、不是本人的、或 id 不是 uuid，都返回 404 `task_not_found`。

### S3 发消息、接上和停止（B）

**发消息**：`POST /tasks/<task_uuid>/messages`，请求 `{"text": "..."}`，回答的机器人是任务绑定的机器人，成功时返回 A6 的事件流。

带文件时（三期 W1）改用 `multipart/form-data`：字段 `text`（可以为空）和可重复的 `files`，`text` 和文件至少有一个。

- 最多 5 个文件，合计不超过 10,420,224 字节（10 MiB 减 64 KiB）。上游 HTTP 请求体的全局上限是 10 MiB（`MAX_FILE_SIZE`，只有 `POST /api/v1/artifacts` 另加 64 KiB），差出的 64 KiB 留给文字和表单本身，所以文件合计不超限时不会先被上游拒掉。
- 文件名不能为空、不超过 255 字、不含 `/`、`\` 和控制字符，规则同上游产物文件名。输入框在添加文件时按同样的规则先查一遍（和数量、总大小一样），不合规的不加入，提示改名。
- 类型取浏览器给的 `Content-Type`；缺失或为 `application/octet-stream` 时按扩展名猜，猜不到用 `application/octet-stream`。
- 运行输入按平台消息的做法建：图片变成 `platform_message.Image`，其余变成 `platform_message.File`，排在文字后面，交给上游 `RuntimeBot._build_agent_input`。所以 `contents` 带 `[attachment att-n: ...]` 标记，`attachments` 带内联内容，之后由上游 `prepare_input_files` 登记，Runner 用 `read_input_attachment` 读或导入 Box。图片组件没有名称和大小，从上传的文件补上。
- 文件只随这次运行存在，不作为任务文件保留，历史里只显示名称。

| HTTP | code | 原因 |
| --- | --- | --- |
| 400 | `bad_request` | 请求体不是对象；`text` 和文件都为空；`text` 过长；文件名不合规则 |
| 400 | `too_many_files` | 超过 5 个文件 |
| 413 | `file_too_large` | 文件合计超过上限；整个请求体超过上游上限时由上游直接返回 413 |
| 404 | `task_not_found` | 见 S2 |
| 403 | `not_employee` | 见“通用约定” |
| 403 | `not_assigned` | 任务的机器人已经不在 `/bots` 里 |
| 422 | `no_route` / `processor_not_found` | 同第 0 步 |
| 422 | `runner_*` / `invalid_request` | 准备运行时 Runner 不可用（如插件已卸载）或流水线没配 Runner；与能力清单共用 `_unprepared` 的映射 |
| 429 / 403 | 三个额度码 | 同第 0 步 |
| 429 | `workbench_monthly_tokens_exhausted` | 这位员工本月使用这个机器人的令牌已达上限（四期 P2） |
| 409 | `task_busy` | 同第 0 步 |

第 0 步的 `unauthorized`、`host_not_found`、`bot_not_found` 删除：不再经宿主机器人登录，机器人删除时任务级联删除。

**每月令牌上限**（四期 P2）：业务系统适配器配置 `workbench_monthly_tokens`，整数，默认 0 = 不限；只取大于 0 的整数，其他值按不限处理（`workbench_token_limit`）。

- 计数不加表：`WorkbenchUsageService.used_tokens` 汇总 `monitoring_llm_calls.total_tokens`，条件为 `bot_id` 是这个机器人、`session_id` 以 `person_wb_<工号>_` 开头（`autoescape=True`）且长度等于前缀加 36（task_uuid 恒为 36 位 uuid4，排除工号是它前缀的其他员工）、`timestamp` 不早于本月开始。不 join 任务表，已删除任务的用量照算。
- “本月开始”按服务器本地时间的月初，换算成不带时区的 UTC 再比较，与个人助手额度的口径相同。
- 检查在发消息的准备阶段、找到机器人之后、启动运行之前；已用 `>=` 上限时返回 429。这是软上限：越过上限的那次运行照常完成，下一条才被拒绝。检查不加锁，同一员工同时开始的几个任务（包括同时到点的定时任务）各自通过检查，都会跑完，所以越过的量最多是这几轮之和。被拒的消息不保存，额度恢复后要重新发。
- 定时任务走同一条准备路径，被拒时这次运行的原因是 `workbench_monthly_tokens_exhausted`，按 `TEMPORARY_UNAVAILABLE` 处理，与个人助手额度用完相同。
- 个人助手仍只受宿主的 `assistant_monthly_tokens` 约束；个人助手的机器人没有这一项，所以不受它限制。

**运行和连接分开**：一次运行的帧广播给它的所有流，发消息的请求是第一条。任何一条流断开都不停止运行，运行照常跑完，结果照常记进运行账本；运行仍受编排器原有截止时间的约束。

**接上**：`GET /tasks/<task_uuid>/stream?after=<sequence>&run_id=<run_id>`，返回 A6 的事件流。

- 任务有运行在跑时，先从运行账本回放这次运行里 `sequence > after` 的事件，再接实时帧，直到 `completed` 或 `error`。回放只含 A6 转发的类型，格式和实时帧相同；被后续快照覆盖的 `message.delta` 只留最后一个，同 S4。接上之前发过的 `artifact` 帧不回放，接上之后的照常收到。
- 不带 `after` 时从头回放。运行刚开始、账本里还没有事件时不回放，只接实时帧。
- `after` 是 `run_id` 那次运行里的序号。带了 `run_id`、而在跑的已经是另一次运行（例如断线期间上一次结束、定时任务又发起了一次）时，同样只返回一行 `idle`：客户端跟的那次已经结束，由它重读历史，再接上更新的一轮。在跑的运行还没有 `run_id`（刚开始、还没产出事件）时先接上它，等它的第一帧再判断：是客户端带的那次就照常转发，否则返回 `idle`。运行在第一帧之前从第一个事件取得 `run_id`，此时账本里已有它的一轮，客户端重读历史就能接上；没取得 `run_id` 就结束的运行已不在跑，同样返回 `idle`。等待期间照常发保活空行。不带 `run_id` 时 `after` 直接套用到在跑的运行上，所以客户端拿到 `run_id` 后必须一直带着。
- 没有运行在跑时只返回一行 `{"kind": "idle"}`，然后结束。
- 不重复：服务端先登记这条流，再读账本，两步之间不让出事件循环；编排器先写账本再广播，所以不漏帧。实时帧的 `sequence` 不大于 `after` 或回放的最后一个时，服务端不再发。前端按 `(run_id, sequence)` 去重仍然成立，无害。
- `after` 不是整数返回 400 `bad_request`；任务不存在或不是本人的返回 404 `task_not_found`。
- 空行保活同 A6。

**停止**：`POST /tasks/<task_uuid>/cancel`，不需要请求体，返回 `{"cancelled": true|false}`。这是停止运行的唯一方式；停止后所有流都以 `error/cancelled` 结束。

**评价**（三期 W2）：`POST /tasks/<task_uuid>/feedback`，请求 `{"run_id": "...", "value": "like" | "dislike" | "none"}`，返回 `{"value": ...}`。

- 写上游 `monitoring_service.record_feedback`，运行上下文同 S8 读文件用的执行绑定：`feedback_id = wb_<run_id>`，`message_id = run_id`，`session_id` 是任务的对话 id，`bot_id`、`bot_name` 是任务的机器人，`user_id` 是工号，`platform = workbench`。`like` 记 1，`dislike` 记 2；`none` 记 3，上游按 3 删除这条评价。同一 `feedback_id` 再次评价时上游覆盖原记录，所以每次运行最多一条。
- 管理员在监控页的反馈列表能看到这些评价，M2 的用量也从这里取。
- `run_id` 不是这个任务对话里的运行返回 404 `run_not_found`；`run_id` 缺失或 `value` 不在三者之内返回 400 `bad_request`；任务不存在或不是本人的返回 404 `task_not_found`。

运行的其他约定：

- A1 的运行身份不变，`actor` 是员工记录里的工号和姓名。
- 运行上下文从工作区的执行绑定建，做法同 `platform/botmgr.py` 给机器人建运行上下文；`bot_uuid` 是任务的机器人，每次运行新建 `query_uuid`。
- `WorkbenchCaller` 只带工号和姓名，`get_caller_identity` 返回 `None`。所以第 2 步“从 MES 进入工作台”用令牌换会话之前，工作台运行不带员工的业务系统身份：配置了 `forward_caller_identity` 的 MCP 工具按匿名调用，业务系统会拒绝，流里表现为失败的工具步骤。
- A5 的并发规则不变。“正在跑”的记录只在 `ap.workbench_task_service` 这一个实例里，前提仍是只部署一个 Core 进程。

### S4 历史（B）

`GET /tasks/<task_uuid>/history?before=<游标>&limit=20`

```json
{"turns": [
  {"event_id": "wb:<task_uuid>:<uuid4>", "text": "员工发的话", "created_at": "...",
   "attachments": [{"name": "演示清单.csv", "mime_type": "text/csv", "size": 120}],
   "feedback": "like",
   "frames": [
     {"kind": "result", "data": {"type": "tool.call.started", "data": {}, "sequence": 3, "timestamp": null, "run_id": "...", "usage": null}},
     {"kind": "result", "data": {"type": "message.delta", "data": {}, "sequence": 5, "timestamp": null, "run_id": "...", "usage": null}},
     {"kind": "completed", "data": {"run_id": "..."}}
   ]}
 ],
 "next_before": "<游标或 null>"}
```

- 一轮就是一次运行。按 `list_runs(conversation_id=任务的对话 id)` 分页，运行的事件用 `page_run_events` 读，员工的话用 `event_id` 和对话记录里员工那条对上（`wb:<task_uuid>:<uuid4>`，运行记录和对话记录都带）。对不上时 `text` 为空字符串。
- `attachments`（三期 W1）取自对话记录里员工那条的 `attachment_refs`，没有时为空数组。带文件时运行输入的文字后面跟着每个文件一个标记，`text` 去掉这些标记，只留员工打的字。
- `feedback`（三期 W2）是员工对这一轮回复的评价，`like`、`dislike` 或 `null`，一页的评价用一条查询从 `monitoring_feedback` 取出。
- 从新往旧翻页，页内从旧往新排。`limit` 取 1–50，默认 20。游标是不透明字符串，`next_before` 为 `null` 表示没有更早的。
- `frames` 的每一项和实时流的一行同形，过滤规则也相同：只有 A6 列出的 6 种类型和 6 个键，`run.failed` 只留 `code` 和 `retryable`，不返回 `status_reason`。没有 `artifact` 帧，文件按 `run_id` 从 S8 的列表挂到对应的轮次。
- 同一条消息的 `message.delta` 可以只留最后一个（`chunk.content` 是累计快照），前提是前端合并后和实时结果一样。单测用 `tests/fixtures/workbench/` 的三段录制流比对。
- 每轮最后补一条结尾帧：

  | 运行状态 | 结尾帧 |
  | --- | --- |
  | 成功 | `{"kind": "completed", "data": {"run_id": "..."}}` |
  | 被停止 | `{"kind": "error", "code": "cancelled", "msg": "the run was cancelled"}` |
  | 失败 | `kind` 为 `error`，`code` 取最后一个 `run.failed` 的 `code`，没有就用 `runner_error`；`msg` 用 `runner_error` 的固定句 |
  | 还在跑（比如另一个标签页发的，或刷新前发的） | 不补；前端用这一轮最后一个 `sequence` 调 S3 的接上接口跟到结束 |
  | 账本里没结束，但 Core 里没有在跑这次运行（Core 重启时中断） | 按失败处理，和 S2 列表里的 `failed` 一致 |

- 运行记录建好之前就被停止的运行（发出后几十毫秒内停止）没有运行记录，历史里没有这一轮，和 S2 列表的处理一致。前端在当次会话里显示“已停止”，刷新后这条消息不再出现。

### S5 迁移编号

- A：`0069_workbench_employee_accounts`，接在 `0068_bizsystem_assistants` 后。
- B：开发时写成 `0069_workbench_tasks`，也接在 0068 后。A 合入后，B rebase 时改名为 `0070_workbench_tasks`，`down_revision` 改为 `0069_workbench_employee_accounts`，再跑 `uv run pytest tests/integration/persistence/test_migrations.py -q -k one_head`。
- 合并上游后：`0071_merge_workbench_heads` 汇合 `0070_workbench_tasks` 与上游的 `0067_remove_think_runner_only`；`0072_workbench_task_marks` 给任务加置顶和已读两列（五期，见 [workbench-phase5.md](workbench-phase5.md)）。

### S6 A 和 B 之间的 Python 接口

A 实现，挂在 `ap.workbench_account_service`；B 按这个接口写，单测里用假的实现。

```python
# src/langbot/pkg/api/http/service/workbench_account.py
@dataclasses.dataclass(frozen=True)
class WorkbenchEmployee:
    workspace_uuid: str
    user_id: str
    user_name: str


class WorkbenchAccountService:
    async def current_employee(self, account) -> WorkbenchEmployee: ...
    # account: the ``account`` an ACCOUNT_TOKEN route receives.
    # Raises WorkbenchError(403, 'not_employee', ...) when the account has no employee record.

    async def usable_bots(self, employee: WorkbenchEmployee) -> list[dict]: ...
    # The items of GET /bots, in the same order.

    async def may_use(self, employee: WorkbenchEmployee, bot_uuid: str) -> bool: ...
    # Whether bot_uuid is one of usable_bots(employee).
```

`WorkbenchError` 沿用 `workbench_run.py` 里的定义。

### S7 前端（C）

- 路由 `/workbench`，放在 `RootLayout` 外面。用自己的 fetch 客户端，不用 `BaseHttpClient`。统一入口（2026-12-07）之后与管理页共用登录页 `/login` 和 localStorage 键 `token`，一个浏览器同一时间只有一个会话：登录页账号栏不含 `@` 时按工号调 `POST /api/v1/workbench/auth/login`，否则走原来的邮箱登录；没有工作区的账号进 `/workbench`，有工作区的进 `/home`。工作台收到 `not_employee` 时查 `GET /api/v1/workspaces/bootstrap`，有工作区就转到 `/home`，否则显示无权限提示和退出按钮，两边不会来回跳转。
- 实时和历史用同一个函数把帧合成对话轮次，工具步骤复用 `web/src/app/home/agents/components/debug-execution.ts` 的 `executionSteps`。发消息时先在本地建 `{text, frames: []}`，收到一行就追加一帧。
- 刷新和关页都不停止运行，回来时接上：
  - 打开任务时先读历史；列表里任务是 `running`（而本页最后一轮已结束时先重读最新一页历史），或历史最后一轮没有结尾帧，就用这一轮最后一个 `sequence` 和它的 `run_id` 调 S3 的接上接口，跟到 `completed` 或 `error`。列表报 `running`、重读后最后一轮仍已结束但带 `run_id` 时也这样接上：新运行可能刚开始、还没写进历史，S3 等它的第一帧后返回 `idle`。收到 `idle` 说明这次运行已经结束，重新读一次历史；历史里最新一轮是另一轮且还没结束时接上它，否则不再接上。
  - 流断开（网络错误或没有结尾帧就关闭）不算运行结束：从本页最后一帧重新接上，等待从 1 秒起翻倍、最长 30 秒，直到收到结尾帧或 `idle`；排队的消息等这时再发。只有服务端返回的错误才结束这一轮。本页发出的消息一帧都没收到、接上时又是 `idle`，这条消息标为网络错误并保留。
  - 接上时本页跟的那次已在断线期间结束、又有另一次在跑，S3 返回 `idle`，按第一条重读历史并接上更新的那一轮。前端另外检查：收到的帧带的 `run_id` 与本页这一轮的不同，同样关掉这条流、重读历史。重读历史失败、本页这一轮又没有结尾帧，就把它标为网络错误。
  - 已知限制：
    - 本页这一轮还没收到任何带 `run_id` 的帧就断开（POST 的流在第一帧之前断了），而重连前另一次运行已经开始时，那次运行的回复会拼进本页这一轮，刷新后按历史纠正。LocalAgent 每次运行的第一帧就带 `run_id`，只有第一帧到达前断开才会遇到。
    - 排队的消息在两种情况下发出：`idle` 之后重读历史成功、且没有更新的未结束一轮（这时确实没有运行在跑）；或重读历史失败。后一种情况分不清是否换了运行，如果另一次运行还在跑，这条消息会因 `task_busy` 被拒并显示错误，需要重发。不在这时扣住队列，因为扣住之后没有确定的时机再发，队列可能一直发不出去。
    - 本页这个任务还没有任何一轮、或最后一轮没有带 `run_id` 的帧时，列表报的 `running` 如果早于这次运行写进历史（运行登记到写入账本之间，开发栈约 0.1–0.2 秒，随 Box 和 MCP 的准备时间变长），本页没有可带的 `run_id`，不会等它，这次运行要刷新页面后才显示（运行仍在跑时切换任务再回来也会显示）。
  - 每 30 秒（页面在后台时也照常）和切回页面时重读任务列表和数字员工列表，别的标签页或定时任务发起的运行由此显示，并按上一条接上；管理员改了数字员工的头像、名称或简介，已打开的页面不用刷新也能看到（列表没变时不触发重新渲染）。列表里任务的 `last_run_at` 变了（新运行可能已在两次刷新之间结束），任务页同样重新打开任务；本页读过的任务重新打开时先重读最新一页历史。
  - 切到别的任务再切回来同样按上面接上，运行不中断。
  - 关页面前不再弹提示。
  - 只有“停止”按钮调停止接口。
- 页面：`/login` 登录（旧地址 `/workbench/login` 跳到这里），`/workbench` 首页（`?bot=` 选数字员工，`?prompt=` 预填输入框），`/workbench/bots` 数字员工列表，`/workbench/bots/:botUuid` 数字员工详情，`/workbench/tasks/:taskUuid` 任务对话，`/workbench/schedules` 定时任务，`/workbench/files` 全部文件（三期 W3）。左栏任务列表顶部有搜索框，只在浏览器里按标题过滤已加载的任务。Ctrl/Cmd+K 或左栏顶部的搜索按钮打开命令面板（六期 W8，改编自 paperclip 的 `CommandPalette`）：没有输入时列最近 10 个任务和四个页面，有输入时在浏览器里给已加载的任务、数字员工和页面排序，不调后端。账号菜单的“设置”打开对话框，切换界面语言、主题（浅色、深色、跟随系统，用全站的 `ThemeProvider`，存在本浏览器，六期 W9）、回复通知（七期 W11）和修改密码（三期 W4，见 A8）。
- 窄屏（七期 W10，改编自 paperclip 的 `Layout`）：768px 以下（`useIsMobile`）左栏换成顶栏（菜单、标题、搜索、新建任务）和抽屉。抽屉是 shadcn/ui 的 `Sheet`（模态，Esc 和遮罩关闭，焦点留在抽屉内，关闭后回到菜单按钮），里面是同一个左栏组件，只在打开它时的 `location.key` 保持打开，任何跳转都会关闭它。没有滑动手势和底部导航。表格容器带 `relative`，表头里 `sr-only` 的文字不会撑出页面。
- 标签页标题（七期 W11）：列表里有 `unread` 的任务时，标题前加 `(n) `。
- 回复通知（七期 W11）：员工在设置里打开、浏览器授权后生效，存在 localStorage `workbench_notify`。只通知本页跟过的运行：上下文记下这些任务，列表显示运行结束且本页不再接收它的流时移出；移出时页面在后台、状态是 `completed` 或 `failed` 就用 `Notification` 弹出（标题为任务名，`tag` 为任务 uuid，点击打开任务）。停止不通知；排队消息接着开始的运行不算结束。没有 Service Worker，Android 上的 Chrome 不显示。
- 组件照搬成熟的开源实现，不自己画：登录用管理端的 `/login`（统一入口后，见 [unified-shell.md](unified-shell.md)），外壳取 sidebar-07；对话用 assistant-ui 的 `useExternalStoreRuntime` 接上面的数据层，每轮回复按运行顺序变成 assistant-ui 的思考、工具调用和文字片段，由它的注册表组件（tool-group、tool-fallback、reasoning、markdown-text）显示（wb5，见 [frontend-baseline.md](frontend-baseline.md)；来源和许可见 `web/src/app/workbench/third_party/README.md`）。这些注册表文件及其依赖放在 `web/src/components/assistant-ui/`，带它的 MIT 许可；它的样式放在同目录的 `assistant-ui.css`，`global.css` 里只加一行引入。不改上游 `components/ui/` 里已有的文件。
- 员工看到的文字都在 `web/src/i18n/locales/workbench/`，8 种语言。
- 运行失败时按错误码显示提示，不展示供应商或插件的原始报错；`cancelled` 显示“已停止”。历史回放同样显示。
- 产物（S8）：实时收到 `artifact` 帧就在这一轮显示文件卡；打开任务、刷新或接上运行后都重新取一次 S8 的列表，按 `run_id` 挂到对应轮次。HTML 以文本方式取回，放进 `<iframe sandbox srcdoc>` 显示，不给 `allow-scripts` 和 `allow-same-origin`；其他可预览的类型用 `?inline=1`。CSV、文本和 HTML 要整个读进页面，超过 2 MB 的只给下载。

### S8 产物（二期 C3）

文件怎么进任务、何时释放见 A7。两个接口都要求任务属于本人，否则返回 404 `task_not_found`（同 S2）。

**列表**：`GET /tasks/<task_uuid>/artifacts`

```json
{"artifacts": [
  {"artifact_id": "art_...", "name": "demo-inspection.csv", "mime_type": "text/csv", "size": 216,
   "run_id": "...", "created_at": "2026-12-06T09:00:05+00:00"}
]}
```

- 任务保留的全部文件，最新的在前（`created_at` 倒序，同一时刻按 `artifact_id` 倒序），不分页。每项和 A6 的 `artifact` 帧的 `data` 同形，`run_id` 是导出它的那次运行。

**全部文件**（三期 W3）：`GET /artifacts`

```json
{"artifacts": [
  {"artifact_id": "art_...", "name": "演示清单.csv", "mime_type": "text/csv", "size": 216,
   "run_id": "...", "created_at": "2026-12-06T09:00:05+00:00",
   "task_uuid": "...", "task_title": "汇总来料检验"}
]}
```

- 本人所有任务保留的文件，跨任务合在一起，排序同上，最多 200 条，不分页。每项在任务列表的一项上加 `task_uuid` 和 `task_title`（任务没有标题时是空字符串，前端显示“新任务”）。
- 一条 SQL：产物连引用表（`holder_type = workbench_task`）再连任务表，限定本工作区、任务的 `user_id` 是本人、产物未删除，所以拿不到别的员工的文件。
- 下载和预览仍走上面的内容接口，用每项的 `task_uuid`。

**内容**：`GET /tasks/<task_uuid>/artifacts/<artifact_id>/content[?inline=1]`

- 文件必须被这个任务引用。没有被引用、id 不存在或格式不对，都返回 404 `artifact_not_found`；别的任务或别的员工保留的文件同样如此。
- 成功时返回文件字节，`Content-Type` 是保存时的类型，原样返回。
- 默认 `Content-Disposition: attachment`。带 `?inline=1` 且类型是 `image/png`、`image/jpeg`、`image/gif`、`image/webp`、`application/pdf`、`text/csv`、`text/plain` 之一时改为 `inline`；其他类型（包括 `text/html`、`image/svg+xml`）仍是 `attachment`。文件名用 `filename*=UTF-8''<百分号编码>`。
- 总带 `X-Content-Type-Options: nosniff` 和 `Cache-Control: private, no-store`，与上游产物下载接口一致。
- HTML 预览由前端用沙箱 iframe 完成（S7），服务端从不内联返回 HTML。

### S9 员工定时任务（二期 C4）

路径前缀 `/api/v1/workbench/schedules`，鉴权同其他工作台接口（ACCOUNT_TOKEN）。

| 方法和路径 | 请求 | 响应 |
| --- | --- | --- |
| `GET /schedules` | — | `{"schedules": [定时任务]}`，新建的在前 |
| `POST /schedules` | `{"bot_uuid", "instruction", "schedule"}` | 定时任务 |
| `POST /schedules/preview` | `{"schedule"}` | `{"next_runs": [接下来 3 次触发，UTC ISO 时间], "timezone": "..."}` |
| `GET /schedules/<uuid>` | — | 定时任务 |
| `PATCH /schedules/<uuid>` | `instruction`、`schedule` 至少给一个 | 定时任务 |
| `DELETE /schedules/<uuid>` | — | `{"deleted": true}`，它的任务和已有的对话保留 |
| `POST /schedules/<uuid>/pause`、`/resume` | — | 定时任务 |
| `GET /schedules/<uuid>/runs` | — | `{"runs": [运行记录]}`，最近 20 条，新的在前 |

- `schedule`：`{"frequency": "daily" | "weekdays" | "weekly", "time": "HH:MM", "weekdays": [1..7]}`。`weekly` 必须给 `weekdays`，1 是周一；`daily`、`weekdays` 可不给。不接受原始 cron，所以不会有短于一天的间隔。
- 定时任务：`{uuid, task_uuid, bot_uuid, instruction, schedule, timezone, status: "active" | "paused", next_run_at, last_run_at, last_run_status, created_at}`。
- 运行记录：`{uuid, scheduled_for, started_at, finished_at, status, status_reason}`。不返回错误原文，原文可能来自 Runner。
- 错误：
  - 400 `bad_request`：请求体不对，或 `instruction` 为空、过长；
  - 403 `not_employee`：同“通用约定”；
  - 403 `not_assigned`：新建时机器人不在 `/bots` 里；
  - 404 `schedule_not_found`：不存在，或不是本人的；
  - 409 `schedule_limit`：每位员工最多 10 个。
- 新建时同时新建一个任务（S2），标题取指令前 30 个字。每次触发，把 `instruction` 当作一条普通消息发进这个任务（S3），所以历史里是普通的一轮对话。
- 触发时依次检查员工、任务、机器人分配和任务是否在跑。不通过就不发起运行，这次运行记为失败，`status_reason` 是：
  - `not_assigned`：员工已不在，或这位员工已不能使用这个机器人（全员开放已关闭，且他的角色都不授权它）；
  - `task_not_found`：任务已被删除；
  - `task_busy`：任务还在跑上一次。

  员工检查通过后，如果本进程已有 16 个员工定时运行在跑（`MAX_RUNNING`），这次直接记为跳过，`status_reason` 是 `employee_concurrency_limit`，不排队等待。

  通过后发起的运行没有订阅者，执行器等运行结束：结束帧是 `completed` 记成功；是 `error` 记失败，`status_reason` 取错误码。
- 时区取新建时工作区的时区，没设时按 UTC。
- 定时运行和手动运行一样，不带员工的业务系统身份（S3）。
- 调度引擎侧的设置：
  - 不重试，错过的触发跳过（运行记录状态为 `misfired`），同一个定时任务不并发。
  - 引擎超时设为字段允许的最大值 3600 秒，运行正常由 Runner 自己的截止时间结束。引擎超时只作兜底，触发时连同这次运行一起取消。
- 所有者存成 `owner_type='employee'`、`owner_ref=<工号>`，动作类型 `workbench`。工作台服务直接走调度仓储层，按所有者过滤。管理端的定时任务列表在没有指定 `owner_type` 时不含员工的行，所以员工的定时任务既不出现在管理端列表里，也不占管理员配额。管理端按 uuid 的读取、修改、暂停、恢复、归档、删除、手动触发、运行记录和取消运行，对员工的行一律给出与 uuid 不存在时相同的回答（读取返回 `data: null`、删除返回 `deleted: false`、运行记录返回空列表等），员工的定时任务只能由本人在工作台管理。管理端列表显式指定 `?owner_type=employee` 时会列出员工的行；`schedule.list` 的暴露范围是 `all`，所以有资源查看权限的插件和工作区助手也能读到员工的指令。这一点作为已知取舍保留，所以员工指令里不应写入凭证。
- 员工定时任务的运行不占工作区的并发槽位（`ScheduledWorkspaceCounter`，每个工作区 5 个），也不受它限制：领取、手动触发、结束、取消、租约过期和重新计数都跳过 `owner_type='employee'` 的运行（`UNCOUNTED_OWNER_TYPES`）。它们受三层限制：每位员工最多 10 个定时任务；同一个定时任务不并发；每个进程同时最多跑 16 个员工定时运行（`MAX_RUNNING`），超出的直接跳过。调度引擎的执行池（64 个执行位、80 个在途任务，进程内所有工作区共用，排队超过 60 秒的触发按错过处理）因此至少给其他定时任务留出 48 个执行位。这个上限按进程计，不按工作区计：多个进程时总数按进程数相乘，一个工作区的员工也可能用满本进程的 16 个，让同进程其他工作区的员工定时运行被跳过。名额按发起计：引擎取消一次运行时，执行器发出取消后就归还名额，被取消的运行收尾期间实际在跑的数量可能短暂超过 16。
- 运行记录不带 `agent_run_id`：上游引擎不保存执行器返回的这个字段。前端从运行记录跳到对话时，用定时任务的 `task_uuid`。

### S10 管理端员工（三期 M1）

鉴权 `USER_TOKEN`，权限 `MEMBER_INVITE`，同 S1 的开账号；都登记为 Workspace 操作，exposure 为 `none`。云模式返回 400 `not_supported`。

| 方法和路径 | 请求 | 响应 | 操作 |
| --- | --- | --- | --- |
| `GET /admin/employees` | — | `{"employees": [员工]}`，按最近活跃倒序 | `workbench.employees.list` |
| `POST /admin/employees/<user_id>/account/password` | `{"password": "<可选>"}`，也可以没有请求体 | `{"password": "..."}` 只在自动生成时出现，否则 `{}`；`Cache-Control: no-store` | `workbench.accounts.reset_password` |
| `PUT /admin/employees/<user_id>/account/status` | `{"status": "active" \| "disabled"}` | `{"status": ...}` | `workbench.accounts.set_status` |

- 员工对象：`{"user_id", "user_name", "last_seen_at", "department": null | {"id", "name"}, "roles": [{"id", "name"}], "account": null | {"status": "active" | "disabled"}, "bots": [{"uuid", "name"}]}`。`bots` 是这位员工的角色授权的数字员工；设为“所有登录用户”的机器人不需要授权，不列出。整个列表三条查询。
- 部门（八期，契约见 `workbench-phase8.md`）：`GET`/`POST /admin/departments`、`PUT`/`DELETE /admin/departments/<id>`、`PUT /admin/employees/<user_id>/department`，操作 `workbench.departments.*` 和 `workbench.employees.set_department`。部门只用于分组、筛选和用量统计，不授权数字员工。
- 员工角色（契约见 `employee-roles.md`）：`GET`/`POST /admin/roles`、`PUT`/`DELETE /admin/roles/<id>`、`PUT /admin/roles/<id>/bots`、`PUT /admin/employees/<user_id>/roles`，操作 `workbench.roles.*` 和 `workbench.employees.set_roles`。`employee_access` 为 `assigned` 的机器人只对所持角色授权了它的员工开放，三处判断共用 `bizsystem_assistant.employee_assignments`。
- 重置密码：给了就用（8 到 128 位），没给就随机生成（同 S1 的开账号，不以 `-` 开头），用上游 argon2 哈希写回账号。已经登录的会话仍然有效，同上游的重置密码。明文密码只在响应里出现一次：操作记录只记以 `_id`、`_uuid` 结尾的字段。
- 停用写 `users.status = disabled`，从下一次请求起上游鉴权返回 401，已经打开的流不中断；启用写回 `active`。
- 员工不存在返回 404 `employee_not_found`；员工没有账号返回 404 `account_not_found`；密码少于 8 位或多于 128 位、状态不是两者之一返回 400 `bad_request`。
- 通用的 `POST /api/v1/operations/<operation_id>` 也能执行这两条开号和重置操作，响应不带 `no-store`。那里的响应也没有显式的缓存时间，按 HTTP 缓存规则 POST 响应不会被浏览器或代理缓存，所以没有为此改上游路由；界面只走上面的专用路由。
- 管理端页面 `/home/employees`（「成员与人员」）的“业务人员”标签和人员详情用这三个接口和 S1 的开账号，页面结构见 `employee-roles.md` 的“管理端页面”。没有 `member.invite` 权限或云模式下左栏不显示入口。谁能用哪个数字员工由员工角色决定，机器人的“员工”标签只读。
- 批量开号（六期 M4）：同一页的“批量开号”对话框，每行“工号,姓名”或从表格复制的制表符分隔行，一次最多 200 行，重复工号只算一次；输入框下方逐行预览解析结果，提醒删掉表头行。前端逐行串行调 S1 的开账号，不加后端接口，所以没登记的员工要写姓名、开号时一并登记，已登记的不改姓名：`account_exists` 记为“已有账号”，其他错误记为失败并显示原因；自动生成的密码只在结果表里出现一次，可一次复制全部工号和密码，结果页只能用“完成”按钮关闭，关闭即丢弃；进行中或结果里还有密码时离开页面先询问（刷新和关标签页用浏览器的 `beforeunload`，后退和站内跳转用 React Router 的 `useBlocker` 和确认框），确认离开后不再发下一行，补救办法是到员工列表逐个重置密码。

### S11 工作台用量（三期 M2）

`GET /admin/usage?days=7|30`，鉴权和模式限制同 S10，操作 `workbench.usage.read`，`days` 缺省为 7，其他值返回 400 `bad_request`。

```json
{"since": "...",
 "totals": {"employees": 0, "tasks": 0, "runs": 0, "failed_runs": 0, "tokens": 0, "likes": 0, "dislikes": 0},
 "employees": [{"user_id": "demo-0001", "user_name": "演示员工甲", "department": "演示部门", "tasks": 0, "runs": 0, "failed_runs": 0, "tokens": 0, "likes": 0, "dislikes": 0, "last_active_at": "..."}],
 "bots": [{"bot_uuid": "...", "name": "...", "kind": "digital_employee", "employees": 0, "runs": 0, "failed_runs": 0, "tokens": 0, "likes": 0, "dislikes": 0}]}
```

- `bots` 列出窗口内有运行的所有机器人：`kind` 的取值同员工端 `GET /bots`，`digital_employee` 是数字员工，`assistant` 是员工的个人助手（`bizsystem_assistants` 里有这个机器人），在任务表那条查询里一起判断。

- 固定四条查询：工作区的任务表（连员工姓名和机器人名），`agent_run` 按对话分组，`monitoring_llm_calls` 按 `session_id` 分组，`monitoring_feedback`（`platform = workbench`）按对话和类型分组。后三条都只取 `person_wb_` 开头、窗口内的记录，再用任务表把对话 id 对回员工和机器人，不拆对话 id（工号可能含下划线）。已删除任务的记录对不回，不计入。
- `failed_runs` 的口径同 S2：失败、超时，以及账本里没结束、而 Core 里也没在跑的运行。
- `tasks` 是窗口内有运行的任务数；`employees`（机器人一行里）是窗口内用过它的员工数；`last_active_at` 是该员工最后一次运行的时间。评价按记录时间计入窗口，改评价会更新时间。
- 员工一行的 `department` 是员工当前所在部门的名称，没有部门时为 `null`（八期）；`likes`、`dislikes` 是这位员工的任务在窗口内收到的评价；前端用它们按部门汇总，没有部门的员工汇总为“未分配部门”。
- 管理端页面 `/home/employees` 的“用量”标签：一行汇总数字，按员工、按部门和按机器人三张表（个人助手的行带“个人助手”标记），时间窗可选 7 天或 30 天。

### S12 管理员查看员工的任务（四期 P3，十期加文件）

鉴权和模式限制同 S10，都登记为 Workspace 操作，exposure 为 `none`：

| 方法和路径 | 请求 | 响应 | 操作 |
| --- | --- | --- | --- |
| `GET /admin/employees/<user_id>/tasks` | — | 同 S2 的任务列表 `{"tasks": [...]}` | `workbench.employee_tasks.list` |
| `GET /admin/employees/<user_id>/tasks/<task_uuid>/history` | `before`、`limit`，同 S4 | 同 S4 的历史页 | `workbench.employee_tasks.history` |
| `GET /admin/employees/<user_id>/tasks/<task_uuid>/artifacts` | — | 同 S8 的任务文件列表 `{"artifacts": [...]}` | `workbench.employee_tasks.artifacts`（十期） |
| `GET /admin/employees/<user_id>/tasks/<task_uuid>/artifacts/<artifact_id>/content` | `?inline=1`，同 S8 | 同 S8 的文件字节和响应头 | `workbench.employee_tasks.artifact_content`（十期） |

- `WorkbenchTaskService.employee_tasks` / `employee_history` / `employee_artifacts` / `employee_artifact_content` 按工号查出员工记录，以这位员工的身份调 `list_tasks`、`history`、`list_artifacts` 和 `artifact_content`，不另写查询。只读，不改任务、评价、运行和文件。
- 员工不存在返回 404 `employee_not_found`；任务不属于这位员工或已删除返回 404 `task_not_found`；文件不被这个任务引用返回 404 `artifact_not_found`（同 S8）；`before`、`limit` 不是整数返回 400 `bad_request`。
- 内容接口与员工侧共用 `content_response`（`groups/workbench.py`），`inline` 的类型白名单、`attachment` 默认值、`nosniff` 和 `no-store` 都与 S8 相同。
- 已删除的任务不在列表里，它的运行仍在监控的“执行记录”里。工作台运行不写 `monitoring_messages` 和 `monitoring_sessions`，所以不出现在监控的会话和消息列表里。
- 前端：`/home/employees` 的员工表和用量的“按员工”表每行有“查看任务”，打开右侧抽屉 `EmployeeTasksSheet.tsx`：先列任务（标题、数字员工、最近更新、状态），点开后只读显示对话：员工的消息和附件名、回复（复用工作台的 assistant-ui 运行时 `turnsToMessages` 和回复部件 `ReplyParts`：思考、工具调用和正文按运行顺序显示，Markdown 不加载图片）、评价，“加载更早的消息”按 `next_before` 翻页。十期起每轮回复下列出这次运行保存的文件（`runArtifacts`，与工作台相同），卡片可预览和下载：复用工作台的 `ArtifactCard`、`ArtifactViewer` 和 `useArtifactDownload`，抽屉传入自己的 `fetchContent`，经管理端内容接口读字节。管理端客户端对 blob 响应只拿到 HTTP 状态码，抽屉把失败转成工作台的 `WorkbenchError`：服务端给了字符串错误码就沿用，404 记为 `artifact_not_found`，连接失败记为 `network`，其余记为 `unknown`，提示文字与工作台相同。文件列表读取失败只提示一次，对话照常显示。

### S13 使用记录（九期）

`GET /admin/activity`，鉴权和模式限制同 S10，操作 `workbench.activity.list`（exposure `none`），实现在 `WorkbenchUsageService.list_activity`。设计和取舍见 `workbench-phase9.md`。

- 一行是 `agent_run` 里的一次工作台运行（`workspace_id` 为当前工作区，对话 id 以 `person_wb_` 开头），按 `agent_run.id` 倒序。参数 `days`（1、7、30、90，缺省 7）、`user_id`、`department_id`（员工现在所在的部门）、`bot_uuid`、`status`（`running`、`completed`、`failed`、`cancelled`）、`before`（上一页的 `next_before`）、`limit`（1 到 100，缺省 50）。
- 响应 `{"items": [...], "next_before": int|null}`，每项有 `run_id`、`created_at`、`finished_at`、`status`（同 S2 任务列表的口径）、`user_id`、`user_name`、`department`、`bot_uuid`、`bot_name`、`task`（`{uuid, title}`，任务已删除时为 `null`）、`text`（员工发送的文字，最多 300 字）、`attachments`（文件名）、`feedback`（`like`、`dislike` 或 `null`）。
- 已删除任务的运行仍然列出。取值越界或不是整数返回 400 `bad_request`；部门不存在时结果为空。
- 每页固定六条查询，不随员工或任务的数量增长。
- 前端：`/home/employees` 的“使用记录”标签 `ActivityTab.tsx`，五个筛选、加载更多、CSV 导出（浏览器里逐页读取，最多 5000 条，带 BOM，可能被当作公式的单元格前加 `'`）；任务名打开 S12 的抽屉并直接显示这个任务的对话。

### 不在第 1 步

改品牌。重置密码的界面已在三期 S10 完成，未读标记在五期 S2 完成，批量开号在六期 S10 完成，部门在八期完成，使用记录和导出在九期 S13 完成。

后续顺序：

1. 第 2 步：从 MES 进入工作台，用业务系统令牌换员工会话，让运行重新带上员工的业务系统身份。方案先评审再动代码。
2. 原第 3 步已完成：每个任务一个沙箱（A7）、产物和员工定时任务（二期 S8、S9）、管理员界面（三期 S10、S11，四期 S12，九期 S13），公开文档在 `docs/*/usage/platforms/bizsystem.mdx`。
