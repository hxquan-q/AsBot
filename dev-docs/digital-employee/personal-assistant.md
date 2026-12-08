# 员工个人助手

读者：维护 AsBot 的开发者和代码代理。用户文档见 `docs/*/usage/platforms/bizsystem.mdx` 的“个人助手”一节，适配器契约见 [`bizsystem` 适配器记录](../event-based-agents/adapters/bizsystem.md)。

## 要解决什么

MES 员工从 MES 进入 AsBot 的助手页面，自己配置一个只属于自己的助手：接入个人微信，选公司的模型和技能，接自己的远程 MCP。管理员在 `业务系统内嵌` 机器人上打开这项能力，并给每个助手设每月令牌额度。

已确认的范围：

| 问题 | 决定 |
| --- | --- |
| 模型 | 只能选公司已配置的模型；员工看不到提供方和密钥；按助手设每月令牌额度。 |
| MCP | 只支持远程 MCP（HTTP），地址必须是公网地址。 |
| 技能 | 只能从公司技能库里选，不能上传。 |
| 渠道 | 只有个人微信（`openclaw-weixin` 适配器）。 |
| 登录 | 只经 MES：助手页面和内嵌对话页一样向外层 MES 页面要令牌。 |

本期的假设（未与客户逐条确认，改动时先确认）：

- 管理员可以在监控里看到个人助手的对话，和其他机器人一样。
- 个人助手在微信里不知道对方是 MES 的哪位员工，不能以员工身份查询 MES 业务数据（没有做 IM 身份绑定）。

## 为什么是“单工作区 + 归属表”

最初设想是每位员工一个工作区。开源版本只允许一个工作区：启动时 `ensure_singleton_workspace` 保证只有一个，`SingleWorkspacePolicy.workspace_limit=1` 拒绝再建。改这条不变量会牵动权限、配额、迁移和上游合并，所以个人助手全部建在唯一的工作区里，用归属表记录“哪位员工拥有哪些资源”，由服务层代替工作区边界做隔离。

## 组成

员工第一次在助手页面保存设置时，`BizSystemAssistantService.save` 依次创建：

1. 一条流水线，运行 LocalAgent（`plugin:langbot-team/LocalAgent/default`）：
   - 模型和系统提示词来自员工的设置；`box-enabled` 为 `false`（不跑代码、不处理文件）。
   - 阶段用 `default_stage_order`，在 `RequireRateLimitOccupancy` 之前插入 `RequireAssistantQuota`。
   - 扩展只绑定 LocalAgent、员工选的技能和员工自己的 MCP 服务器；`enable_all_*` 全部为 `false`；`workspace_operations=[]`；`allow_reminders=False`。
2. 一个 `openclaw-weixin` 机器人，`enable=False`、`token` 为空，事件绑定把私聊的 `message.received` 路由到上面的流水线。员工扫码绑定后才启用。
3. 一行 `bizsystem_assistants`，记录 `(host_bot_uuid, user_id) → (bot_uuid, pipeline_uuid)`。

中途失败会删除已建的流水线，不留下半个助手。之后再保存只改流水线的模型、提示词和技能绑定。

### 归属表（迁移 `0068_bizsystem_assistants`）

| 表 | 内容 | 约束 |
| --- | --- | --- |
| `bizsystem_assistants` | 助手：宿主机器人、员工、助手的机器人和流水线 | 每位员工在每个宿主机器人下唯一；宿主机器人、助手机器人或员工被删除时级联删除 |
| `bizsystem_assistant_mcp_servers` | 员工添加的 MCP 服务器和员工起的名字 | `server_uuid` 唯一；助手或 MCP 服务器被删除时级联删除 |
| `bizsystem_assistant_usage` | 每个助手每月的令牌用量（`YYYY-MM`，服务器本地时间） | `(assistant_id, month)` 唯一 |

三张表都按 `workspace_uuid` 登记在 `tenant_uow.py` 和 `mgr.py` 里。

## 隔离

