// The assistant-ui registry `ToolFallback` composition
// (https://r.assistant-ui.com/tool-fallback.json, MIT License, see
// ../../../components/assistant-ui/LICENSE): the status, tool name and
// duration as the trigger, the arguments and the result folded under it.
// Modified for AsBot: an MCP tool shows by its own name, without the server
// prefix; the result is shown as `formatValue` reads it (the MCP text wrapper
// taken off, JSON indented); a failed call shows in the destructive colour and
// opens on its error, which comes back as its result as in the registry's
// "tool threw" state; a result that links to a business-system draft through
// `form_url` adds the draft card under the trigger; the approval controls are
// left out.
import { useState } from 'react';
import type { ToolCallMessagePartComponent } from '@assistant-ui/react';
import {
  ToolFallbackArgs,
  ToolFallbackContent,
  ToolFallbackResult,
  ToolFallbackRoot,
  ToolFallbackTrigger,
} from '@/components/assistant-ui/elements/tool-fallback.aui';
import { draftFromResult } from '../drafts';
import { mcpToolName } from '../tool-taxonomy';
import { formatValue } from '../turn-summary';
import { DraftCard } from './draft-card';

/** One tool call of a reply, as `replyParts` gives it. */
export const ToolCall: ToolCallMessagePartComponent = ({
  toolName,
  argsText,
  result,
  isError,
  status,
}) => {
  const failed = isError === true;
  const [open, setOpen] = useState(failed);
  // A call that fails while the reply is open opens on its error.
  const [wasFailed, setWasFailed] = useState(failed);
  if (failed !== wasFailed) {
    setWasFailed(failed);
    if (failed) setOpen(true);
  }
  const text = formatValue(result);
  const draft =
    !failed && status.type === 'complete' ? draftFromResult(result) : null;
  const state = failed
    ? 'failed'
    : status.type === 'running'
      ? 'running'
      : status.type === 'incomplete'
        ? 'stopped'
        : 'completed';

  return (
    <ToolFallbackRoot
      open={open}
      onOpenChange={setOpen}
      data-testid="workbench-step"
      data-status={state}
    >
      <ToolFallbackTrigger
        toolName={mcpToolName(toolName)}
        status={status}
        isError={isError}
        className={failed ? 'text-destructive hover:text-destructive' : ''}
      />
      {draft ? (
        <div className="ps-6 pt-1 pb-2">
          <DraftCard draft={draft} />
        </div>
      ) : null}
      <ToolFallbackContent>
        <ToolFallbackArgs argsText={argsText} />
        {text ? <ToolFallbackResult result={text} /> : null}
      </ToolFallbackContent>
    </ToolFallbackRoot>
  );
};
