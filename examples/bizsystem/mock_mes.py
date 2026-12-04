"""Mock MES for the Business System adapter.

One program that plays every part a real MES owns in the embedded-chat loop:

1. the MES page that embeds the chat and hands it the signed-in user's token
2. the endpoint that signs a short-lived RS256 token for that user
3. a business MCP server that reads documents and creates drafts as that user
4. the form where the user checks a draft and submits it

Run it from the LangBot repository root:

    uv run python examples/bizsystem/mock_mes.py

README.md next to this file has the LangBot side of the setup.
"""

from __future__ import annotations

import argparse
import contextlib
import json
import pathlib
import time

import jwt
import uvicorn
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from mcp.server.fastmcp import Context, FastMCP
from mcp.server.transport_security import TransportSecuritySettings
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import HTMLResponse, JSONResponse
from starlette.routing import Mount, Route

ISSUER = 'mock-mes'
TOKEN_TTL_SECONDS = 600
# LangBot puts the user of a tool call under this key of the request `_meta`.
CALLER_META_KEY = 'langbot.app/caller'

# The users who can "sign in" to this MES.
USERS = {'1001': '张三', '1002': '李四'}

# Material receipt notices waiting for incoming inspection.
NOTICES = {
    'RN-DEMO-0001': {
        'supplier': '演示供应商甲',
        'material': 'DM-0001 演示零件',
        'qty': 500,
        'unit': '件',
        'arrived': '2026-12-03',
    },
    'RN-DEMO-0002': {
        'supplier': '演示供应商乙',
        'material': 'DM-0002 演示螺栓',
        'qty': 12000,
        'unit': '件',
        'arrived': '2026-12-03',
    },
    'RN-DEMO-0003': {
        'supplier': '演示供应商丙',
        'material': 'DM-0003 演示粒料',
        'qty': 80,
        'unit': '袋',
        'arrived': '2026-12-04',
    },
}
# IQC inspection forms by number. status: 0 draft, 1 submitted for audit.
DRAFTS: dict[str, dict] = {}
# What the MCP server was asked to do, and for whom.
CALLS: list[dict] = []

config: dict = {}


def clock() -> str:
    return time.strftime('%H:%M:%S')


def sample_size(lot: int) -> int:
    """A toy sampling plan; a real MES applies its own inspection standard."""
    return 20 if lot <= 150 else 50 if lot <= 500 else 80


# -- business MCP server ----------------------------------------------------------

# This demo is reached by whatever host name LangBot uses for it, so the SDK's Host header check is off.
mcp = FastMCP('mock-mes', transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=False))


def signed_in_user(ctx: Context, tool: str) -> dict:
    """The MES user a tool call serves, taken from the token LangBot forwarded.

    The token is the one this MES signed for the chat page, so the server trusts
    its own signature rather than anything LangBot or the model says.
    """
    meta = ctx.request_context.meta
    caller = (meta.model_extra or {}).get(CALLER_META_KEY) if meta else None
    if not caller:
        raise PermissionError('no user identity: turn on "Send caller identity" for this MCP server in LangBot')
    claims = jwt.decode(caller['token'], config['public_key'], algorithms=['RS256'], issuer=ISSUER)
    user = {'id': str(claims['sub']), 'name': claims['name']}
    CALLS.append({'time': clock(), 'tool': tool, 'user': user['name']})
    return user


def find_notice(notice_no: str) -> dict:
    if notice_no not in NOTICES:
        raise ValueError(f'no receipt notice {notice_no}; known numbers: {", ".join(NOTICES)}')
    return {'notice_no': notice_no, **NOTICES[notice_no], 'iqc_form': f'IQC-{notice_no}' in DRAFTS}


@mcp.tool()
def list_receipt_notices(ctx: Context) -> list[dict]:
    """List the material receipt notices (收料通知) waiting for incoming inspection."""
    signed_in_user(ctx, 'list_receipt_notices')
    return [find_notice(notice_no) for notice_no in NOTICES]


@mcp.tool()
def get_receipt_notice(notice_no: str, ctx: Context) -> dict:
    """Read one material receipt notice (收料通知) by its number, for example RN-DEMO-0001."""
    signed_in_user(ctx, 'get_receipt_notice')
    return find_notice(notice_no)


