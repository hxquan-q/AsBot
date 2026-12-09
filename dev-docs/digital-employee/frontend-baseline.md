# 前端体验基线对齐：计划与验收记录

读者：维护 AsBot 前端的开发者和代码代理。状态：第 1–6 批完成（2026-12-07 起，2026-12-09 第 5、6 批）。本文是任务单《AsBot 前端体验基线对齐》的交付物 A（页面计划表），并按批次追加验收记录。`unified-shell.md` 记录已完成的统一登录和设置整页；本文接着把整套界面对齐到参照产品。

## 摘要

- 员工端按 LinkSense 首页和 WorkBuddy 任务页的布局、间距和信息层级复现；管理端沿用现有功能，用同一套外壳和 LinkSense 管理区的版式重新组织。
- 一套外壳：shadcn `Sidebar`（MIT，sidebar-07 结构，仓库已有）承载员工端和管理端；工作台原来的 paperclip 侧栏和管理端的外层"浮起表面 + 底栏"都并入它。
- 一套导航：同一个导航配置按身份给出条目。员工看到"新建任务 / 数字员工 / 定时任务 / 文件 + 最近任务"，管理员看到管理分组；两者的品牌行、条目样式、账号区是同一组组件。
- 源码只从 assistant-ui（MIT）、paperclip（MIT）、StaffDeck（Apache-2.0）、shadcn（MIT）、shadcn-admin（MIT）迁移，文件头写来源仓库、路径、commit、许可证和修改说明。LinkSense、WorkBuddy 只作截图参照，不进源码、插画、logo、图标和成段文案。
- 成熟项目已有的界面元素直接复制其实现（标记、类名、过渡、交互），不另写近似版本：任务页对话区、输入卡、操作栏、步骤折叠取 assistant-ui registry 的线程组件原样；参照截图只决定主题变量（底色、边框、阴影、圆角、间距）。

## 参照与来源

| 编号 | 参照 | 位置 | 用途 |
| --- | --- | --- | --- |
| R1 | LinkSense 首页 | `AsBot-handoff/design/refs2/commercial/linksense-home-1.png`（1920×912，README Hero.gif 帧） | 外壳、员工首页 |
| R2 | LinkSense 能力中心 | `linksense-skills-1.png` | 管理端列表页（技能、工具/MCP、插件、知识库、机器人、处理器） |
| R3 | LinkSense 设置 | `linksense-settings-1.png`、`linksense-admin-usage-1.png` | 设置整页、管理端首页和用量 |
| R4 | WorkBuddy 任务页 | `workbuddy-task-1.png`（已完成）、`-2.png`（运行中）、`-3.png`（产物卡、面板开关） | 任务对话页 |
| R5 | WorkBuddy 其他页 | `workbuddy-experts-1.png`、`workbuddy-automation-1.png`、`workbuddy-artifact-*.png` | 数字员工、定时任务、文件 |
| S1 | StaffDeck | https://github.com/OpenBMB/StaffDeck @ `8d8293284082dba7eb76181391dc2f9ee6de55f6`，Apache-2.0 | 登录页源码；员工广场、账号、定时任务的参照和零件 |
| S2 | paperclip | https://github.com/paperclipai/paperclip @ `8275923605ff9d9d33930a08eb1f2b96dde46027`，MIT | 现有任务列表、命令面板等零件（已在仓库） |
| S3 | assistant-ui | npm `@assistant-ui/react` 0.15.38 的 shadcn registry 组件，MIT；registry 文件在 `b2f0fafd6^` 的 `web/src/components/assistant-ui/elements/` 可取回 | 任务页线程、输入卡、操作栏、步骤折叠的标记和类名 |
| S4 | shadcn/ui | `web/src/components/ui/*`，MIT | Sidebar、Card、Form 等原件 |
| S5 | shadcn-admin（satnaing） | MIT，提交和路径见 `web/src/components/third_party/README.md` | 导航分组、页头、卡片网格（nav-group、page-header、entity-card） |

参照截图里的对方品牌、插画、图标和文案只用于测量位置和尺寸。截图本身不进仓库。

## 实测规格（R1，1920×912，按 1 倍像素）

| 项 | 实测 | 实现 |
| --- | --- | --- |
| 侧栏宽 | 254px + 1px 右边框 `#eaeaec` | `--sidebar-width: 16rem`（256px，含边框） |
| 侧栏底色 | `#f6f6f4` | 浅色主题 `--sidebar` |
| 主区底色 | `#fefefc` | 浅色主题 `--background` |
| 顶栏 | 高 53px，含 1px 下边框 `#f2f2f4`；标题 15px | `ShellHeader`：`h-[53px] border-b`，标题 `text-[15px]` |
| 侧栏导航行 | 行距 35px，图标 16px，文字 15px（大写高 11px） | 行高 32px + 3px 间距，`text-[15px]` |
| 分组标题 | 14px，灰 | `text-sm text-muted-foreground` |
| 首页图标与标题 | 图标约 40px；标题 26px | 图标 40px；`text-[26px]` |
| 场景卡 | 382×107，左右间距 16px，上下间距约 21px，1px 边框 `#eaeaec`，圆角约 14px | 网格 `max-w-[780px] grid-cols-2 gap-x-4 gap-y-5`；卡 `rounded-[14px] min-h-[107px]` |
| 卡内文字 | 标题 15px 半粗，描述 14px 灰 | 同 |
| 输入区 | 宽约 820px，贴底（距底约 18px）；上方一条 `#f6f6f4` 上下文条；输入卡高约 117px | `max-w-[820px]`，上下文条放"选择数字员工" |
| 输入卡表面 | 卡内底色与主区相同（`#fefefc`）；边框约 `#e2e2e4`；下方阴影约 6% 黑、延伸约 18px，两侧约 3.5%、约 10px | registry 输入卡，主题变量 `--composer-bg: var(--color-card)`、`--composer-padding: 10px`，阴影 `0 4px 20px rgba(0,0,0,.06)`；输入区最小高 56px |

WorkBuddy 截图带系统缩放，只取比例和顺序：任务页消息列约占主区 65%，输入卡比消息列左右各宽约 16px；助手回复依次为"名称行 → 状态行（已完成 25s ›，可展开）→ 正文 → 产物卡 → 操作行（复制、反馈、时间）"；输入卡圆角约 24px，底部一行工具，下方一行免责声明。

## 页面计划表

| 页面 | 参照源 | 现状差距 | 改动文件 | 验收方式 |
| --- | --- | --- | --- | --- |
| 登录 `/login` | S1 `frontend-enterprise/src/pages/LoginPage.tsx` | 现为通用卡片；无产品首屏 | `web/src/app/login/page.tsx`，`web/src/app/login/third_party/staffdeck/*`，`locales/*` | 1440/1024/390 截图与 S1 渲染并排；`login.spec`、`invitations.spec`、`unified-entry.spec` |
| 外壳（侧栏、顶栏） | R1 侧栏和顶栏；S4 `sidebar.tsx` | 两套外壳：工作台 paperclip 侧栏、管理端浮起表面 + 底栏；行高、字号、底色不同 | `web/src/components/shell/*`（新），`app/workbench/layout.tsx`，`app/home/layout.tsx`，`app/home/components/app-shell/*`，`app/home/components/home-sidebar/*`，`styles` | 1440/1024/390 与 R1 并排；全量 e2e |
| 员工首页 `/workbench` | R1 主区 | 问候卡 + 输入框居中 + 两个提示按钮；没有场景卡，输入框不贴底 | `app/workbench/page.tsx`，`components/chat-composer.tsx`，`components/employee-picker.tsx`，`components/starter-prompts.tsx` | 与 R1 并排；`workbench-*` 单测；演示脚本 |
| 任务对话 `/workbench/tasks/:id` | R4；S3 | 缺名称行、操作行、免责声明；输入卡样式不同；任务列表用状态徽标 | `app/workbench/tasks/page.tsx`，`components/task-turn.tsx`，`components/reply-actions.tsx`，`components/execution-record.tsx`，`components/task-list.tsx` | 与 R4 并排（已完成、运行中两态）；演示脚本发送、停止、刷新 |
| 数字员工 `/workbench/bots` | R5 `workbuddy-experts-1`；S1 `EmployeeGalleryPage.tsx` | 卡片网格自排 | `app/workbench/bots/*`，`components/employee-card.tsx` | 并排；演示脚本 |
| 定时任务 `/workbench/schedules` | R5 `workbuddy-automation-1`；S1 `pages/scheduled-tasks/*` | 列表自排 | `app/workbench/schedules/*`，`components/schedule-*.tsx` | 并排；演示脚本 |
| 文件 `/workbench/files` | R5 `workbuddy-artifact-*` | 表格自排 | `app/workbench/files/page.tsx`，`components/artifact-*.tsx` | 并排；演示脚本 |
| 管理端首页 `/home/monitoring` | R3 `linksense-admin-usage-1` | 卡片、图表间距和标题层级不同 | `app/home/monitoring/*` | 并排；`home-smoke.spec` |
| 员工与部门 `/home/employees` | R3 Administration 列表版式；S1 `AccountsPage.tsx` | 页头与表格版式不统一 | `app/home/employees/*` | 并排；员工相关 e2e |
| 机器人、处理器、知识库、技能、工具/MCP、插件 | R2 | 列表页已统一为 `EntityListPage`，宽度、页头和列表密度与 R2 不同 | `app/home/components/entity-list/*`，`components/page/*`，各列表页 | 并排；`crud-smoke`、`quota-*`、`plugin-*` |
| 设置 `/home/settings/:section` | R3 `linksense-settings-1` | 设置在管理侧栏里；内容区宽度和分组标题不同 | `app/home/settings/page.tsx`，`settings-dialog/*` | 并排；`unified-entry.spec` |
| 插件自定义页、嵌入页 | 无参照 | 只换外壳和主题 token | `app/home/plugin-pages/page.tsx`，`app/embed/*` | 截图；`plugin-page-auth.spec` |

## 批次

