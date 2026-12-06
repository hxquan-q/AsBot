// Adapted from StaffDeck (https://github.com/OpenBMB/StaffDeck)
// frontend-enterprise/src/components/EmployeeCard.tsx
// @ 8d8293284082dba7eb76181391dc2f9ee6de55f6, Apache License 2.0
// (see ../third_party/staffdeck/LICENSE).
// Modified for AsBot: the avatar illustration is replaced by a lucide icon
// tile, the online status, tags, stats and the management menu are dropped,
// the card opens the employee's page and its button starts a task, colours
// come from the theme tokens, and texts are translated.
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { ArrowRightIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { WorkbenchBot } from '../api';
import { EmployeeIcon } from './employee-icon';

export function EmployeeCard({ bot }: { bot: WorkbenchBot }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const open = () => navigate(`/workbench/bots/${bot.uuid}`);

  return (
    <div
      role="link"
      tabIndex={0}
      data-testid="workbench-employee-card"
      onClick={open}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          open();
        }
      }}
      className="group bg-card hover:border-border focus-visible:ring-ring/50 relative flex h-full cursor-pointer flex-col rounded-[20px] border border-transparent px-2.5 py-3 shadow-[0_0_6px_rgba(0,0,0,0.05)] transition-shadow outline-none hover:shadow-[0_16px_30px_0_rgba(0,0,0,0.08)] focus-visible:ring-[3px]"
    >
      <div className="bg-muted flex h-[68px] gap-2.5 rounded-[18px] p-2">
        <EmployeeIcon kind={bot.kind} className="h-full w-[52px]" />
        <div className="flex min-w-0 flex-1 flex-col justify-center gap-0.5">
          <strong className="text-foreground truncate text-sm font-bold">
            {bot.name}
          </strong>
          <span className="text-muted-foreground truncate text-[11px]">
            {t(`workbench.bots.kind.${bot.kind}`)}
          </span>
        </div>
      </div>
      <p className="text-muted-foreground mt-2 line-clamp-2 h-9 shrink-0 px-1 text-xs leading-[18px]">
        {bot.description || t('workbench.bots.noDescription')}
      </p>
      <div className="mt-3 flex justify-end px-1">
        <Button
          size="sm"
          variant="secondary"
          className="rounded-full"
          onClick={(event) => {
            event.stopPropagation();
            navigate(`/workbench?bot=${encodeURIComponent(bot.uuid)}`);
          }}
        >
          {t('workbench.bots.start')}
          <ArrowRightIcon aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
