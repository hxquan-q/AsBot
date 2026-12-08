# 数字员工一期：MES 接入规格

读者：MES 平台团队、业务 MCP 开发方、实施管理员。本文说明一期闭环里各方要交付什么、按什么约定对接。协议细节以用户文档为准，这里只链接，不重复：

- [业务系统内嵌适配器](../../docs/zh/usage/platforms/bizsystem.mdx)：令牌要求、对话接口、内嵌对话页
- [MCP 服务器](../../docs/zh/usage/mcp/readme.mdx)：「把调用者身份传给 MCP 服务器」一节
- [可运行的参考实现](../../examples/bizsystem/README.zh.md)：一个模拟 MES，把下面每一项都演示了一遍

## 一期闭环

```
MES 页面（员工已登录）
  │ ① 页面内嵌对话页，把当前员工的令牌交给它
  ▼
AsBot：业务系统内嵌机器人 → 个人数字员工（Agent）
  │ ② Agent 调用业务 MCP 的工具，每次调用带着该员工的令牌
  ▼
业务 MCP（Spring AI）── 校验令牌，以该员工的身份读单据、生成草稿
  │ ③ 返回草稿单号和表单地址
  ▼
对话里给出「打开草稿」链接 → MES 表单页，员工核对后本人提交
```

数字员工只生成草稿，提交和审核始终由员工在 MES 页面完成。客服通道和外部 IM 属于二期。

每家客户随 MES 私有化部署一套 AsBot。管理员登录 AsBot 自带的管理界面创建和分配数字员工；MES 员工不需要 AsBot 账号，只从 MES 内嵌页使用。

## 分工

| 负责方 | 交付 | 状态 |
|---|---|---|
| AsBot | 业务系统内嵌适配器、内嵌对话页、把调用者身份传给 MCP、管理界面里的开关、员工自动登记和按员工分配机器人 | 已实现，见上面三份文档 |
| MES 平台团队 | ① 令牌签发接口 ② 菜单页内嵌对话页并应答令牌请求 ③ 草稿表单可以按地址直接打开 ④ 按可用机器人列表显示助手入口（可选） | 待开发 |
| 业务 MCP 开发方 | 一个 Spring AI MCP 服务：读单据、生成草稿 | 待开发 |
| 实施管理员 | 在 AsBot 里接模型、接 MCP、建 Agent 和机器人 | 按第 4 节配置 |

## 1. 令牌签发接口（MES 平台团队）

MES 后端提供一个接口，为**当前登录会话的员工**签发短期令牌。AsBot 和业务 MCP 都只认这个令牌，不认别的身份声明。

- 算法 RS256，必须带 `exp`。私钥只放在 MES；公钥交给 AsBot 管理员和业务 MCP。
- 声明：`sub` 员工 ID，`name` 员工姓名，`iss` 固定值（例如 `mes`），`exp` 过期时间。需要组织隔离时再加一个 `org`（组织 ID），AsBot 会原样转给业务 MCP。
- 有效期 15 分钟，必须长于 5 分钟。对话页在令牌剩余不足 5 分钟时会重新索取，所以每次提问带出的令牌至少还剩 5 分钟。令牌随提问进入 Agent 后中途不更新，这一轮的工具调用都用它，业务 MCP 校验时允许 30 秒以内的时钟偏差即可。
- 接口必须走 MES 的登录校验，不能标 `@DisableLoginCheck`：谁能调到它，谁就能拿到一个员工的身份。
- MES 工程目前没有专门的 JWT 依赖。可以用 nimbus-jose-jwt 或 jjwt；Hutool 5.8 的 `cn.hutool.jwt` 也能签 RS256，用之前请在工程里确认。

## 2. 页面内嵌（MES 平台团队）

推荐直接内嵌 AsBot 自带的对话页，MES 侧只写十几行脚本：

```html
<iframe id="assistant" src="https://<asbot 地址>/embed/chat/<机器人 UUID>?links=host"></iframe>
```

外层页面要做两件事，脚本见[内嵌对话页](../../docs/zh/usage/platforms/bizsystem.mdx)一节和参考实现 `mock_mes.py` 的页面脚本：

