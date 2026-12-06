// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/pages/BoardChat.tsx (the suggestion chips under the composer)
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ../third_party/paperclip/LICENSE).
// Modified for AsBot: the chips are the starter prompts an admin set on the
// digital employee rather than fixed ones, laid out as up to two columns of
// small cards since a prompt may run to 200 characters; the click hands the
// whole text to the caller, which fills the composer or opens the home page.
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

/** A digital employee's starter prompts; nothing when it has none. */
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
      className={cn('grid gap-2 sm:grid-cols-2', className)}
    >
      {prompts.map((prompt, index) => (
        <li key={index} className="min-w-0">
          <button
            type="button"
            data-testid="workbench-starter-prompt"
            onClick={() => onPick(prompt)}
            title={prompt}
            className="border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-ring line-clamp-2 h-full w-full rounded-xl border px-3 py-2 text-left text-xs leading-relaxed [overflow-wrap:anywhere] transition-colors duration-150 outline-none focus-visible:ring-2"
          >
            {prompt}
          </button>
        </li>
      ))}
    </ul>
  );
}
