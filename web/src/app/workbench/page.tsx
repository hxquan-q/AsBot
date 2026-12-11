import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BookOpenIcon } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { ShellSidebarTrigger } from '@/components/shell/shell-header';
import {
  getCapabilities,
  listAllArtifacts,
  type WorkbenchBot,
  type WorkbenchTaskArtifact,
} from './api';
import { ArtifactTypeIcon, downloadArtifact } from './components/artifact-card';
import { ArtifactViewer } from './components/artifact-viewer';
import {
  ChatComposer,
  type ChatComposerHandle,
} from './components/chat-composer';
import { EmployeePicker } from './components/employee-picker';
import { StarterPrompts } from './components/starter-prompts';
import { useWorkbench } from './context';
import { startTask } from './store';

const LAST_BOT_KEY = 'workbench_last_bot';
const RECENT_FILES = 3;

/** The one asked for, else the one the employee last sent to, else the first. */
function defaultBot(bots: WorkbenchBot[], wanted: string | null): string {
  const last = localStorage.getItem(LAST_BOT_KEY);
  for (const uuid of [wanted, last])
    if (uuid && bots.some((bot) => bot.uuid === uuid)) return uuid;
  return bots[0]?.uuid ?? '';
}

/** The knowledge bases the picked digital employee's runs can search; empty until known. */
function useKnowledgeBases(botUuid: string): string[] {
  const [loaded, setLoaded] = useState<{ bot: string; names: string[] }>();
  useEffect(() => {
    if (!botUuid) return;
    let live = true;
    // A summary chip; the composer works without it.
    getCapabilities(botUuid).then(
      (value) =>
        live &&
        setLoaded({
          bot: botUuid,
          names: value.knowledge_bases.map((item) => item.name),
        }),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [botUuid]);
  return loaded?.bot === botUuid ? loaded.names : [];
}

/** The employee's newest files across tasks. */
function useRecentFiles(): WorkbenchTaskArtifact[] {
  const [files, setFiles] = useState<WorkbenchTaskArtifact[]>([]);
  useEffect(() => {
    let live = true;
    // Shortcuts only; the files page shows load errors.
    listAllArtifacts().then(
      (items) => live && setFiles(items.slice(0, RECENT_FILES)),
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);
  return files;
}

/**
 * New task, laid out as the approved cobalt home draft (dev-docs/
 * digital-employee/frontend-baseline.md, wb4) on the WorkBuddy composition:
 * a product label, the greeting and a line on what the workbench does, the
 * composer as a white card with a cobalt frame on an ice-blue tray (employee
 * picker with the portrait, attach, the employee's knowledge, labelled send)
 * and a hint under it, the employee's starter prompts as scenario cards and
 * the newest files as shortcuts. `?bot=` picks the digital employee and
 * `?prompt=` fills the message. The greeting comes in as the assistant-ui
 * registry thread's welcome message (https://github.com/assistant-ui/assistant-ui,
 * MIT License).
 */
export default function WorkbenchHomePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { me, bots, botsError, upsertTask, showError } = useWorkbench();
  const composer = useRef<ChatComposerHandle>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [text, setText] = useState(() => params.get('prompt') ?? '');
  const [attached, setAttached] = useState<File[]>([]);
  const botUuid = defaultBot(bots ?? [], picked ?? params.get('bot'));
  const bot = bots?.find((item) => item.uuid === botUuid);
  const knowledge = useKnowledgeBases(botUuid);
  const recent = useRecentFiles();
  const greeting = me?.user_name
    ? t('workbench.home.greeting', { name: me.user_name })
    : t('workbench.home.greetingAnonymous');

  // The viewer keeps the last file while it animates closed.
  const [opened, setOpened] = useState<WorkbenchTaskArtifact | null>(null);
  const [viewing, setViewing] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const download = useCallback(
    (artifact: WorkbenchTaskArtifact) => {
      setDownloading(true);
      downloadArtifact(artifact.task_uuid, artifact)
        .catch(showError)
        .finally(() => setDownloading(false));
    },
    [showError],
  );

  // Sending opens the task page; load its code now so the message shows at once.
  useEffect(() => {
    void import('./tasks/page');
  }, []);

  const send = () => {
    const message = text.trim();
    if ((!message && !attached.length) || !botUuid) return;
    localStorage.setItem(LAST_BOT_KEY, botUuid);
    // The message shows at once under a draft; the draft moves to the task once it exists.
    navigate(
      `/workbench/tasks/${startTask(botUuid, message, upsertTask, attached)}`,
    );
  };

  // The paste and Shift+Enter hint is for a keyboard. A touch screen leaves it
  // out unless the line says there is no employee to ask.
  const touchHidesHint = bots?.length !== 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-12 shrink-0 items-center px-4">
        <ShellSidebarTrigger />
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4">
        <div className="mx-auto flex w-full max-w-[880px] flex-col items-center pt-[clamp(8px,6vh,72px)] pb-10">
          <span className="bg-accent text-accent-foreground rounded-full px-4 py-1.5 text-note font-medium">
            {t('workbench.home.eyebrow')}
          </span>
          <h1
            data-testid="workbench-greeting"
            className="text-foreground fade-in slide-in-from-bottom-1 animate-in fill-mode-both motion-reduce:animate-none mt-4 text-center text-3xl leading-tight font-bold tracking-tight text-balance duration-200 [overflow-wrap:anywhere] sm:text-display"
          >
            {greeting}
          </h1>
          <p className="text-muted-foreground mt-2.5 max-w-[640px] text-center text-lead leading-relaxed">
            {t('workbench.home.subtitle')}
          </p>
          <div
            className={cn(
              'bg-muted mt-7 w-full rounded-[26px] p-2.5 pb-0',
              touchHidesHint && 'pointer-coarse:pb-2.5',
            )}
          >
            <ChatComposer
              ref={composer}
              value={text}
              onChange={setText}
              onSubmit={send}
              placeholder={t('workbench.home.placeholder')}
              inputLabel={t('workbench.thread.inputLabel')}
              sendLabel={t('workbench.thread.send')}
              disabled={bots?.length === 0}
              sendDisabled={!botUuid}
              autoFocus
              files={attached}
              onFilesChange={setAttached}
              leadingTools={
                bots === null ? (
                  botsError ? null : (
                    <Skeleton className="h-9 w-36 rounded-xl" />
                  )
                ) : (
                  <EmployeePicker
                    bots={bots}
                    botUuid={botUuid}
                    onSelect={setPicked}
                    variant="bar"
                  />
                )
              }
              afterAttach={
                knowledge.length ? (
                  // Every knowledge base the employee's runs read, on hover,
                  // focus or a tap.
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        data-testid="workbench-composer-knowledge"
                        aria-label={`${t('workbench.capabilities.knowledgeBases')}: ${knowledge.join(', ')}`}
                        className="border-border text-foreground/80 hover:bg-accent focus-visible:ring-ring/50 hidden h-9 min-w-0 items-center gap-1.5 rounded-xl border px-3 text-sm transition-colors duration-150 ease-standard outline-none focus-visible:ring-2 sm:flex"
                      >
                        <BookOpenIcon
                          className="text-primary size-4 shrink-0"
                          aria-hidden="true"
                        />
                        <span className="truncate">{knowledge[0]}</span>
                        {knowledge.length > 1 ? (
                          <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
                            +{knowledge.length - 1}
                          </span>
                        ) : null}
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" className="max-w-72">
                      <p className="font-medium">
                        {t('workbench.capabilities.knowledgeBases')}
                      </p>
                      <ul className="mt-1 list-disc ps-4">
                        {knowledge.map((name, index) => (
                          <li key={index}>{name}</li>
                        ))}
                      </ul>
                    </TooltipContent>
                  </Tooltip>
                ) : null
              }
            />
            <p
              className={cn(
                'text-muted-foreground px-3 py-2.5 text-center text-xs',
                touchHidesHint && 'pointer-coarse:hidden',
              )}
            >
              {t(
                bots?.length === 0
                  ? 'workbench.home.noBots'
                  : 'workbench.home.hint',
              )}
            </p>
          </div>
          <StarterPrompts
            className="mt-6"
            prompts={bot?.starter_prompts ?? []}
            onPick={(prompt) => {
              setText(prompt);
              composer.current?.focus();
            }}
          />
          {recent.length ? (
            <section
              data-testid="workbench-recent-files"
              aria-label={t('workbench.home.recentFiles')}
              className="mt-6 flex w-full flex-wrap items-center gap-3"
            >
              <h2 className="text-foreground me-1 text-lead font-semibold">
                {t('workbench.home.recentFiles')}
              </h2>
              {recent.map((artifact) => (
                <button
                  key={`${artifact.task_uuid}/${artifact.artifact_id}`}
                  type="button"
                  data-testid="workbench-recent-file"
                  title={artifact.name}
                  onClick={() => {
                    setOpened(artifact);
                    setViewing(true);
                  }}
                  className="bg-card border-border hover:border-primary/40 focus-visible:ring-ring/50 flex h-12 max-w-full min-w-0 flex-1 basis-48 items-center gap-2.5 rounded-xl border ps-2 pe-4 text-left text-sm transition-[border-color,box-shadow] duration-200 ease-standard outline-none hover:shadow-raised focus-visible:ring-2 motion-reduce:transition-none"
                >
                  <ArtifactTypeIcon artifact={artifact} />
                  <span className="truncate">{artifact.name}</span>
                </button>
              ))}
            </section>
          ) : null}
        </div>
      </div>
      <ArtifactViewer
        taskUuid={opened?.task_uuid ?? ''}
        artifact={viewing ? opened : null}
        onClose={() => setViewing(false)}
        downloading={downloading}
        onDownload={() => opened && download(opened)}
      />
    </div>
  );
}
