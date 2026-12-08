# 去除上游品牌和引流

读者：维护 AsBot 的开发者和代码代理。状态：已确认（2026-12-08），全部按推荐执行：D1 自带插件包，D5 站点地址暂用占位、删除上游搜索引擎验证文件、不提交 sitemap。

本文的文件行号写于 2026-12-07。之后统一外壳（`3034883dd`）重排了侧栏、登录页和设置页，涉及这些文件的行号以当前代码为准。CI 的部署是在 `/workspace` 从源码运行，不经过 Docker 镜像，所以 A2 的自带插件在源码部署下也要可用。

## 结论

交付给客户的产品里不出现 LangBot，也不把用户引向上游：产品名改为 AsBot，上游的 Space 服务（账号登录和绑定、插件市场、模型服务、分享和上传、提示词库和工作流库、版本检查）默认关闭并隐藏入口，指向 langbot.app 文档、GitHub、Discord 和社区的链接全部删除。文档站和仓库首页一并改名、删除营销内容。

目标不是删光仓库里的 “LangBot” 字样。代码标识符、插件生态的约定和开发者资料保持原样，这样上游合并的代价可控，已安装的插件和流水线配置也不会失效。

分两部分，各自可以单独合入：

- A 产品：管理端、员工工作台、嵌入挂件、后端发出的回复、邮件和卡片、工作区助手、默认配置。
- B 文档和仓库首页：`docs/`、根目录 README 和仓库首页可见的文件。

## 决定

全部按下表的推荐执行。

| # | 问题 | 推荐 | 其他选项和代价 |
| --- | --- | --- | --- |
| D1 | 关掉插件市场后，默认 Runner LocalAgent 从哪里来。现在向导的“安装默认 Runner”（`web/src/app/wizard/page.tsx:853`）和知识引擎、解析器都从上游市场下载，关掉以后新部署无法完成初始化。 | AsBot 自带插件包：镜像构建时用 `lbp build` 把仓库内 `plugins/` 里选定的官方插件打成安装包，后端从本地安装，向导和插件页改用这份清单。清单至少有 LocalAgent，其余按实际用到的定（候选：LangRAG、GeneralParsers）。完全不连上游，内网部署可用。 | 后端仍从上游市场下载官方插件、只隐藏界面：代码最少，但每个部署都要能访问 space.langbot.app，与“默认关闭”不一致。或者由管理员手动上传安装包：不用写代码，但首次使用的向导走不通。 |
| D2 | 还没有 AsBot 的 logo。 | 用中性的文字标（“AsBot” 字样的 SVG）暂代，收到正式 logo 后只换一个文件。 | 保留 LangBot logo，品牌不完整。 |
| D3 | 版本号和插件兼容文案。插件 manifest 声明的是 LangBot 的版本区间，AsBot 报告的也是上游版本号。 | 照常显示上游版本号，写作 “AsBot 4.x”。兼容提示里的 “LangBot 版本” 改为 “平台版本”，不写成 AsBot 版本，免得和插件声明的版本对不上。 | AsBot 自己编号：插件兼容判断要另做映射，不值得。 |
| D4 | 文档和 README 里的部署方式。一键脚本 `install.sh`、`uvx langbot`、`rockchin/langbot` 镜像、docker.langbot.app 镜像源装的都是上游 LangBot。 | 只保留从本仓库源码构建的两种方式（Docker Compose 构建、源码运行）；一键脚本、uvx、上游镜像和 1Panel、宝塔、Zeabur、Railway 的页面删除。`docker/docker-compose.yaml` 改为从源码构建、镜像名改为 AsBot。 | 保留上游安装方式：装出来的是 LangBot，不成立。 |
| D5 | 文档站发布在哪个域名，或者暂不对外发布。站点地址决定 canonical、sitemap 和 robots。 | 需要你给。未定之前站点地址用占位，删除上游的搜索引擎验证文件，不提交 sitemap。 | — |
| D6 | 删除哪些文档页。 | 全部删除：集成食谱（每种语言 141 页，由脚本生成，大量 LangBot Cloud 推广）、文章、企业支持、`zh/tob`、社区页、合作商页面（302ai、newapi、ppio、胜算云、tokenpony）、发布到插件市场、认证插件、只讲上游服务的段落。 | 逐页改名保留：工作量大，内容仍是上游的营销。 |
| D7 | 文档改完以后怎么合并上游。正文改名会碰到约 800 个文件，之后上游每改一页文档都会冲突。 | `docs/` 改为 AsBot 自有：合并上游时 `docs/` 保留我们的版本，确实需要的上游文档改动手工移植。在 development.md 写明。 | 继续逐个解冲突：代价随上游文档更新持续增加。 |
| D8 | README 和仓库首页的其他文件。 | 只保留中文 `README.md`，重写为 AsBot 的介绍、从源码部署和许可证说明，末尾一行“基于 LangBot 修改，遵循 Apache License 2.0”，不带链接。删除其余 8 种语言的 README、只被 README 用到的 `res/` 图片和公告文件、`CLA.md` 和 `.github/workflows/cla.yml`（署名上游公司）、`.github/ISSUE_TEMPLATE/`（指向上游社区）、`context7.json`。 | 保留多语言 README：都要重写，没有读者。 |
| D9 | 登录和注册页底部的服务条款、隐私政策链接指向 langbot.app。 | 删除，有 AsBot 自己的页面后再加。 | — |
| D10 | 内置适配器 manifest 的标签和说明里有 “LangBot”（7 个适配器 34 行，冻结的 `sources/` 另有 8 个文件 32 行），例如 “Reverse WS — protocol endpoint connects to LangBot”。 | 在唯一的序列化出口 `discover/engine.py:195` 的 `Component.to_plain_dict()` 里把展示文本中的 “LangBot” 换成 AsBot，同时去掉 `help_links`。这是换品牌名，不是翻译，不违反 AGENTS.md 里“后端消息不做子串替换”的本意；在 ARCHITECTURE 和本文件里写明范围只限内置组件清单的展示文本。 | 逐个改 manifest：`sources/` 冻结不能改，适配器目录每次合并都可能冲突。 |

