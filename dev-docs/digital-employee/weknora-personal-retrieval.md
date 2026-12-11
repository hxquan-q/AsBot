# 数字员工按个人授权检索 WeKnora

## 授权契约

定制 WeKnora 的知识库列表提供「授权 AsBot」。用户确认当前空间并勾选库。服务端要求 Web 用户以及该空间的有效成员关系，并用现有 KBPermissions 检查每个选项。每个用户在每个空间保留一份 AsBot 授权，重新生成即替换旧授权。Redis 键按用户和空间区分，值含凭据摘要、用户、空间及库清单，有效期 30 天。Redis 不可用时拒绝签发和读取。独立撤销只删除该授权。

| 入口 | 身份与行为 |
| --- | --- |
| POST、DELETE /api/v1/asbot/grant | 使用既有 Web 登录身份签发或撤销。签发请求显式指定当前空间及库。只有签发响应返回凭据。 |
| GET /api/v1/asbot/read/knowledge-bases | 只接受个人授权。每次检查凭据时效、用户状态、成员关系和库读取权限，再返回当前交集中的 ID 和名称。 |
| POST /api/v1/asbot/read/knowledge-search | 同一身份，每次只搜索一个仍可读的已选库，调用既有 SessionService.SearchKnowledge。返回内容限制在原文、分数及来源标识。任一结果不属于所选库，整批拒收。 |

## AsBot 绑定和运行

在业务系统内嵌适配器配置固定 HTTPS 来源。数字员工对话的个人知识库表单使用既有宿主令牌和员工分配检查。凭据经服务端试读后加密写入现有工作区 BinaryStorage。存储槽区分工作区、数字员工和员工，解密密钥同时绑定服务地址。员工输入不决定网络目的地。HTTP 客户端校验证书，禁用自动跳转和代理环境；运营方需将内部 CA 加入信任链。

员工选库后，原文检索和模型回答均通过正式数字员工 Agent 的消息准入、运行、交付与会话历史。适配器调用受当前员工授权的接口，按 KnowledgeEngine 的 RetrievalResponse 映射命中。Host 在路由跟踪范围内检查所选 Runner 声明的 personal_library_answers 能力。缺少能力会产生失败记录，个人证据不会交给该 Runner。内置 LocalAgent 从 0.2.21 开始支持；别名或其他受信 Runner 需要实现同一契约。

原文模式的运行不获准调用任何模型。用户另行同意后，Host 将模型权限缩小到管理员配置与本次运行授权的交集，LocalAgent 只调用自己的已授权主模型，验证陈述引用并从原结果补全来源。两个模式都不授予其他库、工具或存储。两种个人库轮次均写入员工可见历史；Runner 分页、搜索和普通模型历史在数据库查询时排除这些行，后续生成和压缩摘要均看不到本轮问题、原文或来源。当前端宿主轮换令牌时，个人操作先向服务端确认仍为页面所示员工，换号会清空当前页面状态；服务端再次检查预期员工与验签身份。

运行凭据不会进入 Runner、提示、聊天或源码。受授权的片段会发往选定模型，生成的回答沿正常会话路径交付与记录。授权撤销约束后续读取；已经交付的回答仍受 AsBot 原有会话访问规则约束。目前通过 ID 追溯来源，未提供原文预览链接。

## 实现与验收入口

- WeKnora 的注册和 ACL 在 internal/router/asbot_grants.go，源端界面在 frontend/src/views/knowledge/AsBotGrant.vue。TestAsBotGrantLifecycle 使用合成用户、空间和搜索结果检验签发、替换、过期、共享权限丢失、撤销和写操作拒绝。
- AsBot 的绑定在 src/langbot/pkg/api/http/service/personal_knowledge.py，检索映射在 src/langbot/libs/weknora_api/personal_retrieval.py。对话入口为 /embed/chat/<bot_uuid>，相关服务端路由在 bizsystem/adapter.py，生成及引用校验在 LocalAgent/pkg/personal_knowledge.py。
- 跨进程验收要求匹配源码的 Go router 测试二进制。将 ASBOT_WEKNORA_TEST_BINARY 指向该二进制；非默认安装路径下通过 JIEBA_DICT_DIR 指定其配套分词词典。测试只在回环地址建立临时 TLS 测试服务。
- 独立门禁为 `pytest --required-suite personal_weknora -v --junitxml=personal-weknora.xml`。它必须执行 `weknora_personal_binding` 和 `weknora_chat_retrieval` 两个契约，缺少可执行测试服务立即失败。仅需协议单测时运行 `pytest tests/unit_tests/rag/test_weknora_personal_retrieval.py`。
- 私有 WeKnora 仓库的「Personal grant cross-product contract」job 从本次检出的 Go 源码构建合成服务二进制，设置对应词典路径，并对配置的 AsBot 提交运行上述强制套件。基础设施需提供隔离 runner 标签 `asbot-devbox-isolated`、公开 AsBot 仓库名和完整提交 SHA。代码未发布时，在本地独立 devbox 工作副本验证同一契约。
- 用户入口及配置步骤见 [业务系统内嵌](../../docs/zh/usage/platforms/bizsystem.mdx)。线上现有镜像不包含本次改动。

