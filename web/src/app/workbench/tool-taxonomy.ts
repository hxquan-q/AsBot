// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/task-chat/tool-taxonomy.ts
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ./third_party/paperclip/LICENSE).
// Modified for AsBot: only the MCP name parsing is kept; a step shows by the
// tool's own name.

/** `mcp__server__tool` and `mcp.server.tool` name the tool after the server. */
export function mcpToolName(name: string): string {
  const doubleUnderscore = name.match(/^mcp__(.+?)__(.+)$/i);
  if (doubleUnderscore) return doubleUnderscore[2];
  const dotted = name.match(/^mcp\.([^.]+)\.(.+)$/i);
  return dotted ? dotted[2] : name;
}