1. 登录 + 外壳 + 员工首页 + 任务对话页。
2. 员工端其余页面：数字员工、定时任务、文件。
3. 管理端核心：首页、监控、员工与部门、机器人、处理器。
4. 管理端能力页：知识库、技能、工具/MCP、插件、设置。
5. 全局清理和验收：删除旧外壳、旧组件和重复样式，一套 token、一个登录、一套导航。
6. 暗色主题和对比度：管理端逐页测文字对比度，残留的调色板颜色换成 token。

每批结束记录：改动文件、1440/1024/390 截图对照、e2e 结果和未通过项。截图在开发容器的开发栈上生成，存放在 `AsBot-handoff/design/baseline/<批次>/`，不进仓库。

## 假设

| 编号 | 假设 | 依据 | 影响 |
| --- | --- | --- | --- |
| A1 | 首页场景卡取当前数字员工的全部开场提示，两列排布，卡片描述写该数字员工的名称；没有开场提示时不显示卡片 | R1 的卡片是"可直接开始的任务"；AsBot 的同类数据是数字员工的 `starter_prompts` | 不新增后端字段 |
| A2 | R1 输入框上方的"选择项目"条，在 AsBot 放"选择数字员工" | 位置和作用相同：给本次任务定上下文 | 原输入框内的员工选择移到上方 |
| A3 | 管理员没有员工身份，不进任务页；侧栏给管理员显示管理分组，不显示"最近任务" | 后端工作台接口只认员工账号 | 一套导航按身份给条目 |
| A4 | 管理端顶栏沿用 R1 的 53px 标题栏，保留面包屑（类型 › 实体名） | 管理端有详情页，需要返回层级 | 与 R1 的区别：标题处可能是两级 |
| A5 | 侧栏宽度仍可拖动调整，默认 256px | 现有工作台功能，不回退 | R1 未见拖动手柄 |
| A6 | 登录页直接显示表单，不保留 S1 的"先点登录再出表单" | 少一步操作；SSO 自动登录和现有 e2e 依赖直接可填 | 与 S1 的交互差一步 |
| A7 | 底栏的"处理中"和"询问助手"移到顶栏右侧 | R1 没有底栏；顶栏右侧是页面级操作位 | 功能保留，入口位置变化 |
| A8 | 按钮主色改回 shadcn 原件的 `bg-primary`（浅色主题近黑），去掉 LangBot 的写死蓝色 `#2288ee` | R1 主操作为近黑 `#141414`；一套 token | 管理端各页主按钮由蓝变黑；其余写死蓝色的位置在第 5 批清理 |
| A9 | 消息去掉 registry 的 `content-visibility: auto` | 打开任务时，未绘制消息按估计高度计算，滚动停在最新回复上方约 166px | 长任务首次打开多绘制一些消息 |

## 不做

- 不复制 LinkSense、WorkBuddy 的源码、插画、logo、图标和成段文案；参照截图不进仓库。
- 不改后端接口和数据结构。
- 深编辑页（机器人配置、处理器编排、工作流画布、知识库详情）只换外壳和页头，内部表单不重排。

## 验收记录

### 第 1 批：登录、外壳、员工首页、任务对话页（2026-12-07）

候选：分支 `feat/unified-shell`（基于 `f9a91d7`，未提交），开发容器的 Vite 开发服务连旧开发栈的 Core；SDK 为仓库内 `sdk/`。

改动文件：

- 外壳：`web/src/components/shell/{app-shell.tsx,shell-bar.ts,shell-header.tsx,shell-sidebar.tsx,brand.tsx}`，`web/src/components/layout/nav-group.tsx`，`web/src/app/global.css`，`web/src/components/ui/button.tsx`。
- 员工端：`web/src/app/workbench/{layout.tsx,page.tsx,tasks/page.tsx}`，`components/{chat-composer,reply-actions,task-turn,tool-row,fold,starter-prompts,employee-picker,side-panel,sidebar-nav-item,sidebar-section,task-list}.tsx|ts`，删除 `components/employee-greeting.tsx`。
- 管理端外壳：`web/src/app/home/layout.tsx`，`home-sidebar/HomeSidebar.tsx`，`quick-actions/SidebarQuickActions.tsx`，`inflight/InFlightMonitor.tsx`，`assistant/WorkspaceAssistant.tsx`。
- 登录：`web/src/app/login/page.tsx`。
- assistant-ui registry：`web/src/components/assistant-ui/{assistant-ui.css,elements/collapsible-root.tsx,elements/markdown-text.tsx}`；来源登记 `web/src/app/workbench/third_party/README.md`。
- 文案：工作台 8 种语言（新增免责声明，删除不再使用的键），主文案 8 种语言（登录首屏）。
- 测试：`web/tests/e2e/{unified-entry,login,invitations,workspace-assistant,workflow}.spec.ts`。

截图与对照（不进仓库）：`AsBot-handoff/design/baseline/b1v2/` 下 1440/1024/390 共 14 张；`compare/` 下 7 张并排对照板（`login`、`home`、`task`、`admin-shell` 三宽度版，`*-detail` 为 1440 放大版）。

检查结果：

| 检查 | 结果 |
| --- | --- |
| `tsc --noEmit` | 通过 |
| eslint（改动文件） | 0 错 |
| `check-i18n` | 8 种语言键一致 |
| 单元测试 `node --test tests/unit/*.test.mjs` | 363/363 |
| `pnpm build` | 通过 |
| 全量 e2e（6 并发） | 464/466 |
| 截图与尺寸脚本（顶栏 53px、侧栏 256px、导航行 32px/15px、首页标题 26px、输入卡 820px 距底 18px、无横向溢出、无页面错误、免责声明可见） | 44/44 |

未通过项：

- `workflow.spec.ts` "long text stays readable…"：基线 `f9a91d7` 上同样失败（溢出 5px），不是本批引入。
- `entity-loading.spec.ts` "switching bots resets the form…"：全量 6 并发时搜索面板选项"不稳定"超时；单独重复 3 次全部通过，判为高负载下的不稳定。

与参照的偏差：

| 页面 | 偏差 | 原因 |
| --- | --- | --- |
| 登录 | 表单直接显示；不放 S1 的预览大图 | A6；预览图是 StaffDeck 自有素材 |
| 员工首页 | 场景卡数量随开场提示变化；上下文条放数字员工选择 | A1、A2 |
| 任务页 | 无 R4 的追问建议和"用量 / 模型 / 时间"行 | AsBot 回复没有追问建议和模型、用量字段 |
| 任务页 | 侧栏"最近任务"去掉内联筛选，任务搜索在命令面板 | R1、R4 侧栏都没有筛选框 |
| 任务页 | 消息不用 registry 的 `content-visibility` | A9 |
| 管理端 | 只换外壳和顶栏，页面内容未改版 | 第 3、4 批处理 |
| 全局 | 主按钮由蓝变近黑 | A8 |

### 第 2 批：数字员工、定时任务、文件（2026-12-07）

候选同第 1 批（未提交）。

改动文件：

- 页框：`web/src/app/workbench/components/workbench-page.tsx`（新）：顶栏页名 + 848px 居中栏（R2），含页内搜索框和筛选标签；`web/src/components/page/page-header.tsx`：标题 18px（与管理端共用）。
- 数字员工：`app/workbench/bots/page.tsx`（分类改为筛选标签，单一网格），`bots/detail/page.tsx`（页框、顶栏路径、场景卡），`components/employee-card.tsx`（R5 卡片：56px 头像、名称、单行介绍、标签）。
- 定时任务：`app/workbench/schedules/page.tsx`，`components/schedule-list.tsx`（R5 两列卡片、全部 / 进行中 / 已暂停计数筛选、暂停卡片变淡）。
- 文件：`app/workbench/files/page.tsx`（页框、搜索、shadcn `Table`）。
- 文案：工作台 8 种语言新增 `bots.all`、`schedules.all/active/noMatch`、`files.search/noMatch`，删除 `bots.detail.back/schedules`。

截图与对照（不进仓库）：`AsBot-handoff/design/baseline/b2/` 下四页三宽度共 12 张；`compare/` 下 4 张并排对照板。定时任务截图用两条临时演示定时任务，截完连同其任务删除。

检查结果：`tsc` 通过；eslint 0 错；`check-i18n` 一致；单元测试 363/363；截图脚本 37/37（无横向溢出、无页面错误、顶栏 53px）；全量 e2e 465/466。

未通过项：`workflow.spec.ts` "long text stays readable…"，与第 1 批相同，基线即失败。

与参照的偏差：

| 页面 | 偏差 | 原因 |
| --- | --- | --- |
| 数字员工 | 无 R5 顶部专题横幅、"专家团"分栏和使用量数字 | AsBot 没有这些数据；分类来自管理员设置 |
| 数字员工 | 两列而非三列 | 848px 栏宽（R2）放三列卡片过窄 |
| 定时任务 | "运行记录"在每条卡片的菜单里，不是页级标签 | 现有运行记录按定时任务查看 |
| 定时任务 | 卡片标题即指令全文（两行截断），没有单独的名称和说明 | 定时任务只有指令字段 |
| 文件 | 表格而非卡片 | R5 的文件卡在任务页；跨任务文件库按名称、任务、时间、大小比对更快 |

### 第 3 批：仪表盘、员工与部门、机器人、处理器（2026-12-07）

候选同第 1 批（未提交）。管理端首页 `/home` 是空页，管理员登录后进仪表盘，本批按仪表盘处理。

改动文件：

- 列表页：`web/src/app/home/components/entity-list/EntityListPage.tsx`（848px 居中栏；搜索行末尾放新建按钮，32px；分类改为筛选标签），`web/src/components/page/entity-card.tsx`（R2 行：40px 图标块、15px 名称和标签、单行描述，两列），`web/src/components/page/page-controls.tsx`（从工作台页框移出，员工端和管理端共用；搜索框 32px），删除 `web/src/components/page/collection-toolbar.tsx`。
- 管理端内容栏：`web/src/app/home/layout.tsx`（最大宽 1096px，R3）。
- 员工与部门：`app/home/employees/page.tsx`（下划线标签），`EmployeesTab.tsx`（共用搜索框，工具行窄屏换行），`EmployeesTab.tsx`、`DepartmentsTab.tsx`、`UsageTab.tsx`（表格圆角边框，表头不填底色）。
- 仪表盘：`app/home/monitoring/components/overview-cards/{MetricCard,TrafficChart,ExecutionOverviewCards,SystemStatusCards}.tsx`、`TokenMonitoring.tsx`、`FeedbackCard.tsx`（去掉彩色图标块，图标随文字为灰色，只有反馈满意度等判定类保留颜色；流量图线条和填充减淡）。
- 共用组件：`web/src/components/ui/tabs.tsx` 换成 shadcn new-york-v4 当前版本（增加 `line` 变体；默认变体未选中项改为 60% 前景色）。
- 测试：`web/tests/e2e/workflow.spec.ts`（新建按钮改在搜索行）。

