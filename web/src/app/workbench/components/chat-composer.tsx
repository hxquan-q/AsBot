// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/ChatComposer.tsx
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ../third_party/paperclip/LICENSE).
// Modified for AsBot: Enter sends and Shift+Enter breaks the line; files are
// held by the caller and go with the message when it is sent (no upload on
// attach), so the chips have no upload status but a remove button, pasted
// files are attached too, and a message may be files without text; the file
// count, total size and names are checked before files are added; tones, translucent
// surface and list editing are dropped; labels are translated. Two layouts
// after the approved cobalt drafts (dev-docs/digital-employee/
// frontend-baseline.md, wb4): the home page's card with a cobalt focus frame
// and a toolbar (employee, attach, knowledge, labelled send), and the task
// page's single row.
// The shell's drag and focus handling, the input and the file tiles are the
// assistant-ui registry thread's `Composer`, `ComposerAction` and attachment
// tile (https://github.com/assistant-ui/assistant-ui, MIT License, see
// ../../../components/assistant-ui/LICENSE), on plain React state instead of
// the composer runtime.
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  ArrowUpRightIcon,
  FileTextIcon,
  PaperclipIcon,
  XIcon,
} from 'lucide-react';
import { TooltipIconButton } from '@/components/assistant-ui/elements/tooltip-icon-button';
import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { formatBytes } from '../artifacts';
import { errorText } from '../errors';
import { PRIMARY_ACTION_CLASS } from './workbench-page';

// `max-h-48` of the registry input.
const MAX_TEXTAREA_HEIGHT_PX = 192;

/**
 * The registry composer's variables, which its thread root sets. The surface
 * is the page's own white, the radius 22px and the padding 10px, as on the
 * WorkBuddy composers (dev-docs/digital-employee/frontend-baseline.md),
 * instead of the registry's tinted muted and 8px padding; the input is 56px
 * instead of 40px for the same reason.
 */
export const COMPOSER_VARS = {
  '--composer-bg': 'var(--color-card)',
  '--composer-radius': '1.375rem',
  '--composer-padding': '10px',
} as CSSProperties;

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
  sendDisabled?: boolean;
  autoFocus?: boolean;
  /** The files that go with the message. */
  files?: File[];
  /** Given, files can be attached, dropped, pasted and removed. */
  onFilesChange?: (files: File[]) => void;
  /**
   * `hero`: the home page's card, the input over a toolbar; `inline`: the
   * task page's one row of attach, input and send.
   */
  variant?: 'hero' | 'inline';
  /** Start of the toolbar (hero) or under the input (inline), e.g. the employee picker. */
  leadingTools?: ReactNode;
  /** Right of the attach button in the hero toolbar, e.g. the knowledge base chip. */
  afterAttach?: ReactNode;
  /** Just left of the send button, e.g. the stop button; in its place while there is nothing to send. */
  trailingTools?: ReactNode;
  className?: string;
}

function dragHasFiles(event: DragEvent<HTMLDivElement>): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files');
}

/** An image file's object URL while the tile shows it. */
function usePreviewUrl(file: File): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!file.type.startsWith('image/')) return;
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => {
      URL.revokeObjectURL(next);
      setUrl(undefined);
    };
  }, [file]);
  return url;
}

