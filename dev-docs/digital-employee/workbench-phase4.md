# 员工工作台四期：能力、额度和管理员查看

读者：维护 AsBot 的开发者和代码代理。状态：已完成（2026-12-07）。接口约定已并入 [workbench.md](workbench.md)：P1 在 S1 的“能力清单”，P2 在 S3 的“每月令牌上限”，P3 为 S12。本文保留为四期的范围和取舍记录，以契约为准。

## 结论

四期做三项，都复用已有的运行、计数和历史，不加表、不加迁移：

| 编号 | 内容 | 使用者 |
|---|---|---|
| P1 | 数字员工详情页列出它这次运行能用的技能、工具和知识库，以及员工本月已用的令牌 | 员工 |
| P2 | 数字员工的“每位员工每月令牌上限”，用完后工作台拒绝新消息 | 管理员配置，员工受限 |
| P3 | 管理员从“员工”页查看某位员工的任务和对话（只读） | 管理员 |

不做：部门（没有部门数据来源）、运行中写确认、计划清单、导出、管理员下载员工的文件。

## P1 能力清单

`GET /api/v1/workbench/bots/<bot_uuid>/capabilities`，鉴权 `ACCOUNT_TOKEN`。

- 只答员工能用的机器人（同发消息的 `may_use`），否则 403 `not_assigned`。路由不可用时的错误码同发消息：422 `no_route`、`processor_not_found`，Runner 不可用时为对应的 `runner_*` 码。
- 清单与真实运行一致：复用发消息的准备步骤（同一个路由、绑定、Runner 描述），再调 `resource_builder.build_resources_from_binding`。这一步不做额度检查，不启动运行，不写数据库记录（会像真实运行一样重新加载一次技能）。准备阶段 Runner 不可用或流水线没配 Runner 时，发消息和能力清单共用同一个映射，都返回 422。
- 响应：

```json
{"skills": [{"name": "...", "display_name": "...", "description": "..."}],
 "knowledge_bases": [{"name": "..."}],
 "tools": [{"name": "...", "description": "...", "source": "builtin|skill|mcp|plugin|platform", "group": "..."}],
 "month_tokens": {"used": 0, "limit": 0}}
```

- `description` 截到 300 字符；不返回参数结构、来源 id、模型。`group` 是 MCP 服务器名或插件名，内置、技能和平台工具为空串，由界面显示为“内置”等。MCP 资源的合成工具没有来源 id，不属于任何服务器，`group` 也为空串。
- `month_tokens` 见 P2，`limit` 为 0 表示不限。
- 界面：`/workbench/bots/<uuid>` 增加“能力”标签，按技能、知识库、工具分组列出，工具再按 `group` 分组；顶部显示本月用量条（有上限时）；个人助手不显示用量，它按宿主的 `assistant_monthly_tokens` 计。行样式改编自 paperclip 的 `AgentSkillRow`（只读）和 `QuotaBar`。

## P2 每月令牌上限

- 配置：bizsystem 适配器新增 `workbench_monthly_tokens`（整数，默认 0 = 不限），含义是“每位员工每月最多用这个数字员工多少令牌”。在机器人设置里填，和 `workbench_category` 等同一张表单。
- 计数：不加计数表，直接汇总 `monitoring_llm_calls.total_tokens`，条件为 `bot_id = 机器人`、`session_id` 是这位员工的工作台对话、`timestamp >= 本月开始`。
  - 员工的对话 id 为 `person_wb_<工号>_<task_uuid>`，task_uuid 恒为 36 位 uuid4。用 `startswith('person_wb_<工号>_', autoescape=True)` 加 `length(session_id) = len(前缀) + 36`，长度相同即可排除工号是它前缀的其他员工（如 `a` 与 `a_b`），不需要按任务表 join，已删除任务的用量也照算。
  - “本月”按服务器本地时间的月初，换算成 UTC 后比较（`timestamp` 存的是不带时区的 UTC），与个人助手的月份口径一致。
- 检查点：发消息准备阶段，在启动运行之前；定时任务走同一路径，所以同样受限。已用 `>= 上限` 时返回 429 `workbench_monthly_tokens_exhausted`。
- 软上限：检查在运行之前，一次运行可以越过上限，下一条消息才被拒绝。这和个人助手额度的行为相同，文档里写明。检查不加锁，同时开始的几个任务（含同时到点的定时任务）都会跑完；被拒的消息不保存。
- 个人助手仍用宿主的 `assistant_monthly_tokens`，与本项互不影响；没有填 `workbench_monthly_tokens` 的机器人（包括个人助手）不受限。
- 定时任务被拒时，执行记录的原因为 `workbench_monthly_tokens_exhausted`，按临时不可用处理（同个人助手额度用完），界面用同一条错误文案。

## P3 管理员查看员工的任务

接口前缀 `/api/v1/workbench/admin`，鉴权 `USER_TOKEN`，权限 `MEMBER_INVITE`，登记为 Workspace 操作，exposure 为 `none`，只支持本地模式：

| 方法和路径 | 请求 | 响应 | 操作 |
|---|---|---|---|
| `GET /employees/<user_id>/tasks` | — | 同员工自己的任务列表 `{"tasks": [...]}` | `workbench.employee_tasks.list` |
| `GET /employees/<user_id>/tasks/<task_uuid>/history` | `before`、`limit`，同 S4 | 同 S4 的历史页 | `workbench.employee_tasks.history` |

- 员工不存在返回 404 `employee_not_found`；任务不属于该员工或已删除返回 404 `task_not_found`。
- 实现复用员工侧的 `list_tasks` 和 `history`，以该员工的身份读取，不另写查询。只读，不改任务、评价和运行。
- 已删除的任务不在列表里（任务行已删除）；它的运行记录仍在“监控 → 执行记录”中。
- 界面：`/home/employees` 的员工表和用量表的每一行可打开右侧抽屉，先列任务（标题、数字员工、最近更新、状态），点开后只读显示对话：员工的消息和附件名、运行过程（复用工作台的 `TaskTurn`）、回复正文（Markdown）和评价。产物文件不显示：历史页不带产物，员工侧的产物接口只认员工本人，四期不为管理员另开读取路径；管理员也不能下载员工的文件。

## 文档

- `docs/{zh,en,ja}/usage/platforms/bizsystem.mdx`：配置表增加 `workbench_monthly_tokens`；员工工作台一节增加“能力”和“额度”，管理员一节增加“查看员工的任务”。
- 同时更正现有两句：工作台的对话不进入“监控”的会话和消息列表，只出现在“执行记录”（来源为 Agent）和令牌、工具调用统计里；删除任务后管理员在执行记录里仍能看到它的运行。
- 内部契约：P1 并入 workbench.md 的 S1（机器人），P2 并入 S3 的错误码，P3 新增为 S12。

## 执行顺序

三条线并行，写入范围不重叠：

1. 后端：P1、P2、P3 的服务、路由、操作登记和 manifest。
2. 员工侧前端：能力标签、用量条、新错误码的工作台语言包。
3. 管理侧前端：员工页的任务抽屉、`BackendClient`、主语言包。

文档和契约由主线程写。检查沿用三期的命令，全部在开发容器里跑；单测和端到端测试仍按“统一测试阶段”的决定补。
