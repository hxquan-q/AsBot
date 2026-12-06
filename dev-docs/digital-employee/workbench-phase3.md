# 员工工作台三期：企业使用全流程

读者：维护 AsBot 的开发者和代码代理。状态：W1–W5、M1、M2、D1 已完成（2026-12-07），接口约定已并入 [workbench.md](workbench.md)：W1、W2 在 S3、S4，W3 在 S8，W4 在 A8，W5 在 S1，M1、M2 是 S10、S11。本文保留为三期的范围和取舍记录；第五节是四期候选。

## 结论

- 一、二期做完了员工侧的主干：任务、对话、接上运行、文件、定时任务和草稿卡。企业使用还缺两段：
  - **员工侧**：不能带文件提问；回复不能复制、评价或重试；没有跨任务的文件入口；不能改密码和语言；数字员工没有开场建议。
  - **管理侧**：管理员只能在单个机器人的“员工”标签里分配，没有界面开账号、重置密码、停用账号，也看不到工作台的用量和评价。
- 三期补齐这条链路：管理员开号、分配 → 员工登录、带文件提问、评价 → 员工在资源库找回文件 → 管理员看用量和评价。
- **技术栈不换。** 前端与主要迁移源 paperclip 同栈（React 19、React Router 7、Tailwind 4、Radix 版 shadcn、assistant-ui），后端是上游的 Quart + SQLAlchemy + Alembic。换栈不解决上面任何一个缺口，还会让上游合并失效。“和底层打通”落在复用上游机制上：
  - 附件走上游平台消息的媒体链路（`input_media` → `prepare_input_files` → 读取或导入 Box）；
  - 评价写上游 `monitoring_feedback`，管理员在现有监控页也能看到；
  - 用量取上游 `agent_run` 和 `monitoring_llm_calls`；
  - 账号状态用上游 `users.status`，停用后上游鉴权直接拒绝。
- **不加新表，不加迁移。** 开场建议放在 `业务系统内嵌` 机器人的适配器配置里，管理员在现有机器人表单里填写。

## 范围

| 编号 | 内容 | 端 |
|---|---|---|
| W1 | 附件：输入框可附文件，随消息交给数字员工 | 员工 |
| W2 | 回复操作：复制、点赞/点踩、失败或停止后重试 | 员工 |
| W3 | 资源库“全部文件”和左栏任务搜索 | 员工 |
| W4 | 个人设置：界面语言、修改密码 | 员工 |
| W5 | 数字员工的分类和开场建议，首页显示建议卡 | 员工 + 机器人配置 |
| M1 | 管理端“员工”页：全工作区员工、账号状态、开号、重置密码、停用和启用 | 管理 |
| M2 | 管理端“工作台用量”：按员工、按数字员工统计，含评价 | 管理 |
| D1 | 公开文档：员工工作台的使用和管理员开通 | 文档 |

不在三期：部门和用户组、额度与预算、员工自装插件或 MCP、员工自建知识库、IM 推送、多 Agent 视图、实时接管、分享协作、审计日志页、SSO。这些是四期候选，见文末。

## 一、员工侧

### W1 附件

**接口**：`POST /tasks/<task_uuid>/messages` 在 JSON 之外接受 `multipart/form-data`：

- 字段 `text`（可以为空，但 `text` 和文件至少有一个）和 `files`（可重复）。
- 最多 5 个文件，合计不超过 10 MiB 减 64 KiB。上游 HTTP 请求体的全局上限是 10 MiB（`MAX_FILE_SIZE`，只有 `POST /api/v1/artifacts` 另加 64 KiB 表单余量），不为工作台单独放宽；差出的部分留给文字和表单本身。文件名按上游产物文件名规则校验。
- 类型不设白名单，`Content-Type` 取上传时浏览器给的值，缺失时按扩展名猜，猜不到用 `application/octet-stream`。
- 新增错误码：413 `file_too_large`（合计超限；超过请求体上限时由上游直接返回 413）、400 `too_many_files`。其余同 S3。

**运行**：

- 文件按上游平台消息的做法进入运行：图片变成 `platform_message.Image`，其余变成 `platform_message.File`，与文字一起组成消息链，经 `input_media.render_input` 得到 `contents`（每个文件前有 `[attachment att-n: ...]` 标记）和 `attachments`。`AgentInput` 的组装照 `RuntimeBot._build_agent_input`，之后由上游 `prepare_input_files` 登记，Runner 用 `read_input_attachment` 读取或用 `import_box_attachments` 导入任务的 Box 会话。
- 不改上游文件，不新建产物：文件只随这次运行存在，上游在模型首次读取时按 `run_input` 建临时产物。