## 隔离验收记录

修正后的 AsBot 候选在主线 `5a505bc05be1a65f7abb6b4438e1c4b8619f2b0d` 的独立 devbox 副本验收。使用合成用户、临时 TLS 服务、隔离 SQLite、独立 Plugin Runtime 和合成模型。两项必跑契约均通过，覆盖换号绑定拒绝、加密存储、原文与模型回答写入历史、范围外的库、撤权及关联文档与片段。缺二进制的负向运行以 pytest 配置错误退出。

- LocalAgent 目录版本为 0.2.21。扩展详情和内置目录使用当前工作区已安装版本与随实例交付的目录版本判断升级。原 0.2.20 将内置安装和上传均记为 LOCAL；对无来源标记的旧包，只有全部文件名和内容与已知官方包相同才提供内置升级。该匹配证明包内容相同，不能还原当时用户点击的安装入口。新安装记录来源，用户上传、市场、GitHub 和调试实例不使用内置升级。升级请求始终从内置目录重新打包，保留现有安装确认和权限流程。
- 独立路由用例验证具备能力的不同标识 Runner 能接收请求，未声明能力的 Runner 在授权检索前被拒绝并留下失败记录。浏览器测试验证跨账号续签不重发绑定正文，旧草稿和历史随页面重载清空。
- 基础 Go 路由、中间件、Vue 授权组件及构建已经在原 WeKnora 隔离候选通过。源端整站类型检查在原版和候选均有同样的 36 条既有错误。新增隔离 CI 配置未在托管平台触发。
- 尚未执行真实账号读库、真实模型生成质量或线上部署验收。

## 改动前的版本证据

以下为原版契约，本次个人授权使用上文章节中的专用路由。

公开前端脚本中的命令面板通过 `GET /api/v1/knowledge-bases` 列库，向 `POST /api/v1/knowledge-search` 传 `query` 和 `knowledge_base_ids`。前端读取 `success/data`，从命中取 `knowledge_base_id`、`knowledge_id`、`id`、`knowledge_title`、`knowledge_filename` 和 `content`。以上是客户端消费格式，尚无授权账号的成功响应样本。

前端与配套后端的镜像标签均为 `allstar-1d26371a2`，同一部署开发容器内的源码 HEAD 为 `1d26371a2799c6539b07061072a9881cecd24e9a`。以下位置均指该提交的源码。版本匹配依据为两个标签和源码提交，尚无独立的二进制构建证明。

| 核对项 | 源码结论 | 位置 |
| --- | --- | --- |
| 个人登录 | Web 用户通过本地登录或外部 IdP 的 OIDC 流程取得 WeKnora 登录会话。OIDC 回调由 WeKnora 消费，产生自己的前端登录结果。公开认证路由未提供面向 AsBot 的授权码交换、设备授权或个人访问令牌签发。 | `internal/router/routes_auth_tenant.go:350`，`internal/handler/auth.go:520` |
| 登录有效期 | access token 有效期 24 小时，refresh token 有效期 7 天。服务端校验令牌记录的撤销状态，刷新轮换 refresh token。用户登出会撤销该账号的全部会话。 | `internal/application/service/user.go:1422`、`:1625`、`:1789`，`internal/handler/auth.go:649` |
| 空间和库 | 用户 JWT 解析成 Web 用户，服务端按目标空间检查可访问性并解析角色。直接列库按当前空间列出自有库；跨空间共享库另走 `GET /api/v1/shared-knowledge-bases`。搜索对已解析的库检查读取权限，权限不足可跳过该目标，调用方不能只靠 HTTP 状态判断命中。 | `internal/middleware/auth.go:264`，`internal/application/service/knowledgebase.go:375`，`internal/handler/organization.go:1353`，`internal/application/service/session_knowledge_qa.go:444` |
| 集成凭据 | 空间 Owner 可创建带 retrieve 能力和库范围的机器密钥，服务端检查到期和撤销。外部签名身份归属空间 API 的外部用户主体；Web 登录是另一主体。入站 MCP 的 bearer 认证对象为工作区端点，其创建和轮换需要 Admin。以上入口均无法证明原用户授予 AsBot 个人读库权限。 | `internal/router/routes_auth_tenant.go:112`，`internal/types/tenant_api_key.go:14`，`internal/application/service/tenant_api_key.go:86`，`internal/middleware/auth.go:640`，`internal/types/mcp_endpoint.go:11`，`internal/router/routes_mcp_endpoint.go:21` |
