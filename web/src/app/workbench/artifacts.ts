// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/lib/csv-preview.ts, ui/src/lib/html-preview.ts and the byte format of
// ui/src/components/FileViewerSheet.tsx
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ./third_party/paperclip/LICENSE).
// Modified for AsBot: adds the preview kinds of a task's files, their type
// label and the merge of listed and streamed files by run; the CSV table caps
// rows and columns and reports what it left out; the HTML preview policy
// allows no scripts, since the frame runs without allow-scripts.
import type { WorkbenchArtifact } from './turns';

/** How a file is previewed; `other` (XLSX and the rest) is download only. */
export type ArtifactKind = 'csv' | 'image' | 'pdf' | 'text' | 'html' | 'other';

// The types the server returns inline (S8), except CSV and plain text, which
// the viewer reads as text.
const IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
]);
const TEXT_TYPES = new Set(['text/plain', 'text/markdown', 'application/json']);

function baseType(mimeType: string) {
  return mimeType.split(';')[0].trim().toLowerCase();
}

export function artifactKind(
  artifact: Pick<WorkbenchArtifact, 'name' | 'mime_type'>,
): ArtifactKind {
  const type = baseType(artifact.mime_type);
  const name = artifact.name.toLowerCase();
  if (type === 'text/csv' || name.endsWith('.csv')) return 'csv';
  if (
    type === 'text/html' ||
    type === 'application/xhtml+xml' ||
    /\.html?$/.test(name)
  )
    return 'html';
  if (IMAGE_TYPES.has(type)) return 'image';
  if (type === 'application/pdf') return 'pdf';
  if (TEXT_TYPES.has(type)) return 'text';
  return 'other';
}

/** HTML is read through the download route: the server never serves it inline. */
export function previewInline(kind: ArtifactKind): boolean {
  return kind !== 'html' && kind !== 'other';
}

/** CSV, text and HTML are read whole into the page; larger files only download. */
export const MAX_TEXT_PREVIEW_BYTES = 2 * 1024 * 1024;

export function previewTooLarge(
  artifact: Pick<WorkbenchArtifact, 'size'>,
  kind: ArtifactKind,
): boolean {
  return (
    (kind === 'csv' || kind === 'text' || kind === 'html') &&
    artifact.size > MAX_TEXT_PREVIEW_BYTES
  );
}

/** "CSV", "XLSX": the file extension, or the subtype of its MIME type. */
export function fileTypeLabel(
  artifact: Pick<WorkbenchArtifact, 'name' | 'mime_type'>,
): string {
  const extension = /\.([a-z0-9]{1,8})$/i.exec(artifact.name)?.[1];
  if (extension) return extension.toUpperCase();
  const subtype = baseType(artifact.mime_type).split('/')[1] ?? '';
  return subtype.split(/[.+-]/).at(-1)!.toUpperCase();
}

export function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

/** Have the browser save the bytes as a download under `name`. */
export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // The click has started the download; the browser keeps its own copy.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** Thrown for a quoted field that never closes. */
export class CsvError extends Error {}

/** RFC 4180 records: quoted fields may hold commas, quotes and line breaks. */
export function parseCsv(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, '');
  if (!source) return [];
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (char === '"') {
      if (quoted && source[i + 1] === '"') {
        field += '"';
        i++;
      } else if (quoted || field === '') quoted = !quoted;
      else field += char;
    } else if (!quoted && char === ',') {
      row.push(field);
      field = '';
    } else if (!quoted && (char === '\n' || char === '\r')) {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      if (char === '\r' && source[i + 1] === '\n') i++;
    } else field += char;
  }
  if (quoted) throw new CsvError('a quoted field is incomplete');
  if (field !== '' || row.length || !/[\r\n]$/.test(source)) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

export const MAX_CSV_ROWS = 500;
export const MAX_CSV_COLUMNS = 100;

