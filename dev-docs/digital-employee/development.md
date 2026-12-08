# AsBot 开发说明

读者：在 AsBot 仓库上开发的人和代码代理。LangBot 本身的开发规范仍以仓库根目录的 `AGENTS.md`、`ARCHITECTURE.md` 为准，这里只写 AsBot 特有的部分。

## 这个仓库是什么

AsBot 是 [LangBot](https://github.com/langbot-app/LangBot) 的 fork，在它上面做数字员工中台和管理平台：每家客户随 MES 私有化部署一套，平台以内嵌页接入 MES，通过 MCP 读写业务系统。一期只做一条闭环，范围和对接约定见[一期 MES 接入规格](phase-1-mes-integration.md)；员工自己配置的个人助手见[个人助手设计](personal-assistant.md)。

仓库在 GitHub 上是公开的。凭据、服务器地址、CI 和运维脚本都不进仓库：它们在开发容器的 `~/devbox/` 下，本机另有一份备份和交接资料（`E:\dev\AsBot-handoff`，见其中的 README）。

## 代码在两处，用 Mutagen 双向同步

| 位置 | 做什么 |
| --- | --- |
| 本机 `E:\dev\AsBot` | 用编辑器读和改代码 |
| 开发容器 `~/devbox/dev/AsBot`（本机 SSH 别名 `asbot-dev`） | 安装依赖、运行服务、跑测试、git 提交和推送 |

- 两边都能改，保存后几秒内同步到另一边。两边同时改了同一个文件时，Mutagen 不覆盖任何一边，冲突列在 `mutagen sync list asbot` 里，需要手动处理。
- `.git` 不同步，两边各有各的仓库。提交只在容器里做；本机的 git 只用来对齐容器和推 GitHub（见[同步到 GitHub](#同步到-github)）。
- 本机不装依赖、不跑服务。本机现有的 `.venv`、`node_modules` 只给编辑器做补全，删掉不影响开发。
- 换行用 LF。
- 以下路径不同步，两边各自生成：依赖和缓存（`.venv`、`node_modules`、`__pycache__`、`.pytest_cache`、`.ruff_cache` 等）、运行数据 `/data`、构建产物（`/web/dist`、`/dist`、`/build`）、`*.log`、`/.qa`、模拟 MES 的私钥，以及 `/CLAUDE.md`（仓库里是指向 `AGENTS.md` 的符号链接，Windows 上不同步）。新文件要两边都有，就不要放在这些路径下。
- 文件权限：本机看到的是 0600/0700，同步到容器统一成 0644/0755。两边仓库都设了 `core.filemode false`，git 不把权限差异当成改动；脚本需要可执行位时用 `git update-index --chmod=+x <file>` 记录。

本机常用：

```powershell
mutagen sync list asbot     # 同步状态和冲突
mutagen sync flush asbot    # 立即同步一次
```

## 开发服务

容器里的 `~/devbox/dev.sh` 管理一套开发栈（tmux 会话 `asbot-dev`），和 CI 部署的那套互不影响：

| 窗口 | 服务 | 端口 |
| --- | --- | --- |
| `rt` | Plugin Runtime | 5402、5403 |
| `core` | LangBot Core | 5310 |
| `web` | Vite 开发服务器，API 代理到 5310 | 127.0.0.1:3000 |
| `llm` | 模拟 LLM（`tools.runners.mock_llm`） | 18082 |
| `mes` | 模拟 MES（`examples/bizsystem/mock_mes.py`） | 127.0.0.1:8931 |

```bash
~/devbox/dev.sh start            # 启动全部窗口
~/devbox/dev.sh status           # 各窗口状态和健康检查
~/devbox/dev.sh restart core     # 改了后端代码后重启 Core
~/devbox/dev.sh logs core 100    # 最近 100 行日志
~/devbox/dev.sh e2e              # 对开发栈跑一期闭环的端到端检查
~/devbox/dev.sh reset-data       # 删除开发数据，下次 start 重新从部署复制
```

第一次 `start` 会从部署复制管理员账号、演示机器人和已安装的 LocalAgent，再把其中的 MCP 和模型地址改指开发用的模拟服务。部署的演示 Agent 自 2026-12-05 起用真实模型，模型地址不指向模拟 LLM，所以之后复制出来的开发数据也调用真实模型，会消耗令牌。在本机浏览器里打开开发栈要走 SSH 端口转发：

```powershell
ssh -N -L 3000:127.0.0.1:3000 -L 8931:127.0.0.1:8931 asbot-dev
```

然后访问 `http://127.0.0.1:3000`（WebUI）和 `http://127.0.0.1:8931`（模拟 MES）。

容器里执行联网命令前先 `unset http_proxy https_proxy HTTP_PROXY HTTPS_PROXY all_proxy ALL_PROXY`；运行 pnpm 时加 `npm_config_registry=https://registry.npmmirror.com/`。

部署栈（tmux 会话 `asbot`，代码在 `/workspace`）只由 CI 更新，不要手动改。

## 提交和 CI

在容器开发副本里从 `master` 拉短分支开发、提交，然后合回 `master` 推送：

```bash
git checkout master
git merge --ff-only <branch> && git branch -d <branch>
git push origin master
```

容器里的 `origin` 是裸库 `/srv/git/AsBot.git`。推送 `master` 会触发 CI，日志实时回显到推送的终端；Ctrl-C 只停止回显，CI 在服务器上继续执行。多次推送排队执行。CI 在部署目录依次执行：

1. 准备：部署目录有未提交改动就拒绝；按改动同步依赖（`uv sync --frozen`、`pnpm install --frozen-lockfile`）。
2. 静态检查：ruff check/format，`module_graph` 和存储边界门禁。
3. WebUI（改了 `web/` 才跑）：`tsc`、i18n 检查、node 单测、对改动文件跑 eslint。
4. pytest：`tools/ci_core_tests.py` 按改动选用例，另跑 security suite；改了 `tools/` 再跑 `tools/tests`。
5. 安全扫描：gitleaks 扫本次推送的提交；bandit 扫改动的源码，只拦高危；pip-audit 和 pnpm audit 只报告，不拦。
6. 部署：vite build，替换 WebUI，按改动重启服务，等待健康检查。
7. e2e：对部署栈跑一期闭环。演示 Agent 用真实模型，每次消耗少量令牌；模型的回答不固定，e2e 失败时先看日志里的模型回复和调用的工具，确认是不是模型没有调用 `create_iqc_draft`。

日志最后一行是结果：`CI PASS`；检查阶段失败是 `CI FAIL(<阶段>) 未部署`；部署或 e2e 失败会回滚到上一个提交，显示 `CI FAIL(<阶段>) 已回滚`。最近一次结果在 `~/devbox/ci/last.json`，日志在 `~/devbox/ci/logs/`。

### 同步到 GitHub

CI 通过后在本机执行：

```powershell
git fetch devbox master
git reset --mixed devbox/master   # 工作区已由 Mutagen 同步，只移动本机分支指针
git status                        # 应当干净；有差异先查同步状态
git push origin master
```

本机的 `devbox` remote 指向容器里的裸库，`origin` 是 GitHub。

## 跟进上游 LangBot

fork 点是上游的 `a24d9644a`（2026-12-03）。本机和容器的仓库都有只读的 `upstream` remote（push 地址设为 `DISABLE`）：

```bash
git log --oneline master..upstream/master     # 上游有哪些新提交
git diff --stat upstream/master...master      # 我们相对上游的全部改动
```

合并上游在容器开发副本里做，合并后照常走 CI：

```bash
unset http_proxy https_proxy HTTP_PROXY HTTPS_PROXY all_proxy ALL_PROXY
git fetch upstream master --no-tags
git checkout -b merge/upstream-$(date +%Y%m%d) master
git merge upstream/master
# 解决冲突，跑受影响的测试，再按“提交和 CI”合回 master 并推送
```

冲突会出在我们改过的上游文件上：

| 改动 | 涉及的上游文件 |
| --- | --- |
| 关闭遥测和问卷 | `pkg/telemetry/`、`pkg/survey/manager.py`、`templates/config.yaml`、`docs/*/deploy/settings.mdx`、`packaging/fnos/LICENSE` 和相关单测 |
| 业务系统内嵌适配器的登记 | `pkg/platform/proactive.py`、`docs/docs.json`、`docs/*/usage/platforms/readme.mdx`、适配器索引 |
| MCP 传调用者身份 | `pkg/provider/tools/loaders/mcp.py`、`pkg/plugin/handler.py`、WebUI `MCPForm.tsx`、`web/src/app/infra/entities/api/index.ts`、`docs/*/usage/mcp/readme.mdx` |
| 内嵌对话页的入口 | `web/src/router.tsx`、`web/src/main.tsx`、`web/src/i18n/locales/` 的 8 个文件 |
| 员工登记和角色授权（见 [employee-roles.md](employee-roles.md)） | `pkg/api/http/service/bot.py`、`pkg/api/http/controller/groups/platform/bots.py`、`pkg/api/application/service_operations.py` 和 `operation_docs.py`、`pkg/persistence/tenant_uow.py` 和 `mgr.py`、WebUI `BotDetailContent.tsx`、`BackendClient.ts`、`web/src/app/infra/entities/api/index.ts`、`web/src/i18n/locales/` 的 8 个文件 |
| 员工个人助手 | `pkg/provider/tools/loaders/mcp.py`、`pkg/api/http/service/monitoring.py` 和 `bot.py`、`pkg/api/application/operation_docs.py`（以及据它生成的 `sdk/src/langbot_plugin/api/proxies/workspace_domains.py`，冲突时重新生成）、`pkg/core/app.py`、`pkg/core/stages/build_app.py`、`pkg/persistence/tenant_uow.py` 和 `mgr.py`、`pkg/i18n/locales/` 的 8 个文件、WebUI `router.tsx`、`web/src/app/infra/entities/api/index.ts`、`web/src/i18n/locales/` 的 8 个文件 |
| 统一外壳（见 [unified-shell.md](unified-shell.md)） | WebUI `HomeSidebar.tsx`、`sidbarConfigList.tsx`、`SettingsDialog.tsx`、`home/layout.tsx`、`login/page.tsx`、`router.tsx`，`home/` 下 `bots`、`agents`、`knowledge`、`plugin-pages`、`pipelines`、`workflows`、`mcp`、`plugins`、`monitoring`、`schedules` 的 `page.tsx`，`web/src/i18n/locales/` 的 8 个文件，`web/tests/e2e/` 里依赖侧栏的用例 |
| 依赖升级 | `web/package.json`、`web/pnpm-lock.yaml` |
| 公众号签名的 SHA1 标注 `# nosec B324`（微信协议规定 SHA1；上游改到这个文件时，CI 的 bandit 会扫到它） | `src/langbot/libs/official_account_api/api.py` |
| 产品去品牌（见 [branding.md](branding.md) 的 A 部分；界面文案只在覆盖层里改，上游 locale 文件不动） | 后端：`pkg/core/stages/load_config.py`、`templates/config.yaml`、`pkg/api/` 下约 19 个文件（system、user、plugins、space、model、知识库迁移、`plugin_operations.py`、`web_operations.py`、`operation_docs.py` 等）、`pkg/plugin/connector.py`、`pkg/persistence/mgr.py`、`pkg/telemetry/`、`pkg/survey/manager.py`、`pkg/alerts/`、`pkg/cloud/quota_warning.py`、`pkg/workspace/invitation_delivery.py`、`pkg/i18n/`（含 8 个语言包）、`pkg/discover/engine.py`、`pkg/provider/`、`pkg/command/`、`pkg/platform/` 和 `libs/dingtalk_api/` 的卡片、`__main__.py`、`templates/embed/`、`pyproject.toml`。前端：`web/index.html`、`useDocumentTitle.ts`、`web/src/i18n/index.ts`、登录、注册、向导、侧栏、插件页、设置、告警和助手等页面。部署：`docker/docker-compose.yaml`、`.dockerignore`。内置插件：`plugins/KnowledgeEngine/LangRAG/` 的 `manifest.yaml` 和 `langrag.yaml`。以及相关单测和 e2e 用例。上游新增含 LangBot 的界面文案时，前端 locale 归类单测会失败，按 branding.md 的 A3 归类 |
| 文档站和仓库首页去品牌（见 [branding.md](branding.md) 的 B 部分，`docs/` 按下文处理） | `docs/` 整个目录、`README.md`；删除的 `README_*.md`、`CLA.md`、`context7.json`、`.github/workflows/cla.yml`、`.github/ISSUE_TEMPLATE/`、`res/` 里只给 README 用的图片和公告文件 |

`docs/` 是 AsBot 自有的文档，合并上游时不跟随上游：

- 冲突一律保留我们的版本（`git checkout --ours -- docs/`）；上游改了、我们已删除的页面会报 modify/delete 冲突，用 `git rm` 保持删除。
- 上游新增的文档文件不会冲突、会直接出现在合并结果里，合并后用 `git diff --name-status --diff-filter=A master -- docs/` 找出来，默认删除。
- 确实需要的上游文档改动（例如新功能的配置说明）手工移植到对应页面，按 AsBot 的口径改写，zh/en/ja 同步，新页面同时加进 `docs/docs.json`。
- 移植后运行 `python3 scripts/gates/check_brand.py`，它检查 `docs/{zh,en,ja}` 和 `README.md` 里正文的 LangBot 和上游网址。
- 仓库首页文件同理：`README.md` 保留我们的版本；我们删除的 `README_*.md`、`CLA.md` 等文件被上游改动时，用 `git rm` 保持删除。

我们新增的部分上游没有，不会冲突：`pkg/platform/adapters/bizsystem/`、`pkg/entity/persistence/bizsystem.py`、`pkg/api/http/service/bizsystem_assistant.py`、`pkg/pipeline/ratelimit/assistant_quota.py`、`docs/*/usage/platforms/bizsystem.mdx`、`web/src/app/embed/`、`web/src/app/home/bots/components/bot-employees/`、`web/tests/unit/`、`examples/bizsystem/`、`dev-docs/digital-employee/`。

数据库迁移和上游共用一条 Alembic 链：我们的 `0067_bizsystem_employees` 接在上游的 `0066_workflow_last_wait` 后面，`0068_bizsystem_assistants` 再接在 0067 后面。上游以后新增的迁移也会接在 0066 后面，合并后就有两个 head，Core 启动时升级到 `head` 会失败。合并上游后在容器里跑下面的测试，报两个 head 时照 `0007_merge_agent_mcp_heads.py` 的写法加一个只合并、不改表的迁移：

```bash
uv run pytest tests/integration/persistence/test_migrations.py -q -k one_head
```

上游的 `plugins/`、`sdk/`、`skills/`、`docs/`、`packaging/`、`pkg/platform/sources/`、`.github/workflows/` 等目录保留不删：删了每次合并上游都会冲突，测试和 CI 也引用它们。GitHub 上这个 fork 禁用了 Actions，上游的 workflow 不会运行。