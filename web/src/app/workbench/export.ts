import { getHistory, listArtifacts } from './api';
import { runArtifacts, saveBlob } from './artifacts';
import { mergeTurn, type WorkbenchArtifact, type WorkbenchTurn } from './turns';

// The most turns the history route returns in one page.
const PAGE_SIZE = 50;
// Characters a file name cannot hold on common systems, control characters included.
const UNSAFE_NAME = /[\\/:*?"<>|\u0000-\u001f\u007f]/g;
// A Markdown code fence: three or more backticks or tildes, indented up to three spaces.
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/**
 * The text with a closing fence added when it leaves a code block open, so
 * the block does not swallow the rest of the document.
 */
export function closeFences(text: string): string {
  let open: string | null = null;
  for (const line of text.split('\n')) {
    const fence = FENCE.exec(line)?.[1];
    if (!fence) continue;
    if (open === null) open = fence;
    // A closing fence repeats the opening character at least as often and
    // has nothing after it.
    else if (
      fence[0] === open[0] &&
      fence.length >= open.length &&
      line.trim() === fence
    )
      open = null;
  }
  return open === null ? text : `${text}\n${open}`;
}

/** The task title on one line, as the document heading. */
function headingTitle(title: string): string {
  return title.replace(/\s+/g, ' ').trim();
}

/** A file name for the task: no unsafe characters, and no trailing dots or spaces Windows drops. */
export function exportFileName(title: string): string {
  const name = headingTitle(title)
    .replace(UNSAFE_NAME, '_')
    .replace(/[. ]+$/, '');
  return `${name || 'task'}.md`;
}

/** The words of the exported document, in the employee's language. */
export interface ExportLabels {
  me: string;
  assistant: string;
  attachments: string;
  files: string;
  stopped: string;
  failed: string;
}

/** Every turn of the task, oldest first. */
export async function allTurns(taskUuid: string): Promise<WorkbenchTurn[]> {
  const turns: WorkbenchTurn[] = [];
  let before: string | undefined;
  do {
    // Pages come newest first, turns oldest first within a page.
    const page = await getHistory(taskUuid, before, PAGE_SIZE);
    turns.unshift(...page.turns);
    before = page.next_before ?? undefined;
  } while (before);
  return turns;
}

/**
 * The task as Markdown: per turn its time, the message with the names of the
 * files sent with it, then the reply, the names of the files the run made and
 * how a run that did not complete ended. Tool steps are left out.
 */
export function taskMarkdown(
  title: string,
  turns: readonly WorkbenchTurn[],
  listed: readonly WorkbenchArtifact[],
  labels: ExportLabels,
  formatTime: (date: Date) => string,
): string {
  const lines = [`# ${headingTitle(title)}`];
  for (const turn of turns) {
    const view = mergeTurn(turn);
    if (turn.created_at)
      lines.push('', `## ${formatTime(new Date(turn.created_at))}`);
    lines.push('', `**${labels.me}**`);
    if (turn.text) lines.push('', closeFences(turn.text));
    const attachments = turn.attachments ?? [];
    if (attachments.length)
      lines.push(
        '',
        `${labels.attachments}: ${attachments.map((file) => file.name).join(', ')}`,
      );
    lines.push('', `**${labels.assistant}**`);
    if (view.reply) lines.push('', closeFences(view.reply));
    const files = runArtifacts(listed, view.artifacts, view.runId);
    if (files.length)
      lines.push(
        '',
        `${labels.files}: ${files.map((file) => file.name).join(', ')}`,
      );
    if (view.state.status === 'error')
      lines.push(
        '',
        `> ${view.state.code === 'cancelled' ? labels.stopped : labels.failed}`,
      );
  }
  return `${lines.join('\n')}\n`;
}

/** Download the whole task as a Markdown file named after its title. */
export async function exportTask(
  taskUuid: string,
  title: string,
  labels: ExportLabels,
  formatTime: (date: Date) => string,
) {
  const [turns, listed] = await Promise.all([
    allTurns(taskUuid),
    listArtifacts(taskUuid),
  ]);
  const markdown = taskMarkdown(title, turns, listed, labels, formatTime);
  saveBlob(
    new Blob([markdown], { type: 'text/markdown;charset=utf-8' }),
    exportFileName(title),
  );
}
