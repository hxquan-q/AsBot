# 统一外壳：一个登录、一套导航、规范化的页面

2026-12-07 起，AsBot 不再是“员工工作台 + 原样保留的上游管理后台”两个入口，而是在上游前端上改成一个产品：员工用对标 WorkBuddy 的工作台，管理员用按设置式分组重排的管理页，两者共用一个登录页和一个会话。本文记录约定和代码位置；用户可见的说明在 `docs/*/usage/platforms/bizsystem.mdx`。

## 摘要

| 部分 | 约定 | 代码 |
| --- | --- | --- |
| 登录 | 只有 `/login`。账号栏含 `@` 按邮箱登录，否则按工号调工作台登录；旧地址 `/workbench/login` 跳到 `/login` | `web/src/app/login/page.tsx`，`web/src/app/workbench/api.ts` 的 `login` |
| 会话 | 只有 localStorage 键 `token`，一个浏览器同一时间一个身份 | `workbench/api.ts` 的 `TOKEN_KEY`，`infra/http` 的 `beginAuthenticatedSession` |
| 落地页 | 有工作区的账号进 `/home`，没有的进 `/workbench`；身份不对时转到对方入口，两边都不是的账号显示无权限提示 | `home/layout.tsx`（`unavailable` 转 `/workbench`），`workbench/context.tsx`（`not_employee` 时查 `GET /api/v1/workspaces/bootstrap`） |
| 管理导航 | 分组：运营（含数字员工）、人员、能力、高级配置、系统，外加按插件分组的插件页面。侧栏不再列出机器人、处理器、知识库、插件等实体 | `home-sidebar/useAdminNav.tsx`，`components/layout/nav-group.tsx` |
| 列表页 | 机器人、处理器、知识库、插件页面不带 `?id` 时显示列表页：页头、新建、搜索、筛选、卡片；只有占位的 `/home/workflows`、`/home/pipelines` 转到处理器列表，`/home/mcp` 转到已安装扩展 | `home/components/entity-list/EntityListPage.tsx`，`home/agents/AgentList.tsx` |
| 设置 | 导航里的设置项是整页 `/home/settings/:section`；`?action=show…` 深链、账号菜单和工作区助手仍打开设置弹窗，盖在当前页上，不丢正在编辑的内容 | `home/settings/page.tsx`，`SettingsDialog.tsx` 的 `SettingsSectionPanel` 和 `settingsSectionRoute` |
| 成员 | 单管理员模式（`workspace.single_admin`，默认开）隐藏 members 节，`/home/settings/members` 落到首项；见 [single-admin.md](single-admin.md) | `SettingsDialog.tsx` 的 `useSettingsNavItems` 和 `SettingsSectionPanel` |
| 页头 | 管理页统一以 `PageHeader` 开头：标题、说明、整页操作 | `components/page/page-header.tsx` |

## 规范化的组件

管理页只用下面几种页面零件，新页面照此拼装，不再各写一套：

- `PageHeader`：页面标题、说明和整页操作（如新建）。
- `PageSearch` + `PageFilters`（`components/page/page-controls.tsx`）：列表上方的搜索和筛选。
- `EntityGrid` + `EntityCard`：实体卡片网格，整张卡片是一个链接。
- `EmptyState`（`components/page/empty-state.tsx`，基于 shadcn `empty`）：没有数据、搜索无结果和读取失败，管理端和工作台共用这一个；`compact` 用在标签页和对话框里。
- `EntityLoadState`：列表和标签页的加载中状态。
- `ListDetail`（`components/page/list-detail.tsx`）：左侧记录列表、右侧所选记录详情的版式，由 `ListDetail`、`ListDetailList`、`ListDetailItem`、`ListDetailPane` 组成。宽屏上两栏占满所给高度并各自滚动，宿主是 flex 列或定高容器都可以；窄于 1024px 时列表是限高的滚动框，整页滚动。Agent 运行日志和对话轮次列表用它。插件和命令处理器的运行日志共用顶部刷新工具栏，因此直接使用其中的滚动列表容器 `ListDetailRows`，保留记录分页和各自的详情内容。
- `NavGroup`：侧栏分组，条目都是链接，可折叠的条目收起侧栏时变成图标和下拉。

这些零件改编自成熟开源项目，来源、提交和许可证记在 `web/src/components/third_party/README.md`：shadcn-admin（MIT）的导航分组、页头和卡片网格；搜索、筛选、空状态和列表-详情版式是 AsBot 在 shadcn/ui 原件上自写的。LinkSense（CPAL）和 Dify（附加 logo 条款）只作设计参照，不复制代码、文案或图标。

## 取舍

- 设置同时有整页和弹窗：整页让导航和页面布局统一；弹窗保留给“就地打开”的场景（表单里去配置模型、助手打开设置、旧链接），这样上游的这部分行为和测试不变，合并上游时冲突也少。
- 一个浏览器只保留一个会话：管理员要以员工身份试用工作台，用另一个浏览器或无痕窗口。员工页原来的“打开员工工作台”按钮因此去掉。
- 管理员不能直接在工作台发起任务：任务属于员工记录。需要时给管理员单独开一个员工账号。
- 新建按钮在配额数据加载完之前是禁用的（上游行为）；配额要等插件市场的请求返回，网络慢时会多等几秒。

## 验收

- 单元测试：`web/tests/unit/admin-nav-locales.test.mjs`（导航分组文案 8 种语言齐全）、`workbench-api.test.mjs`（共用令牌、工作区成员身份和本地资源管理权限）。
- e2e：`web/tests/e2e/unified-entry.spec.ts`（工号登录、身份分流、设置整页、列表页），以及迁移到新导航的原有用例。
