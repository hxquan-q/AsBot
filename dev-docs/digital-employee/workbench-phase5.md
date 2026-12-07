# 员工工作台五期：合并上游、置顶和未读、导出

读者：维护 AsBot 的开发者和代码代理。状态：已完成（2026-12-07）。接口约定已并入 [workbench.md](workbench.md) 的 S2（任务）。本文保留为五期的范围和取舍记录，以契约为准。

## 结论

五期做三项：

| 编号 | 内容 | 使用者 |
|---|---|---|
| U1 | 合并上游 LangBot master（79 个提交），工作台迁移与上游迁移汇合 | 维护者 |
| W6 | 任务置顶；有新回复而员工还没打开的任务标为未读 | 员工 |
| W7 | 把一个任务导出为 Markdown 文件 | 员工 |

不做：部门（没有部门数据来源）、运行中写确认、计划清单、管理员下载员工的文件、Markdown 分块缓存。

## U1 合并上游

- 合并提交 `be8e3933c`。冲突处理：
  - `pkg/api/mcp`：调用方元数据按上游改为经 `_call_tool_on_current_connection` 传递，保留本仓库对个人服务器 URL 的检查。
  - 冲突的测试文件取上游版本。
  - `sdk/src/langbot_plugin/api/proxies/workspace_domains.py` 用 `scripts/build/generate_plugin_workspace_api.py` 重新生成。
- 迁移：上游新增 `0067_remove_think_runner_only`，与本仓库的 `0070_workbench_tasks` 形成两个头，新增空迁移 `0071_merge_workbench_heads` 合并，单头检查（`test_migrations.py -k one_head`）通过。

## W6 置顶和未读

- 存储：迁移 `0072_workbench_task_marks` 给 `workbench_tasks` 加两列可空的 `pinned_at`、`read_at`。只加列，不回填数据：租户表开了强制 RLS，迁移里的 UPDATE 在 PostgreSQL 上改不到行。
- 接口：`PUT`/`DELETE /tasks/<task_uuid>/pin`，`POST /tasks/<task_uuid>/read`。没有放进 `PATCH /tasks/<task_uuid>`，这样改名的请求和任务对象都不变，已有的测试和调用方不受影响。
- 列表：
  - 置顶的排序在 SQL 里做（`ORDER BY pinned_at IS NULL, updated_at DESC`），200 个的上限不会截掉置顶的任务。
  - `unread` = 最近一次运行已结束、不在跑，且它的 `finished_at` 晚于 `read_at`。`finished_at` 与 `read_at` 都是不带时区的 UTC。
  - 新建任务时 `read_at` 设为创建时间；0072 之前的任务 `read_at` 为空，算已读，打开一次后开始判断。这样升级后老任务不会一起冒出未读标记。
  - 置顶、取消置顶、标记已读都不改 `updated_at`，任务在时间分组里的位置不变。
- 界面：
  - 左栏增加“已置顶”分组，排在“今天”之前；任务的更多操作增加“置顶 / 取消置顶”，先改本地列表，失败时提示并重新加载。
  - 未读行的标题加粗，右侧一个主色圆点，带屏幕阅读器文字。样式改编自 paperclip 的 `RecentTaskNavItem`。当前打开的任务不显示未读。
  - 任务页在列表说它未读时调 `/read` 并先改本地列表；任务开着时跑完的回复，下一次列表刷新后同样立即标记。
- 管理员的员工任务列表复用 `list_tasks`，同样置顶在前、带这两个字段；管理员查看不会标记已读。

## W7 导出为 Markdown

- 纯前端，不加接口：按 S4 的历史接口逐页取完（每页 50 轮），再取一次任务文件清单，在浏览器里拼成 Markdown 后下载。
- 内容：任务标题；每轮的时间、员工的消息、所附文件名、回复正文、这次运行生成的文件名；停止或失败的运行注明“已停止”或“失败”。工具步骤和文件本体不导出。
- 回复正文和每轮的文件沿用对话页的 `mergeTurn` 与 `runArtifacts`，与页面显示一致。助手一栏用数字员工的名称。
- 文件名取任务标题（换行等空白并成一个空格），替换掉 `\ / : * ? " < > |` 和控制字符，去掉末尾的点和空格，去完为空时用 `task`。消息或回复里没闭合的代码块在导出时补上同样的围栏，不吞掉后面的轮次。下载逻辑从 `downloadArtifact` 提出为 `saveBlob`，两处共用。

## 文档

- `docs/{zh,en,ja}/usage/platforms/bizsystem.mdx` 的“任务”一节增加置顶、未读和导出三条。
- 内部契约并入 workbench.md 的 S2：新列、列表顺序、`pinned` 与 `unread` 的规则、三个新接口。

## 检查

沿用前几期的命令，全部在开发容器里跑：后端 ruff、格式、模块与存储边界门禁、`tests/unit_tests -k workbench`、持久化与迁移测试；前端 tsc、i18n、eslint、prettier、单测和构建。单测和端到端测试仍按“统一测试阶段”的决定补。
