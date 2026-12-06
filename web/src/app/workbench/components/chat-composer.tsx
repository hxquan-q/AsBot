// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/ChatComposer.tsx
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ../third_party/paperclip/LICENSE).
// Modified for AsBot: Enter sends and Shift+Enter breaks the line; the
// attachments, drag-and-drop, tones, translucent surface, single-line mode and
// list editing are dropped (the workbench sends text only); the send label is
// required and translated by the caller.
import {
  forwardRef,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { SendIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

const MAX_TEXTAREA_HEIGHT_PX = 200;

export interface ChatComposerHandle {
  focus: () => void;
}

interface ChatComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  placeholder?: string;
  /** Accessible name of the textarea. */
  inputLabel: string;
  sendLabel: string;
  disabled?: boolean;
  autoFocus?: boolean;
  /** Left of the footer, e.g. the employee picker. */
  leadingTools?: ReactNode;
  /** Just left of the send button, e.g. the stop button. */
  trailingTools?: ReactNode;
  className?: string;
}

export const ChatComposer = forwardRef<ChatComposerHandle, ChatComposerProps>(
  function ChatComposer(
    {
      value,
      onChange,
      onSubmit,
      placeholder,
      inputLabel,
      sendLabel,
      disabled = false,
      autoFocus = false,
      leadingTools,
      trailingTools,
      className,
    },
    forwardedRef,
  ) {
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const canSend = !disabled && value.trim().length > 0;

    useImperativeHandle(
      forwardedRef,
      () => ({ focus: () => textareaRef.current?.focus() }),
      [],
    );

    // Grow with the text up to a cap, then scroll.
    useLayoutEffect(() => {
      const element = textareaRef.current;
      if (!element) return;
      element.style.height = 'auto';
      element.style.height = `${Math.min(element.scrollHeight, MAX_TEXTAREA_HEIGHT_PX)}px`;
    }, [value]);

    function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
      // Enter that confirms an IME composition must not send.
      if (event.nativeEvent.isComposing || event.keyCode === 229) return;
      if (
        event.key === 'Enter' &&
        !event.shiftKey &&
        !event.altKey &&
        !event.metaKey &&
        !event.ctrlKey
      ) {
        event.preventDefault();
        if (canSend) onSubmit();
      }
    }

    return (
      <div
        data-testid="workbench-composer"
        className={cn(
          'border-border bg-card focus-within:border-muted-foreground/40 relative rounded-xl border px-3 pt-2.5 pb-2 transition-colors duration-150',
          disabled && 'opacity-60',
          className,
        )}
      >
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          aria-label={inputLabel}
          disabled={disabled}
          autoFocus={autoFocus}
          rows={1}
          className="text-foreground placeholder:text-muted-foreground block max-h-[200px] min-h-[22px] w-full resize-none overflow-y-auto border-0 bg-transparent p-0 text-sm leading-6 outline-none focus:ring-0 focus:outline-none"
        />
        <div className="mt-2 flex min-w-0 items-center gap-2">
          {leadingTools}
          <span className="flex-1" />
          {trailingTools}
          <button
            type="button"
            onClick={() => {
              if (canSend) onSubmit();
            }}
            disabled={!canSend}
            aria-label={sendLabel}
            title={sendLabel}
            className={cn(
              'grid h-7 w-7 shrink-0 place-items-center rounded-md transition-colors duration-150 disabled:cursor-not-allowed',
              canSend
                ? 'bg-foreground text-background hover:opacity-90'
                : 'bg-accent text-muted-foreground',
            )}
          >
            <SendIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    );
  },
);