## 不改的内容

- 代码标识符：Python 包 `langbot`、`langbot_plugin`，`LANGBOT_*` 环境变量，数据库表，API 路径，localStorage 键（`langbot_language` 等），请求头 `X-LangBot-Language`，JWT 的 iss 和 aud，i18n 键名，资源文件名。
- 插件生态的约定：manifest 的 `compatibility.langbot`，作者 `langbot-team`，Runner id `plugin:langbot-team/LocalAgent/default`。改名会让已安装的插件和已保存的流水线配置失效。
- 开发者资料：`sdk/`、`plugins/`、仓库级 `skills/`、`AGENTS.md`、`ARCHITECTURE.md`、`dev-docs/`。
- 运维日志和诊断文本，例如启动日志里的 instance id、Box 冲突报错。启动横幅例外，会改。
- 许可证：`LICENSE` 和源码里的版权头。Apache-2.0 要求保留。
- `packaging/fnos`（飞牛 NAS 安装包，AsBot 不交付）和 `.github/workflows/`（这个 fork 停用了 GitHub Actions）。
- 冻结的 `platform/sources/`：旧版企业微信机器人适配器的卡片来源仍写 LangBot，新版适配器不受影响。
- 仓库外的标记：GitHub 仓库页上的 “forked from langbot-app/LangBot”，以及仓库描述和主页地址，在仓库里改不掉，见文末。

## A 产品

### A1 上游服务总开关

新配置 `space.enabled`，默认 `false`。在 `load_config.py` 的 `_RUNTIME_POLICY_DEFAULTS` 里补默认值，已有部署的 `data/config.yaml` 不用改也会关闭；环境变量 `SPACE__ENABLED=true` 可以重新打开。配置模板同步加这一项。判断写在 fork 自有的 `pkg/utils/brand.py` 里（`space_enabled(config)`），不改配置内容本身，所以打开总开关后原有的分项开关照旧生效。

