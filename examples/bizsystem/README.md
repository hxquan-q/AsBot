# Business System Adapter — Mock MES

> English | [中文](./README.zh.md)

One Python file that plays the business-system side of the LangBot
**Business System** (`bizsystem`) adapter, so you can watch the whole loop
before touching your own MES, ERP or CRM:

1. An MES page embeds the chat and hands it the signed-in user's token.
2. The user asks the assistant to prepare a document.
3. The Agent calls the MES's business MCP server. Every call carries the
   user's token, and the server verifies it with its own key.
4. The MCP server creates a **draft**. Nothing is submitted.
5. The reply links to the draft. The user checks it on the MES page and
   submits it there.

Guides: [Business System adapter](https://langbot.app/docs/en/usage/platforms/bizsystem)
and [MCP servers](https://langbot.app/docs/en/usage/mcp/readme).

## Files

| File | What it is |
|---|---|
| `mock_mes.py` | The mock MES: the page that embeds the chat, the token endpoint, a business MCP server (`/mcp`) and the draft form. |
| `mock_llm_scenarios.json` | A scripted "model" for LangBot's mock LLM, so the loop runs with no real model. |

## Run it

From the LangBot repository root, with LangBot running and its WebUI open:

```bash
uv run python examples/bizsystem/mock_mes.py
```

It prints the public key of the mock MES. Then, in the LangBot WebUI:

1. **MCP**: add a remote server with the URL `http://127.0.0.1:8930/mcp`, turn
   on **Send caller identity**, save and connect it.
2. **Agent**: create an Agent with a model that has tool use enabled.
3. **Bot**: create a bot with the **Business System** adapter. Paste the
   printed public key into **Token public key**, set **Token issuer** to
   `mock-mes`, and route messages to the Agent.
4. Open `http://127.0.0.1:8930/?bot=<bot uuid>` and ask:
   *Create the IQC inspection form for receipt notice RN-2026-0012.*

The draft shows up on the MES page with the signed-in user as its creator, and
the **MCP calls** table lists each tool call with the user it served. Switch
the signed-in user at the top right to see that every user has their own
conversation and identity.

When the bot has **Personal Assistants** on, **我的助手** at the top right opens
the signed-in user's own assistant settings in the side panel
(`/embed/assistant/<bot uuid>`): bind a personal WeChat account, pick a model
and skills, and add their own MCP servers.

Options: `--langbot` (LangBot address as your browser reaches it, default
`http://127.0.0.1:5300`), `--host`, `--port` (default `8930`), `--public-url`.

### Without a real model

```bash
uv run python -m tools.runners.mock_llm --port 18081 \
  --scenarios examples/bizsystem/mock_llm_scenarios.json
```

Add an OpenAI-compatible provider with the base URL
`http://127.0.0.1:18081/v1` and any API key, add the model `mock-mes-iqc` to it
with tool use enabled, and select it in the Agent. Whatever you ask, it reads
receipt notice `RN-2026-0012`, creates its draft and answers with the link.
The link in that scripted answer assumes the default `--port`.

## From the mock to your system

| In the mock | In your system |
|---|---|
| `GET /api/token` | An endpoint that signs a short-lived RS256 token for the user of the current login session. The private key stays in your system; LangBot gets the public key. |
| The page script answering `bizsystem.token_request` | The same few lines in the page that embeds the chat. A page with its own chat UI calls the adapter's HTTP API with the token instead. |
| `signed_in_user()` in the MCP server | Verify the forwarded token with your own key, then apply that user's data permissions. |
| `create_iqc_draft` | Write tools that only create drafts and return the address of the form. |
| The form with **Submit** | Your existing form page: the user reviews the draft and submits it through your normal approval flow. |