// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/ChatComposer.tsx
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ../third_party/paperclip/LICENSE).
// Modified for AsBot: Enter sends and Shift+Enter breaks the line; files are
// held by the caller and go with the message when it is sent (no upload on
// attach), so the chips have no upload status but a remove button, pasted
// files are attached too, and a message may be files without text; the file
// count, total size and names are checked before files are added; tones, translucent
// surface, single-line mode and list editing are dropped; labels are
// translated.
import {
  forwardRef,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { PaperclipIcon, SendIcon, XIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatBytes } from '../artifacts';
import { errorText } from '../errors';

const MAX_TEXTAREA_HEIGHT_PX = 200;
// The server's limits for the files of one message (workbench_task.py).
const MAX_FILES = 5;
const MAX_FILES_BYTES = 10 * 1024 * 1024 - 64 * 1024;

/** The server's file name rule (`_valid_file_name`): 1 to 255 characters, no path or control character. */
function validFileName(name: string): boolean {
  const chars = [...name];
  return (
    chars.length > 0 &&
    chars.length <= 255 &&
    name !== '.' &&
    name !== '..' &&
    !chars.some((c) => c === '/' || c === '\\' || c < ' ' || c === '\u007f')
  );
}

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
  /** The files that go with the message. */
  files?: File[];
  /** Given, files can be attached, dropped, pasted and removed. */
  onFilesChange?: (files: File[]) => void;
  /** Left of the footer, e.g. the employee picker. */
  leadingTools?: ReactNode;
  /** Just left of the send button, e.g. the stop button. */
  trailingTools?: ReactNode;
  className?: string;
}

function dragHasFiles(event: DragEvent<HTMLDivElement>): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files');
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
      files = [],
      onFilesChange,
      leadingTools,
      trailingTools,
      className,
    },
    forwardedRef,
  ) {
    const { t } = useTranslation();
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const dragDepthRef = useRef(0);
    const [isDragOver, setIsDragOver] = useState(false);
    const canAttach = onFilesChange !== undefined && !disabled;
    const canSend = !disabled && (value.trim().length > 0 || files.length > 0);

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

    /** Add files unless the message would go over the server's limits or a name breaks its rule. */
    function addFiles(added: File[]) {
      if (!onFilesChange || !added.length) return;
      const next = [...files, ...added];
      if (next.length > MAX_FILES) toast.error(errorText(t, 'too_many_files'));
      else if (next.reduce((sum, file) => sum + file.size, 0) > MAX_FILES_BYTES)
        toast.error(errorText(t, 'file_too_large'));
      else if (!added.every((file) => validFileName(file.name)))
        toast.error(errorText(t, 'file_name_invalid'));
      else onFilesChange(next);
    }

    function handleFileInputChange(event: ChangeEvent<HTMLInputElement>) {
      addFiles(Array.from(event.target.files ?? []));
      event.target.value = '';
    }

    function handlePaste(event: ClipboardEvent<HTMLTextAreaElement>) {
      const pasted = Array.from(event.clipboardData.files);
      if (!canAttach || !pasted.length) return;
      event.preventDefault();
      addFiles(pasted);
    }

    function resetDrag() {
      dragDepthRef.current = 0;
      setIsDragOver(false);
    }

    function handleDragEnter(event: DragEvent<HTMLDivElement>) {
      if (!canAttach || !dragHasFiles(event)) return;
      event.preventDefault();
      dragDepthRef.current += 1;
      setIsDragOver(true);
    }

    function handleDragOver(event: DragEvent<HTMLDivElement>) {
      if (!canAttach || !dragHasFiles(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    }

    function handleDragLeave(event: DragEvent<HTMLDivElement>) {
      if (!canAttach || !dragHasFiles(event)) return;
      event.preventDefault();
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setIsDragOver(false);
    }

    function handleDrop(event: DragEvent<HTMLDivElement>) {
      if (!canAttach || !dragHasFiles(event)) return;
      event.preventDefault();
      resetDrag();
      addFiles(Array.from(event.dataTransfer.files));
    }

    return (
      <div
        data-testid="workbench-composer"
        className={cn(
          'border-border bg-card focus-within:border-muted-foreground/40 relative rounded-xl border px-3 pt-2.5 pb-2 transition-colors duration-150',
          isDragOver && 'border-muted-foreground/50 bg-accent/20',
          disabled && 'opacity-60',
          className,
        )}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {isDragOver ? (
          <div className="border-muted-foreground/50 bg-background/80 text-muted-foreground pointer-events-none absolute inset-1.5 z-20 flex items-center justify-center rounded-lg border border-dashed text-xs">
            <span className="inline-flex items-center gap-2">
              <PaperclipIcon className="h-3.5 w-3.5" />
              {t('workbench.thread.dropFiles')}
            </span>
          </div>
        ) : null}
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          placeholder={placeholder}
          aria-label={inputLabel}
          disabled={disabled}
          autoFocus={autoFocus}
          rows={1}
          className="text-foreground placeholder:text-muted-foreground block max-h-[200px] min-h-[22px] w-full resize-none overflow-y-auto border-0 bg-transparent p-0 text-sm leading-6 outline-none focus:ring-0 focus:outline-none"
        />
        {files.length > 0 ? (
          <div
            data-testid="workbench-composer-files"
            className="border-border/80 bg-muted/20 mt-2 space-y-1 rounded-md border border-dashed p-1.5"
          >
            {files.map((file, index) => (
              <div
                key={`${index}:${file.name}`}
                className="bg-background/70 text-muted-foreground flex min-w-0 items-center gap-2 rounded-sm px-2 py-1 text-xs"
              >
                <PaperclipIcon className="h-3.5 w-3.5 shrink-0" />
                <span className="text-foreground min-w-0 flex-1 truncate">
                  {file.name}
                </span>
                <span className="shrink-0">{formatBytes(file.size)}</span>
                {onFilesChange ? (
                  <button
                    type="button"
                    onClick={() =>
                      onFilesChange(files.filter((_, at) => at !== index))
                    }
                    disabled={disabled}
                    aria-label={t('workbench.thread.removeFile', {
                      name: file.name,
                    })}
                    title={t('workbench.thread.removeFile', {
                      name: file.name,
                    })}
                    className="hover:bg-accent hover:text-foreground grid h-5 w-5 shrink-0 place-items-center rounded-sm transition-colors disabled:cursor-not-allowed"
                  >
                    <XIcon className="h-3 w-3" />
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
        <div className="mt-2 flex min-w-0 items-center gap-2">
          {onFilesChange ? (
            <>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={handleFileInputChange}
              />
              <button
                type="button"
                data-testid="workbench-attach"
                onClick={() => fileInputRef.current?.click()}
                disabled={!canAttach}
                aria-label={t('workbench.thread.attach')}
                title={t('workbench.thread.attach')}
                className="text-muted-foreground hover:bg-accent hover:text-foreground grid h-7 w-7 shrink-0 place-items-center rounded-md transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <PaperclipIcon className="h-4 w-4" />
              </button>
            </>
          ) : null}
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
