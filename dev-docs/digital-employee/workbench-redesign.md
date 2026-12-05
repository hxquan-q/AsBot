# 员工工作台重做：一期和二期实施计划

读者：维护 AsBot 的开发者和代码代理。状态：已确认（2026-12-06），按本文开工。文末“已确认”一节记录用户的决定。

第 1 步做出来的工作台只是一个聊天演示。本轮按 WorkBuddy 的结构重做：
- 左栏是导航，下面是带状态的任务列表。
- 任务页由对话和右侧面板组成，右侧显示进度和产物。
- 界面代码从许可证允许的开源产品迁移过来，不再用组件库自己拼。

运行通道和第 1 步的接口仍以 [workbench.md](workbench.md) 为准。本文只写新增和改动的部分；开工前，“后端契约”一节要合并进 workbench.md。

## 结论

- **一期以前端为主，后端只改两处。**
  - 任务列表返回每个任务最近一次运行的状态。
  - 运行和 HTTP 连接解耦：刷新、关页或切到别的任务都不会停掉运行，回来后可以接上正在进行的运行。

  第二处是新信息架构的前提。左栏一点就切换任务，只要切走就会停掉运行，这样的任务列表没法用。
- **二期做三件事：**
  - 产物：运行产出的文件。
  - 员工自己的定时任务。
  - 草稿卡：MES 写工具返回的草稿显示成卡片。
- **全部复用上游已有机制，一期和二期都不加新表，也不加迁移：**

  | 功能 | 复用的上游机制 |
  |---|---|
  | 任务状态 | `agent_run` |
  | 接上运行 | 运行账本 |
  | 产物 | `artifacts` 和 `artifact_references` |
  | 定时任务 | `scheduled_tasks` 和调度引擎 |

- **建议把两项从二期移出，等条件成立再做：**
  - **运行中的写操作确认。** MES 契约已经规定写工具只生成草稿，员工要在 MES 里自己提交（见 [phase-1-mes-integration.md](phase-1-mes-integration.md) 的“工具约定”）。这本身就是人工确认，而且是 MES 强制执行，模型绕不过去。另做一套运行内确认，要同时改 SDK、Core 和 LocalAgent，还要给部署装改版的 LocalAgent。
  - **模型自己写的计划清单。** MES 任务一般两到四步，一期的步骤时间线已经能显示进度。做计划清单同样要改 LocalAgent 并部署改版。

  两项的复用路径都已查清，写在文末“延后项”，需要时直接开工。

## 范围

| 编号 | 内容 | 期 |
|---|---|---|
| C1 | 任务列表带最近运行状态 | 一期 |
| C2 | 运行与连接解耦，重新接上运行 | 一期 |
| P1–P6 | 外壳和任务列表、首页、任务页、数字员工页、修 7 个已知问题、文案 | 一期 |
| C3 / Q1 | 产物：保留、列表、下载、预览、文件卡 | 二期 |
| C4 / Q2 | 员工定时任务 | 二期 |
| Q3 | 草稿卡（只改前端） | 二期 |

不在本计划内的事项：
- 管理端“数字员工”区域。
- “从 MES 进入工作台”的令牌兑换。它已单独排期，排在流 A 的最前面。
- 微信等 IM 推送。
- 员工在工作台里自己配置个人助手。

## 一、后端契约

本节约定沿用 workbench.md 的“通用约定”：
- 基础路径是 `/api/v1/workbench`。
- 员工接口用 `ACCOUNT_TOKEN` 鉴权。
- 错误返回 `{"code": "<错误码>", "msg": "<固定英文句>"}`。
- 只支持本地单进程模式，所以“正在运行”的状态放在进程内存里是可行的。

### C1 任务列表带最近运行状态（一期）

**接口**：`GET /tasks` 返回的每个任务增加两个字段：
- `status`，取值为 `running`、`completed`、`failed`、`cancelled` 或 `null`（还没运行过）。
- `last_run_at`。