- **身份**：助手页面的每个接口先过适配器的令牌校验和员工分配检查，再以令牌里的用户 ID 查归属表。员工只能操作自己的助手；没有助手时返回 404 `no_assistant`，宿主机器人没打开个人助手时返回 403 `assistant_disabled`。
- **上下文**：适配器把自己的执行上下文去掉 `bot_uuid` 后交给服务（`dataclasses.replace(..., bot_uuid=None)`），因为助手的机器人和流水线是同一工作区里的其他资源。
- **MCP**：员工的服务器名带前缀 `bizsystem-assistant-`（`PERSONAL_MCP_SERVER_PREFIX`）。`MCPLoader._visible` 规定：流水线绑定了具体服务器时只给它绑定的那些；“使用全部服务器”的流水线拿不到带这个前缀的服务器。所以公司流水线看不到员工的服务器，员工的流水线也只看到自己的。隔离只看名称：管理员在 MCP 列表里去掉前缀，公司流水线就能用上这个服务器；公司服务器起了带前缀的名字，公司流水线就看不到它。用户文档写明了这一点。
- **外呼地址**：添加 MCP 时用 `assert_safe_outbound_url` 拒绝内网和保留地址；它会解析域名，放在 `asyncio.to_thread` 里执行。带前缀的服务器（`RuntimeMCPSession._is_personal`）在 `_lifecycle_loop` 每次连接前再查一次，挡住添加后才改指内网的域名。重定向不用另外处理：MCP SDK（1.30）的 SSE 和 streamable HTTP 客户端不看 httpx 的 `follow_redirects`，只跟随同源重定向。检查只解析一次域名，httpx 连接时会重新解析，所以挡不住 TTL 很短的 DNS 重绑定；要彻底防住，得在连接时校验对端 IP（自定义 transport）或让这类流量走出口代理。
- **并发**：`save`、`add_mcp_server`、`delete_mcp_server` 按 `(workspace_uuid, host_bot_uuid, user_id)` 取同一把 `asyncio.Lock`，查归属到改扩展绑定在锁内完成，所以并发保存不会互相覆盖绑定，10 个服务器的上限也不会被并发添加突破。锁只在当前进程内，且不回收（每位员工每个宿主机器人一把）。
- **密钥**：员工填的请求头只写进 MCP 服务器配置，接口不返回。微信登录得到的令牌只写进机器人配置，不返回给页面。

## 令牌额度

- 记录：`MonitoringService.record_llm_call` 写完调用记录后调用 `record_usage(context, bot_id, total_tokens)`。`bot_id` 是某个助手的机器人时，按月累加（upsert）；宿主机器人和其他机器人的调用不计入。
- 拦截：`RequireAssistantQuota` 阶段（`pkg/pipeline/ratelimit/assistant_quota.py`）调用 `check_quota(context, pipeline_uuid)`：
  - 返回 `None` 时继续；
  - `{'reason': 'exhausted', 'limit', 'used'}` 时中断，用工作区语言回复“本月额度已用完”；
  - `{'reason': 'disabled'}`（宿主机器人关闭了个人助手）时中断，回复个人助手已关闭；
  - `{'reason': 'not_assigned'}`（宿主机器人的 `employee_access` 不是 `all`，而助手的主人没有任何角色授权这个机器人）时中断，回复助手已暂停，错误码 `assistant_owner_not_assigned`。分配判断和适配器的 `_admits` 共用 `admits_everyone`。
  - 流水线不属于任何助手（例如管理员复制出来的流水线）时返回 `None`，按公司流水线处理。
- 额度和授权每次从宿主机器人的配置和角色授权现读，管理员改了下一条消息就生效。`0` 表示不限制。
- 计数在回复之后才写入，所以最后一轮可能超出额度一点。

## 微信绑定

`start_wechat_login` 在服务端跑 `OpenClawWeixinClient.login(max_retries=1, poll_timeout_ms=180_000, on_qrcode=...)`，用 `ap.task_mgr.create_user_task(kind='platform-adapter-credential-exchange')` 托管：

- 会话按 `(workspace_uuid, assistant_id)` 存在进程内存里，600 秒过期；同一助手重新开始会取消旧的。
- 页面轮询 `GET assistant/wechat/login`，状态为 `pending` → `waiting`（拿到二维码）→ `success` / `error`（`expired` 或 `login_failed`）/ `cancelled`。
- 成功后把令牌写进助手机器人的配置并启用它。
- 用户任务数量超限时返回 429 `busy`。

`unbind` 先取消进行中的扫码（否则扫码成功后会把账号重新绑上），再清空令牌并停用机器人。

