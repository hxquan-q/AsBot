// The scenario cards of the approved home draft (dev-docs/digital-employee/
// frontend-baseline.md, wb4): one card per starter prompt an admin set on the
// digital employee, two to a row, each with a tinted icon tile in the cobalt,
// indigo, sky and slate tones (amber is kept for what needs attention). The click hands the whole text to the caller,
// which fills the composer or opens the home page. The entrance, focus and
// press feedback are those of the assistant-ui registry thread's welcome
// suggestions and its `pressable` surface
// (https://github.com/assistant-ui/assistant-ui, MIT License, see
// ../../../components/assistant-ui/LICENSE).
import { useTranslation } from 'react-i18next';
import {
  BarChart3Icon,
  CalendarClockIcon,
  FileSearchIcon,
  SettingsIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';

const TILES = [
  { Icon: BarChart3Icon, tone: 'bg-primary/10 text-primary' },
  {
    Icon: FileSearchIcon,
    tone: 'bg-chart-3/10 text-chart-3',
  },
  { Icon: SettingsIcon, tone: 'bg-chart-2/10 text-chart-2' },
  { Icon: CalendarClockIcon, tone: 'bg-chart-5/10 text-chart-5' },
];

/** A digital employee's starter prompts as cards; nothing when it has none. */
export function StarterPrompts({
  prompts,
  onPick,
  className,
}: {
  prompts: string[];
  onPick: (prompt: string) => void;
  className?: string;
}) {
  const { t } = useTranslation();
  if (!prompts.length) return null;
  return (
    <ul
      data-testid="workbench-starter-prompts"
      aria-label={t('workbench.home.starters')}
      className={cn('grid w-full grid-cols-1 gap-3 sm:grid-cols-2', className)}
    >
      {prompts.map((prompt, index) => {
        const { Icon, tone } = TILES[index % TILES.length];
        return (
          <li
            key={index}
            className="fade-in slide-in-from-bottom-2 animate-in fill-mode-both min-w-0 duration-200 motion-reduce:animate-none"
            style={{ animationDelay: `${index * 40}ms` }}
          >
            <button
              type="button"
              data-testid="workbench-starter-prompt"
              onClick={() => onPick(prompt)}
              title={prompt}
              className="group bg-card border-border hover:border-primary/40 focus-visible:ring-ring/50 shadow-card flex h-full w-full items-center gap-3.5 rounded-2xl border p-3.5 text-left transition-[border-color,box-shadow,scale] duration-200 ease-standard outline-none hover:shadow-raised focus-visible:ring-2 motion-safe:active:scale-[0.99] motion-reduce:transition-none"
            >
              <span
                aria-hidden="true"
                className={cn(
                  'grid size-11 shrink-0 place-items-center rounded-xl [&>svg]:size-5',
                  tone,
                )}
              >
                <Icon />
              </span>
              <span className="text-foreground line-clamp-2 min-w-0 text-sm leading-5 font-medium [overflow-wrap:anywhere]">
                {prompt}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
