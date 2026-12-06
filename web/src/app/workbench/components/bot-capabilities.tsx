// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/pages/agent-skills/AgentSkillRow.tsx (the read-only variant)
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ../third_party/paperclip/LICENSE).
// Modified for AsBot: read-only rows for the skills, knowledge bases and tool
// groups a digital employee's runs can use, each with a theme icon, the name,
// a source chip and a one-line description; a tool group shows its tool count
// and expands to its tools; the skill card icons, links, toggles, release
// pickers, lock icon and origin lines are dropped; the tab loads the list and
// this month's tokens when it opens, with a usage bar when there is a monthly
// limit; texts are translated.
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BookOpenIcon,
  ChevronRightIcon,
  MessageSquareIcon,
  PlugIcon,
  PuzzleIcon,
  SparklesIcon,
  WrenchIcon,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import {
  getCapabilities,
  type WorkbenchCapabilities,
  type WorkbenchTool,
} from '../api';
import { errorText, failureText } from '../errors';
import { QuotaBar } from './quota-bar';

type Capabilities =
  | { status: 'loading' }
  | { status: 'failed'; error: unknown }
  | { status: 'ready'; capabilities: WorkbenchCapabilities };

type ToolSource = WorkbenchTool['source'];

interface ToolGroup {
  key: string;
  source: ToolSource;
  /** The MCP server or plugin; '' for the built-in, skill and platform tools. */
  name: string;
  tools: WorkbenchTool[];
}

const ROW_CLASS =
  'border-border flex min-h-11 items-center gap-3 border-b px-3 py-2.5 last:border-b-0';
const LIST_CLASS = 'border-border bg-card overflow-hidden rounded-xl border';

// Built-in, skill and platform tools come first, then MCP servers and plugins.
const SOURCE_ORDER: ToolSource[] = [
  'builtin',
  'skill',
  'platform',
  'mcp',
  'plugin',
];
const SOURCE_ICON: Record<ToolSource, LucideIcon> = {
  builtin: WrenchIcon,
  skill: SparklesIcon,
  platform: MessageSquareIcon,
  mcp: PlugIcon,
  plugin: PuzzleIcon,
};
// Names a group without a name, and is the chip of a named one.
const SOURCE_LABEL: Record<ToolSource, string> = {
  builtin: 'workbench.capabilities.groups.builtin',
  skill: 'workbench.capabilities.groups.skill',
  platform: 'workbench.capabilities.groups.platform',
  mcp: 'workbench.capabilities.groups.mcp',
  plugin: 'workbench.capabilities.groups.plugin',
};

function groupTools(tools: WorkbenchTool[]): ToolGroup[] {
  const groups = new Map<string, ToolGroup>();
  for (const tool of tools) {
    const key = `${tool.source}:${tool.group}`;
    let group = groups.get(key);
    if (!group) {
      group = { key, source: tool.source, name: tool.group, tools: [] };
      groups.set(key, group);
    }
    group.tools.push(tool);
  }
  return [...groups.values()].sort(
    (a, b) => SOURCE_ORDER.indexOf(a.source) - SOURCE_ORDER.indexOf(b.source),
  );
}

/** Icon, name, an optional chip and a one-line description; spans only, as it also sits in a button. */
function RowLeading({
  icon: Icon,
  name,
  chip,
  summary,
}: {
  icon: LucideIcon;
  name: string;
  chip?: string | null;
  summary?: string;
}) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-3">
      <span className="bg-muted text-muted-foreground grid size-8 shrink-0 place-items-center rounded-lg">
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <span className="block min-w-0 flex-1 text-left">
        <span className="flex items-center gap-2">
          <span className="truncate text-sm font-medium">{name}</span>
          {chip ? (
            <span className="border-border bg-muted/40 text-muted-foreground inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] leading-none">
              {chip}
            </span>
          ) : null}
        </span>
        {summary ? (
          <span
            title={summary}
            className="text-muted-foreground mt-0.5 block truncate text-xs"
          >
            {summary}
          </span>
        ) : null}
      </span>
    </span>
  );
}