## 管理端

- 宿主机器人的配置页多两个字段：`personal_assistant`（默认关）和 `assistant_monthly_tokens`（默认 1000000，只在打开时显示）。
- 员工标签页（`bot.employees.list`）的每一行多一个 `assistant`：`{bot_uuid, bot_enabled, month_tokens}`，没有助手时为 `null`。
- 助手的机器人和流水线以员工姓名命名，MCP 服务器以 `bizsystem-assistant-<助手 id>-<随机串>` 命名，都出现在常规列表里。
- 删除机器人：`BotService.delete_bot` 把删除交给 `BizSystemAssistantService.delete_bot`，并传入原来的删除逻辑 `_delete_bot`。
  - 删宿主机器人：先对它下面的每个助手机器人调用 `BotService.delete_bot`，再删宿主。
  - 删助手机器人：在这位员工的锁内取消扫码、删除 MCP 服务器（归属行级联删除）、删除机器人（助手行级联删除），然后删流水线。流水线必须最后删，因为 `require_processor_unbound` 不允许删除仍被机器人路由的流水线；流水线已被管理员删掉时跳过。
  - 锁一直持有到助手行删除，所以并发的 `add_mcp_server` 要么在删除前完成（它的服务器也被删掉），要么在之后发现助手不存在。
  - `delete_bot` 用 `getattr` 取这个服务，因为上游测试构造的 `Application` 没有它。

## 已知限制

- 个人助手没有 Box，所以没有 `register_skill`、代码执行和文件处理。
- 旧的 `openclaw-weixin` 适配器把状态放在内存里，登录失效（-14）后重登失败会静默退出；页面上状态变为 `error` 或 `stopped`，员工需要重新扫码。
- 扫码会话和并发锁只在当前进程里，Core 重启或多进程部署时会丢失，需要重新开始；多进程部署时锁不起作用。过期的扫码会话只在有人开始新的扫码时清理。
- 管理员把另一个机器人绑到助手的流水线上后，删除助手机器人时流水线删不掉，接口返回 409（指出占用它的机器人），但助手机器人和 MCP 服务器已经删除，流水线归管理员。删宿主机器人时会停在这个助手处，宿主和后面的助手都没删；再删一次即可继续。
- 删宿主机器人时没有拿各员工的锁：员工恰好在这期间第一次保存设置，新助手的行会随宿主级联删除，它的微信机器人和流水线留在列表里。
- MCP 隔离靠名称前缀，见“隔离”。
- 员工 MCP 的地址检查挡不住 DNS 重绑定，见“隔离”。
- `UnsafeOutboundUrlError` 的消息带解析出的 IP，员工能从添加失败或连接错误里看到，可借此探测内网主机名能否解析。
- 每次 LLM 调用为记用量多一次查询（按 `bot_id` 查助手）。
- 机器人数量或流水线数量超限时，`create_bot`/`create_pipeline` 抛出的 `ValueError` 目前以 500 返回。
- 每个助手最多 10 个 MCP 服务器。

## 对接 MES

MES 需要给员工加一个“我的助手”入口，用 `<iframe>` 打开 `/embed/assistant/<host_bot_uuid>`，令牌交接和内嵌对话页相同（`bizsystem.token_request` / `bizsystem.token`）。

## 测试

`tests/unit_tests/platform/test_bizsystem_adapter.py` 的 “personal assistants” 一节在 SQLite 上覆盖：

- 适配器路由按令牌用户调用服务，并拒绝错误输入；
- 首次保存创建、再次保存修改，以及失败回滚；
- 只接受公司模型和技能；
- MCP 添加/删除与内网地址拒绝，以及前缀隔离；
- 员工 MCP 每次连接重新检查地址，公司 MCP 不受影响；
- 并发添加不突破 10 个上限；
- 月度额度和跨月不计数，额度阶段的提示文案；主人不再被分配时助手暂停；复制出来的流水线不受额度阶段拦截；
- 解绑微信会取消进行中的扫码；删除宿主机器人会删除助手的机器人、流水线和 MCP 服务器；直接删除助手机器人会删除它的 MCP 服务器和流水线，且流水线最后删；
- 管理端员工列表的助手摘要，以及归属检查。