**判定规则**：
- `running` 取自内存里正在运行的任务表，也就是 `WorkbenchRunService` 里正在跑的任务，不查库。
- 其余状态取每个任务对话最近一条 `agent_run`：
  - 对话是 `person_wb_<工号>_<task_uuid>`。
  - 整个列表只用一条查询取出所有任务的最近一条运行。写成可移植的 SQLAlchemy，放在 `workbench_task.py` 里，不动上游文件。
  - `agent_run` 只有 `workspace_id` 列，不在 `TENANT_TABLE_COLUMNS` 里，也没有 RLS，所以不能用 `scope_statement`。查询放在 `tenant_scope` 之外，显式带上 `AgentRun.workspace_id == <员工的 workspace>` 条件，和现有的历史接口（`workbench_task.py` 的 `history`，经 `RunLedgerStore`）一样。
- 状态映射：
  - `completed`、`failed`、`cancelled` 原样返回。
  - `timeout` 记作 `failed`。
  - 其余非终态（`created`、`queued`、`claimed`、`running`）且内存里没有这个任务在跑的，是进程重启留下的，记作 `failed`。

机器人路由不存在（`no_route`）、处理器不存在（`processor_not_found`）这类错误，在 `_prepare` 里就抛出，那时还没有建 `agent_run` 行。它们只在发送消息时以 HTTP 错误返回，不会改变列表里的状态。

**验收**：
1. 下面五种情况，列表各自显示正确的状态：
   - 新建后没发过消息：`null`；
   - 运行中：`running`；
   - 完成：`completed`；
   - 停止：`cancelled`；
   - 运行中出错，例如模型调用失败：`failed`。
2. 有 200 个任务时，列表请求的 SQL 条数和只有 2 个任务时相同。
3. 运行中重启 Core，这个任务显示为 `failed`，不会一直显示“运行中”。

### C2 运行与连接解耦（一期）

**现状**：每次运行只有一个帧队列，只给发起这次运行的 POST 请求读。客户端一断开，运行就会被取消；workbench.md 的 S7 写明“刷新会停掉运行”。

**改为**：
- 关闭任何一条流都不再取消运行。只有 `POST /tasks/<id>/cancel` 能停掉运行。运行仍受编排器原有截止时间的约束。
- 运行的帧改为广播给所有订阅者。`POST /tasks/<id>/messages` 是第一个订阅者，返回格式不变。
- 新增接口 `GET /tasks/<id>/stream?after=<sequence>`，返回 NDJSON：
  - 任务有运行在跑时：
    1. 先从运行账本回放这次运行里 `sequence > after` 的事件，只回放 workbench.md A6 列出的事件类型，格式和实时帧相同。
    2. 再接上实时帧，直到 `completed` 或 `error` 帧为止。

    回放和实时有重叠时，前端按 `sequence` 去重。
  - 没有运行时：只返回一帧 `{"kind": "idle"}`，然后结束。
  - 不是自己的任务返回 404 `task_not_found`。
- 接上运行时不能漏帧：
  - 先登记订阅者，再读账本，两步之间不能有 `await`。账本先于广播写入（编排器先记账本，再调用 `_result_observer`），所以先登记再读不会漏掉中间的事件，重叠部分由前端去重。
  - `WorkbenchRun` 增加 `run_id` 字段，取自这次运行的第一个事件。还没收到事件时不回放，只接实时帧。
- `WorkbenchTaskService` 改为挂在 `ap` 上（`ap.workbench_task_service`），控制器和二期的定时执行器共用同一个实例。这样“任务忙”的锁只有一份。控制器里自己新建服务的那一行（`self.service = WorkbenchTaskService(self.ap)`）删掉。
- workbench.md 的 S7 改为本节的行为。

**验收**：
1. 让 Agent 跑一个超过 20 秒的任务，中途刷新页面。刷新后能看到已经输出的文字，并且继续流式输出到结束。账本里这次运行的状态是 `completed`。
2. 运行中关掉页面，一分钟后再打开，任务显示完成后的完整结果，没有被取消的运行。
3. 同一个任务开两个标签页，两边都能收到帧。
4. 运行中在左栏切到别的任务再切回来，运行不中断。
5. 点“停止”后运行被取消，列表显示 `cancelled`。

### C3 产物（二期）

