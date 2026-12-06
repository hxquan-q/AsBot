/** A draft form a tool created in the business system, as its result names it. */
export interface DraftLink {
  draftNo?: string;
  status?: string;
  /** Where the employee opens the draft; always http or https. */
  formUrl: string;
}

// Tool results are either the object itself, or MCP-style
// `{value: [{type: 'text', text: '<json>'}]}` whose text parts hold the JSON.
function resultObject(result: unknown): Record<string, unknown> | null {
  if (!result || typeof result !== 'object') return null;
  const parts = (result as { value?: unknown }).value;
  if (!Array.isArray(parts)) return result as Record<string, unknown>;
  for (const part of parts) {
    const text = (part as { text?: unknown } | null)?.text;
    if (typeof text !== 'string') continue;
    try {
      const parsed: unknown = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
        return parsed as Record<string, unknown>;
    } catch {
      // A text part that is plain prose, not JSON; the next part may hold it.
    }
  }
  return null;
}

/** The address as a link the page may open: http and https only. */
function webUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    // Not an absolute URL; the result shows as a plain tool result instead.
    return null;
  }
  return url.protocol === 'http:' || url.protocol === 'https:'
    ? url.href
    : null;
}

const text = (value: unknown) =>
  typeof value === 'string' && value ? value : undefined;

/** The draft a tool result links to through `form_url`, or null for any other result. */
export function draftFromResult(result: unknown): DraftLink | null {
  const object = resultObject(result);
  const formUrl = webUrl(object?.form_url);
  if (!object || !formUrl) return null;
  return {
    draftNo: text(object.draft_no),
    status: text(object.status),
    formUrl,
  };
}