1. 收到 `bizsystem.token_request` 时，调用第 1 节的接口，把令牌用 `bizsystem.token` 发回对话页。
2. 收到 `bizsystem.open_link` 时，在 MES 里打开对应的表单页。不带 `?links=host` 时链接在新标签页打开，这一步可以省掉。

部署上要满足：

- 员工的浏览器能直接访问 AsBot 地址。MES 是 HTTPS 时，AsBot 也必须是 HTTPS。
- AsBot 前面的反向代理不要加 `X-Frame-Options: DENY/SAMEORIGIN`，并且不要缓冲 `/bots/` 下的响应（回复是 SSE 流）。

MES 也可以自己做对话界面，不用内嵌页：带着同一个令牌直接调用对话接口即可，接口和示例代码在适配器文档的「接口」一节。

### 显示哪些助手入口

员工第一次带令牌访问任意一个业务系统内嵌机器人时，AsBot 自动把他登记为员工（不带角色），管理员随后在**员工**页给他设员工角色，角色决定他能用哪些机器人（见适配器文档的「员工与角色」一节）。MES 不需要同步员工名单。

一个客户有多个数字员工时，MES 可以用当前员工的令牌调用 `GET https://<asbot 地址>/bots/<任一业务系统内嵌机器人的 UUID>/available-bots`，按返回的 `data.bots`（`uuid`、`name`、`description`）显示助手入口，再用 `uuid` 拼出内嵌对话页地址。这个接口本身不受角色限制，所以可以固定挂在任意一个机器人下面调用。

机器人设为「角色授权的员工」后，角色没有授权它的员工调用对话接口会得到 403 `not_assigned`；内嵌对话页会提示他联系管理员，MES 自做界面时要自己处理这个状态码。

## 3. 业务 MCP（Spring AI，业务 MCP 开发方）