**来源**：Box 沙箱导出的文件。LocalAgent 的 `export_box_files` 工具导出时，上游会建一行 `Artifact`，`owner_type` 是 `run_output`，`owner_id` 是 `run_id`。沙箱会话按任务隔离：LocalAgent 默认的会话模板是 `{launcher_type}_{launcher_id}_{conversation_id}`，工作台的对话 ID 每个任务一个。MCP 工具返回的文件（`file_base64` 等）只交给模型，不会变成 Artifact，本期不处理。

**保留**：
- 现状：上游在运行结束时会让没有发布出去的运行产物立即过期，过期后再读返回 410，随后被清理任务回收。员工账号不是 Workspace 成员，也不是 API key，所以用不了上游的发布方式。
- 改为：工作台的 `_result_observer` 每收到一个 `tool.call.completed` 事件，就把这次运行里还没保留的运行产物保留下来。每个产物做两件事：
  - 加一条引用，`holder_type` 是 `workbench_task`，`holder_id` 是 `task_uuid`；
  - 把 `expires_at` 清空。

  有了引用之后，过期和回收都会跳过这些文件。
- 选在工具完成时而不是运行结束时保留：编排器在流没有终态事件就结束、或者中途抛异常时，不会再调用观察者，但运行结束时的过期照样执行。导出工具一返回文件就已经建好，这时保留不会漏。观察者由编排器同步等待，所以保留一定发生在运行结束的过期之前。
- 改动：在上游 `storage/artifacts.py` 加“保留运行产物”和“释放”两个小方法，并放行 `workbench_task` 这种引用类型。这是本期唯一改动的上游存储代码。
- 删除任务时释放这个任务的全部引用。没有其他持久引用的文件，`expires_at` 设为当前时间，由上游的回收任务在下一轮清理。上游现有的 `release` 会把 `expires_at` 设为 24 小时后，新方法不沿用这一点。

**接口**：
- 帧：每保留一个文件，就发一帧 `{"kind": "artifact", "data": {"artifact_id", "name", "mime_type", "size", "run_id", "created_at"}}`。
- `GET /tasks/<id>/artifacts`：列出这个任务保留下来的全部文件，最新的在前。历史接口不变，前端按 `run_id` 把文件卡挂到对应的那一轮。产物帧不进运行账本，所以 C2 的回放里没有它们；前端打开任务、刷新或接上运行后，都要重新取一次这个接口。
- `GET /tasks/<id>/artifacts/<artifact_id>/content`：
  - 必须同时满足：任务属于当前员工，并且这个文件被这个任务引用。否则一律返回 404。
  - 默认以 `attachment` 方式下载。
  - 带 `?inline=1` 时，只有 png、jpeg、gif、webp、pdf、csv、纯文本按原类型内联返回。其余类型（包括 `text/html` 和 `image/svg+xml`）仍然以下载方式返回。
  - 响应头照抄上游产物下载接口：`X-Content-Type-Options: nosniff`、`Cache-Control: private, no-store`。
- HTML 预览：前端以文本方式取回内容，放进 `<iframe sandbox srcdoc>` 显示，不给 `allow-scripts` 和 `allow-same-origin`。
- Agent 路径交付文件：
  - 现状：Agent 处理器的 `automatic_reply` 是 `false`，LocalAgent 导出文件后会调用 `ctx.reply_files`。它走的是 `CALL_PLATFORM_API`，带 `context_tool='event_reply'`（`sdk/.../proxies/runner/box.py` 的 `reply_files`），到 Core 的 `call_run_platform_api`（`plugin/handler.py`），再到 `resolve_platform_api_call`（`agent/runner/platform_tools.py`）。工作台声明的 `supported_apis` 是空的，`event_reply` 没有授权给这次运行，所以这里报“未授权”，不会走到 `WorkbenchCaller`。LocalAgent 把它当成交付失败，告诉模型“文件交付失败，不要重发”。即使授权通过，`execute_platform_tool` 用的也是机器人的真实平台适配器，会把文件发到 IM 平台上，所以不能靠声明 `supported_apis` 解决。
  - 改为：在上游 `plugin/handler.py` 的 `call_run_platform_api` 里，`resolve_platform_api_call` 之前加一个分支。条件同时满足时，标记文件已交付（`mark_exported_files`）并直接返回成功，不调用任何平台：
    - 运行冻结的投递信息里 `surface` 是 `workbench`（取自 `session['authorization']['platform_context']['delivery']`，由 Host 写入，Runner 改不了）；
    - `context_tool` 是 `event_reply`，`action` 是 `send_message`；
    - 消息只有 `file_ids`，没有文字。

    文件已经按上面的保留规则进了产物帧和产物列表。其他调用的行为不变，仍按原路径处理。