总开关关闭时，后端：

| 位置 | 现状 | 改为 |
| --- | --- | --- |
| `GET /api/v1/system/info`（`controller/groups/system.py:244`） | 下发 `enable_marketplace`、`disable_models_service`、`cloud_service_url` | 新增 `space_enabled: false`；同时报告市场关闭、模型服务关闭、`cloud_service_url` 为空，前端已有的判断直接生效 |
| `GET /api/v1/user/account-info` 的 `space_login_enabled` | 有用户绑定过 Space 就为真 | 固定为假，登录页不显示 LangBot 账号按钮 |
| Space 账号路由（`controller/groups/user.py:334-580`：授权地址、回调、额度、绑定）、`space-share` 路由组、插件发布路由（`plugins.py:263-478`）、市场安装和升级路由 | 没有开关 | 返回 404 `space_disabled` |
| `SpaceService._get_space_config`（`service/space.py:61`） | 读不到配置时回退到 space.langbot.app | 抛出 `SpaceDisabled`，覆盖模型同步、推荐模型、告警邮件、额度等后台调用；调用方按“服务不可用”处理 |
| 市场下载 `connector._download_marketplace_package`（`plugin/connector.py:2450`）和 `plugin_operations._marketplace_url`（`:449`） | 安装和升级不看 `enable_marketplace` | 拒绝；知识引擎和 Runner 迁移的安装经过这里，一并拒绝 |
| 推送给 Plugin Runtime 的市场地址（`connector.py:1437`） | 发送 `space.url` | 发送空值 |
| 模型服务提供方 `write_space_model_providers`（`persistence/mgr.py:1609`） | 每次初始化都建 “LangBot Models” 一行，不看 `disable_models_service` | 不再新建。已有部署里的这一行不删，界面按 `disable_models_service` 隐藏 |
| 版本检查（`utils/version.py:31`，地址写死）、遥测、问卷 | 版本检查默认开启；遥测和问卷已默认关闭 | 全部不发 |
| 告警的 Space 发信渠道（`alerts/service.py:675`） | 只要有 SpaceService 就可用 | 不可用，只走已配置的邮件服务 |

前端以 `systemInfo.space_enabled` 为准：

- 浏览器直连 Space 的总入口 `getCloudServiceClient` / `getCloudServiceClientSync`（`web/src/app/infra/http/index.ts:96`）在关闭时直接抛错，19 个调用文件大多已经吞错；没有吞错的逐个补上。
- 隐藏的入口：登录页和注册页的 LangBot 账号按钮，账号设置的绑定行，告警面板的 Space 渠道和推广，助手的“登录 LangBot 账户”按钮，模型服务卡片和额度请求，分享到 Space，上传到 Space，提示词库，工作流模板库，版本检查（含浏览器直连 langbot.app/changelog.json）和新版本弹窗，GitHub 星数和点星弹窗，问卷弹窗，Webhook 适配器的 LangBot Cloud 推广，各处写死的市场链接（Agent 表单、插件处理器详情、机器人插件对话框、向导、知识库表单、知识引擎选择、市场卡片、工作流库对话框）。
- 插件页：现在的 `enable_marketplace` 关掉时整页显示占位，连本地上传和 GitHub 安装也一起隐藏了（`add-extension/page.tsx:178`）。改为只隐藏市场标签，保留本地上传和 GitHub 安装，并按 D1 加“内置插件”。

文档、GitHub、Discord 和社区链接与总开关无关，直接删除：侧栏用户菜单的“外部链接”组（`HomeSidebar.tsx:2568-2629`，含“功能建议”），面包屑的帮助图标（`sidbarConfigList.tsx` 的 `helpLink`），适配器文档链接（随 D10 去掉 `help_links`，前端 `getAdapterDocUrl` 自然返回空），告警、更新、认证插件和 Runner 开发的文档链接，插件市场的 issue 链接，登录页条款链接（D9），API 集成面板的 CLI 下载。