截图与对照（不进仓库）：`AsBot-handoff/design/baseline/b3/` 下四页三宽度共 12 张，`b3-before/` 为改前 1440；`compare/` 下 4 张并排对照板（机器人、处理器对 R2，员工、仪表盘对 R3）。

检查结果：`tsc` 通过；eslint 0 错；`check-i18n` 一致；单元测试 363/363；`pnpm build` 通过；截图脚本 25/25（无横向溢出、无页面错误）；全量 e2e 465/466。

未通过项：`workflow.spec.ts` "long text stays readable…"，与前两批相同，基线即失败。

环境说明：开发容器的 Core 比前端旧，没有部门接口，员工页截图右下角有"加载部门失败 404"提示，部门筛选只有"全部 / 未分配"。处理器图标是表情符号，容器里的 Chromium 没有表情字体，显示为方框；新建按钮置灰是演示工作区达到额度上限。三项都不是本批改动引起。

与参照的偏差：

| 页面 | 偏差 | 原因 |
| --- | --- | --- |
| 机器人、处理器 | 行尾没有 R2 的"已安装"勾和更多菜单 | 进入详情即可编辑和删除，列表不重复放操作 |
| 员工 | 表格列多，1024 及以下横向滚动 | 账号、部门、数字员工、最近活跃和三个操作都要在一行完成 |
| 员工 | 表头不填底色 | 按 R3 用量页；R3 模型页的表头有浅底，两张参照不一致，取当前版本的用量页 |
| 仪表盘 | 保留指标卡的小图标和提示按钮 | 图标区分指标类型；R3 指标卡没有图标 |
| 仪表盘 | 流量图仍可折叠，没有 R3 的"每日"标签和图下说明 | 现有折叠状态会被记住；按小时或按天由时间范围决定 |

### 第 4 批：知识库、已安装扩展、添加扩展、设置（2026-12-07）

候选同第 1 批（未提交）。知识库列表走第 3 批改过的 `EntityListPage`，本批只核对截图。

改动文件：

- 已安装扩展（插件、MCP、技能同列）：`app/home/plugins/page.tsx`（848px 栏；搜索行末尾放刷新、插件任务、调试信息；格式筛选标签，右侧"按格式分组"），`components/plugin-installed/ExtensionCardComponent.tsx`（改为 R2 行：40px 图标块、名称后灰色标签、单行描述、行尾更多菜单；调试中改为琥珀色标签），`PluginInstalledComponent.tsx`（两列行网格；分组标题；加载和空态用共用组件），`plugin-install-task/PluginInstallTaskQueue.tsx`（按钮 32px），删除 `plugins/plugins.module.css`。
- 设置：`app/home/settings/page.tsx`（去掉外框，内容直接放在页上），`components/settings-dialog/panel-layout.tsx`（工具行和内容区不再带对话框内边距；设置分组圆角 12px）。
- 添加扩展：`app/home/add-extension/page.tsx`（扩展市场关闭时显示空态说明）；文案 8 种语言新增 `plugins.marketplaceDisabled`。
- 测试：`web/tests/e2e/plugin-upgrade-recovery.spec.ts`（扩展行的定位改为 `data-slot="extension-card"`）。

截图与对照（不进仓库）：`AsBot-handoff/design/baseline/b4/` 下七页三宽度共 21 张，`b4-before/` 为改前；`compare/` 下 3 张并排对照板（已安装扩展、知识库对 R2，设置对 R3）。

检查结果：`tsc` 通过；eslint 0 错（`PluginInstalledComponent.tsx` 原有 1 条 hooks 依赖警告）；`check-i18n` 一致；截图脚本 43/43；扩展、设置、市场相关 17 个 e2e 文件 111/111（含修正后的升级恢复用例）。全量 e2e 与员工工作台返工一起再跑。

与参照的偏差：

| 页面 | 偏差 | 原因 |
| --- | --- | --- |
| 已安装扩展 | 行尾没有"已安装"勾 | 本页列出的都是已安装项 |
| 已安装扩展 | 插件的"作者 / 名称"不再单独占一行，放在名称的悬停提示和无描述时的描述位 | R2 行只有名称和一行描述 |
| 添加扩展 | 扩展市场开启时的市场页本批未改版 | 开发容器的实例关闭了市场，无法在真实数据上对照；留到第 5 批用 e2e 的市场模拟数据处理 |
| 添加扩展 | 市场关闭时，页内的手动添加入口（GitHub、本地上传、MCP、技能）也随之不显示 | 现有行为，本批不改功能 |

### 员工工作台返工：以 WorkBuddy 为唯一基线，融合 StaffDeck（2026-12-07）

第 1、2 批的员工工作台被判定为"没有设计好"：上有顶栏、下有重复标题，侧栏中文 15px，状态写成红字，头像全是同一种灰色，右栏默认展开。返工以 WorkBuddy 为唯一视觉基线，StaffDeck 补员工档案、统计和执行记录；能直接用的组件结构和类名从 StaffDeck、paperclip、assistant-ui、shadcn 搬过来，只按接口和主题变量改。候选同第 1 批（未提交）。

改动文件（均在 `web/src/`）：

- 外壳：`app/workbench/layout.tsx`（shadcn `Sidebar variant="inset"`：灰色侧栏上浮起白色主面板；页脚加分隔线），`components/shell/shell-sidebar.tsx`（导航行 32px、14px；分组标题 12px 灰字），`components/shell/shell-header.tsx`（拆出 `ShellSidebarTrigger` 供无顶栏的页面使用），`app/workbench/components/sidebar-nav-item.tsx`、`task-list.tsx`、`sidebar-section.tsx`（任务状态改为安静的圆点：运行中蓝色转圈、失败红点、已停止灰点，文字只给读屏；未读为绿点）。
- 共用：`employee-icon.tsx`（按 uuid 取 8 种渐变色之一，显示名字首字，六档尺寸），`workbench-page.tsx`（去掉顶栏和说明；一行标题，右侧紧凑搜索和按钮；内容最宽 1120px；手机上标题不被压缩），`starter-prompts.tsx`（↗ 胶囊按钮，左对齐）。
- 首页 `app/workbench/page.tsx`：标题 28px 居中偏上；白色输入卡压在灰色托盘上，托盘一行是员工选择器（头像 + 名字）和这位员工的一句介绍；开场建议在卡下左对齐；底部 AI 提示。`employee-picker.tsx` 的托盘样式显示所选员工头像。
- 任务页 `app/workbench/tasks/page.tsx`：右栏默认收起，从标题行按钮或回复下的"查看所有产物 (N) >"打开（后者直接切到产物页签，1024 以下不显示）；标题行无边框、粗体；对话列 768px；用户气泡圆角 16px；回复头 28px 彩色圆头像加名字；输入卡圆角 22px，左下显示当前员工。`side-panel.tsx` 页签改为受控。
- 执行记录：`task-turn.tsx`（"已完成 · N 步 · 时长 >"；展开后是浅灰细边框块，块内按 StaffDeck `ExecutionRecord` 的细竖线缩进排列），`tool-row.tsx`（StaffDeck 的 18px 图标列和 13px 文字；只显示中文动作和时长，工具英文名移到详情第一行）（wb5 已改为 assistant-ui 部件，见“员工工作台 wb5”一节）。
- 回复内容：`components/assistant-ui/elements/markdown-text.tsx`（表格外框圆角、单元格 14×10px、表头浅底、行悬停、数字等宽；代码块语言头），`reply-actions.tsx`（StaffDeck 反馈按钮：28px、悬停填底，点踩为红底）。
- 产物：`artifact-card.tsx`（灰底圆角卡，整卡点开预览；按类型着色的图标块：网页蓝、表格绿、文本青、PDF 红、图片紫），`artifact-list.tsx`（面板列表用同一图标块），`chat-composer.tsx`（输入卡圆角 22px）。
- 数字员工：`employee-card.tsx`（48px 头像、名字和类型、两行介绍、分类标签、带分隔线的"开始任务 ↗"，悬停阴影），`bots/page.tsx`（三列），`bots/detail/page.tsx`（StaffDeck 档案头：80px 头像、名字和类型、分类、介绍、右侧"开始任务"，下接 StaffDeck 空态的五格统计：任务、定时任务、技能、知识库、工具；任务页签改为标题 + 状态 + 时间的行）。
- 定时任务：`schedules/page.tsx`（新建按钮放进标题行），`schedule-list.tsx`（单行标题取任务名，翡翠绿开关和更多菜单，两行指令（与标题相同时不重复），员工头像和名字，分隔线下闹钟 + 频率、右侧下次运行或"已暂停"，暂停的卡变淡；列表提供 `create()` 句柄）。
- 文件：`files/page.tsx`（标题行搜索；按类型分段：全部 / 文档 / 表格 / 网页 / 图片 / 其他，只列出现有类型；细线表格、行悬停、整行点开预览、着色图标；手机隐藏任务和时间列）。
- 文案 8 种语言新增：`workbench.step.tool`、`workbench.panel.allArtifacts`、`workbench.files.types`、`typeAll` 等 6 个分段名。

截图与对照（不进仓库）：`AsBot-handoff/design/baseline/wb3/` 下首页、任务页（含展开的执行记录、带产物的任务及打开的面板）、数字员工、员工详情、定时任务、文件，三宽度共 27 张；`wb3/boards/` 下 8 张并排对照板（左 WorkBuddy 或 StaffDeck，右 AsBot 1440 / 1024 / 390）。