**历史**：S4 每轮增加 `attachments: [{"name", "mime_type", "size"}]`，取自对话记录里员工那条的 `attachment_refs`，没有时为空数组。历史里的附件只显示名称，不能下载。

**前端**：

- 输入框左下角加“添加文件”按钮，也支持拖放和粘贴；已选文件显示为可移除的小卡片。
- 发出的消息在气泡下显示文件卡片（名称、类型图标、大小）。
- 排队中的消息可以带附件；刷新后排队消息本就会丢失，附件同样。

**验收**：

1. 带一个 CSV 提问，Agent 能读到内容并据此回答；带一张图片，多模态模型能看到。
2. 超过 5 个或合计超过上限，发送前在前端拦下；绕过前端时后端返回对应错误码。
3. 刷新后，这一轮在历史里仍显示附件名称。

### W2 回复操作

每轮回复结束后，在回复下方显示一行操作：

- **复制**：复制这一轮回复的正文（Markdown 原文）。
- **点赞 / 点踩**：`POST /tasks/<task_uuid>/feedback`，请求 `{"run_id": "...", "value": "like" | "dislike" | "none"}`，返回 `{"value": ...}`。
  - 写上游 `monitoring_service.record_feedback`：`feedback_id = wb_<run_id>`，`message_id = run_id`，`session_id` 是任务的对话 id，`bot_id` 是任务的机器人，`user_id` 是工号，`platform = workbench`。`none` 记为取消（上游的 `3`）。
  - `run_id` 必须是这个任务的运行，否则 404 `run_not_found`。
  - S4 每轮增加 `feedback: "like" | "dislike" | null`，一页的评价用一条查询取出。
- **重试**：只在最后一轮失败或被停止、且没有附件时显示，把这一轮的文字原样再发一次。

**验收**：点赞后刷新仍显示已赞；管理员在监控页的反馈列表能看到这条评价；重试产生新的一轮。

### W3 资源库和任务搜索

- 新接口 `GET /artifacts`：本人所有任务保留的文件，每项在 S8 的字段上加 `task_uuid` 和 `task_title`，最新的在前，最多 200 个。查询一条 SQL，不随任务数增加。
- 新页面 `/workbench/files`，左栏导航加“文件”。列表显示名称、所属任务、时间、大小；点击用任务页同一个预览器打开，下载走 S8 的内容接口；点任务名跳到任务。
- 左栏任务列表顶部加搜索框，按标题在前端过滤。

### W4 个人设置

账号菜单加“设置”，弹窗两项：

- **界面语言**：八种语言，切换后立即生效并记在本机。
- **修改密码**：调上游 `POST /api/v1/user/change-password`（`current_password`、`new_password`，员工令牌即可，见 A8）。实例关闭 `allow_modify_login_info` 时上游返回 403，界面提示“管理员已关闭修改密码”。新密码至少 8 位，前端先校验。

### W5 数字员工的分类和开场建议

- `业务系统内嵌` 适配器配置新增两项（manifest 增字段，标签写 en_US、zh_Hans、zh_Hant，同已有字段）：
  - `workbench_category`：字符串，选填，例如“质量”“采购”。
  - `starter_prompts`：字符串数组，选填，最多 4 条，每条不超过 200 字。
- `GET /bots` 的数字员工增加 `category`（没有时 `null`）和 `starter_prompts`（没有时空数组）；个人助手两项都为空。
- 首页：输入框下方显示当前所选数字员工的开场建议卡，点击把文字填进输入框（不直接发送）。
- 数字员工页：按分类分组；详情页列出开场建议，点击带着建议文字回到首页。

## 二、管理侧

接口前缀 `/api/v1/workbench/admin`，鉴权 `USER_TOKEN`，权限 `MEMBER_INVITE`（同已有的开号接口），都登记为 Workspace 操作，exposure 为 `none`。只支持本地模式，云模式返回 400 `not_supported`。

### M1 员工页