### A2 自带插件（按 D1 推荐）

- 清单放在 fork 自有文件里，例如 `asbot/bundled-plugins.txt`，每行一个 `plugins/` 下的目录。
- Dockerfile 加一步：对清单里的插件跑 `lbp build`，产物放进镜像的固定目录。`.dockerignore` 现在排除了 `plugins/`，构建阶段要单独放行这几个目录。
- 后端加一个工作区操作，从这个目录安装指定插件，复用 `/install/local` 背后的安装流程；HTTP 路由和权限同本地上传。
- 向导的“安装默认 Runner”和知识库表单在总开关关闭时改装内置包。

### A3 产品名

前端：

- 新增 `web/src/brand/`：`NAME = 'AsBot'` 和 logo（D2）。`useDocumentTitle.ts:5` 的 `APP_NAME`、`index.html` 的标题和描述、侧栏的品牌名和版本行、各处 `alt`、`SlackSetupDialog` 的默认应用名、内置工具来源标签、嵌入预览的默认标题都引用它。9 个文件的 `langbot-logo.webp` 改为从这里导入，并补 favicon。
- 文案覆盖层：`src/i18n/index.ts:25` 的 `read()` 在返回前合并 `src/brand/i18n.ts`。按键处理，不对全部文案做替换：一份产品文案键清单（57 个，加载时把其中的 LangBot 换成 AsBot），一份需要改写的键（兼容提示按 D3 改为“平台版本”，告警、助手、向导里描述上游服务的句子改写或随入口隐藏），以及 5 个值是上游网址的键置空（对应链接为空时不渲染）。8 种语言的上游 locale 文件不动，`check-i18n.mjs` 和术语单测只扫顶层文件，不受影响。
- 加一条 node 单测：任何语言里含 LangBot 的键都必须属于产品文案、改写或“随入口隐藏”三类之一。上游合并带来新的 LangBot 文案时这条测试会失败，提醒归类。

后端：

- `pkg/utils/brand.py` 提供 `NAME = 'AsBot'`。
- i18n：`t()` 对 en_US 直接返回原文，不查目录，所以覆盖要放在 `t()`（`i18n/__init__.py:147`）选目录之前和 `error_text()`（`:156`）里，按键覆盖。总开关关闭后还能看到的只有 3 个键：命令帮助“Show the LangBot version”和 2 条插件兼容提示（按 D3 改为“平台版本”）。8 种语言各写一份，放在 fork 自有文件里。
- 写死的文本改为引用 `NAME` 或删除：
  - 嵌入挂件 `templates/embed/widget.js`：删除 8 种语言的 “Powered by LangBot” 页脚，默认标题改为 AsBot，换 `templates/embed/logo.webp`。
  - 邮件：告警（`alerts/render.py`）、邀请（`workspace/invitation_delivery.py`，删除指向 langbot.app 的 logo 图片）、额度提醒（`cloud/quota_warning.py`）的主题、正文、按钮和署名。
  - 验证器 App 里显示的 TOTP 签发方（`service/totp.py:201`）和通行密钥的 RP 名称（`controller/groups/user.py:663`、`service/user.py:1173`）。已绑定的验证器条目名称不会变，只影响新绑定。
  - MCP 服务：`FastMCP(name=...)`、服务说明和 401 提示（`api/mcp/server.py:31-56`、`mount.py:33`）。
  - 飞书流式卡片页脚（`lark/stream_card.py:72`，带 utm 的 langbot.app 链接和图标）和钉钉卡片（`libs/dingtalk_api/a2ui.py`、`api.py:820`）：删除链接和 logo，文字改为 AsBot。QQ 合并转发的默认昵称、Discord 审计日志的原因文字改为 AsBot。
  - `!version` 命令的回复。
  - 发给 OpenRouter 的署名：标题改为 AsBot，删除 `HTTP-Referer: https://langbot.app`。
  - 启动横幅（`src/langbot/__main__.py`）：改为 AsBot，删除 GitHub 和文档链接。
  - `pyproject.toml` 的 `[project.urls]` 删除。