检查结果：`tsc` 通过；eslint 0 错；`check-i18n` 一致；单元测试 363/363；`pnpm build` 通过；工作台自检脚本 108/108（无顶栏、单一标题、导航 14px、侧栏无状态文字、主面板浮起、首页标题 28px 且输入卡不超过 800px、右栏默认收起、标题行无边框、气泡 16px、步骤显示中文、头像不同色、无横向溢出、无页面错误），带产物任务 13/13（着色图标、"查看所有产物"打开面板、手机隐藏该链接）。全量 e2e 464/466。

未通过项：

- `workflow.spec.ts` "long text stays readable…"：基线即失败，与前几批相同。
- `entity-loading.spec.ts` "switching bots resets the form…"：全量 6 并发时失败一次；单独重复 3 遍共 114/114 通过，本次没有改动它覆盖的页面，判断为并发下的偶发失败。

与参照的偏差：

| 页面 | 偏差 | 原因 |
| --- | --- | --- |
| 首页 | 没有 WorkBuddy 输入卡上方的场景标签行和吉祥物 | 场景标签没有对应数据；插画属于对方资产 |
| 首页、任务页 | 输入卡没有模式、模型、语音按钮 | 员工端不选模型和模式，也没有语音输入 |
| 任务页 | 操作栏没有消耗、模型和时间 | 员工端不展示 token 和模型 |
| 任务页 | 回复下没有追问建议胶囊 | 后端不生成追问建议 |
| 定时任务 | 标题行没有"运行记录"页签、搜索和"批量管理" | 运行记录在每张卡的菜单里；批量操作没有对应接口 |
| 文件 | 没有 WorkBuddy 资料库的文件夹和上传 | 文件页只列数字员工导出的文件 |
| 数字员工 | 头像为名字首字的渐变色块，不是插画 | 不用对方插画；数字员工没有头像字段（wb4 已改为预置头像和上传，见下节） |

### 员工工作台 wb4：清透钴蓝定妆图（2026-12-07）

用户批准方案 A「清透钴蓝」和 8 张预置员工头像后，员工端四页按定妆图 01–04（`AsBot-handoff/design/proposals/v2-cobalt/`）落地，并按旁路监督的意见补齐字体、阴影、动效、空态和头像管理。候选同第 1 批（未提交）。

设计 token（`web/src/app/global.css`）：

- 颜色：主色钴蓝 #2563EB（暗色 #3B82F6），工作台不出现绿色。用户气泡 `--bubble` #E8F0FE、字 `--bubble-foreground` #1E3A8A；回复里的文件卡 `--highlight` #EFF6FF；执行记录底 `--record` #F8FAFC（wb5 随执行记录卡删除）。状态和图表色统一取 `--chart-1…5`（钴蓝、天蓝、靛蓝、琥珀、石板灰），浅底上的小字用 `--info-foreground`、`--warning-foreground`；工作台组件不再写死 sky、amber、indigo、red 色值。
- 阴影：`shadow-card`（静止的卡片）、`shadow-raised`（悬停或浮起）、`shadow-cta`（主按钮），各有暗色值。
- 字体和字号：Inter Variable 自托管（`@fontsource-variable/inter`，OFL-1.1，许可证复制在 `web/src/app/workbench/third_party/inter/LICENSE`），中文、日文、泰文走系统字体。`text-display` 36px 用于首页问候语（手机 34px；wb6 改为 30px 并补齐字号阶梯，见下文 wb6），`text-title` 26px 用于页标题。
- 动效：一条缓动 `ease-standard`（cubic-bezier(0.23, 1, 0.32, 1)）；按压和悬停 150ms，折叠和卡片 200ms，面板 300ms。任务页右侧面板的宽度随开合过渡；定时任务 KPI 折线入场 700ms。系统开启"减少动态效果"时，入场、折叠、面板过渡和折线动画都关闭。

改动文件（均在 `web/src/`，另注明的除外）：

- token 和字体：`app/global.css`、`main.tsx`、`web/package.json`、`web/pnpm-lock.yaml`、`app/workbench/third_party/README.md`（StaffDeck 对照表补齐；新增字体和预置头像两节）、`app/workbench/third_party/inter/LICENSE`。
- 共用组件：`components/ui/empty.tsx`（shadcn new-york-v4 `empty`，改为浅底卡片和 48px 浅钴蓝图标块），`app/workbench/components/empty-state.tsx`（第 5 批起移到 `components/page/empty-state.tsx`，管理端共用；工作台空态：图标、标题、一句说明、操作；失败态红色图标并以 `role="alert"` 播报），`components/ui/tabs.tsx`（line 页签选中为钴蓝字和钴蓝下划线；横排高度改为无条件 36px，调用方给的高度不再被覆盖），`components/page/page-controls.tsx`（筛选胶囊 32px，选中为浅钴蓝底），`components/shell/shell-header.tsx`（侧栏按钮带翻译后的名称和悬停提示）。
- 头像：`lib/employee-avatar.ts`、`components/employee-avatar/EmployeeAvatarPicker.tsx`、`app/assets/employee-avatars/*.webp`、`app/home/components/dynamic-form/DynamicFormItemComponent.tsx`、`DynamicFormSaveValues.ts`、`app/infra/entities/form/dynamic.ts`；后端 `src/langbot/pkg/api/http/controller/groups/workbench.py`、`service/workbench_account.py`、`service/workbench_task.py`、`src/langbot/pkg/platform/adapters/bizsystem/manifest.yaml`；测试 `tests/unit_tests/api/test_workbench_avatar.py`；文档 `docs/{zh,en,ja}/usage/platforms/bizsystem.mdx`、`dev-docs/digital-employee/workbench.md`。
- 首页 `app/workbench/page.tsx`：问候语 36px（手机 34px、均衡换行）；输入卡 2px 实色钴蓝边框（`components/chat-composer.tsx`）；开场建议改为带图标块的卡片（`starter-prompts.tsx`）。
- 任务页 `app/workbench/tasks/page.tsx`：标题行 40px 员工头像加任务名和员工名；用户消息为钴蓝浅底气泡加用户头像；回复左侧 32px 员工头像，正文为浅灰块；文件卡（`artifact-card.tsx`）整卡浅钴蓝、按类型着色的实心图标块、"点击查看"；宽度 ≥1024 时点文件卡在右侧面板预览（`side-panel.tsx` 新增预览态，关闭后回到页签），窄屏仍用弹窗；面板头与任务头同为 64px；执行记录（`task-turn.tsx`、`tool-row.tsx`、`fold.ts`）为浅灰底托盘和钴蓝时间线（wb5 已改为 assistant-ui 的思考、工具分组和工具调用部件，见下节）。`sidebar-shell.tsx` 让面板宽度过渡。
- 数字员工 `app/workbench/bots/page.tsx`、`components/employee-card.tsx`：三列卡片，80–112px 头像、三行介绍、分类标签、"N 次任务"和"发起对话"；管理视角在标题行显示「+ 新建员工」。详情 `bots/detail/page.tsx`：档案卡加 112px 头像，管理视角在头像下显示「更换头像」；统计中的定时任务数与下方列表共用一份数据。
- 定时任务 `app/workbench/schedules/page.tsx`：标题行搜索和新建；"计划列表 / 执行记录"页签；三张 KPI 卡带折线（`components/schedule-overview.tsx`，新）；执行记录表汇总所有计划的最近运行。`components/schedule-list.tsx`：按频率选图标块，标题去掉与指令重复的开头（服务端任务名取指令前 30 字，见 `workbench_schedule.py`），没有说明行时标题可占两行；员工头像、上次运行状态、频率和下次运行。
- 文件 `app/workbench/files/page.tsx`：空态、失败态和行形骨架屏；点下载按钮的提示气泡不再打开预览。
- 其余：`status-badge.tsx`、`artifact-viewer.tsx`、`schedule-editor.tsx`、`schedule-runs.tsx`、`bot-capabilities.tsx`、`sidebar-nav-item.tsx`、`quota-bar.tsx`、`reply-actions.tsx`、`workbench-page.tsx`（手机上侧栏按钮与标题同行）、`layout.tsx` 改用 token 颜色、阴影和缓动。文案 8 种语言新增 KPI、页签、空态说明、新建员工、更换头像等键，删除不再使用的页说明键。
- 引导浮层 `app/home/components/guided-tour/TourOverlay.tsx`、`GuidedTour.tsx`、`app/home/components/home-sidebar/SidebarGuide.tsx`：卡片原有的 `duration-150` 同时给所有属性加了 150ms 过渡，手机侧栏滑入时卡片的宽度和位置在过渡中，换成 Inter 后中途多折一行，卡片底边短暂超出视口（`guide-appearance.spec.ts` 390×600 用例约一成失败）。卡片改为不过渡位置；按卡片最终宽度量高度再定位（`placeTourCard`）；字体晚到导致高度变化时重新定位。

头像存储和消费方：

- 存储：bizsystem 适配器设置 `workbench_avatar`（字段类型 `employee-avatar`），值为 `preset:<id>` 或 `image:<上传文件 key>`；留空时按机器人 uuid 选一张预置头像。
- 不用 `Bot.avatar` 加 Alembic 迁移的原因：头像与 `workbench_category`、`starter_prompts` 一样是员工工作台专用的显示设置，放在同一处；上游 `bots` 表不变，合并上游时没有迁移冲突；回退无需降级迁移。
- 消费方核查：后端和 SDK 都不校验适配器设置的字段类型；前端 DynamicForm 把新类型按字符串校验、解析和保存，创建向导复用同一表单；只有 bizsystem 的 manifest 声明该字段，其他适配器不受影响。后端读取时只接受 8 个预置名和 `POST /api/v1/files/images` 产生的 key 形状（`workbench_account.py` 的 `workbench_avatar()`），前端解析与之一致，所以头像路由读不到其他存储对象。
- 员工读取：`GET /api/v1/workbench/bots/<uuid>/avatar` 只对能使用该机器人的员工开放，`Cache-Control: private, max-age=3600`。前端地址带 `?v=<key>`，内存缓存键为 `uuid:key`；每次上传产生新 key，换图后地址随之变化，不会命中旧缓存。已打开的工作台标签页在刷新或重新进入后显示新头像（机器人列表在进入工作台时加载；wb6 起随 30 秒轮询更新，不用刷新）。
- 权限：普通员工只看到头像。有管理权限（前端 `hasWorkspace()`）的账号在数字员工页看到「+ 新建员工」（打开管理端新建机器人），在数字员工详情看到「更换头像」（个人助手没有该设置，不显示），链接打开该机器人的编辑表单并滚动到头像选择器（`#workbench-avatar`）。选择器提供 8 张预置、上传（PNG、JPG、GIF、WebP，不超过 10MB）和恢复默认。