- 单个文件上限 10 MiB，沿用上游限制。

**前提，开工前先核实**：
- 演示用的数字员工开启了 Box。
- 部署里的 Box 后端在运行。
- 工作台运行确实能调用 `export_box_files`。

个人助手的流水线关闭了 Box（`box-enabled` 为 `false`），所以个人助手不会产生文件，这是设计如此。

**验收**：
1. 让演示数字员工“把本周检验不合格的单据导出成 CSV”。回复里出现文件卡，右侧“产物”页签列出这个文件。点开能看到表格预览；下载下来的内容和预览一致。
2. 运行结束 24 小时后，或者手动触发一次过期任务之后，文件仍然能下载。删除任务后下载返回 404，回收任务运行后这行产物被清掉。
3. 换另一个员工，或者使用不属于这个任务的 `artifact_id`，都返回 404。
4. 导出一个带 `<script>` 的 HTML 文件，预览时脚本不执行。
5. Agent 路径下，模型的回复里不再出现“文件交付失败”之类的话。
6. 导出文件之后、运行结束之前点“停止”，文件仍然在产物列表里，能下载。
7. 同一个机器人在 IM 平台上的对话里导出文件，仍然按原路径发到平台上，不受工作台分支影响。

### C4 员工定时任务（二期）

**复用**：
- 上游的 `scheduled_tasks` 和 `scheduled_task_runs` 两张表、调度引擎、cron 解析和预览、仓储层，整套复用。
- 新增一种动作类型 `workbench`。`action_type` 列是 String(24)，`owner_type` 列是 String(16)，没有 CHECK 约束，所以不需要迁移。
  - 动作规格 `WorkbenchActionSpec` 是 `{task_uuid, bot_uuid, instruction}`，要加进上游 `schedule/schemas.py` 的动作联合类型里。
  - 执行器注册在 `build_app.py` 里，和现有六种执行器放在一起。
- 所有者 `owner_type='employee'`，`owner_ref=<工号>`。

**接口**：放在新的控制器文件里，路径前缀 `/api/v1/workbench/schedules`，鉴权都是 `ACCOUNT_TOKEN`。

| 方法 | 路径 | 作用 |
|---|---|---|
| GET | `/` | 只列出自己的定时任务 |
| POST | `/` | 新建 |
| POST | `/preview` | 返回接下来 3 次触发时间 |
| GET / PATCH / DELETE | `/<id>` | 查看、修改、删除 |
| POST | `/<id>/pause`、`/<id>/resume` | 暂停、恢复 |
| GET | `/<id>/runs` | 运行记录 |

**规则**：
- 时间只接受预设：`{"frequency": "daily" | "weekdays" | "weekly", "time": "HH:MM", "weekdays": [1..7]}`，由服务端转换成 cron。不接受原始 cron，也不接受间隔短于一天的设置，免得员工建出每分钟触发一次的任务。
- 新建定时任务时同时新建一个任务。之后每次触发，都把 `instruction` 作为一条普通消息发进这个任务，所以历史里是普通的一轮对话。左栏用时钟图标标出这类任务。
- 执行器每次触发时依次检查：
  1. 员工还在，并且仍然被分配了这个机器人，否则这次运行失败，原因是 `not_assigned`；
  2. 任务还在；
  3. 任务没有在运行，否则这次运行失败，原因是 `task_busy`。

  检查通过后，通过 `ap.workbench_task_service` 发起运行，这次运行没有订阅者，依赖 C2。执行器等到运行结束，按运行结果记成功或失败。
