# 业务系统内嵌适配器 —— 模拟 MES

> [English](./README.md) | 中文

一个 Python 文件，扮演 LangBot **业务系统内嵌**（`bizsystem`）适配器里业务系统
那一侧的全部角色。在动自己的 MES、ERP、CRM 之前，可以先用它把整条链路跑一遍：

1. MES 页面内嵌对话，并把当前登录用户的令牌交给它。
2. 用户让数字员工准备一张单据。
3. Agent 调用 MES 的业务 MCP 服务器。每次调用都带着用户的令牌，服务器用自己的
   密钥校验。
4. MCP 服务器生成一张**草稿**，不做任何提交。
5. 回复里带草稿的链接。用户在 MES 页面核对后，由本人提交。

文档：[业务系统内嵌](https://langbot.app/docs/zh/usage/platforms/bizsystem)、
[MCP 服务器](https://langbot.app/docs/zh/usage/mcp/readme)。

## 文件清单

| 文件 | 是什么 |
|---|---|
| `mock_mes.py` | 模拟 MES：内嵌对话的页面、签发令牌的接口、业务 MCP 服务器（`/mcp`）和草稿表单。 |
| `mock_llm_scenarios.json` | 给 LangBot 模拟模型用的脚本，没有真实模型也能跑通整条链路。 |

## 运行

在 LangBot 仓库根目录执行，LangBot 需已启动并能打开 WebUI：

```bash
uv run python examples/bizsystem/mock_mes.py
```

启动后会打印模拟 MES 的公钥。接着在 LangBot WebUI 里：

1. **MCP**：添加远程服务器，URL 填 `http://127.0.0.1:8930/mcp`，打开
   **传递调用者身份**，保存并连接。
2. **Agent**：创建一个 Agent，选择已开启工具使用能力的模型。
3. **机器人**：用**业务系统内嵌**适配器创建机器人，把打印出的公钥粘贴到
   **令牌公钥**，**令牌签发方**填 `mock-mes`，消息路由到上一步的 Agent。
4. 打开 `http://127.0.0.1:8930/?bot=<机器人 UUID>`，提问：
   *帮我给收料通知 RN-DEMO-0001 生成 IQC 检验单。*

草稿会出现在 MES 页面上，创建人是当前登录用户；**业务 MCP 调用记录**里列出每次
工具调用和它对应的用户。在右上角切换登录人，可以看到每个用户有自己的对话和身份。

机器人打开了**个人助手**时，右上角的**我的助手**在右侧打开当前登录人自己的助手设置
（`/embed/assistant/<机器人 UUID>`）：绑定个人微信、选模型和技能、添加自己的 MCP。

参数：`--langbot`（浏览器访问 LangBot 的地址，默认 `http://127.0.0.1:5300`）、
`--host`、`--port`（默认 `8930`）、`--public-url`。

### 不接真实模型

```bash
uv run python -m tools.runners.mock_llm --port 18081 \
  --scenarios examples/bizsystem/mock_llm_scenarios.json
```

添加一个 OpenAI 兼容的模型供应商，接口地址填 `http://127.0.0.1:18081/v1`，API Key
随意；在它下面添加模型 `mock-mes-iqc` 并开启工具使用能力，然后在 Agent 里选它。
无论问什么，它都会读取收料通知 `RN-DEMO-0001`、生成草稿，并在回复里给出链接。
脚本回复里的链接按默认 `--port` 写死。

## 从模拟到真实系统

| 模拟里的部分 | 真实系统里对应什么 |
|---|---|
| `GET /api/token` | 一个接口：为当前登录会话的用户签发短期 RS256 令牌。私钥留在业务系统，公钥配到 LangBot。 |
| 页面脚本里应答 `bizsystem.token_request` 的几行 | 内嵌对话的页面里同样的几行。自己做对话界面的页面，改为带着令牌直接调用适配器的 HTTP 接口。 |
| MCP 服务器里的 `signed_in_user()` | 用自己的密钥校验转发来的令牌，再按该用户的数据权限处理。 |
| `create_iqc_draft` | 写类工具只生成草稿，并返回表单地址。 |
| 带**确认提交**的表单 | 现有的表单页面：用户核对草稿后，走正常的审批流程提交。 |