定时任务概览的口径：

| 指标 | 口径 |
| --- | --- |
| 运行中计划 | 状态为 active 的计划数 |
| 近 7 日按时完成率 | 本地时间近 7 天（含今天）已结束的运行中 completed 的占比；已结束指 completed、failed、skipped、interrupted、misfired。折线按天，没有已结束运行的日子沿用前一天的值，折线贯穿 7 天 |
| 待复核异常 | 近 7 天 failed、interrupted、misfired 的运行数 |

数据取自每个计划最近 20 次运行（服务端保留上限）。

截图与对照（不进仓库）：`AsBot-handoff/design/baseline/wb4/` 下 39 张（首页及手机抽屉；任务页默认、执行记录展开、文件卡悬停、面板预览、手机预览弹窗、暗色；数字员工的员工视角、管理视角和换头像后；详情；定时任务的计划、执行记录、暗色；文件；管理端头像选择器和上传后），`boards/` 下 7 张并排对照板（左定妆图 01–04，文件页左为 WorkBuddy 资料库；右 1440 / 1024 / 390）。自检脚本 162/162，包括：Inter 已加载；问候语 36px（手机 34px）；输入卡 2px 钴蓝边框；各页无绿色；气泡、记录托盘、文件卡的颜色值；面板默认收起，宽屏点文件卡进面板、窄屏进弹窗，面板头与任务头底线对齐；每张员工卡有头像且数字员工页不请求能力接口；普通员工看不到管理按钮；详情的定时任务数随删除更新；KPI 数值与种子数据一致；文件页点提示气泡不打开预览；管理端上传并保存后员工端显示新头像；更换头像链接落在选择器上；监控页页签保持 48px。

检查结果（开发容器）：`tsc` 通过；eslint 0 错（35 条警告均为上游已有的 hooks 依赖提示）；`check-i18n` 一致；单元测试 363/363；`pnpm build` 通过；`tests/unit_tests/api/test_workbench_avatar.py` 33/33；全量 e2e 466/466。引导浮层修复前，`guide-appearance.spec.ts` 的 390×600 用例连跑 4–8 遍约一成失败；修复后与另外两个引导 spec 一起连跑 8 遍，128/128。

未验证项：

- 管理视角截图在演示员工身上模拟了 `hasWorkspace()`（演示员工不是 Workspace 成员）；真实管理员账号进入员工工作台的路径只验证了链接目标。
- 头像更换后员工端的显示通过刷新验证；同一标签页不刷新时，要等重新进入工作台（wb6 已改为随轮询更新）。
- 演示环境里这位数字员工的能力接口返回 422（运行无法准备），详情统计中的技能、知识库、工具显示"–"，有数据时的统计格只经代码核对（wb6 已改：读不到时不显示这三格，并用模拟数据验证了加载中和有数据两种状态）。

风险：

- 上传的头像在 `storage.use` 不是 persistent 时，会按存储维护任务的保留期（7 天）被清理，头像退回默认预置。默认配置是 persistent。
- 新建机器人和创建向导里还没有 uuid，选择器的预览显示占位图，保存后才显示按 uuid 选出的默认头像。
- 更换头像会让该机器人的运行时重启（任何适配器设置变更都会）。
- 管理端和工作台各有一个空态组件（管理端 `components/page/empty-state.tsx` 来自 paperclip），第 5 批统一（已完成，见第 5 批记录）。
- `web/index.html` 的 `<title>` 仍是 LangBot，属于去品牌化范围（`branding.md`），本轮未改。

与定妆图的偏差：

| 页面 | 偏差 | 原因 |
| --- | --- | --- |
| 任务分栏 | 预览栏没有"数据表""导出 PDF" | CSV 预览本身就是表格；HTML 报告在沙箱 iframe 里渲染，页面取不到其中的表格；导出 PDF 需要服务端渲染或打印沙箱 iframe，现有接口都不支持，本轮不加后端能力。预览栏保留"预览 / 源文件"和下载 |
| 数字员工 | 卡片只显示分类标签，没有技能和知识库标签 | 列出技能和知识库要为每位员工准备一次运行（连接 MCP 和插件），列表页逐卡请求开销过大；详情页"能力"页签显示完整列表 |
| 数字员工 | 「+ 新建员工」打开管理端新建机器人页 | 机器人配置只在管理端维护 |
| 首页 | 手机上问候语 34px（wb6 起 30px，即 `text-3xl`） | 390 宽下 36px 容易断出单字行；34px 配合均衡换行。wb6 收敛字号阶梯后取 Tailwind 自带的 30px |
| 定时任务 | 手机上 KPI 卡三列紧凑排列，不显示图标块 | 390 宽放不下定妆图的横排卡片 |
| 定时任务 | 员工名旁的标签显示上次运行的状态（成功、失败等）或"已暂停"，没有定妆图的"运行正常""待复核"计划级状态 | 计划没有健康度字段；上次运行状态来自服务端 |

### 员工工作台 wb5：回复的运行过程改用 assistant-ui 部件（2026-12-08）

用户验收 wb4 时指出智能体的交互过程效果差、没有用成熟组件。核查结论：任务页外层（消息列表、滚动、Markdown、操作栏）用的是 assistant-ui，但每轮回复交给 assistant-ui 的只有一段文字，思考、工具调用和中间说明都放在 `metadata.custom` 里，由自拼的执行记录卡（paperclip 卡片骨架、assistant-ui 折叠动画、StaffDeck 时间线）渲染，assistant-ui 的思考、工具分组和工具调用部件从未生效。步骤名按工具名首词归成 11 个通用动词（如"更新数据"），中间说明并进一段答案里，看不出运行顺序。用户确认后按下列方案改。

改了什么（均在 `web/src/`）：

- 数据：`app/workbench/runtime.ts` 的 `turnsToMessages` 按运行顺序输出 assistant-ui 的消息片段（`replyParts`）：思考为 `reasoning`，说明和答案为 `text`，工具步骤为 `tool-call`（参数、结果、是否失败、起止时间）。工具报错时错误文字作为结果、`isError` 为真；运行结束时仍未返回的调用没有结果，状态随消息（停止的运行显示"已取消"，失败的运行算失败）。运行未完成时最后一段文字去掉未写完的表格行（`turns.ts` 导出 `withoutUnfinishedRow`）。
- 部件：从 assistant-ui 注册表（`https://r.assistant-ui.com/<item>.json`，对应 `@assistant-ui/react` 0.15.38，MIT）复制 `tool-group`、`tool-fallback`、`reasoning`、`elements-reasoning` 到 `components/assistant-ui/elements/`。修改：去掉错误部件（失败的调用把错误作为结果返回）、审批和提问控件及已弃用的包装组件；文案走 i18n；缓动改用 `ease-standard`，按压用 150ms；"减少动态效果"同时关闭转圈、按压和开合动画。`markdown-text.tsx` 补上注册表来源和改动说明的文件头。
- 编排：`app/workbench/components/reply-parts.tsx`（新）按注册表 thread 的 `AssistantMessage` 用 `MessagePrimitive.GroupedParts` 把相邻的思考和工具调用归为一组，文字留在运行时写出的位置。工具分组运行中展开，有失败或业务系统草稿时保持展开，员工折叠后以员工为准；标题为"正在执行 · N 步"或"N 步 · M 步失败 · 用时"。思考在流式输出时展开并跟随最新内容，正文开始后收起。等待中的位置显示"思考中 / 处理中 · 用时"。运行失败、停止、中断时在末尾说明。
- 工具调用：`app/workbench/components/tool-call.tsx`（新）按注册表 ToolFallback 组合：状态图标、"已调用 / 正在调用 / 调用失败 / 已取消 / 已中断"（运行没有结尾帧就断开时，未返回的调用为灰色"已中断"，不算失败，与回复末尾的"连接中断"一致）、工具名（MCP 工具去掉服务器前缀）、用时，展开后为参数和结果；失败的调用为红色并自动展开错误；结果含 `form_url` 时在下方显示业务系统草稿卡。删除 `task-turn.tsx`、`tool-row.tsx`、`fold.ts`，`tool-taxonomy.ts` 只保留 MCP 名称解析，`global.css` 删除 `--record`。
- 右侧"进度"面板（`execution-record.tsx`）每步显示工具名和用时，不再显示通用动词。
- 管理端只读任务视图（`app/home/employees/EmployeeTasksSheet.tsx`）改为同一套运行时和 `ReplyParts`，管理员看到的过程与员工一致。
- Markdown（`components/assistant-ui/elements/markdown-text.tsx`）：思考也按 Markdown 渲染，因此员工端与管理端统一不加载图片（模型被诱导写出的图片地址会在显示时把业务数据带出去）；模型写的链接在新标签页打开，不带来源页。
- 文案 8 种语言：`workbench.step` 改为调用状态、结果、思考和分组标题，删除 11 个通用动词和 `turn.doing`、`turn.replying`。`turn-summary.ts` 删除随之不用的 `current`、`replying`。单元测试补充片段映射（运行顺序、失败、停止时未返回的调用）。

截图与对照（不进仓库）：`AsBot-handoff/design/baseline/wb5-process/`。第二个 Core 的执行器不可用，新消息会报"数字员工的执行器不存在"，所以运行中的状态用固定的事件序列回放：截图脚本替换发送请求的返回流，按四个阶段推送与真实流相同格式的帧（思考、说明、三次工具调用其中一次失败、中间说明、带表格的答案），页面其余部分（store、流解析、合并、运行时、部件）都是真实代码。已结束的状态另用演示数据里 LocalAgent 真实留下的历史任务核对。对照板左侧为 assistant-ui 官方元素页（tool-group、tool-fallback、reasoning）对应状态的截图，完成态一张左侧为改前的执行记录卡。

与 assistant-ui 官方演示的偏差：