- 超时：调度引擎默认 300 秒后取消动作，和 Runner 默认的运行截止时间一样长，运行稍晚开始就会被引擎先掐掉。新建定时任务时把 `timeout_seconds` 设为这个机器人的 Runner 超时（默认 300 秒）加 60 秒，运行正常由自己的截止时间结束；引擎超时只作兜底，触发时连带取消这次运行。
- 每位员工最多 10 个定时任务，由工作台服务自己计数。
- 创建、列出都由工作台服务直接走仓储层，按 `owner_type='employee'` 和 `owner_ref=<工号>` 过滤，和上游个人提醒（`ReminderService`）的写法一样，不经过管理端的 `create_schedule`。
- 管理端不显示员工的定时任务，也不把它们计入管理员配额：
  - 现状：上游 `api/http/service/schedule.py` 的 `list_schedules` 不按所有者过滤，`create_schedule` 的配额把 `owner_type` 不是 `conversation` 的行都算进去。员工的定时任务会出现在管理端列表里，还会占管理员的配额。
  - 改为：`list_schedules` 在没有指定 `owner_type` 时排除 `employee`。配额正好是用这个列表算的，一处改动两个问题都解决。
  - 管理员要停掉某位员工的定时任务，撤销这位员工的机器人分配即可，之后每次触发都以 `not_assigned` 失败，不会发起运行。管理端页面不用为新类型改动。
- 删除任务时一并删除它的定时任务；删除定时任务时保留任务。
- 员工身份：MES 令牌只能由打开着的 MES 页面签发，最长 15 分钟（见 [phase-1-mes-integration.md](phase-1-mes-integration.md) 第 1 节）。定时触发时没有 MES 页面在场，所以定时运行不带员工的 MES 身份。业务 MCP 没有调用者令牌就拒绝执行，所以定时指令只能用不需要员工身份的工具，例如只读数据库 MCP 的查询统计；查个人待办、生成草稿这类操作会显示为失败的工具步骤。新建定时任务的页面上写明这一点。要让定时任务带身份，需要 MES 提供服务端换令牌的接口，不在本计划内。

**验收**：
1. 新建“工作日 09:00”的定时任务，列表里的下次触发时间和预览一致。把时间改成两分钟后：任务里多出一轮回复，左栏状态随之更新，运行记录显示成功，并且能跳到对应的任务。
2. 暂停后，到点不会触发；恢复后，下次触发时间重新计算。
3. 撤销员工对这个机器人的分配后，下一次触发失败，原因是 `not_assigned`，并且不会发起运行。
4. 员工 A 访问员工 B 的定时任务返回 404。
5. 建第 11 个定时任务时返回 409 `schedule_limit`。
6. 重启 Core 后，定时任务仍然按时触发。
7. 员工建了 10 个定时任务后，管理员仍然能按原来的配额新建定时任务；管理端列表里看不到员工的定时任务，对话里的个人提醒照常显示。
8. 一个运行超过 300 秒的定时指令（Runner 超时调大后）不会被引擎提前取消。
9. 定时指令里用到业务 MCP 的工具时，这一步显示为失败，回复如实说明没有 MES 身份；只读数据库 MCP 的查询正常返回。

### 后端改动面

| 位置 | 归属 | 改动 |
|---|---|---|
| `api/http/service/workbench_*.py`、`controller/groups/workbench*.py` | 本仓库自有 | C1–C4 的主体 |
| `storage/artifacts.py` | 上游 | C3：保留和释放运行产物，放行 `workbench_task` 引用类型 |
| `plugin/handler.py` | 上游 | C3：`call_run_platform_api` 里工作台 `event_reply` 文件回复的分支 |
| `schedule/schemas.py` | 上游 | C4：动作联合类型加 `WorkbenchActionSpec` |
| `api/http/service/schedule.py` | 上游 | C4：`list_schedules` 默认排除 `employee` |
| `core/stages/build_app.py`、`core/app.py` | 本仓库已改过 | C2：服务挂到 `ap` 上；C4：注册执行器 |

Core 后端提示走 `pkg/i18n` 的 8 套语言目录。上述四处上游改动只对工作台的运行和员工的定时任务生效，IM 平台、管理端和插件的已有行为不变，所以不需要改 `docs/`。工作台的契约写进 workbench.md。合并上游时这四个文件要留意冲突。

## 二、前端

### 迁移来源和许可处理