/** The registry's composer attachment tile: a thumbnail, the name on hover. */
function FileTile({
  file,
  removeLabel,
  onRemove,
}: {
  file: File;
  removeLabel: string;
  onRemove?: () => void;
}) {
  const src = usePreviewUrl(file);
  const label = `${file.name} · ${formatBytes(file.size)}`;
  return (
    <div className="aui-attachment-root animate-in fade-in-0 zoom-in-95 relative duration-200 motion-reduce:animate-none">
      <Tooltip>
        <TooltipTrigger asChild>
          <div
            role="group"
            tabIndex={0}
            aria-label={label}
            className="aui-attachment-tile bg-muted hover:after:bg-foreground/10 focus-visible:ring-ring/50 relative flex size-14 cursor-default items-center justify-center overflow-hidden rounded-[calc(var(--composer-radius,1rem)-var(--composer-padding,8px))] transition-transform outline-none after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:ring-1 after:ring-black/10 after:transition-colors after:ring-inset focus-visible:ring-1 motion-reduce:transition-none dark:after:ring-white/10"
          >
            {src ? (
              <img src={src} alt="" className="size-full object-cover" />
            ) : (
              <FileTextIcon className="text-muted-foreground/80 size-6 stroke-[1.5]" />
            )}
          </div>
        </TooltipTrigger>
        <TooltipContent side="top">{label}</TooltipContent>
      </Tooltip>
      {onRemove ? (
        <TooltipIconButton
          tooltip={removeLabel}
          side="top"
          onClick={onRemove}
          className="aui-attachment-tile-remove absolute end-1 top-1 size-5 rounded-full bg-black/50! text-white after:absolute after:-inset-1.5 hover:bg-black/70! hover:text-white! transition-[background-color,scale] duration-150 ease-standard motion-safe:active:scale-[0.96] motion-reduce:transition-none"
        >
          <XIcon className="size-3 stroke-[2.5]" />
        </TooltipIconButton>
      ) : null}
    </div>
  );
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
      sendDisabled = false,
      autoFocus = false,
      files = [],
      onFilesChange,
      variant = 'hero',
      leadingTools,
      afterAttach,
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
    const canSend =
      !disabled &&
      !sendDisabled &&
      (value.trim().length > 0 || files.length > 0);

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

    const attach = onFilesChange ? (
      <>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={handleFileInputChange}
        />
        <TooltipIconButton
          tooltip={t('workbench.thread.attach')}
          side="bottom"
          variant="outline"
          data-testid="workbench-attach"
          onClick={() => fileInputRef.current?.click()}
          disabled={!canAttach}
          className="aui-composer-add-attachment text-muted-foreground hover:text-primary hover:border-primary/40 hover:bg-accent size-9 shrink-0 rounded-xl p-0 shadow-none transition-[color,background-color,border-color,scale] duration-150 ease-standard motion-safe:active:scale-[0.96] motion-reduce:transition-none [&_svg]:size-4"
        >
          <PaperclipIcon />
        </TooltipIconButton>
      </>
    ) : null;
    // A trailing control (the stop button) stands in for an empty send.
    const send =
      trailingTools && !canSend ? null : (
        <Button
          type="button"
          data-testid="workbench-send"
          aria-label={sendLabel}
          onClick={() => {
            if (canSend) onSubmit();
          }}
          disabled={!canSend}
          className={cn(
            'aui-composer-send h-9 shrink-0 gap-1 px-4 text-sm font-medium',
            PRIMARY_ACTION_CLASS,
          )}
        >
          {sendLabel}
          <ArrowUpRightIcon className="size-4" aria-hidden="true" />
        </Button>
      );
    const input = (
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
        enterKeyHint="send"
        rows={1}
        className={cn(
          'aui-composer-input caret-primary placeholder:text-muted-foreground/70 max-h-48 w-full resize-none bg-transparent text-lead leading-6 outline-none',
          variant === 'hero' ? 'min-h-16 px-2 pt-1' : 'min-h-9 px-1 py-1.5',
        )}
      />
    );

    return (
      <div
        data-testid="workbench-composer"
        data-slot="aui_composer-shell"
        data-variant={variant}
        data-dragging={isDragOver}
        style={COMPOSER_VARS}
        className={cn(
          'data-[dragging=true]:border-ring flex w-full cursor-text flex-col gap-2 rounded-(--composer-radius) border bg-(--composer-bg) transition-[border-color,box-shadow] duration-200 ease-standard motion-reduce:transition-none data-[dragging=true]:border-dashed data-[dragging=true]:bg-[color-mix(in_oklab,var(--color-accent)_50%,var(--color-background))]',
          variant === 'hero'
            ? 'border-primary focus-within:ring-ring/15 border-2 p-3 shadow-raised focus-within:ring-[3px]'
            : 'border-border focus-within:border-primary focus-within:ring-ring/12 p-2 shadow-raised focus-within:ring-[3px]',
          disabled && 'opacity-60',
          className,
        )}
        onMouseDown={(event) => {
          // A press on the shell itself puts the caret in the input.
          if (event.target === event.currentTarget) {
            event.preventDefault();
            textareaRef.current?.focus();
          }
        }}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {files.length > 0 ? (
          <div
            data-testid="workbench-composer-files"
            className="aui-composer-attachments flex w-full flex-row items-center gap-2 overflow-x-auto px-0.5 pt-0.5 empty:hidden"
          >
            {files.map((file, index) => (
              <FileTile
                key={`${index}:${file.name}`}
                file={file}
                removeLabel={t('workbench.thread.removeFile', {
                  name: file.name,
                })}
                onRemove={
                  onFilesChange && !disabled
                    ? () => onFilesChange(files.filter((_, at) => at !== index))
                    : undefined
                }
              />
            ))}
          </div>
        ) : null}
        {variant === 'hero' ? (
          <>
            {input}
            <div className="aui-composer-action-wrapper relative flex items-center justify-between gap-2">
              <div className="aui-composer-action-start flex min-w-0 items-center gap-2">
                {leadingTools}
                {leadingTools && attach ? (
                  <span
                    aria-hidden="true"
                    className="bg-border mx-0.5 h-6 w-px shrink-0"
                  />
                ) : null}
                {attach}
                {afterAttach}
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {trailingTools}
                {send}
              </div>
            </div>
          </>
        ) : (
          <div className="aui-composer-action-wrapper flex items-end gap-2">
            {attach}
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              {input}
              {leadingTools ? (
                <div className="flex min-w-0 items-center gap-2 px-1">
                  {leadingTools}
                </div>
              ) : null}
            </div>
            {trailingTools}
            {send}
          </div>
        )}
      </div>
    );
  },
);
