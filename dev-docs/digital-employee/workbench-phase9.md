# 员工工作台九期：使用记录

读者：维护 AsBot 的开发者和代码代理。接口约定并入 [workbench.md](workbench.md) 的 S13。

## 结论

管理端 `/home/employees` 加“使用记录”标签，回答“谁在什么时候用哪个数字员工做了什么”：工作台的每一次运行一行，按时间倒序，可以按时间窗、员工、部门、数字员工和状态筛选，翻页查看，导出 CSV。点任务名打开四期 P3 的只读对话。

不加表、不改存储：数据全部来自已有的运行账本 `agent_run`、对话记录 `transcripts`、评价 `monitoring_feedback` 和员工、部门、机器人、任务表。

不做：每次运行的令牌数（`monitoring_llm_calls` 没有运行 id，令牌看“用量”标签）；标出由定时任务发起的运行（上游调度引擎不保存执行器返回的 `agent_run_id`，见 S9）；服务端生成的导出文件；计划清单和运行中写确认、管理员下载员工的文件（同前几期）。

## R1 数据

- 一行就是 `agent_run` 里的一次工作台运行：`workspace_id` 是当前工作区、`conversation_id` 以 `person_wb_` 开头、`created_at` 在时间窗内。`agent_run` 没有行级安全，靠工作区条件隔离，同用量。
- 员工工号从对话 id 截取：`person_wb_{工号}_{任务 uuid}`，任务 uuid 固定 36 位，工号可能含下划线，所以按长度截（`substr` 和 `length`，SQLite 和 PostgreSQL 都有）。员工和部门筛选在 SQL 里用这个表达式；部门筛选是“现在属于这个部门的员工”，不是运行当时的部门。
- 数字员工就是 `agent_run.bot_id`（工作台发起运行时写入的机器人 uuid）。
- 员工发的内容取对话记录里这次运行的用户消息（`role = 'user'`，按 `event_id` 对应），解析方式同 S4 的历史；附件只列文件名。文字最多 300 字，超出部分截断并加省略号，完整内容在任务对话里看。
- 状态同任务列表的口径（`run_status`）：本进程里正在跑的为 `running`；`completed`、`cancelled` 照原样；失败、超时，以及账本里没结束、也不在跑的，都是 `failed`。
- 已删除的任务：删任务只删任务行，运行和对话记录保留，所以这些运行仍然列出，`task` 为 `null`。员工不能靠删任务抹掉使用记录；这些运行本来也在监控的“执行记录”里。
- 每页固定六条查询：运行一页（多取一行判断有没有下一页），再按这一页的工号、任务、机器人、事件 id 和运行 id 各查一次员工和部门、任务、机器人、对话记录、评价。查询数不随员工或任务的数量增长。

## R2 接口

`GET /api/v1/workbench/admin/activity`，鉴权和模式限制同 S10（`USER_TOKEN`，权限 `MEMBER_INVITE`，云模式 400 `not_supported`），操作 `workbench.activity.list`，exposure `none`。

| 参数 | 含义 | 缺省 |
| --- | --- | --- |
| `days` | 1、7、30 或 90 | 7 |
| `user_id` | 只看这位员工 | — |
| `department_id` | 只看现在属于这个部门的员工 | — |
| `bot_uuid` | 只看这个数字员工 | — |
| `status` | `running`、`completed`、`failed` 或 `cancelled` | — |
| `before` | 上一页的 `next_before` | — |
| `limit` | 1 到 100 | 50 |

```json
{"items": [{"run_id": "...", "created_at": "...", "finished_at": "..." ,
            "status": "completed",
            "user_id": "demo-0001", "user_name": "演示员工甲", "department": "演示部门",
            "bot_uuid": "...", "bot_name": "演示数字员工",
            "task": {"uuid": "...", "title": "..."},
            "text": "...", "attachments": ["demo.xlsx"], "feedback": "like"}],
 "next_before": 1234}
```

- `next_before` 为 `null` 表示没有更早的了。
- `user_name`、`department`、`bot_name` 查不到时为 `null`（机器人已删除等）；`finished_at`、`feedback` 没有时为 `null`；任务已删除时 `task` 为 `null`。
- `days`、`status`、`limit` 不在取值范围，或 `days`、`limit`、`before`、`department_id` 不是整数，返回 400 `bad_request`。部门不存在时结果为空，不报错。

各消费方：只做 HTTP 和管理端界面。MCP、工作区助手、插件和工作流都不开放（exposure `none`，同其他工作台管理操作）；`lbctl` 不涉及。

## R3 界面

“使用记录”标签（`ActivityTab.tsx`），布局改编自 StaffDeck 的 `ConversationLogsTab.tsx`（Apache-2.0，文件头注明来源和改动）：

- 工具栏：时间窗（24 小时、7 天、30 天、90 天）、员工、部门、机器人、状态五个筛选，以及刷新和导出。员工和部门的选项来自 S10 的员工和部门接口，机器人的选项来自左栏已有的机器人列表。工作台的机器人既有数字员工也有个人助手，所以这一列和用量标签一样叫“机器人”。
- 表格：时间、员工（姓名和工号）、部门、机器人、任务、发送内容（附件名跟在后面）、状态、评价。任务名点开右侧抽屉，直接显示这个任务的只读对话（四期 P3 的 `EmployeeTasksSheet`，返回后是这位员工的任务列表）；已删除的任务显示“已删除的任务”，不能点。
- 底部“加载更多”按 `next_before` 翻页。改任何筛选都从第一页重新读，较慢的旧请求结果丢弃。
- 导出：按当前筛选逐页读取（每页 100 条），最多 5000 条，生成 UTF-8（带 BOM，方便 Excel 打开）的 CSV 并下载。超过上限时只导出最新的 5000 条并提示缩小范围。单元格以 `=`、`+`、`-`、`@`、制表符或回车开头时前面加 `'`，防止表格软件把员工输入的内容当公式执行。

## 文档

- `docs/{zh,en,ja}/usage/platforms/bizsystem.mdx`：管理员一节加“使用记录”。
- `workbench.md`：加 S13，“不在第 1 步”的后续顺序里补上九期。

## 检查

全部在开发容器里跑：后端 ruff、模块图和存储门禁、`tests/unit_tests -k "workbench or bizsystem"`；前端 prettier、tsc、i18n、单测、eslint 和构建；CI 跑完整的门禁、测试和端到端。浏览器只做 DOM 检查，不截图。