@mcp.tool()
def create_iqc_draft(notice_no: str, ctx: Context, remark: str = '') -> dict:
    """Create the draft of an IQC inspection form (IQC 检验单) for a receipt notice.

    Nothing is submitted. Give the user form_url: they open it in the MES, check the draft and submit it there.
    A notice has one form; calling again returns the existing one.
    """
    user = signed_in_user(ctx, 'create_iqc_draft')
    notice = find_notice(notice_no)
    draft_no = f'IQC-{notice_no}'
    draft = DRAFTS.setdefault(
        draft_no,
        {
            'notice_no': notice_no,
            'supplier': notice['supplier'],
            'material': notice['material'],
            'lot_qty': notice['qty'],
            'unit': notice['unit'],
            'sample_qty': sample_size(notice['qty']),
            'remark': remark,
            'created_by': user['name'],
            'status': 0,
        },
    )
    return {
        'draft_no': draft_no,
        'status': 'draft' if draft['status'] == 0 else 'submitted',
        'sample_qty': draft['sample_qty'],
        'form_url': f'{config["public_url"]}/#/iqc/{draft_no}',
    }


# -- MES pages and APIs -----------------------------------------------------------


async def page(request: Request) -> HTMLResponse:
    client = {'users': USERS, 'chat_origin': config['langbot']}
    return HTMLResponse(PAGE.replace('__CONFIG__', json.dumps(client, ensure_ascii=False)))


async def issue_token(request: Request) -> JSONResponse:
    """Sign a token for the signed-in user. A real MES reads the user from its login session."""
    user_id = request.query_params['user']
    claims = {'iss': ISSUER, 'sub': user_id, 'name': USERS[user_id], 'exp': int(time.time()) + TOKEN_TTL_SECONDS}
    return JSONResponse({'token': jwt.encode(claims, config['private_key'], algorithm='RS256')})


async def state(request: Request) -> JSONResponse:
    notices = [find_notice(notice_no) for notice_no in NOTICES]
    return JSONResponse({'notices': notices, 'drafts': DRAFTS, 'calls': CALLS[-8:]})


async def submit_draft(request: Request) -> JSONResponse:
    """The user checked the draft on the MES page: save their edits and send it for audit.

    Like issue_token, a real MES takes the submitting user from its login session, not from the address.
    """
    draft = DRAFTS[request.path_params['draft_no']]
    body = await request.json()
    draft.update(sample_qty=int(body['sample_qty']), remark=body['remark'], status=1)
    draft['submitted_by'] = USERS[request.query_params['user']]
    return JSONResponse(draft)


@contextlib.asynccontextmanager
async def lifespan(app: Starlette):
    async with mcp.session_manager.run():
        yield


def build_app() -> Starlette:
    return Starlette(
        routes=[
            Route('/', page),
            Route('/api/token', issue_token),
            Route('/api/state', state),
            Route('/api/drafts/{draft_no}/submit', submit_draft, methods=['POST']),
            # Serves the MCP endpoint at /mcp (streamable HTTP).
            Mount('/', app=mcp.streamable_http_app()),
        ],
        lifespan=lifespan,
    )


def load_keys(path: pathlib.Path) -> tuple[str, str]:
    """The MES signing key, created on first run and kept so the bot configuration stays valid."""
    if not path.exists():
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        path.write_bytes(
            key.private_bytes(
                serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
            )
        )
    private_pem = path.read_text()
    public_pem = (
        serialization.load_pem_private_key(private_pem.encode(), None)
        .public_key()
        .public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo)
        .decode()
    )
    return private_pem, public_pem


