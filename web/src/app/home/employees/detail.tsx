import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useBlocker } from 'react-router-dom';
import { ArrowLeft, Loader2 } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

/** The top of a detail page: the way back to its list, the record's name and its actions. */
export function DetailHeader({
  backLabel,
  onBack,
  title,
  subtitle,
  badges,
  actions,
}: {
  backLabel: string;
  onBack: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  badges?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3">
      <Button
        variant="ghost"
        size="sm"
        className="-ml-2 self-start text-muted-foreground"
        onClick={onBack}
      >
        <ArrowLeft />
        {backLabel}
      </Button>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0 flex-1 basis-56 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-semibold tracking-tight [overflow-wrap:anywhere]">
              {title}
            </h1>
            {badges}
          </div>
          {subtitle ? (
            <div className="text-sm text-muted-foreground">{subtitle}</div>
          ) : null}
        </div>
        {actions ? (
          <div className="flex flex-wrap items-center gap-2">{actions}</div>
        ) : null}
      </div>
    </div>
  );
}

/** A detail page whose record no longer exists. */
export function DetailMissing({
  backLabel,
  onBack,
  message,
}: {
  backLabel: string;
  onBack: () => void;
  message: string;
}) {
  return (
    <div className="flex flex-col gap-4">
      <DetailHeader backLabel={backLabel} onBack={onBack} title={message} />
    </div>
  );
}

/** One part of a detail page, edited and saved on its own. */
export function DetailSection({
  title,
  description,
  actions,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const titleId = useId();
  return (
    <section
      aria-labelledby={titleId}
      className="min-w-0 rounded-xl border bg-card"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b px-5 py-4">
        <div className="min-w-0 flex-1 basis-56 space-y-1">
          <h2 id={titleId} className="text-sm font-semibold">
            {title}
          </h2>
          {description ? (
            <p className="text-xs text-muted-foreground">{description}</p>
          ) : null}
        </div>
        {actions ? (
          <div className="flex shrink-0 items-center gap-2">{actions}</div>
        ) : null}
      </div>
      <div className="space-y-3 px-5 py-4">{children}</div>
    </section>
  );
}

/** A section's save and cancel buttons, shown while its draft differs from what is saved. */
export function SaveActions({
  dirty,
  saving,
  disabled,
  onSave,
  onCancel,
}: {
  dirty: boolean;
  saving: boolean;
  disabled?: boolean;
  onSave: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      {dirty && (
        <Badge variant="outline" className="text-amber-700 dark:text-amber-400">
          {t('peopleAdmin.unsaved.badge')}
        </Badge>
      )}
      {dirty && (
        <Button variant="ghost" size="sm" disabled={saving} onClick={onCancel}>
          {t('common.cancel')}
        </Button>
      )}
      <Button
        size="sm"
        disabled={!dirty || saving || disabled}
        onClick={onSave}
      >
        {saving ? <Loader2 className="animate-spin" /> : null}
        {t('common.save')}
      </Button>
    </>
  );
}

/** Asks before leaving a detail page with unsaved changes, by the back button or a link. */
export function UnsavedGuard({ dirty }: { dirty: boolean }) {
  const { t } = useTranslation();
  const blocker = useBlocker(dirty);
  return (
    <AlertDialog
      open={blocker.state === 'blocked'}
      onOpenChange={(open) => !open && blocker.reset?.()}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('peopleAdmin.unsaved.title')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('peopleAdmin.unsaved.description')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('peopleAdmin.unsaved.keep')}</AlertDialogCancel>
          {/* Not an AlertDialogAction: closing would also reset the blocker. */}
          <Button variant="destructive" onClick={() => blocker.proceed?.()}>
            {t('peopleAdmin.unsaved.discard')}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
