// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/components/CommandPalette.tsx
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ../third_party/paperclip/LICENSE).
// Modified for AsBot: Ctrl/Cmd+K opens a dialog over the workbench's own data.
// The employee's tasks and digital employees come from the workbench context
// and are ranked in the browser with paperclip's project scoring (name exact,
// prefix, substring, then description and fuzzy), above the four workbench
// pages; the server search, search operators, projects, labels and creation
// actions are dropped; texts are translated.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import {
  BotIcon,
  CalendarClockIcon,
  FolderIcon,
  MessageSquareIcon,
  PinIcon,
  SquarePenIcon,
  type LucideIcon,
} from 'lucide-react';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import LoadErrorState from '@/components/LoadErrorState';
import { errorText } from '../errors';
import { useWorkbench } from '../context';

const TASK_LIMIT = 10;
const BOT_LIMIT = 5;

/** The key combination that opens the palette, as this platform writes it. */
export const PALETTE_SHORTCUT = /Mac|iPhone|iPad/.test(navigator.userAgent)
  ? '⌘K'
  : 'Ctrl K';

/** True when every char of `needle` appears in `haystack` in order (fuzzy). */
function isSubsequence(needle: string, haystack: string): boolean {
  let i = 0;
  for (let j = 0; j < haystack.length && i < needle.length; j += 1) {
    if (haystack[j] === needle[i]) i += 1;
  }
  return i === needle.length;
}

/**
 * Score an item against a lowercased query. Higher is a better match; `null`
 * means no match. Prefers name hits (exact > prefix > substring) over
 * description hits, with fuzzy subsequence as a last resort.
 */
function scoreMatch(
  name: string,
  description: string,
  q: string,
): number | null {
  if (name === q) return 1000;
  // Shorter names rank first, but a prefix match never sinks below the substring band.
  if (name.startsWith(q)) return Math.max(700, 900 - name.length);
  const nameIdx = name.indexOf(q);
  if (nameIdx >= 0) return 700 - nameIdx;
  if (description.includes(q)) return 400;
  if (isSubsequence(q, name)) return 200;
  return null;
}

/** The best `limit` matches for `q`, keeping the list's order among equal scores. */
function rank<T>(
  items: readonly T[],
  q: string,
  name: (item: T) => string,
  description: (item: T) => string,
  limit: number,
): T[] {
  return items
    .map((item) => ({
      item,
      score: scoreMatch(
        name(item).toLowerCase(),
        description(item).toLowerCase(),
        q,
      ),
    }))
    .filter(
      (entry): entry is { item: T; score: number } => entry.score !== null,
    )
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.item);
}

interface Page {
  to: string;
  label: string;
  icon: LucideIcon;
}