| 方法和路径 | 请求 | 响应 | 操作 |
|---|---|---|---|
| `GET /employees` | — | `{"employees": [员工]}`，按最近活跃倒序 | `workbench.employees.list` |
| `POST /employees/<user_id>/account` | 已有 | 已有 | `workbench.accounts.create` |
| `POST /employees/<user_id>/account/password` | `{"password": "<可选>"}` | `{"password": "<只有自动生成时出现>"}`，`Cache-Control: no-store` | `workbench.accounts.reset_password` |
| `PUT /employees/<user_id>/account/status` | `{"status": "active" \| "disabled"}` | `{"status": ...}` | `workbench.accounts.set_status` |

- 员工对象：`{"user_id", "user_name", "last_seen_at", "account": null | {"status": "active" | "disabled"}, "bots": [{"uuid", "name"}]}`。`bots` 是分配给他的数字员工；机器人设为“所有登录用户”时不列出，界面另行说明。
- 重置密码：给了 `password` 就用它（至少 8 位），没给就随机生成；用上游 argon2 哈希写回。明文不进日志和操作日志。
- 停用：写 `users.status = disabled`，上游鉴权从下一次请求起返回 401，已经打开的流不中断（同 S1 的停用说明）。启用写回 `active`。
- 没有账号时重置和改状态返回 404 `account_not_found`；员工不存在返回 404 `employee_not_found`。
- 页面 `/home/employees`，放在管理端左栏，列：姓名、工号、账号状态、分配的数字员工、最近活跃、操作（开号、重置密码、停用/启用）。生成的密码只在弹窗里显示一次，带复制按钮。页头有“打开员工工作台”链接。分配仍在机器人的“员工”标签里做，本页的数字员工名链接过去。

### M2 工作台用量

`GET /usage?days=7|30`，操作 `workbench.usage.read`：

```json
{"since": "...",
 "totals": {"employees": 0, "tasks": 0, "runs": 0, "failed_runs": 0, "tokens": 0, "likes": 0, "dislikes": 0},
 "employees": [{"user_id", "user_name", "tasks", "runs", "failed_runs", "tokens", "last_active_at"}],
 "bots": [{"bot_uuid", "name", "employees", "runs", "failed_runs", "tokens", "likes", "dislikes"}]}
```

- 只统计工作台：对话 id 形如 `person_wb_<工号>_<task_uuid>`。用工作区的任务表把对话 id 对回员工和机器人，不靠前缀拆工号（工号可能含下划线）。
- `runs`、`failed_runs` 取 `agent_run`（`timeout` 和中断的非终态算失败，同 S2）；`tokens` 取 `monitoring_llm_calls.total_tokens` 按 `session_id` 汇总；评价取 `monitoring_feedback` 中 `platform = workbench` 的记录。`tasks` 是窗口内有运行的任务数。
- SQL 条数固定，不随员工数和任务数增加。已删除任务的运行查不回员工，不计入。
- 页面是 `/home/employees` 的第二个标签“用量”：顶部一行汇总数字，下面两张表（按员工、按数字员工），时间窗可选 7 天或 30 天。

## 三、文档

- D1：`docs/{zh,en,ja}/usage/platforms/bizsystem.mdx` 增加“员工工作台”一节：员工登录、任务、附件、文件、定时任务；管理员开号、重置密码、停用、看用量；W5 两个配置项写进配置表。
- 内部契约：W1、W2、W3 的接口并入 workbench.md 的 S3、S4、S8；M1、M2 新增为 S10、S11。

## 四、执行顺序

1. 第一批并行，写入范围不重叠：
   - 管理侧 M1、M2：后端管理接口和服务、操作登记、`web/src/app/home/employees/`、管理端路由和左栏、主语言包。
   - 对话 W1、W2：发消息和历史的后端、任务页、输入框、数据层、工作台语言包。
2. 第二批：W3、W4、W5。
3. 最后：D1 和 workbench.md 合并，整体复查后提交、跑 CI、同步 GitHub，交旁聊复核。

检查沿用一、二期的命令，全部在开发容器里跑。单测和端到端测试仍按“统一测试阶段”的决定补，三期只要求已有检查全部通过，并在开发栈上手工跑通每项验收。

## 五、四期候选

- 部门与上级、按部门分配数字员工。
- 额度：按员工或部门的每月令牌上限（个人助手已有每月额度，可复用其计数）。
- 能力展示：从 Agent 配置列出数字员工可用的技能、MCP 和知识库。
- 计划清单和运行中写确认（见 workbench-redesign.md 的延后项）。
- 审计页：谁在什么时候用哪个数字员工做了什么，导出。
