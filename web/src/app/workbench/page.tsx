import { createContext, useContext, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AssistantRuntimeProvider,
  useExternalStoreRuntime,
  type ThreadMessageLike,
} from '@assistant-ui/react';
import { BotIcon, MessageSquareIcon } from 'lucide-react';
import { ThreadComposer } from '@/components/assistant-ui/elements/thread.aui';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { createTask, type WorkbenchBot } from './api';
import { useWorkbench } from './context';
import { asMessage, messageText } from './runtime';
import { loadOlderTurns, sendMessage } from './store';

const NO_MESSAGES: ThreadMessageLike[] = [];
const RECENT_TASKS = 5;
const HOME_BOTS = 6;

const PickedBot = createContext<{
  bots: WorkbenchBot[];
  botUuid: string;
  pick: (botUuid: string) => void;
}>({ bots: [], botUuid: '', pick: () => {} });

/** Digital-employee picker at the bottom left of the home composer. */
function BotPicker() {
  const { t } = useTranslation();
  const { bots, botUuid, pick } = useContext(PickedBot);
  if (!bots.length)
    return (
      <span className="text-muted-foreground px-2 text-sm">
        {t('workbench.home.noBots')}
      </span>
    );
  return (
    <Select value={botUuid} onValueChange={pick}>
      <SelectTrigger
        size="sm"
        aria-label={t('workbench.home.pickBot')}
        className="max-w-60 rounded-full"
      >
        <BotIcon />
        <SelectValue placeholder={t('workbench.home.pickBot')} />
      </SelectTrigger>
      <SelectContent>
        {bots.map((bot) => (
          <SelectItem key={bot.uuid} value={bot.uuid}>
            {bot.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const COMPOSER_COMPONENTS = { ComposerExtra: BotPicker };

/**
 * Workbench home: the composer starts a task with the picked digital employee;
 * recent tasks and the employee's digital employees sit below it.
 */
export default function WorkbenchHomePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { bots, tasks, refreshTasks, showError } = useWorkbench();
  const [picked, setPicked] = useState(() => searchParams.get('bot'));
  const [sending, setSending] = useState(false);
  const botUuid =
    bots?.find((bot) => bot.uuid === picked)?.uuid ?? bots?.[0]?.uuid ?? '';
  const botName = (uuid: string) =>
    bots?.find((bot) => bot.uuid === uuid)?.name ?? '';

  const runtime = useExternalStoreRuntime<ThreadMessageLike>({
    messages: NO_MESSAGES,
    convertMessage: asMessage,
    isSendDisabled: !botUuid || sending,
    onNew: async (message) => {
      setSending(true);
      try {
        const task = await createTask(botUuid);
        // Load the new task's empty history first so the first message is not
        // loaded again as history when the task page opens.
        await loadOlderTurns(task.uuid);
        sendMessage(task.uuid, messageText(message)).catch(showError);
        void refreshTasks();
        navigate(`/workbench/tasks/${task.uuid}`);
      } catch (error) {
        showError(error);
        setSending(false);
      }
    },
  });

  const picker = useMemo(
    () => ({ bots: bots ?? [], botUuid, pick: setPicked }),
    [bots, botUuid],
  );

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-10 px-4 pt-[12vh] pb-12">
        <h1 className="text-center text-2xl font-semibold">
          {t('workbench.home.greeting')}
        </h1>
        <AssistantRuntimeProvider runtime={runtime}>
          <PickedBot.Provider value={picker}>
            <ThreadComposer
              components={COMPOSER_COMPONENTS}
              placeholder={t('workbench.home.placeholder')}
            />
          </PickedBot.Provider>
        </AssistantRuntimeProvider>

        <section className="flex flex-col gap-3">
          <SectionTitle
            title={t('workbench.home.recentTasks')}
            to="/workbench/tasks"
          />
          {tasks === null ? (
            <Skeleton className="h-24" />
          ) : tasks.length ? (
            <ul className="divide-y rounded-xl border">
              {tasks.slice(0, RECENT_TASKS).map((task) => (
                <li key={task.uuid}>
                  <Link
                    to={`/workbench/tasks/${task.uuid}`}
                    className="hover:bg-muted/50 flex items-center gap-3 px-4 py-3 text-sm"
                  >
                    <MessageSquareIcon className="text-muted-foreground size-4 shrink-0" />
                    <span className="min-w-0 flex-1 truncate">
                      {task.title || t('workbench.tasks.untitled')}
                    </span>
                    <span className="text-muted-foreground shrink-0 text-xs">
                      {botName(task.bot_uuid)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground text-sm">
              {t('workbench.home.noTasks')}
            </p>
          )}
        </section>

        <section className="flex flex-col gap-3">
          <SectionTitle
            title={t('workbench.home.myBots')}
            to="/workbench/bots"
          />
          {bots === null ? (
            <Skeleton className="h-24" />
          ) : bots.length ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {bots.slice(0, HOME_BOTS).map((bot) => (
                <button
                  key={bot.uuid}
                  type="button"
                  onClick={() => setPicked(bot.uuid)}
                  className={cn(
                    'hover:bg-muted/50 flex flex-col gap-1 rounded-xl border p-4 text-left',
                    bot.uuid === botUuid && 'border-primary',
                  )}
                >
                  <span className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium">
                      {bot.name}
                    </span>
                    <Badge variant="secondary">
                      {t(`workbench.bots.kind.${bot.kind}`)}
                    </Badge>
                  </span>
                  <span className="text-muted-foreground line-clamp-2 text-xs">
                    {bot.description || t('workbench.bots.noDescription')}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <p className="text-muted-foreground text-sm">
              {t('workbench.home.noBots')}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}

function SectionTitle({ title, to }: { title: string; to: string }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center justify-between">
      <h2 className="text-sm font-medium">{title}</h2>
      <Link
        to={to}
        className="text-muted-foreground hover:text-foreground text-xs"
      >
        {t('workbench.home.viewAll')}
      </Link>
    </div>
  );
}
