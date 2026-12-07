# 员工工作台十期：管理员查看和下载员工任务的文件

读者：维护 AsBot 的开发者和代码代理。接口约定并入 [workbench.md](workbench.md) 的 S12。

## 结论

四期 P3 的只读对话抽屉不显示产物文件，三到九期都把“管理员下载员工的文件”列为不做。十期补上：管理员在 `/home/employees` 打开员工的任务对话时，每轮回复下列出这次运行保存的文件，可以预览和下载，效果与员工在工作台里看到的一样。

不加表、不改存储、不加权限：两个新操作以员工的身份调用员工侧已有的文件列表和内容读取，鉴权同 S10。

不做：管理员跨任务的“全部文件”视图（员工侧 `GET /artifacts` 的对应物）；修改或删除员工的文件；计划清单和运行中写确认（同前几期）。

## F1 接口

鉴权和模式限制同 S10（`USER_TOKEN`，权限 `MEMBER_INVITE`，云模式 400 `not_supported`）：

| 方法和路径 | 操作 | 对应的员工侧接口 |
| --- | --- | --- |
| `GET /api/v1/workbench/admin/employees/<user_id>/tasks/<task_uuid>/artifacts` | `workbench.employee_tasks.artifacts` | S8 列表 |
| `GET /api/v1/workbench/admin/employees/<user_id>/tasks/<task_uuid>/artifacts/<artifact_id>/content[?inline=1]` | `workbench.employee_tasks.artifact_content` | S8 内容 |

- 服务：`WorkbenchTaskService.employee_artifacts` / `employee_artifact_content` 先用 `_employee` 按工号查出员工（不存在为 404 `employee_not_found`，别的工作区的员工同样如此），再调员工侧的 `list_artifacts` / `artifact_content`。任务归属（404 `task_not_found`）和文件引用（404 `artifact_not_found`）的判断全部沿用员工侧，不另写查询。
- 响应：内容接口与员工侧共用 `content_response`（原 `_content_response` 改为公开函数），`inline` 类型白名单、默认 `attachment`、`filename*=UTF-8''`、`nosniff` 和 `Cache-Control: private, no-store` 都一样。HTML 从不内联返回。
- 两个操作的 `side_effect` 为 `False`，没有 OPERATION_DOCS 条目，所以 exposure 为 `none`。

各消费方：只做 HTTP 和管理端界面。MCP、工作区助手、插件和工作流都不开放（exposure `none`，同其他工作台管理操作）；`lbctl` 不涉及。

## F2 界面

`EmployeeTasksSheet.tsx` 的任务对话：

- 打开对话时同时读历史和文件列表。文件列表读取失败只提示一次（`employeesAdmin.tasks.filesLoadError`），对话照常显示，没有文件卡片。
- 每轮回复下的文件卡片按 `runArtifacts(列表, 这轮的 artifact 帧, run_id)` 取这次运行的文件，与工作台 `ReplyArtifacts` 相同；能预览的类型（`artifactKind` 不是 `other`）有预览按钮。
- 复用工作台的 `ArtifactCard`、`ArtifactViewer` 和 `useArtifactDownload`。这三处加了可选的 `fetchContent(artifactId, inline)`：不传时仍走员工侧内容接口，抽屉传入经管理端内容接口读取的函数（`BackendClient.getWorkbenchEmployeeTaskArtifactContent`，axios `responseType: 'blob'`）。
- 错误：管理端客户端对 blob 响应读不到 JSON 错误体，只剩 HTTP 状态码。抽屉把失败转成 `WorkbenchError`：服务端给了字符串错误码就沿用，404 记为 `artifact_not_found`，连接失败（`-1`）记为 `network`，其余记为 `unknown`。这样预览和下载的提示文字与工作台一致。

## 文档

- `docs/{zh,en,ja}/usage/platforms/bizsystem.mdx`：管理员查看任务一节说明可以预览和下载文件。
- `workbench.md`：S12 加两行接口，改写前端说明。

## 检查

全部在开发容器里跑：后端 ruff、模块图和存储门禁、`tests/unit_tests -k "workbench or bizsystem"`（新增两条：管理员读到的列表和字节与员工本人一致，别的员工、未知员工和别的工作区为 404；两个操作的权限为 `MEMBER_INVITE`、无副作用、exposure 为 `none`）；前端 prettier、tsc、i18n、单测、eslint 和构建；CI 跑完整的门禁、测试和端到端。浏览器只做 DOM 检查，不截图。