/** Ctrl/Cmd+K search over the employee's tasks, digital employees and the workbench pages. */
export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { tasks, bots, tasksError, botsError, refreshTasks, refreshBots } =
    useWorkbench();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      // Caps Lock or Shift makes the key "K".
      if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        onOpenChange(true);
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onOpenChange]);

  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  const botNames = useMemo(
    () => new Map((bots ?? []).map((bot) => [bot.uuid, bot.name])),
    [bots],
  );
  const untitled = t('workbench.tasks.untitled');
  const pages: Page[] = [
    {
      to: '/workbench',
      label: t('workbench.nav.newTask'),
      icon: SquarePenIcon,
    },
    { to: '/workbench/bots', label: t('workbench.nav.bots'), icon: BotIcon },
    {
      to: '/workbench/schedules',
      label: t('workbench.nav.schedules'),
      icon: CalendarClockIcon,
    },
    {
      to: '/workbench/files',
      label: t('workbench.nav.files'),
      icon: FolderIcon,
    },
  ];

  // The list is pinned first, then most recently updated, so with no query it is the recent tasks.
  const shownTasks = q
    ? rank(
        tasks ?? [],
        q,
        (task) => task.title || untitled,
        (task) => botNames.get(task.bot_uuid) ?? '',
        TASK_LIMIT,
      )
    : (tasks ?? []).slice(0, TASK_LIMIT);
  const shownBots = q
    ? rank(
        bots ?? [],
        q,
        (bot) => bot.name,
        (bot) => `${bot.description} ${bot.category ?? ''}`,
        BOT_LIMIT,
      )
    : [];
  const shownPages = q
    ? rank(
        pages,
        q,
        (page) => page.label,
        () => '',
        pages.length,
      )
    : pages;

  const employeeFirst = Boolean(
    q &&
    shownBots[0]?.name.toLowerCase() === q &&
    shownTasks[0]?.title?.toLowerCase() !== q,
  );
  const employeeGroup =
    shownBots.length > 0 ? (
      <CommandGroup heading={t('workbench.nav.bots')}>
        {shownBots.map((bot) => (
          <CommandItem
            key={bot.uuid}
            value={`bot:${bot.uuid}`}
            onSelect={() => go(`/workbench/bots/${bot.uuid}`)}
            className="gap-2"
          >
            <BotIcon
              className="text-muted-foreground size-4 shrink-0"
              aria-hidden="true"
            />
            <span className="min-w-0 flex-1 truncate">{bot.name}</span>
            {bot.description ? (
              <span className="text-muted-foreground max-w-[50%] shrink-0 truncate text-xs">
                {bot.description}
              </span>
            ) : null}
          </CommandItem>
        ))}
      </CommandGroup>
    ) : null;

  // The blank palette lists recent tasks and pages. Searching also needs the employee directory.
  const directoryError = q ? botsError : null;
  const loadingTasks = tasks === null && !tasksError;
  const loadingBots = Boolean(q) && bots === null && !directoryError;
  const failureTitles = [
    tasksError && t('workbench.tasks.loadFailed'),
    directoryError && t('workbench.bots.loadFailed'),
  ].filter(Boolean);
  const failureCodes = [tasksError, directoryError].filter(
    (code): code is string => !!code,
  );
  const complete = !loadingTasks && !loadingBots && !failureCodes.length;

  async function retrySearch() {
    inputRef.current?.focus();
    await Promise.all([
      tasksError && refreshTasks(),
      directoryError && refreshBots(),
    ]);
  }

  function go(path: string) {
    onOpenChange(false);
    navigate(path);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        hideCloseButton
        data-testid="workbench-palette"
        className="top-[min(20%,6rem)] flex max-h-[78dvh] translate-y-0 flex-col gap-0 overflow-y-auto rounded-2xl p-0 sm:max-w-xl"
      >
        <DialogTitle className="sr-only">
          {t('workbench.palette.title')}
        </DialogTitle>
        <DialogDescription className="sr-only">
          {t('workbench.palette.placeholder')}
        </DialogDescription>
        {/* Ranked here, so cmdk only handles the keyboard selection. */}
        <Command shouldFilter={false} className="h-auto min-h-0">
          <CommandInput
            ref={inputRef}
            placeholder={t('workbench.palette.placeholder')}
            value={query}
            onValueChange={setQuery}
            className="h-11"
          />
          <CommandList className="max-h-[min(60dvh,420px)]">
            {complete && (
              <CommandEmpty>{t('workbench.palette.empty')}</CommandEmpty>
            )}
            {employeeFirst && employeeGroup}
            {shownTasks.length > 0 ? (
              <CommandGroup heading={t('workbench.palette.tasks')}>
                {shownTasks.map((task) => {
                  const Icon = task.pinned ? PinIcon : MessageSquareIcon;
                  return (
                    <CommandItem
                      key={task.uuid}
                      value={`task:${task.uuid}`}
                      onSelect={() => go(`/workbench/tasks/${task.uuid}`)}
                      className="gap-2"
                    >
                      <Icon
                        className="text-muted-foreground size-4 shrink-0"
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1 truncate">
                        {task.title || untitled}
                      </span>
                      <span className="text-muted-foreground max-w-[40%] shrink-0 truncate text-xs">
                        {botNames.get(task.bot_uuid)}
                      </span>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ) : null}
            {!employeeFirst && employeeGroup}
            {shownPages.length > 0 ? (
              <CommandGroup heading={t('workbench.palette.pages')}>
                {shownPages.map((page) => (
                  <CommandItem
                    key={page.to}
                    value={`page:${page.to}`}
                    onSelect={() => go(page.to)}
                    className="gap-2"
                  >
                    <page.icon
                      className="text-muted-foreground size-4 shrink-0"
                      aria-hidden="true"
                    />
                    {page.label}
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null}
          </CommandList>
        </Command>
        {(loadingTasks || loadingBots) && (
          <p
            role="status"
            className="shrink-0 px-4 py-2 text-sm text-muted-foreground"
          >
            {[
              loadingTasks && t('workbench.tasks.loading'),
              loadingBots && t('workbench.bots.loading'),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        )}
        {failureCodes.length > 0 && (
          <LoadErrorState
            compact
            title={failureTitles.join(' · ')}
            description={[
              ...new Set(failureCodes.map((code) => errorText(t, code))),
            ].join(' ')}
            onRetry={retrySearch}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