| 部件 | 来源 | 许可 | 期 |
|---|---|---|---|
| 外壳、左栏任务列表 | paperclip `SidebarShell`、`Sidebar`、`SidebarRecentTasks` | MIT | 一 |
| 输入框、员工选择 | paperclip `ChatComposer`、`AgentChatPicker` | MIT | 一 |
| 首页员工问候 | StaffDeck `ChatEmptyState`（不含插画） | Apache-2.0 | 一 |
| 回合、步骤、工具卡 | paperclip `TaskChatTurn`、`TaskChatToolCard`、`tool-taxonomy` | MIT | 一 |
| 右侧执行记录 | StaffDeck `ExecutionRecord` | Apache-2.0 | 一 |
| 消息和运行时映射 | 参考 paperclip `usePaperclipIssueRuntime`，保留我们自己的 ExternalStoreRuntime | MIT | 一 |
| 员工卡片和员工页 | StaffDeck `EmployeeCard`、`EmployeeGalleryPage` | Apache-2.0 | 一 |
| 产物面板、CSV/HTML 预览、下载 | paperclip `ArtifactsPanel`、`CsvPreview`、`HtmlArtifactPreview`；StaffDeck `HarnessArtifactDownloads` | MIT / Apache-2.0 | 二 |
| 定时任务 | paperclip `ScheduleEditor`；StaffDeck `ScheduledTasksTab`、`ScheduledDraftCard` | MIT / Apache-2.0 | 二 |

许可处理：
- 每个迁移来的文件顶部注明来源仓库、路径、提交号和许可，并写明“已为 AsBot 修改”。Apache-2.0 要求修改过的文件带修改说明，这条注释就满足这一要求。
- 许可证原文放在 `web/src/app/workbench/third_party/<项目>/LICENSE`，原项目有 NOTICE 的一并放入。另建一张清单，列出所有迁移来的文件。
- 不拷 StaffDeck 的插画、SVG 和标志。
- LinkSense（CPAL）、WorkBuddy、Claude Cowork、Kimi、Manus 只参考设计，不拷代码。AGPL 项目不碰。

技术栈：
- 不升级。paperclip 和我们用的都是 React 19、Vite 8、React Router 7、Tailwind 4、Radix 版 shadcn 和 assistant-ui 0.15。
- paperclip 有两个文件用了 `@base-ui`，迁移时把 `render=` 改写成 `asChild`。
- react-query 换成我们自己的 fetch 客户端。
- lucide 1.x 的图标名映射到我们的 0.507。
- 不引入 motion、zustand、Next 或 Electron。

### 一期页面

| 编号 | 页面 | 要点 | 验收 |
|---|---|---|---|
| P1 | 外壳和左栏 | 导航放“新建任务”“数字员工”，二期加“定时任务”。任务列表按今天、昨天、近 7 天、更早分组，每行带状态徽标（运行中、失败、已停止）；行内菜单可以重命名和删除；左栏可以折叠 | 1280 和 1024 两种宽度下都不溢出；状态徽标和 C1 返回的状态一致；新建、重命名、删除后列表立即更新 |
| P2 | 首页 | 问候语带员工姓名。员工选择默认选上次用的员工。输入框发送后立即新建任务、跳到任务页 | 按下发送后 100ms 内出现用户消息和“思考中” |
| P3 | 任务页 | 每轮回复顶部一行状态：运行中显示“处理中 12s · 正在查询单据”，步骤时间线默认展开；结束后折叠成“已完成 · 3 步 · 41s ›”，点开是步骤时间线，每步一行人话标题；参数和原始返回放进“详情”；失败的步骤标红并显示错误。右侧面板第一期有“进度”页签，显示本轮步骤和用时；面板可以开关、可以拖宽，窄于 1024 时隐藏。运行中输入框照常可用，新消息排队显示，可以撤回；“停止”按钮在运行期间一直显示 | 和第 1 步的截图对比：不再出现原始 JSON 外壳；刷新、切换任务时都按 C2 接上运行 |
| P4 | 数字员工 | 卡片显示名称、简介、类型（数字员工或个人助手）和“开始任务”按钮。详情页显示简介和最近任务（这位员工的任务）；二期加定时任务 | 点“开始任务”跳到首页，并选好这位员工 |
| P5 | 修 7 个已知问题 | 原始 JSON 外壳；停止后表格乱码；运行中刷新白屏；发送后约 200ms 无反应；步骤默认折叠；失败步骤放在“结果”下；语音、附件、图片几个分支写死英文 | 每个问题对应一张修好后的截图 |
| P6 | 文案 | 新增文案写进 `web/src/i18n/locales/workbench/` 的 8 种语言 | 切到英文和日文时，页面上没有中文残留 |