export interface CsvTable {
  /** The first record, padded to the shown columns. */
  header: string[];
  /** The shown records after the header, each padded to the shown columns. */
  rows: string[][];
  /** Records after the header in the whole file. */
  rowCount: number;
  columnCount: number;
  truncated: boolean;
}

/** The part of a CSV file the preview shows; the first record is the header. */
export function csvTable(
  text: string,
  maxRows = MAX_CSV_ROWS,
  maxColumns = MAX_CSV_COLUMNS,
): CsvTable {
  const records = parseCsv(text);
  const columnCount = records.reduce(
    (count, record) => Math.max(count, record.length),
    0,
  );
  const shown = Math.min(columnCount, maxColumns);
  const pad = (record: string[] = []) =>
    Array.from({ length: shown }, (_, index) => record[index] ?? '');
  const body = records.slice(1);
  return {
    header: pad(records[0]),
    rows: body.slice(0, maxRows).map(pad),
    rowCount: body.length,
    columnCount,
    truncated: body.length > maxRows || columnCount > maxColumns,
  };
}

// No scripts, network, forms or frames: only inline styles and data: media.
// It comes before any markup of the file, and a later policy cannot loosen it.
const HTML_PREVIEW_CSP = [
  "default-src 'none'",
  "style-src 'unsafe-inline'",
  'img-src data:',
  'font-src data:',
  'media-src data:',
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

// A plain report reads as a document: the WebUI's system fonts, a readable
// measure and bordered tables. `:where()` keeps every rule at zero
// specificity, so the file's own styles win; an inline style is what the
// policy above allows.
const HTML_PREVIEW_BASE_STYLE = [
  ':where(html){color-scheme:light;}',
  ":where(body){margin:0;padding:24px 28px;font:14px/1.65 ui-sans-serif,system-ui,-apple-system,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;color:#0f172a;background:#fff;overflow-wrap:anywhere;}",
  ':where(h1,h2,h3,h4){line-height:1.3;margin:1.4em 0 .6em;}',
  ':where(h1){font-size:1.6em;}:where(h2){font-size:1.3em;}:where(h3){font-size:1.1em;}',
  ':where(p,ul,ol,table,pre,blockquote){margin:0 0 1em;}',
  ':where(table){border-collapse:collapse;width:auto;max-width:100%;font-size:13px;}',
  ':where(th,td){border:1px solid #e2e8f0;padding:6px 10px;text-align:left;vertical-align:top;}',
  ':where(th){background:#eff4fa;font-weight:600;}',
  ':where(code,pre){font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12.5px;}',
  ':where(pre){background:#eff4fa;padding:10px 12px;border-radius:8px;overflow:auto;}',
  ':where(img){max-width:100%;height:auto;}',
  ':where(a){color:#2563eb;}',
].join('');

/** The `srcdoc` of a sandboxed HTML preview. */
export function htmlPreviewDocument(html: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${HTML_PREVIEW_CSP}"><meta name="referrer" content="no-referrer"><style>${HTML_PREVIEW_BASE_STYLE}</style></head><body>${html}</body></html>`;
}

/**
 * The task's files: the server's list (newest first) and any streamed frames
 * it does not have yet, put in front.
 */
export function mergeArtifacts(
  listed: readonly WorkbenchArtifact[],
  streamed: readonly WorkbenchArtifact[],
): WorkbenchArtifact[] {
  const known = new Set(listed.map((artifact) => artifact.artifact_id));
  const extra = streamed.filter((artifact) => {
    if (known.has(artifact.artifact_id)) return false;
    known.add(artifact.artifact_id);
    return true;
  });
  return [...extra.reverse(), ...listed];
}

/**
 * The files of one run, in the order it made them: the streamed frames of its
 * turn and the listed files with its `run_id`.
 */
export function runArtifacts(
  listed: readonly WorkbenchArtifact[],
  streamed: readonly WorkbenchArtifact[],
  runId: string | undefined,
): WorkbenchArtifact[] {
  const own = runId
    ? listed.filter((artifact) => artifact.run_id === runId)
    : [];
  return mergeArtifacts(own, streamed).reverse();
}