| 位置 | 偏差 | 原因 |
| --- | --- | --- |
| 正文文字 | 放在浅灰圆角块里，官方演示为无底色正文 | 沿用已批准的 wb4 任务页定妆图 |
| 工具分组、思考 | 圆角 16px（官方 outline 变体为 8px） | 与正文块和文件卡的圆角一致 |
| 失败的调用 | 触发行为红色，并自动展开错误 | 官方失败态为灰色；工作台要让员工一眼看到哪一步失败 |
| 工具名 | 显示工具的原始名称（MCP 工具去掉服务器前缀），没有中文标题 | 运行事件里只有工具名，没有显示标题；按名称猜动词会出错（改前的通用动词即此问题） |
| 业务工具 | 没有用 `makeAssistantToolUI` 按工具名注册专用界面；结果里有 `form_url` 的调用在 ToolCall 里加草稿卡 | 草稿来自任意业务系统工具，只能按结果形状识别，无法按工具名注册 |

上一轮复查（独立 verifier，结论 pass）提出的 7 条已处理：运行没有结尾帧就断开时未返回的调用改为灰色"已中断"（原为灰色却写"调用失败"）；历史里结束时未返回的调用没有 `completedAt`，按 `@assistant-ui/react` 0.15.38 `useToolCallElapsed` 的源码，此时返回 undefined，不显示时长，无需改；`workbench.md`、`markdown-text.tsx` 文件头、`reply-parts.tsx` 注释、`turn-summary.ts` 死字段、未用的错误部件和两个文案键均已修正或删除。

检查结果（开发容器）：`tsc` 通过；单元测试 364/364；`check-i18n` 一致；eslint 0 错；`pnpm build` 通过；截图脚本 66/66（录制任务的片段顺序和步数、三种宽度的回放、暗色、减少动态效果下分组/调用/思考的动画为 none、管理端只读视图）；全量 e2e 466/466（wb5 代码）。

未验证项：

- 第二个 Core 的执行器不可用，没有用真实模型跑一轮新任务；运行中的状态来自与真实流同格式的回放，结束态来自演示数据里的真实历史。
- 管理端只读视图只用录制的历史核对，没有在运行进行中打开。

### 员工工作台 wb6：细节纠正（2026-12-08）

用户在旁路监督会话里要求"纠正细节"，监督意见列出 16 条（P0 5 条、P1 6 条、P2 5 条），本轮逐条处理。候选同上（未提交）。

已修：

| 编号 | 问题 | 改法（均在 `web/src/`） |
| --- | --- | --- |
| P0-1 | 390 宽执行记录表只露出两列，横向滚动没有提示 | `schedule-overview.tsx` 的 `ScheduleRunLog` 在 640px 以下把每次运行排成两行卡片：计划和状态、员工和"计划时间"，有原因时第三行；结束时间留给任务页。≥640px 仍为六列表 |
| P0-2 | KPI 口径、能力说明、状态含义、运行状态、知识库列表只在原生 `title` 上 | KPI 卡右上角加可聚焦的说明按钮，悬停、聚焦或点按显示口径（项目的 Tooltip 支持触屏点按）；技能和工具说明整段显示；`StatusBadge` 去掉 `title`，定时任务卡在状态旁直接写"上次：时间"；侧栏运行状态加悬停提示，并保留读屏文字；首页知识库胶囊改为按钮，提示中列出全部知识库 |
| P0-3 | 任务行菜单在触屏上不可见 | `task-list.tsx` 在粗指针设备（`pointer-coarse:`）上常显菜单按钮 |
| P0-4 | 数字员工详情三项统计恒为"–" | 根因：演示 Core 的执行器不可用，能力接口返回 422，计数格一直空着。`bots/detail/page.tsx` 加载中显示骨架，读不到时不显示这三格；定时任务列表读不到时同样不显示该格 |
| P0-5 | 减弱动效只覆盖一部分 | 工作台全部转圈图标、回复操作栏和代码块复制图标的入场、注册表工具分组和思考的触发行按压、筛选胶囊和图标按钮的按压都在"减少动态效果"下停止（`motion-reduce:` / `motion-safe:`）；入场缓动统一为 `ease-standard`；`global.css` 把未写时长的过渡默认设为 150ms + `ease-standard` |
| P1-6 | 31 处硬编码像素字号 | `global.css` 补字号阶梯：`text-caption` 11px、`text-note` 13px、`text-lead` 15px、`text-heading` 17px，与 Tailwind 的 12/14/16/18/20/24/30px 及已有的 `text-title` 26px、`text-display` 36px 组成一套；工作台和共用外壳不再写像素字号；同级统一：菜单项和页签用 14px，卡片标题 17px，页标题、档案名和 KPI 数值 26px，手机问候语 30px。`lib/utils.ts` 用 `extendTailwindMerge` 登记新字号和阴影，`cn()` 不再把它们误当颜色合并掉 |
| P1-7 | 头像形状不统一；演示上传图风格不一致 | 规则：数字员工一律圆角方形（圆角随尺寸），人一律圆形首字，底色与账号菜单相同的钴蓝。任务页标题、回复、定时任务卡和执行记录的员工头像去掉圆形；用户头像由灰色改为钴蓝。演示数据的上传头像换成与预置头像同风格的生成插画（存于交接资料 `design/demo-avatars/`，不进仓库） |
| P1-8 | 主按钮层级不统一 | `workbench-page.tsx` 新增 `PRIMARY_ACTION_CLASS`：钴蓝光晕阴影、悬停加深、按压微缩、禁用为浅底深灰字。发送、发起对话、新建定时任务（定时任务页和详情页签）共用。规则：实心主按钮用钴蓝光晕；描边按钮（侧栏"新建任务"、次要操作）用卡片阴影；幽灵按钮无阴影。修复前 `shadow-cta` 被 Button 默认的 `shadow-xs` 盖掉，计算值始终是 `0 1px 2px`，现在计算值为 `0 4px 12px rgba(37,99,235,.25)` |
| P1-9 | 禁用的发送按钮是褪色主色配白字 | 改为浅底 #EFF4FA、深灰字 #475569，对比度 6.85:1；可用时白字配钴蓝 5.17:1 |
| P1-10 | 状态只靠颜色区分 | 侧栏运行状态：运行中为转圈，失败为红色警示圆形图标，停止为灰色方块；未读仍是钴蓝小点加粗标题。琥珀色只表示需关注（失败、错过的运行，待复核数）：文件类型色改为网页钴蓝、表格天蓝、图片靛蓝、文本和 PDF 石板灰，开场建议的第四色改为石板灰；文件类型另有图标和类型文字 |
| P1-11 | 空态、加载、弹窗、错误提示样式不统一 | 侧栏无任务时用 `EmptyState`；执行记录加载改为骨架；工作台对话框统一 `rounded-2xl`，账号菜单 `rounded-xl`；错误框统一 `rounded-xl`、浅红底和描边；shadcn `empty` 的标题改用 `text-lead` |
| P2-12 | HTML 报告预览没有排版 | `artifacts.ts` 在 CSP 之后加一段基础样式（系统字体、14px/1.65 行高、表格边框、代码块底色），全部包在 `:where()` 里，特异性为 0，报告自带的样式优先；CSP 不变（原本就允许内联样式） |
| P2-13 | 桌面留白；侧栏最后一行被页脚压住 | 侧栏任务列表在账号行上方渐隐，底部留出渐隐高度，滚到底时最后一行完整可见。任务页消息从上往下排、图库下方留白保持不变（与 assistant-ui 线程、WorkBuddy 一致；员工多了自然填满） |
| P2-14 | Toast 默认右下，会盖住发送按钮 | `main.tsx` 改为顶部居中（全站） |
| P2-15 | 头像 object URL 不释放；轮询不刷新员工 | 同一员工换图时释放旧 URL；30 秒轮询同时重读数字员工列表，内容不变时保留原引用 |
| P2-16 | 第三方记录不全 | 工作台 README 补 shadcn/ui 一节（含 `empty`）和改过的 `tooltip-icon-button`；共用组件 README 补"AsBot 自有组件"一节（外壳、页面控件、头像选择器所用的 shadcn 原件） |

另外：键盘测试发现侧栏有 38 个焦点才到页面内容，`layout.tsx` 加"跳到主要内容"链接（第一个焦点，按回车后焦点进入页面）。`focus:not-sr-only` 会把内边距清零，所以内边距写在 `focus:` 下，聚焦时为带阴影的白色圆角块。对比度测量发现浅色主题下 11px 状态徽标"失败"为 3.97:1、"已错过"为 4.29:1，"运行中"的钴蓝按计算约 4.49:1，都不到 4.5:1：`status-badge.tsx` 的钴蓝改用 `text-primary-strong`，红色在浅色主题用 `text-red-700`（暗色仍为 `text-destructive`），`global.css` 的 `--warning-foreground` 由 #B45309 改为 #92400E（只有徽标使用）。全量 e2e 中 `entity-loading.spec.ts:297` 连续三次超时，查明是共用对话框的竞态：遮罩退出 150ms、内容退出 200ms（`duration-200`），在关闭后 150–200ms 内重新打开时，新挂载的遮罩排在仍在退出的内容之后，盖住输入框，点击被拦截；测试在第二次打开全局搜索时恰好落在这个窗口。临时探针在 165–195ms 每次都复现。`components/ui/dialog.tsx` 的遮罩改为同样 200ms 后，140–260ms 各 6 次均正常；这是上游组件的既有问题，并非本轮改动引入。监督意见之外的上一轮复查跟进见 wb5 一节。

偏离及原因：

- 侧栏运行状态的提示只在鼠标悬停时出现；状态文字同时在行内的读屏文字里，键盘聚焦该行时读屏会读出。点按状态标记会打开任务，触屏用户在任务页看到状态。
- 首页知识库胶囊在 640px 以下仍不显示（输入卡放不下），手机上从数字员工详情的"能力"页签查看。
- Toast 位置是全站设置，管理端的提示也移到顶部居中。
- 未写时长的过渡默认改为 `ease-standard` 也是全站设置，管理端过渡的时长不变（150ms），曲线变为同一条。
- 数字员工详情读不到能力时直接不显示三格，不另加说明；原因在"能力"页签里显示。