数据层：
- 事件流和消息排队都放在应用层的 store 里，不挂在页面上。
- 打开一个状态是 `running` 的任务时，先读历史，再按最后一个 `sequence` 调用 `stream` 接上。
- 现有的 `tests/fixtures/workbench/*.ndjson` 只有完成、失败、停止三种。流 C 开工前先补 `idle` 帧和 `artifact` 帧的样例，前端按样例开发。
- 去掉“关页前弹提示”，因为 C2 之后关页不会停掉运行。

### 二期页面

| 编号 | 内容 | 验收 |
|---|---|---|
| Q1 | 回复里出现文件卡（名称、类型、大小、下载、预览）；右侧面板加“产物”页签，列出这个任务的全部文件；预览支持 CSV 表格、图片、PDF、文本和 HTML（沙箱），XLSX 只提供下载 | C3 的验收第 1 条和第 4 条 |
| Q2 | 定时任务页：列表显示名称、员工、频率、下次触发、状态，可以暂停、恢复、删除；新建时选员工、写指令、选频率和时间，并显示接下来 3 次触发时间；运行记录可以跳到对应任务。员工详情页加“定时任务”页签 | C4 的验收第 1–5 条 |
| Q3 | 草稿卡：工具结果里带 `form_url` 的，显示成卡片，内容是草稿单号、状态和“在 MES 中打开”按钮，`target="_blank"`，`rel="noopener"` | 用演示 MES 生成 IQC 草稿，卡片能打开对应草稿页 |

## 三、执行顺序和分工

1. **先定契约，串行。** 把“后端契约”一节和“从 MES 进入工作台”的契约一起合并进 workbench.md，只由一人改这个文件。
2. **再分三条流并行，写入范围互不重叠：**
   - **流 A：Core 工作台。** 先做“从 MES 进入工作台”，再做 C1、C2，最后做 C3。写入范围：`workbench_*.py`、`controller/groups/workbench.py`、`storage/artifacts.py`、`plugin/handler.py`、`tests/fixtures/workbench/`。
   - **流 B：定时任务。** 依赖 C2 把服务挂到 `ap` 上，所以 C2 合并后再开始。写入范围：`schedule/schemas.py`、`api/http/service/schedule.py`、新的执行器、`workbench_schedule` 服务和控制器、`build_app.py` 里的注册。
   - **流 C：前端。** 先按契约和 `tests/fixtures/workbench/*.ndjson` 做 P1–P6，后端合并后再接上真实接口；然后做 Q1–Q3。写入范围：`web/src/app/workbench/**`、`web/src/components/**`、工作台的语言文件。补 `idle` 和 `artifact` 样例归流 A，流 C 开工前先合并。
3. **开发栈只有一套，联调按合并顺序排队。** 每条流合并进容器里的 master 之后，在开发栈上逐条走完验收。截图来自真实页面，不出现真实工号和姓名。
4. 内部推送和 GitHub 同步等统一测试和隐私检查通过后再做，沿用之前的约定。

## 四、统一测试时要补的

- 单测：
  - C1 的状态映射和单条查询；
  - C2 断线不取消、回放加实时去重、多个订阅者；
  - C3 的归属校验、内联白名单和响应头、工具完成时保留、`event_reply` 分支只对工作台生效；
  - C4 只看得到自己的、额度上限、执行器的三项检查、管理端列表和配额排除员工行、超时设置。
- PostgreSQL：
  - 受限角色下 `artifact_references` 和员工定时任务行的 RLS；
  - `agent_run` 没有 RLS，C1 的查询靠显式的 `workspace_id` 条件隔离，单测覆盖这一条件。
- 跨组件：
  - 按 AGENTS.md 对文件传输的要求，走完整条链路：HTTP → 已安装的 Runner → Box → HTTP 下载；
  - 定时触发 → 运行 → 历史里出现这一轮。
- CI：把新测试接进 `tools/ci_core_tests.py` 和 `classify.py`。