- 组件清单：按 D10 在 `to_plain_dict()` 里处理。范围只限内置组件清单（适配器等）的标签、说明和 spec 里的展示文本：把 “LangBot” 换成 AsBot，并去掉 `spec.help_links`。后端消息仍不做子串替换，ARCHITECTURE.md 的 Platform Layer 一节写明了这条例外。

### A4 工作区助手

- 系统提示 `assistant_disclosure.py:406` 改为 “You are AsBot's built-in Workspace management assistant”，并加一句：内部文档和工具说明里的 LangBot 就是本产品，对用户一律称 AsBot。这一句覆盖了技能文本、操作说明、平台工具说明里所有模型可见的 LangBot，不用逐处改上游文本。
- 删除指向 GitHub 技能目录的提示（`:560-567`）；`assistant_web.py:22` 的受信任站点 langbot.app 移除。
- 内置技能改为白名单，只保留 `langbot-mcp-ops`（`assistant_builtin_skills.py:22` 加一行过滤，不删目录，避免和上游冲突）。`langbot-docs`（由上游文档生成，含大量 Cloud 和市场内容）和 `langbot-space-ops` 不再提供；B 完成后可以用改好的文档重新生成 `langbot-docs` 并放回白名单。其余开发者技能（部署、适配器开发、测试等）不面向客户，不提供。

### A5 文档同步

AGENTS.md 要求面向用户的改动同时更新文档：`docs/{zh,en,ja}/deploy/settings.mdx` 写明 `space.enabled` 及其默认值；`bizsystem.mdx` 的帮助链接随 D10 去掉。其余文档改动放在 B。

## B 文档和仓库首页

1. B1 删页（D6）：删除页面和对应的生成脚本（`generate-recipes.mjs`、`recipes-data.mjs`、`sync-blog-articles.mjs` 及清单），同步 `docs.json` 的导航和重定向，以及断言页数和路由的文档测试（`fumapress-migration`、`fumapress-static-build`、`seo` 等）。
2. B2 站点配置：`docs.json` 的名称、logo、导航栏（去掉 langbot.app 和 GitHub 按钮）、社交图和 SEO 元信息；`press.config.tsx` 的站点名和站点地址（D5）；`robots.txt`、`sitemap-alternates.xml`、上游的搜索引擎验证文件。
3. B3 正文改名：脚本处理正文和 frontmatter 的标题、描述，规则是 `(?<![\w./-])LangBot(?![\w/-])` 加 `re.ASCII`（这样也能命中“创建LangBot容器”这类紧挨中文的写法），排除代码块、行内代码、网址、路径和标识符。改完人工看 diff。
4. B4 手工改写：讲上游服务的段落（模型服务、告警的 Space 发信、`settings.mdx` 的 `space:` 配置说明，配置键照实写、说明 AsBot 默认关闭），部署页（D4），代码示例里指向上游站点的图片地址。
5. B5 仓库首页（D8）。
6. B6 合并策略（D7）写进 `development.md` 的“跟进上游”一节；冲突表加一行，列出 A 改到的上游文件。

## 防止回退

- 前端：A3 的 locale 归类单测。
- 后端：总开关的单测（system/info 字段、Space 路由 404、市场下载被拒、模型服务提供方不新建），以及改名后的文本断言。
- 文档和 README：一个只用标准库的检查脚本 `scripts/gates/check_brand.py`，扫描 `docs/{zh,en,ja}` 和 `README.md` 里的正文 LangBot 和上游网址（langbot.app、langbot.cloud、github.com/langbot-app、discord.gg、qm.qq.com），白名单只放标识符和许可证署名。服务器 CI 的 `ci.sh` 在改动涉及 `docs/` 或 README 时运行它。fork 的 CI 现在不构建文档，这个脚本是文档唯一的门禁。