截图与对照（不进仓库）：`AsBot-handoff/design/baseline/wb6/` 下为本轮细节脚本的截图，`boards/` 下 11 张并排对照板（左为 wb4 改前截图，右为改后）；`wb4-suite/` 为 wb4 套件在最终代码上的截图，`process-suite/` 为 wb5 过程脚本的截图，`logs/` 为各项检查的输出。

细节脚本（`shots-wb6.cjs`，开发容器的第二个 Core 上运行）覆盖监督意见的验收补充：

- 减弱动效：浏览器开启 `prefers-reduced-motion: reduce` 后，首页、数字员工、详情、定时任务、文件、任务页六页和一轮回放中的运行，`document.getAnimations()` 中没有运行中的动画；不开启时同一轮运行的转圈和微光仍在动（对照）。
- 390 执行记录：页面和表格都没有横向滚动，6 条运行的计划、员工、状态、计划时间在屏内可见，失败的运行显示原因。
- 触屏（Playwright 触屏模拟，`hasTouch`、`pointer: coarse`）：点按 KPI 说明按钮显示口径；任务行菜单按钮不悬停也可见（不透明度 1），点按打开菜单。
- 键盘：新打开的页面第一个焦点是"跳到主要内容"，回车后下一个焦点是页面的搜索框；KPI 说明按钮在页面操作之后可聚焦，聚焦时显示口径；从任务行 Tab 到它的菜单按钮（可见），回车打开菜单。
- 数字员工详情：加载中三格为骨架；能力接口读不到时不出现"–"；有数据时五格为 9、1、1、2、3（模拟接口）。能力页签在 1440 和 390 下说明整段可见，没有 `title`，没有被截断的文字。
- 主按钮：发送、发起对话、新建定时任务三处的计算阴影相同，且为 `rgba(37, 99, 235, 0.25) 0px 4px 12px`。
- Toast：1440 和 390 下在顶部，不与发送按钮重叠。
- 字号：六页所有可见文字的字号都在阶梯内（11、12、13、14、15、16、17、18、20、24、26、30、36px）。头像：数字员工为圆角方形，人为圆形。侧栏任务列表有渐隐遮罩，停止和失败的运行标记形状不同。
- HTML 预览：基础样式在沙箱文档内，位于 CSP 之后。

焦点顺序（1440）：

- 定时任务页，按"跳到主要内容"后：搜索框 → 新建定时任务 → 计划列表页签 → 页签面板 → 三个 KPI 说明按钮 → 筛选（全部、进行中、已暂停）→ 第一个计划标题 → 暂停开关。不跳过时，侧栏有 38 个焦点（搜索、收起侧栏、新建任务、四个导航、每个任务行及其菜单按钮、账号菜单）。
- 首页：跳过链接之后依次为搜索、收起侧栏、新建任务、四个导航，然后是每个任务行和它的菜单按钮，再到页面内容。

对比度（页面内按背景逐层合成后计算；颜色由 1px canvas 解析，`color-mix` 产生的 `oklab()` 也按页面实际合成。徽标五种色调按 `status-badge.tsx` 的类名逐一套在执行记录的徽标上测量，演示数据里没有的状态也覆盖）：

| 元素 | 前景 / 背景（浅色） | 字号 | 浅色 | 暗色 | 要求 |
| --- | --- | --- | --- | --- | --- |
| 发送按钮禁用 | #475569 / #EFF4FA | 14px 500 | 6.85 | — | 4.5 |
| 发送按钮可用 | #FFFFFF / #2563EB | 14px 500 | 5.17 | — | 4.5 |
| 徽标钴蓝（运行中） | #1D4ED8 / #E9EFFD | 11px 400 | 5.82（改前约 4.49） | 6.28 | 4.5 |
| 徽标天蓝（成功） | #0369A1 / #E5F2F9 | 11px 400 | 5.20 | 9.08 | 4.5 |
| 徽标琥珀（已错过） | #92400E / #F9EBDA | 11px 400 | 6.05（改前 4.29） | 9.69 | 4.5 |
| 徽标红（失败） | #C10007 / #FCE5E6 | 11px 400 | 5.35（改前 3.97） | 5.49 | 4.5 |
| 徽标灰 | #475569 / #EFF4FA | 11px 400 | 6.85 | 5.71 | 4.5 |
| 执行记录原因 | #475569 / #FFFFFF | 12px 400 | 7.58 | 6.96 | 4.5 |
| KPI 数值（钴蓝 / 天蓝 / 琥珀） | #2563EB、#0284C7、#D97706 / #FFFFFF | 26px 700 | 5.17 / 4.10 / 3.19 | — | 3（大字） |
| KPI 标题、计划卡次要文字 | #475569 / #FFFFFF | 14px 400 | 7.58 | — | 4.5 |
| 侧栏分组标题 | #475569 / #F4F7FB | 12px 500 | 7.05 | 7.46 | 4.5 |

琥珀色 #D97706 在 KPI 上为 26px 粗体，3.19 满足大字的 3:1；小字的琥珀用 #92400E。暗色只测了执行记录页（把 `.dark` 加到根元素后测量），"—"为未测。

检查结果（开发容器，最终代码）：`pnpm build`（含 `tsc`）通过；eslint 0 错（36 条警告）；本轮改动文件 prettier 检查通过；单元测试 364/364；`check-i18n` 一致；细节脚本 56/56；wb4 套件 162/162；wb5 过程脚本 66/66；全量 e2e 466/466。对话框修复前，全量 e2e 两次 465/466、跑到 `entity-loading` 为止的前缀一次 151/152，都失败在 `entity-loading.spec.ts:297`，原因和修复见上文。

未验证项：

- 触屏只用 Playwright 的触屏模拟验证，没有在真机或平板上点按。
- 读屏只核对了说明按钮的 `aria-label` 和状态的读屏文字存在，没有用读屏软件实听。
- 能力有数据时的计数和说明只用模拟接口验证；演示 Core 的执行器不可用，真实能力接口返回 422。
- 运行中的状态（含减弱动效下）来自回放，没有用真实模型跑新任务。
- 暗色主题的对比度只测了执行记录页的徽标、原因文字和侧栏分组标题，其余页面未测。
- Toast 移到顶部、未写时长的过渡改用 `ease-standard` 对管理端是全站变化，管理端只靠 e2e 覆盖，没有逐页截图。

### 第 5 批：全局清理和窄屏适配（2026-12-09）

范围：删除旧组件和重复实现，统一主题 token，修窄屏布局。扩展市场页不改版：去品牌后 `space.enabled` 默认关闭，客户看不到上游市场（见 `branding.md`）。

改动：

- 死代码：删除旧卡片 `bot-card/`、`kb-card/`、`pipeline-card/`、`PluginCardComponent.tsx` 和它们的 css，页面级旧 css（`botConfig`、`knowledgeBase`、`pipelineConfig`、`createCartComponent`），Next.js 残留 `app/page.tsx`、`app/home/loading.tsx`，以及 `FeedbackPopover`、`N8nAuthFormComponent`、`MessageDetailsCard`、`kb-form/ChooseEntity.ts`、`TagsFilter`、`infra/entities/workflow/index.ts`、`QrCodeLoginDialog.tsx.back`。只有测试还在引用的 `BoxScopeContext.ts`、`monitoring/utils/callLinks.ts`、`N8nAuthFieldVisibility.ts` 保留，要删需连同对应测试一起删。
- 一个空态：`components/page/empty-state.tsx` 换成原工作台基于 shadcn `empty` 的组件（图标、标题可选，`failed`、`compact`），工作台副本删除；实体列表、插件列表、定时任务页、员工各标签页和工作台都用它。定时任务页的搜索、加载和空态改用 `PageSearch`、`EntityLoadState`、`EmptyState`，工具栏在窄屏换行；员工各标签页的加载和空文字同样替换。
- 主题 token：上游蓝 `#2288ee` 改为 `primary`（选中态为 `border-primary/50 bg-primary/5`），Select 触发器等写死的白底和深色底删除，流水线监控页的灰色系、插件市场卡片、安装进度对话框改用 `card`、`muted`、`foreground`；仪表盘图表改用 `--chart-*` 和 `--destructive`：令牌用量的输入为钴蓝、输出为石板灰（两种蓝相邻难分），反馈卡的"成功"和上升趋势取执行记录徽标的成功色 `--info-foreground`（主题不设绿色 token）。复查后补：上传文件卡片原为近黑底（浅色主题下文件名看不清）改为 `bg-muted`，知识库上传区、MCP 日志、插件说明、技能表单、文档状态徽标、图片预览关闭按钮、表情选择器和注册、重置密码、邀请、选择工作区、Space 回调等入口页的灰色系改为 token。保留的固定颜色：二维码白底、图片预览里给透明图片垫底的白色、创建向导进度条的 `bg-white/20`、artifact iframe、云套餐 logo 底板、仿微信预览、表示状态的红绿琥珀与"已取消"的石板色、工作流 DATA 分类的 zinc 配色、引导浮层暗色底、`ui/toggle` 原件。`workflows/lib/ports.ts` 的端口色保留十六进制：代码在颜色后拼接透明度后缀。
- 窄屏：`ui/alert-dialog` 在手机上两侧留边；`ui/dialog` 基础样式限高并可滚动；写了 `max-w-2xl` 的 8 个对话框改为 `sm:max-w-2xl`，调试对话框改为 `sm:` 起限宽；MCP、技能表单和插件详情的左右分栏改用容器查询（`@container/<name>`），助手面板打开时也按内容区宽度切换；两处页面去掉与布局重复的内边距，手写页头改用 `PageHeader`；机器人管理员表格改用 `ui/table`。
- 数字员工页（同日先行合入 `5e2ccf406`）：配置栏 `Pane` 是尺寸容器，定时任务行、角色和工具统计网格按容器宽度排版；渠道页按钮可换行。

检查结果（开发容器）：`tsc` 通过；`check-i18n` 一致；单元测试全部通过；改动文件 prettier 通过、eslint 0 错；全量 e2e 507/507。截图 `AsBot-handoff/design/baseline/b5/`：`pages/` 下 11 个管理页 × 1440/1024/390 共 33 张，每张测得页面横向溢出为 0；`channels-fix/` 下数字员工三个标签页 1024/390 的截图，按钮无裁切。