一个独立的 Spring Boot 服务，和 MES 部署在一起（MES 工程是 Spring Boot 3.3.0；Spring AI 对 Spring Boot 版本有自己的要求，独立服务可以单独选版本），对 AsBot 暴露一个 Streamable HTTP 的 MCP 端点（Spring AI 的 `spring-ai-starter-mcp-server-webmvc`，`spring.ai.mcp.server.protocol=STREAMABLE`，见 [Spring AI 文档](https://docs.spring.io/spring-ai/reference/api/mcp/mcp-streamable-http-server-boot-starter-docs.html)）。

### 身份

AsBot 在每次 `tools/call` 的 `_meta` 里带上调用者：

```json
"_meta": { "langbot.app/caller": { "user_id": "1001", "user_name": "张三", "token": "<第 1 节签发的令牌>" } }
```

每个工具都要：

1. 取 `_meta["langbot.app/caller"].token`。Spring AI 的工具方法可以声明一个 `McpMeta` 参数来读取（见[特殊参数](https://docs.spring.io/spring-ai/reference/api/mcp/mcp-annotations-special-params.html)）。
2. 用 MES 公钥校验签名、`exp` 和 `iss`，以**令牌里的** `sub` 为准。`user_id`、`user_name` 只是方便记日志的副本，不能当作身份。
3. 没有这个字段或校验失败时，拒绝读写业务数据。
4. 按该员工在 MES 里的数据权限和组织范围执行。

```java
@McpTool(name = "get_receipt_notice", description = "按单号读取一张收料通知")
public ReceiptNotice getReceiptNotice(
        @McpToolParam(description = "收料通知单号") String noticeNo,
        McpMeta meta) {
    MesUser user = callerVerifier.verify(meta.get("langbot.app/caller")); // 缺失或验签失败即抛出
    return receiptNotices.findFor(user, noticeNo);
}
```

### 工具约定

- 读工具直接返回单据数据；字段名和说明写清楚，模型靠工具描述决定怎么调用。
- 写工具**只生成草稿**，不提交、不审核，并返回 `{草稿单号, 状态, form_url}`。`form_url` 是员工在 MES 里打开这张草稿的地址，Agent 会把它放进回复。
- 同一张来源单据重复调用，返回已有草稿，不新建第二张。
- 出错时返回一句能直接转述给员工的话，例如「没有单号为 … 的收料通知」。

### 一期工具（候选，需 MES 业务确认）

以「收料通知 → IQC 检验单」为第一条链路：

| 工具 | 作用 | MES 侧对应 |
|---|---|---|
| `list_receipt_notices` | 列出待检的收料通知 | 模块 `Material-Receipt-Notice`，表 `t_material_receipt_notice` |
| `get_receipt_notice` | 按单号读取一张收料通知及明细 | 同上，明细表 `t_material_receipt_notice_sub` |
| `create_iqc_draft` | 为一张收料通知生成 IQC 检验单草稿 | 模块 `IQC_Inspection_Form`，表 `t_Iqc_check` |

MES 单据的 `FDataStatus` 是 0 创建、1 待审核、2 已审核，没有单独的草稿态，草稿就用 0；`CommonOperationService.createData` 只创建不审核，符合「只生成草稿」。备选链路是「生产汇报 → 生产领料申请」。

已有的只读数据库 MCP 继续用于查询统计，同样接到 Agent 上即可，不需要身份转发。

## 4. AsBot 配置（实施管理员）

1. **模型**：添加模型供应商和一个开启了工具使用能力的模型。
2. **MCP**：
   - 添加业务 MCP（远程，填它的 URL），打开**传递调用者身份**。
   - 添加已有的只读数据库 MCP，不打开该开关。
3. **Agent**：创建个人数字员工，选上面的模型，并在「事件与工具」里确认它能用这两个 MCP 的工具。提示词里写明：写操作只生成草稿；生成后把 `form_url` 作为链接给员工；不要说「已提交」。
4. **机器人**：平台选**业务系统内嵌**，粘贴 MES 公钥，令牌签发方填第 1 节的 `iss`，消息路由到这个 Agent。把机器人 UUID 交给 MES 平台团队。
5. **员工角色**：需要限定可用人员时，先保持「哪些员工可以使用」为「所有登录用户」上线，等员工从 MES 访问过一次、出现在**员工**页后，建一个授权这个机器人的角色并设给要用它的员工，再把该项改为「角色授权的员工」。访问控制里的 `person_<员工 ID>` 名单仍可作为补充。

## 5. 验收

用两个不同的 MES 员工各走一遍：

1. 在 MES 页面打开内嵌对话，页头显示机器人名称，欢迎语里是该员工的姓名。
2. 提问「帮我给收料通知 <单号> 生成 IQC 检验单」，回复流式出现，并带「打开草稿」链接。
3. 业务 MCP 的日志里，这一轮的每次工具调用都是该员工；换一个员工登录，对话历史和调用人都随之变化。
4. MES 里出现一张创建人为该员工、状态为草稿的检验单；点链接打开表单，核对后由员工提交。
5. 令牌过期后继续对话不受影响；退出 MES 登录后，对话页提示重新登录。
6. 关闭业务 MCP 的「传递调用者身份」后，工具拒绝执行，Agent 如实告知。
7. 两个员工都出现在机器人的**员工**标签页里。把机器人改为「角色授权的员工」并只给其中一人设授权它的角色后，另一人的对话页提示未分配，`available-bots` 里也不再有这个机器人。

## 6. 需要 MES 平台团队确认的问题

1. 签发接口如何取当前登录人（`UserContextHolder`？），员工姓名和组织从哪里取；现有 `loginuser` 请求头是什么格式、多久过期。
2. 菜单页如何挂一个内嵌外部地址的页面（`t_sys_dev.FEmbeddedUrl`「外嵌网址」是否就是这个能力），外层页面里能不能运行自定义脚本来应答令牌请求。如果平台只能放一个裸 iframe，就需要平台统一加这段脚本，或者改为 MES 自做对话界面。
3. 表单页的前端地址规则：给定模块和单据 ID，怎样拼出直接打开这张单据的地址（`form_url` 用）。
4. 业务 MCP 作为独立服务，怎样以该员工的身份调用 `/api/plugin-api/<PluginCode>/...`：平台能否接受第 1 节的令牌作为登录凭证，还是另有服务间调用方式。
5. 多组织：是否需要在令牌里带 `org`，业务 MCP 调用插件接口时如何传 `org-id`。
6. 各服务的地址、端口和 HTTPS 证书安排。
