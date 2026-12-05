# 员工工作台：运行通道契约

读者：维护 AsBot 的开发者和代码代理。本文记录第 0 步定下的运行通道：员工在工作台的一个任务里发一条消息，Core 跑一次所选机器人的处理器，把运行事件逐行流回同一个 HTTP 请求。员工账号、任务列表和历史、前端界面属于后续步骤，本文只写它们必须遵守的约定。

代码：

- 服务：`src/langbot/pkg/api/http/service/workbench_run.py`
- 接口：`src/langbot/pkg/api/http/controller/groups/workbench.py`
- 单测：`tests/unit_tests/api/test_workbench_run.py`
- 样例事件流：`tests/fixtures/workbench/*.ndjson`

本步没有改上游文件。运行直接调用 `agent_run_orchestrator.run`，不经过消息平台，也不要求目标机器人在运行。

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
  - `get_caller_identity` 返回 `{user_id, user_name, token}`，MCP 服务配置了 `forward_caller_identity: true` 时，工具调用带上员工身份。
- 令牌只在这次运行的内存里，不写库、不进日志、不进运行事件，也不出现在适配器的 `repr` 和序列化结果里。
- 第 3 步打通 MES 嵌入前，员工只能用业务系统令牌经宿主机器人进入。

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

- 留给第 1 步：员工那条对话记录不带 `run_id`，需要定一个把它和对应运行对上的方法。

## A5 并发

- 同一员工的同一任务同时只有一个运行，再发一条返回 `409 task_busy`。这由 Core 进程内的记录保证，前提是只部署一个 Core 进程。
- 不同任务、不同员工的同名任务可以同时跑。
- 运行结束（流里出现 `completed` 或 `error`）后，任务立即可以接下一条。

## A6 事件流

每行一个 JSON，空行是保活（每 15 秒），客户端跳过。

```text
{"kind": "result", "data": {"type": "message.delta", "data": {...}, "sequence": 5, "timestamp": null, "run_id": "...", "usage": null}}
{"kind": "completed", "data": {"run_id": "..."}}
{"kind": "error", "code": "cancelled", "msg": "the run was cancelled"}
```

- `result` 原样带上游运行事件，只保留 `type`、`data`、`sequence`、`timestamp`、`run_id`、`usage`，形状和运行历史接口一致。没有自定义事件类型。
- 转发的类型：`message.delta`、`message.completed`、`tool.call.started`、`tool.call.completed`、`run.completed`、`run.failed`。
- 最后一行一定是 `completed`（带 `run_id`）或 `error`。`error` 的 `code`：
  - `cancelled`：员工停止或断开连接；
  - Runner 报的错误码，如 `runner.llm_error`；
  - `runner_not_found`、`runner_not_authorized`、`runner_protocol_error`、`invalid_request`、`runner_error`，与 Agent 调试流相同。
- 员工流只带错误码，不带报错原文。Runner 的报错可能含接入地址或配置片段，而工作台的读者是员工，不是管理员：
  - `run.failed` 的 `data` 只留 `code` 和 `retryable`，去掉 `error`；
  - `error` 行的 `msg` 是按错误码给的固定英文句子，前端仍按错误码显示文案。只有 Application API 的错误保留自己的说明，那本来就是写给客户端的；
  - 原文看执行视图里的运行记录；其他异常另记 Core 日志；
  - 工具调用的结果和错误照常转发，那是员工用自己的身份调出来的业务内容。
- 前端约定：
  - `message.delta` 的 `chunk.content` 是累计快照，不是增量，合并逻辑复用 `web/src/app/home/agents/components/debug-execution.ts`。
  - 断开连接等于停止运行，所以事件流要挂在应用层，不能挂在单个任务的页面上；否则切到别的任务，正在跑的那个会被停掉。刷新页面同样会停掉运行。
- `tests/fixtures/workbench/` 里有三段录制的事件流（调工具后回答、中途停止、模型失败），身份都换成了编造的值，可直接用作前端样例。单测会检查它们只含本节列出的内容。

## A7 沙箱和产物（第 2 步实现）

- 每个任务一个 Box 会话：Agent 配置 `box-session-id-template = {conversation_id}`，要显式设置，因为默认模板在对话带 `session_id` 时会改用它。
- 空闲回收时间默认 300 秒，建议设 1800 秒；这是工作区级设置，会影响同工作区的其他 Agent。沙箱会话上限默认 64 个。回收后文件即删除。
- 保存产物：先确认任务属于员工，再用 `storage_mgr.save_scoped(owner_type='workbench_task', ...)`。文件从运行导出还是从沙箱读，第 2 步实测后定。

## A8 员工账号能用的上游账号接口（第 1 步实现）

员工是不属于任何工作区的账号，工作台接口在 Application API 目录之外。

| 接口 | 处理 |
| --- | --- |
| `/user/auth`、`check-token`、`info` | 保留，员工登录用 |
| `change-password`、`set-password` | 保留，受实例设置 `allow_modify_login_info` 控制 |
| passkey、TOTP 自助设置 | 保留，只影响本人，工作台不展示 |
| `/workspaces/bootstrap`、`GET /workspaces` | 保留，对非成员返回空列表 |
| `/user/space/bind-authorize-url` | 在 fork 接口里拦截，不改 `user.py` |
| 其余需要工作区权限的接口 | 上游已拒绝非成员 |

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
| B4 每个任务一个沙箱 | 未测：开发栈没有开 Box，放到第 2 步 |
| B5 停用的微信机器人 | 通过：个人助手的机器人未启用且未绑定微信，运行照常完成；提供给模型的工具里没有平台工具，流里没有工具调用 |
| 并发和停止 | 通过：运行中再发返回 `409 task_busy`；其他员工停止返回 `false`，主人停止返回 `true`；流以 `error/cancelled` 结束，运行记录为已取消；之后同一任务可以继续发 |
| B6 | 上游文件改动 0 个；单测、ruff 和门禁检查通过。推送后的 CI 结果以 CI 为准 |