未验证项：

- 暗色主题只靠 token 推断，没有逐页截图核对对比度（第 6 批已逐页测量）。
- 对话框基础样式可滚动后，内容超长的对话框右上角关闭按钮会随内容滚走；大多数长对话框自带内部滚动，不受影响。
- 插件市场主体（`PluginMarketComponent.tsx`）仍有 `container mx-auto px-3` 和写死的"加载中..."，市场默认关闭，本批未改。

已确认（2026-12-09）：`components/third_party/README.md` 记录的 nav-group、page-header、entity-card 来自 shadcn-admin（satnaing，MIT），自第 1 批起使用，保留。来源表 S5 已补上。

### 第 6 批：暗色主题和对比度（2026-12-09）

范围：管理端 30 个页面（列表页、数字员工五个标签、机器人和处理器的配置与日志、设置六个分区）在浅色和暗色下逐页测量文字对比度，在 1024/390 下测溢出和被裁切的控件；修测出的问题，并把第 5 批之后仍写死的 Tailwind 调色板颜色换成 token。测量用开发容器里的 Playwright 加模拟接口：每个有直接文字的可见元素，取其文字色与身后实际绘制的底色（逐层合成半透明底色，颜色经 canvas 换算，覆盖 oklch）计算 WCAG 对比度，小字要求 4.5:1、大字 3:1；禁用元素和渐变底跳过。

测出的问题：

- 暗色主按钮：钴蓝 `#3b82f6` 上的白字为 3.68:1，所有"新建""保存"按钮和头像不达标。
- 浅色必填星号 `text-red-500` 为 3.81:1；暗色定时任务标签页的计数徽标为 4.31:1。
- 员工表格 8 列，1024 宽时"查看任务""开号"等操作在横向滚动区右侧之外。
- 机器人连接方式的选中卡片在暗色下是 `ui/toggle` 写死的 `slate-700` 底，卡内说明文字 4.04:1。

改动：

- `global.css`：暗色 `--primary-foreground`、`--sidebar-primary-foreground` 改为 `#0b1120`。暗色钴蓝要同时作链接和选中文字的颜色（在深色底上 5.1:1），所以按钮文字取深色，不把钴蓝调暗；按钮上的深色字为 5.1:1。开关打开时的滑块随之变为深色，与 shadcn 原件暗色的配法一致。
- `ui/toggle`：删除上游加的 `dark:data-[state=on]:bg-slate-700 dark:data-[state=on]:text-white`，选中态在两种主题下都用 `accent`。
- 写死颜色换成 token（约 40 个文件）：品牌色用途（选中、链接、主操作、焦点环、导航图标）用 `primary`/`accent`；"运行中、安装中、连接中"等状态用 `chart-2` 浅底加 `info-foreground`（含 `ui/badge` 的 running 状态）；红色错误文字和必填星号用 `destructive`；绿色状态文字浅色取 700、暗色取 400；琥珀提示用 `warning-foreground`；"新版本"小徽标底色由 red-500 改 red-600（白字 4.8:1）。知识库文档状态徽标原为蓝底白字（完成）和黄底白字（失败，2:1 以下），改用 `Badge` 的 `status`，完成为绿、失败为红。流量图例圆点改为与曲线相同的 `chart-1`、`chart-3`。
- 危险确认按钮原写 `bg-destructive text-white`：暗色的 `destructive` 是浅红，白字看不清。9 处改为 `buttonVariants({ variant: 'destructive' })`，该变体暗色下取 `bg-destructive/60`。
- 员工表格：操作列从 640px 宽起固定在右侧（不透明底色，悬停行保持同样的浅色），其余列在它下面横向滚动；手机上整行一起滚动。

保留：Space 和扩展市场相关界面（默认关闭）、`workflows/lib/catalog.ts` 的步骤分类配色、完成页彩纸，以及第 5 批列出的固定颜色。

检查结果（开发容器）：`tsc` 通过；`check-i18n` 一致；单元测试全部通过；改动文件 prettier 通过、eslint 0 错；全量 e2e 507/507。测量脚本复跑：浅色和暗色 30 页文字对比度不达标项为 0；1024 下全部页面无溢出、无被裁切控件；390 下员工表格按设计整体横向滚动，其余页面无溢出。截图 `AsBot-handoff/design/baseline/b6/audit/`（`dark/` 为暗色 1440，`light/` 为浅色 1024/390）。

未验证项：

- 测量只覆盖页面首屏状态，打开后的对话框、菜单、悬停态和模拟数据里没有的状态（如系统状态卡的失败态）没有测量，这些位置按同一套 token 推断。
- 处理器运行日志、成员、模型三页在共享的模拟接口下进错误页（接口返回空对象），测量时在脚本里补了空列表才测到，共享测试夹具未改。
- 员工端工作台未在本批复测；它用同一组 token，暗色主按钮的改动同样作用于工作台。
- 暗色 `text-primary` 放在 `muted` 底上约 4.0:1；本批改动中没有小字落在这种底上，今后新增时需注意。

补测（同日，合入后）：同一测量方法再测两处。打开后的界面（模拟接口，1440，两种主题）：侧栏"新建"菜单、账号菜单、新建定时任务、新建数字员工、添加渠道、数字员工"更多"菜单、批量开号、开号、部门下拉、机器人"添加行为"菜单、删除机器人确认、技能添加、成员邀请，只测弹出层内的文字，不达标项为 0。员工端工作台（开发栈真实数据，演示员工登录）：首页、带工具调用的任务、数字员工列表与详情、定时任务、文件，在两种主题、1440/390 下不达标项为 0，无溢出、无被裁切控件；账号菜单和设置对话框两种主题均为 0。截图 `AsBot-handoff/design/baseline/b7/`。悬停态、输入框占位文字、Toast 仍未测量。

### 第 7 批：运行日志的共用零件（2026-12-09）

起因是数字员工页"运行日志"的两条反馈：运行记录列表随记录数变长，撑出窗口；这一块是否复用了系统的设计、组件和布局。

查到的问题：

- Agent 运行日志靠 `flex-1` 取高度，数字员工页包它的页签面板不是 flex 列，高度链在这一层断开。1440×900、60 条记录时列表高 6675px。
- "左列表 + 右详情"版式有两份：`AgentMonitoringTab` 和 `ConversationTurnList`。列表圆角是 6px 和 12px，行内边距是 16px 和 12px，栏间距是 24px 和 20px。
- 空和加载状态各写一套：Agent 运行日志是纯文字，Chat 运行日志是 `LoadingSpinner` 和 64px 图标加文字。
- Chat 运行日志的错误和模型调用状态写死 `red-*`、`green-*`，两种主题各一组。
- 页头"配置与调试 / 运行日志"下面紧跟同款胶囊页签"运行记录 / 会话"。

改动：

- `components/page/list-detail.tsx`（新）：`ListDetail`、`ListDetailList`、`ListDetailItem`、`ListDetailPane`。列表圆角 12px，行内边距 16px，栏间距 24px；行是 ghost 按钮，选中行左侧 2px 钴蓝边加浅钴蓝底，焦点环画在行内（列表滚动时外侧的环会被裁掉）。`AgentMonitoringTab` 和 `ConversationTurnList` 改用它；对话轮次的行由 `div role="button"` 改为按钮。
- 高度：`ListDetail` 和 Agent 运行日志同时带 `h-full` 和 `flex-1`，宿主是 flex 列或定高容器都能取到高度，数字员工页的页签面板不必是 flex 列。
- 空与加载：两份运行日志改用 `EntityLoadState` 和 `EmptyState compact`，包括"没有执行步骤"和数字员工还没有处理器时的提示。Agent 没有运行时整块显示一个空状态（`ListDetail` 的 `empty`），不再是空列表加空白详情。
- 颜色：Chat 运行日志的错误数、错误卡和模型调用错误改用 `destructive`，模型调用状态改用 `Badge status`。红字不放在红底上：浅色下 `destructive` 在 `destructive/5` 上是 4.36:1，在 `destructive/10` 上是 3.97:1。错误卡只留红色描边；展开后的错误信息是 `muted` 块上的正文色，与旁边的堆栈块相同。
- 页签：数字员工页的"运行记录 / 会话"改为 `line` 页签，与员工与部门页相同。
- 测试：`digital-employees.spec.ts` 新增一条，60 条运行记录时列表在卡片内滚动，卡片不超出 1440×900 的窗口，第二层页签是 `line`。

保留：

- 插件处理器和命令处理器的运行日志（`PluginProcessorDetailContent`、`CommandProcessorDetailContent` 加 `ProcessorRunList`）是同一版式的另外两份，列表圆角 8px，本批没有迁移到 `ListDetail`。
- "会话"页签（`BotSessionMonitor`）的空状态仍是纯文字，状态色仍是固定的红绿色值。
- 仪表盘的页签用自己的 `TabState`（骨架行和居中文字）。
- Chat 运行日志内部的"消息记录 / 错误日志 / 模型调用"仍是胶囊页签。
- 行悬停沿用 ghost 按钮：`accent` 底和 `accent-foreground` 字。

检查结果（开发容器，模拟接口）：`tsc` 通过；`check-i18n` 一致；单元测试全部通过；改动文件 prettier 通过、eslint 0 错。尺寸：60 条运行记录时列表高度在 1280×720、1440×900、1920×1080 下为 387、567、747px，内容高 6419px，卡片不滚动且底边在窗口内；把宿主面板改成普通块后数值相同；900×800 下列表限高 286px，整页滚动。对比度：Agent 运行日志（有数据、加载中、无运行、无步骤、会话页签）、Chat 运行日志（消息、无步骤、展开的错误、模型调用、空、无错误）和没有处理器的提示在两种主题下共 24 个状态，不达标项为 0。全量 e2e 516 条中 515 条通过；失败的 1 条是 `employee-roles.spec.ts:93`（机器人的员工页签期望"Not granted"，实际是"No access"），在本批之前的提交 `c5adea4c3` 上同样失败，与本批无关。

未验证项：

- 只用模拟接口检查；真实数据在部署后的页面上看。
- 窄屏只测了 900×800，390px 没有测。
- 悬停行的文字对比度没有逐状态测量。
