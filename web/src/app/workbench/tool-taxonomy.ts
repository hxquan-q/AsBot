// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/task-chat/tool-taxonomy.ts
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ./third_party/paperclip/LICENSE).
// Modified for AsBot: kept the identifier splitting, the MCP name parsing and
// the action prefixes; dropped the exact-name table, ACP kinds, icons and the
// English copy. The action selects a translated step title in the components.

/** What a tool call does, inferred from the first word of its name. */
export type ToolAction =
  | 'read'
  | 'list'
  | 'search'
  | 'fetch'
  | 'update'
  | 'create'
  | 'delete'
  | 'run'
  | 'post'
  | 'wait'
  | 'other';

const ACTION_PREFIXES: Record<
  Exclude<ToolAction, 'other'>,
  readonly string[]
> = {
  read: ['get', 'read', 'inspect', 'view', 'load', 'describe'],
  list: ['list', 'glob'],
  search: ['find', 'search', 'grep', 'query', 'lookup'],
  fetch: ['fetch', 'browse', 'open'],
  update: ['write', 'edit', 'update', 'set', 'patch', 'upsert', 'sync'],
  create: ['create', 'add', 'register', 'upload', 'insert'],
  delete: ['delete', 'remove'],
  run: ['run', 'execute', 'exec', 'bash', 'shell', 'command'],
  post: ['send', 'message', 'comment', 'report', 'notify', 'reply'],
  wait: ['wait', 'sleep', 'poll'],
};

/** `mcp__server__tool` and `mcp.server.tool` name the tool after the server. */
export function mcpToolName(name: string): string {
  const doubleUnderscore = name.match(/^mcp__(.+?)__(.+)$/i);
  if (doubleUnderscore) return doubleUnderscore[2];
  const dotted = name.match(/^mcp\.([^.]+)\.(.+)$/i);
  return dotted ? dotted[2] : name;
}

/** `getDemoOrder` and `get_demo_order` both give `['get', 'demo', 'order']`. */
export function identifierWords(value: string): string[] {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

export function toolAction(name: string): ToolAction {
  const first = identifierWords(mcpToolName(name.trim()))[0];
  if (!first) return 'other';
  for (const [action, prefixes] of Object.entries(ACTION_PREFIXES)) {
    if (prefixes.includes(first)) return action as ToolAction;
  }
  return 'other';
}