## 要同步修改的测试

- 后端断言品牌文本的测试，按新文本更新：`test_mcp_server.py:149`、`test_security_services_boundaries.py:169`、`test_workspace_alerts.py:219/228/245`、`tests/integration/api/test_workspaces.py:255`、`test_invitation_delivery.py:106`、`test_lark_eba_adapter.py:766/1101`、`test_dingtalk_api.py:44`、`tests/e2e/test_llm_request_chain.py:321`、`test_runner_plugin_runtime.py:1249`、`test_marketplace_plugin_version.py:13`、`test_certified_plugin_admission.py:260`、`test_web_operations.py:318-335`、`test_assistant_builtin_skills.py:13-55`、`test_assistant_disclosure.py:376-379`。
- 断言上游服务默认开启的测试：`test_classic_notes.py:12`（版本检查）、`tests/e2e/test_startup.py:256-259` 和 `test_persistence_manager_boundaries.py:80-85`（模型服务提供方）。改为断言总开关关闭时的行为，另加打开时的用例。
- 上游的 Playwright 用例（账号登录、邀请、模型服务计费、助手、市场等）测的是上游服务。在共用的 mock `web/tests/e2e/fixtures/langbot-api.ts` 里把 `space_enabled` 设为 `true`，这些用例照旧测上游路径。fork 的 CI 不跑 Playwright，这一项只是让它们不失效。

## 验收

全部在开发容器里进行，不在本机运行。

1. 服务器 CI 全部通过：ruff、模块依赖和存储边界检查、前端 tsc、i18n 检查、node 单测、eslint、按改动选择的 pytest、gitleaks、bandit、部署和真实模型 e2e。
2. 浏览器检查（容器里的无头 Chromium）：用默认配置分别以管理员和员工登录，走一遍登录、注册、管理端主要页面、插件页、向导、员工工作台和嵌入挂件。
   - 页面文字里没有 LangBot；
   - 网络记录里没有发往 langbot.app、*.langbot.app、langbot.cloud、github.com/langbot-app、discord.gg 的请求；
   - 登录页、侧栏、插件页和工作台的截图交给你确认。
3. 后端无外联：启动用例记录所有出站请求的主机，默认配置下启动和空闲期间都不出现上述域名。
4. 新部署的首次使用：清空数据启动，向导装上内置的 LocalAgent，建一个数字员工并完成一次真实对话。
5. B 完成后：`check_brand.py` 通过；文档的 `npm test` 和 `npm run build` 在容器里通过。容器要有 Node 24，没有就先补。

上线前要确认：开发和演示部署的数字员工没有使用 “LangBot Models” 提供的模型。如果用了，总开关关闭后会失效，要先换成自有模型提供方，或者在该部署上设 `SPACE__ENABLED=true`。

## 提交顺序

每项一个提交，在容器里提交和推送，走服务器 CI，通过后同步 GitHub：

1. `feat(brand): add an upstream services switch, off by default`（A1）
2. `feat(brand): ship bundled official plugins`（A2）
3. `feat(brand): name the product AsBot`（A3）
4. `feat(brand): rename the workspace assistant and limit its skills`（A4、A5）
5. `docs(brand): remove upstream pages and rename the docs`（B1 到 B4、B6）
6. `chore(brand): rewrite the README and remove upstream repository files`（B5）

A 改动的侧栏、登录页等外壳文件，与“统一成一个产品”的前端改造会碰到同一批文件。品牌模块、文案覆盖层和 `space_enabled` 与外壳无关；外壳先重做的话，隐藏入口的判断放进新外壳即可。

## 仓库外的事项

- GitHub 仓库页的 “forked from langbot-app/LangBot” 只能通过 GitHub Support 解除 fork 关系去掉。解除后仓库不再显示上游关系，已有的星标、issue 和 PR 不受影响。
- 仓库描述、主页地址和 topics 在 GitHub 仓库设置里改。
