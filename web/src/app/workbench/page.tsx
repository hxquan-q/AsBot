import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Skeleton } from '@/components/ui/skeleton';
import type { WorkbenchBot } from './api';
import {
  ChatComposer,
  type ChatComposerHandle,
} from './components/chat-composer';
import { EmployeeGreeting } from './components/employee-greeting';
import { EmployeePicker } from './components/employee-picker';
import { StarterPrompts } from './components/starter-prompts';
import { useWorkbench } from './context';
import { startTask } from './store';

const LAST_BOT_KEY = 'workbench_last_bot';

/** The one asked for, else the one the employee last sent to, else the first. */
function defaultBot(bots: WorkbenchBot[], wanted: string | null): string {
  const last = localStorage.getItem(LAST_BOT_KEY);
  for (const uuid of [wanted, last])
    if (uuid && bots.some((bot) => bot.uuid === uuid)) return uuid;
  return bots[0]?.uuid ?? '';
}

/**
 * New task: greet the employee, pick a digital employee and send the first
 * message. `?bot=` picks the digital employee and `?prompt=` fills the message.
 */
export default function WorkbenchHomePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { me, bots, upsertTask } = useWorkbench();
  const composer = useRef<ChatComposerHandle>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [text, setText] = useState(() => params.get('prompt') ?? '');
  const [attached, setAttached] = useState<File[]>([]);
  const botUuid = defaultBot(bots ?? [], picked ?? params.get('bot'));
  const starters =
    bots?.find((bot) => bot.uuid === botUuid)?.starter_prompts ?? [];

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

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-8">
      <EmployeeGreeting name={me?.user_name ?? ''}>
        <ChatComposer
          ref={composer}
          value={text}
          onChange={setText}
          onSubmit={send}
          placeholder={t('workbench.home.placeholder')}
          inputLabel={t('workbench.thread.inputLabel')}
          sendLabel={t('workbench.thread.send')}
          disabled={bots?.length === 0}
          autoFocus
          files={attached}
          onFilesChange={setAttached}
          className="min-h-28"
          leadingTools={
            bots === null ? (
              <Skeleton className="h-7 w-32 rounded-full" />
            ) : (
              <EmployeePicker
                bots={bots}
                botUuid={botUuid}
                onSelect={setPicked}
              />
            )
          }
        />
        <StarterPrompts
          prompts={starters}
          onPick={(prompt) => {
            setText(prompt);
            composer.current?.focus();
          }}
        />
      </EmployeeGreeting>
    </div>
  );
}