PAGE = """<!doctype html>
<html lang="zh">
<head>
<meta charset="utf-8">
<title>模拟 MES</title>
<style>
  * { box-sizing: border-box; }
  [hidden] { display: none !important; }
  body { margin: 0; height: 100vh; display: grid; grid-template-rows: 48px 1fr; color: #1f2937;
         font: 14px/1.5 -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif; background: #f3f4f6; }
  header { display: flex; align-items: center; gap: 16px; padding: 0 20px; background: #1e3a5f; color: #fff; }
  header strong { font-size: 16px; }
  header label { margin-left: auto; opacity: .85; }
  header button { padding: 3px 12px; background: rgba(255, 255, 255, .15); }
  select { font: inherit; padding: 2px 6px; border-radius: 4px; border: 0; }
  main { display: grid; grid-template-columns: minmax(0, 1fr) 420px; min-height: 0; }
  main.wide { grid-template-columns: minmax(0, 1fr) 640px; }
  .work { padding: 20px; overflow: auto; display: grid; gap: 16px; align-content: start; }
  section { background: #fff; border: 1px solid #e5e7eb; border-radius: 8px; padding: 14px 16px; }
  h2 { margin: 0 0 10px; font-size: 14px; }
  h2 small { font-weight: 400; color: #6b7280; margin-left: 8px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { text-align: left; padding: 7px 8px; border-bottom: 1px solid #f0f1f3; white-space: nowrap; }
  th { color: #6b7280; font-weight: 500; }
  tr:last-child td { border-bottom: 0; }
  .empty { color: #9ca3af; padding: 6px 8px; }
  .tag { padding: 1px 8px; border-radius: 10px; font-size: 12px; background: #fef3c7; color: #92400e; }
  .tag.sent { background: #d1fae5; color: #065f46; }
  a { color: #1d4ed8; cursor: pointer; }
  form { display: grid; grid-template-columns: 88px 1fr; gap: 10px 12px; align-items: center; max-width: 520px; }
  form input { font: inherit; padding: 5px 8px; border: 1px solid #d1d5db; border-radius: 4px; width: 100%; }
  form input:disabled { background: #f9fafb; color: #6b7280; }
  form .actions { grid-column: 2; display: flex; gap: 10px; align-items: center; }
  button { font: inherit; padding: 6px 16px; border: 0; border-radius: 4px; background: #1d4ed8; color: #fff; cursor: pointer; }
  button:disabled { background: #9ca3af; cursor: default; }
  aside { border-left: 1px solid #e5e7eb; background: #fff; min-height: 0; }
  iframe { width: 100%; height: 100%; border: 0; display: block; }
  #setup { padding: 20px; display: grid; gap: 10px; }
  #setup input { font: inherit; padding: 6px 8px; border: 1px solid #d1d5db; border-radius: 4px; }
</style>
</head>
<body>
<header>
  <strong>模拟 MES</strong><span>来料检验</span>
  <label>当前登录 <select id="user"></select></label>
  <button id="assistant" type="button" hidden>我的助手</button>
</header>
<main id="main">
  <div class="work">
    <section id="form-section" hidden>
      <h2>IQC 检验单 <small id="form-no"></small></h2>
      <form id="form">
        <span>收料通知</span><input name="notice_no" disabled>
        <span>物料</span><input name="material" disabled>
        <span>来料数量</span><input name="lot" disabled>
        <span>抽检数量</span><input name="sample_qty" type="number" min="1" required>
        <span>备注</span><input name="remark">
        <span>创建人</span><input name="created_by" disabled>
        <div class="actions"><button id="submit">确认提交</button><span id="form-status"></span></div>
      </form>
    </section>
    <section>
      <h2>收料通知 <small>待检</small></h2>
      <table><thead><tr><th>单号</th><th>供应商</th><th>物料</th><th>数量</th><th>到货</th><th>检验单</th></tr></thead>
      <tbody id="notices"></tbody></table>
    </section>
    <section>
      <h2>IQC 检验单</h2>
      <table><thead><tr><th>单号</th><th>物料</th><th>抽检</th><th>创建人</th><th>状态</th></tr></thead>
      <tbody id="drafts"></tbody></table>
      <div class="empty" id="no-drafts">还没有检验单。在右侧让数字员工为一张收料通知生成草稿。</div>
    </section>
    <section>
      <h2>业务 MCP 调用记录 <small>每次调用都带着当前登录人的令牌</small></h2>
      <table><thead><tr><th>时间</th><th>工具</th><th>调用人</th></tr></thead><tbody id="calls"></tbody></table>
      <div class="empty" id="no-calls">还没有调用。</div>
    </section>
  </div>
  <aside>
    <iframe id="chat" title="数字员工" hidden></iframe>
    <form id="setup" hidden>
      <strong>还没有接上数字员工</strong>
      <span>在 LangBot 里创建「业务系统内嵌」机器人后，把它的 UUID 填在这里。</span>
      <input name="bot" placeholder="机器人 UUID" required>
      <div><button>接入</button></div>
    </form>
  </aside>
</main>
<script>
const CONFIG = __CONFIG__;
const $ = (id) => document.getElementById(id);
const userSelect = $('user');
const chat = $('chat');
const form = $('form');
let drafts = {};
let openDraft = null;

// The bot this page embeds is named in the address: /?bot=<uuid>.
const bot = new URLSearchParams(location.search).get('bot');
// links=host: the chat page hands link clicks to this page instead of opening a new tab.
const chatUrl = CONFIG.chat_origin + '/embed/chat/' + bot + '?links=host';
// The employee's own assistant settings, shown in the same frame (the bot must enable personal assistants).
const assistantUrl = CONFIG.chat_origin + '/embed/assistant/' + bot;
let showAssistant = false;
$('setup').hidden = Boolean(bot);
chat.hidden = !bot;
$('assistant').hidden = !bot;

function load() {
  chat.src = showAssistant ? assistantUrl : chatUrl;
  $('main').classList.toggle('wide', showAssistant);
  $('assistant').textContent = showAssistant ? '返回对话' : '我的助手';
}

for (const [id, name] of Object.entries(CONFIG.users)) userSelect.add(new Option(name, id));
// Each MES user has their own conversation and assistant: switching user reloads the frame.
userSelect.onchange = () => { if (bot) load(); };
$('assistant').onclick = () => { showAssistant = !showAssistant; load(); };
if (bot) load();

// The embedded page asks for a token when it loads and before the one it holds expires.
window.addEventListener('message', async (event) => {
  if (event.source !== chat.contentWindow || event.origin !== CONFIG.chat_origin) return;
  if (event.data.type === 'bizsystem.token_request') {
    const { token } = await (await fetch('/api/token?user=' + userSelect.value)).json();
    chat.contentWindow.postMessage({ type: 'bizsystem.token', token }, CONFIG.chat_origin);
  } else if (event.data.type === 'bizsystem.open_link') {
    // A link in a reply: open our own forms in place, anything else in a new tab.
    const url = new URL(event.data.url);
    if (url.origin === location.origin) location.hash = url.hash;
    else window.open(url, '_blank', 'noopener');
  }
});

function cell(row, text) { row.insertCell().textContent = text; }

function render(state) {
  drafts = state.drafts;
  $('notices').replaceChildren();
  for (const n of state.notices) {
    const row = $('notices').insertRow();
    for (const text of [n.notice_no, n.supplier, n.material, n.qty + ' ' + n.unit, n.arrived]) cell(row, text);
    cell(row, n.iqc_form ? 'IQC-' + n.notice_no : '—');
  }
  $('drafts').replaceChildren();
  for (const [no, d] of Object.entries(drafts)) {
    const row = $('drafts').insertRow();
    const link = document.createElement('a');
    link.textContent = no;
    link.onclick = () => { location.hash = '#/iqc/' + no; };
    row.insertCell().append(link);
    for (const text of [d.material, d.sample_qty + ' ' + d.unit, d.created_by]) cell(row, text);
    const tag = document.createElement('span');
    tag.className = d.status ? 'tag sent' : 'tag';
    tag.textContent = d.status ? '待审核' : '草稿';
    row.insertCell().append(tag);
  }
  $('no-drafts').hidden = Object.keys(drafts).length > 0;
  $('calls').replaceChildren();
  for (const c of state.calls) {
    const row = $('calls').insertRow();
    for (const text of [c.time, c.tool, c.user]) cell(row, text);
  }
  $('no-calls').hidden = state.calls.length > 0;
  showForm();
}

function showForm() {
  const no = decodeURIComponent(location.hash.replace('#/iqc/', ''));
  const draft = drafts[no];
  $('form-section').hidden = !draft;
  if (!draft) return;
  // Keep what the user is typing: fill the fields only when another form is opened.
  if (openDraft !== no) {
    openDraft = no;
    form.notice_no.value = draft.notice_no;
    form.material.value = draft.supplier + ' · ' + draft.material;
    form.lot.value = draft.lot_qty + ' ' + draft.unit;
    form.sample_qty.value = draft.sample_qty;
    form.remark.value = draft.remark;
    form.created_by.value = draft.created_by + '（由数字员工生成）';
  }
  $('form-no').textContent = no;
  const sent = draft.status === 1;
  form.sample_qty.disabled = form.remark.disabled = $('submit').disabled = sent;
  $('form-status').textContent = sent ? '已提交，待审核（提交人：' + draft.submitted_by + '）' : '草稿，尚未提交';
}

form.onsubmit = async (event) => {
  event.preventDefault();
  await fetch('/api/drafts/' + encodeURIComponent(openDraft) + '/submit?user=' + userSelect.value, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sample_qty: form.sample_qty.value, remark: form.remark.value }),
  });
  refresh();
};

async function refresh() { render(await (await fetch('/api/state')).json()); }
window.addEventListener('hashchange', showForm);
refresh();
setInterval(refresh, 2000);
</script>
</body>
</html>
"""


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--langbot', default='http://127.0.0.1:5300', help='LangBot address as the browser reaches it')
    parser.add_argument('--host', default='127.0.0.1')
    parser.add_argument('--port', type=int, default=8930)
    parser.add_argument('--public-url', help='address of this mock MES as the browser reaches it')
    parser.add_argument('--key', type=pathlib.Path, default=pathlib.Path(__file__).with_name('mock-mes-key.pem'))
    args = parser.parse_args()

    private_key, public_key = load_keys(args.key)
    public_url = (args.public_url or f'http://{args.host}:{args.port}').rstrip('/')
    config.update(
        private_key=private_key,
        public_key=public_key,
        public_url=public_url,
        langbot=args.langbot.rstrip('/'),
    )
    print(f'Mock MES     {public_url}/?bot=<bot uuid>')
    print(f'Business MCP {public_url}/mcp')
    print(f'Bot settings: JWT issuer "{ISSUER}", JWT public key:\n{public_key}')
    uvicorn.run(build_app(), host=args.host, port=args.port, log_level='warning')


if __name__ == '__main__':
    main()