## 五、风险和未确认

- **Box 在工作台运行里能不能用，没有实测过**，C3 依赖它。流 A 做 C3 之前先在开发栈上跑通一次 `export_box_files`。
- **运行解耦之后，关页不再停掉运行**，模型会继续消耗令牌直到结束。单次运行受原有截止时间约束，个人助手另有月度额度。
- 排队的消息只存在前端，关掉页面就没了。
- 产物删除依赖“删任务时释放引用”。如果中途失败，会留下引用，文件不会被回收。统一测试时补一条一致性检查。
- 写操作确认延后的前提是 MES 只提供生成草稿的写工具。接入真实 MES 的 MCP 之前，先列出它的工具清单，确认没有直接提交、审核或删除的工具；如果有，要么不授权给数字员工，要么把“运行内写操作确认”提前做。

## 六、已确认

用户 2026-12-06 确认：

1. **写操作确认用草稿卡，运行内确认延后。** 以后要做运行内确认，按下面“延后项”的路径做，代价是改动 SDK、Core 和 LocalAgent，并在部署里装改版的 LocalAgent。
2. **计划清单延后，一期的步骤时间线先当进度用。**
3. **定时任务的结果放进它自己的固定任务，每次触发追加一轮。**
4. **定时任务不带员工的 MES 身份，只能做不需要员工身份的查询统计。** 要带身份，需要 MES 团队另做服务端换令牌的接口。
5. **从 MES 进入工作台：没有工作台账号的员工自动开号。** 两个请求同时开号时，落败的一方（`account_exists` 或条件关联回滚）重新读出已关联的账号并为它签发会话，不返回错误。
6. **MES 退出登录后，工作台会话照常有效到 7 天期满**，但不再有 MES 身份，需要身份的工具调用会失败。

“从 MES 进入工作台”的实现要求（来自复查）：

- MES 只回复它打开的那个窗口（核对 `event.source`），`postMessage` 的目标来源写工作台的来源，不用 `'*'`。写进 `bizsystem.mdx`。
- 文档里的 MES 令牌有效期按一期契约写（15 分钟，必须长于 5 分钟），不按演示 MES 的 600 秒写。
- 默认 Runner 超时 300 秒等于 5 分钟的续期余量，令牌能覆盖整轮运行；调高 Runner 超时后才会出现运行中令牌过期，文档写明这一点。
- `WorkbenchCaller` 的令牌字段用 `Field(exclude=True, repr=False)`，同时改掉类和模块文档里“只标明员工、不担保身份”的说法。
- 已知风险：别的页面可以把员工的工作台会话换成另一个 MES 账号（登录 CSRF）。暂时记为风险，后续用“允许的 MES 来源”白名单解决。

## 延后项（路径已查清）

**运行内写操作确认**
1. SDK 的 `LLMTool` 和 `ToolResource` 加一个可选字段 `read_only`。Core 的 MCP 加载器把工具的 `annotations.readOnlyHint` 填进这个字段；现在加载时把注解丢掉了。
2. LocalAgent 加一个配置开关 `confirm-writes`。打开后，在 `before_tool_call` 钩子里对非只读的工具调用 `ctx.request_interaction(kind='confirmation')`。

   必须放在 Runner 这一层做：Runner 调工具的 RPC 最长只等 180 秒，而 `request_interaction` 会延长运行的截止时间，默认等待 600 秒。
3. `WorkbenchCaller` 声明支持交互能力并实现 `send_interaction`，把请求推成一帧 `{"kind": "interaction"}`。
4. 新增接口 `POST /tasks/<id>/interactions/<request_id>`，调用上游的 `consume_callback` 和 `wake_waiter` 唤醒运行。
5. 员工拒绝或超时时，工具结果写成 `{"status": "denied"}`，历史里直接显示“已拒绝”。

**计划清单**

LocalAgent 加一个内置工具 `update_plan`，参数和 Codex 的一样：`{"plan": [{"step", "status"}]}`。这个工具不需要新的事件类型，前端从 `tool.call.started` 的参数里渲染清单。上游的 `run.progress` 事件目前没有任何 Runner 发出。Core 的结果归一化会接受它并记进账本，但工作台不转发它；用它还要改转发列表和历史，所以不走它。