function ToolGroupRow({ group }: { group: ToolGroup }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const sourceLabel = t(SOURCE_LABEL[group.source]);

  return (
    <div
      data-testid="workbench-capability-tool-group"
      className="border-border border-b last:border-b-0"
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="hover:bg-accent/50 flex min-h-11 w-full items-center gap-3 px-3 py-2.5 transition-colors"
      >
        <RowLeading
          icon={SOURCE_ICON[group.source]}
          name={group.name || sourceLabel}
          chip={group.name ? sourceLabel : null}
        />
        <span className="bg-muted text-muted-foreground shrink-0 rounded-full px-2 py-0.5 text-[11px] tabular-nums">
          {group.tools.length}
        </span>
        <ChevronRightIcon
          aria-hidden="true"
          className={cn(
            'text-muted-foreground size-4 shrink-0 transition-transform',
            open && 'rotate-90',
          )}
        />
      </button>
      {open ? (
        <ul className="border-border mb-2 ml-7 flex flex-col gap-1.5 border-l-2 py-1 pr-3 pl-4">
          {group.tools.map((tool) => (
            <li key={tool.name} className="min-w-0 text-xs">
              <span className="font-mono text-[11px] [overflow-wrap:anywhere]">
                {tool.name}
              </span>
              {tool.description ? (
                <p
                  title={tool.description}
                  className="text-muted-foreground truncate"
                >
                  {tool.description}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function Section({
  title,
  testId,
  children,
}: {
  title: string;
  testId: string;
  children: ReactNode;
}) {
  return (
    <section data-testid={testId} className="flex flex-col gap-2">
      <h2 className="text-muted-foreground px-1 text-xs font-medium">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** A list in a bordered box, or a muted "none" line when it is empty. */
function List({ count, children }: { count: number; children: ReactNode }) {
  const { t } = useTranslation();
  return count ? (
    <div className={LIST_CLASS}>{children}</div>
  ) : (
    <p className="text-muted-foreground px-1 text-sm">
      {t('workbench.capabilities.none')}
    </p>
  );
}

function MonthTokens({ used, limit }: WorkbenchCapabilities['month_tokens']) {
  const { t, i18n } = useTranslation();
  const number = new Intl.NumberFormat(i18n.language);

  if (!limit)
    return (
      <p
        data-testid="workbench-capability-tokens"
        className="text-muted-foreground px-1 text-sm tabular-nums"
      >
        {t('workbench.capabilities.usedThisMonth', {
          tokens: number.format(used),
        })}
      </p>
    );
  return (
    <div
      data-testid="workbench-capability-tokens"
      className={cn(LIST_CLASS, 'flex flex-col gap-2 px-4 py-3')}
    >
      <QuotaBar
        label={t('workbench.capabilities.monthTokens')}
        used={used}
        limit={limit}
        valueLabel={`${number.format(used)} / ${number.format(limit)}`}
      />
      {used >= limit ? (
        <p className="text-destructive text-xs">
          {errorText(t, 'workbench_monthly_tokens_exhausted')}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The "Capabilities" tab of a digital employee's page: the skills, knowledge
 * bases and tools its runs can use, and the employee's tokens with it this
 * month. Loaded each time the tab opens. A personal assistant's quota is its
 * own monthly limit, not the workbench one, so its tokens are left out.
 */
export function BotCapabilities({
  botUuid,
  withTokens,
}: {
  botUuid: string;
  withTokens: boolean;
}) {
  const { t } = useTranslation();
  const [state, setState] = useState<Capabilities>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    getCapabilities(botUuid).then(
      (capabilities) => current && setState({ status: 'ready', capabilities }),
      (error: unknown) => current && setState({ status: 'failed', error }),
    );
    return () => {
      current = false;
    };
  }, [botUuid, attempt]);

  if (state.status === 'loading')
    return (
      <div
        className="flex flex-col gap-3"
        aria-busy="true"
        aria-label={t('workbench.capabilities.loading')}
      >
        <Skeleton className="h-8 rounded-xl" />
        {[0, 1, 2].map((index) => (
          <Skeleton key={index} className="h-16 rounded-xl" />
        ))}
      </div>
    );

  if (state.status === 'failed')
    return (
      <div
        role="alert"
        className="border-border flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-10 text-center text-sm"
      >
        <span className="text-destructive">{failureText(t, state.error)}</span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setState({ status: 'loading' });
            setAttempt((value) => value + 1);
          }}
        >
          {t('workbench.capabilities.retry')}
        </Button>
      </div>
    );

  const { skills, knowledge_bases, tools, month_tokens } = state.capabilities;
  const groups = groupTools(tools);

  return (
    <div data-testid="workbench-capabilities" className="flex flex-col gap-5">
      {withTokens ? <MonthTokens {...month_tokens} /> : null}
      <Section
        title={t('workbench.capabilities.skills')}
        testId="workbench-capability-skills"
      >
        <List count={skills.length}>
          {skills.map((skill) => (
            <div key={skill.name} className={ROW_CLASS}>
              <RowLeading
                icon={SparklesIcon}
                name={skill.display_name || skill.name}
                summary={skill.description}
              />
            </div>
          ))}
        </List>
      </Section>
      <Section
        title={t('workbench.capabilities.knowledgeBases')}
        testId="workbench-capability-knowledge-bases"
      >
        <List count={knowledge_bases.length}>
          {/* Names need not be unique, so the index keys the rows. */}
          {knowledge_bases.map((base, index) => (
            <div key={index} className={ROW_CLASS}>
              <RowLeading icon={BookOpenIcon} name={base.name} />
            </div>
          ))}
        </List>
      </Section>
      <Section
        title={t('workbench.capabilities.tools')}
        testId="workbench-capability-tools"
      >
        <List count={groups.length}>
          {groups.map((group) => (
            <ToolGroupRow key={group.key} group={group} />
          ))}
        </List>
      </Section>
    </div>
  );
}
