// Adapted from paperclip (https://github.com/paperclipai/paperclip)
// ui/src/pages/ProfileSettings.tsx
// @ 8275923605ff9d9d33930a08eb1f2b96dde46027, MIT License
// (see ../third_party/paperclip/LICENSE).
// Modified for AsBot: a dialog instead of a page, with three sections in the
// profile form's layout (label, control, helper text, error box): the UI
// language and the app's light, dark or system theme, applied at once and kept
// in this browser, a browser notification switch for replies that end while
// the tab is in the background, and a password change through the upstream
// account route;
// the avatar card, display name and email fields are dropped; texts are
// translated.
import { useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckIcon, Loader2Icon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useTheme } from '@/components/providers/theme-provider';
import { changePassword, WorkbenchError } from '../api';
import { failureText } from '../errors';
import {
  notificationsOn,
  notificationsSupported,
  setNotifications,
} from '../notify';

// The key the app's i18n language detector reads and caches the language under.
const LANGUAGE_KEY = 'langbot_language';
// The server's limits for an employee account's password.
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;

// Each language by its own name, as the admin language selector lists them.
const LANGUAGES = [
  { value: 'zh-Hans', label: '简体中文' },
  { value: 'zh-Hant', label: '繁體中文' },
  { value: 'en-US', label: 'English' },
  { value: 'ja-JP', label: '日本語' },
  { value: 'th-TH', label: 'ภาษาไทย' },
  { value: 'vi-VN', label: 'Tiếng Việt' },
  { value: 'es-ES', label: 'Español' },
  { value: 'ru-RU', label: 'Русский' },
];

// The themes the app's theme provider applies; it keeps the choice in this browser.
const THEMES = ['light', 'dark', 'system'] as const;
type Theme = (typeof THEMES)[number];

type Problem = 'tooShort' | 'mismatch' | 'wrong' | 'disabled';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-4">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid min-w-0 gap-2">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
    </div>
  );
}

function LanguageField() {
  const { t, i18n } = useTranslation();
  const select = (value: string) => {
    localStorage.setItem(LANGUAGE_KEY, value);
    void i18n.changeLanguage(value);
  };
  return (
    <Field
      label={t('workbench.settings.language')}
      htmlFor="workbench-settings-language"
      hint={t('workbench.settings.languageHint')}
    >
      <Select value={i18n.resolvedLanguage} onValueChange={select}>
        <SelectTrigger
          id="workbench-settings-language"
          data-testid="workbench-settings-language"
          className="w-full"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {LANGUAGES.map((language) => (
            <SelectItem
              key={language.value}
              value={language.value}
              lang={language.value}
            >
              {language.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

function ThemeField() {
  const { t } = useTranslation();
  const { theme, setTheme } = useTheme();
  return (
    <Field
      label={t('workbench.settings.theme')}
      htmlFor="workbench-settings-theme"
    >
      <Select value={theme} onValueChange={(value) => setTheme(value as Theme)}>
        <SelectTrigger
          id="workbench-settings-theme"
          data-testid="workbench-settings-theme"
          className="w-full"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {THEMES.map((value) => (
            <SelectItem key={value} value={value}>
              {t(`workbench.settings.themes.${value}`)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

function NotificationField() {
  const { t } = useTranslation();
  const supported = notificationsSupported();
  const [on, setOn] = useState(notificationsOn);
  const [denied, setDenied] = useState(
    () => supported && Notification.permission === 'denied',
  );
  const toggle = (value: boolean) => {
    void setNotifications(value).then((result) => {
      setOn(result);
      setDenied(Notification.permission === 'denied');
    });
  };
  const hint = !supported
    ? t('workbench.settings.notifyUnsupported')
    : denied
      ? t('workbench.settings.notifyDenied')
      : t('workbench.settings.notifyHint');
  return (
    <div className="grid min-w-0 gap-2">
      <div className="flex items-center justify-between gap-4">
        <Label htmlFor="workbench-settings-notify">
          {t('workbench.settings.notify')}
        </Label>
        <Switch
          id="workbench-settings-notify"
          data-testid="workbench-settings-notify"
          checked={on}
          disabled={!supported}
          onCheckedChange={toggle}
        />
      </div>
      <p className="text-muted-foreground text-xs">{hint}</p>
    </div>
  );
}

function PasswordForm() {
  const { t } = useTranslation();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setFailure(null);
    setChanged(false);
    const invalid: Problem | null =
      next.length < MIN_PASSWORD_LENGTH
        ? 'tooShort'
        : next !== confirm
          ? 'mismatch'
          : null;
    setProblem(invalid);
    if (invalid) return;
    setSaving(true);
    try {
      await changePassword(current, next);
      setCurrent('');
      setNext('');
      setConfirm('');
      setChanged(true);
    } catch (error) {
      // The upstream route answers with code -1 for every failure; its status tells them apart.
      if (error instanceof WorkbenchError && error.status === 403)
        setProblem('disabled');
      else if (error instanceof WorkbenchError && error.status === 400)
        setProblem('wrong');
      else setFailure(failureText(t, error));
    } finally {
      setSaving(false);
    }
  }

  const message = problem
    ? t(`workbench.settings.problem.${problem}`, { min: MIN_PASSWORD_LENGTH })
    : failure;
  return (
    <form className="grid gap-4" onSubmit={submit} noValidate>
      <Field
        label={t('workbench.settings.currentPassword')}
        htmlFor="workbench-settings-current"
      >
        <Input
          id="workbench-settings-current"
          type="password"
          autoComplete="current-password"
          required
          value={current}
          disabled={saving}
          onChange={(event) => setCurrent(event.target.value)}
        />
      </Field>
      <Field
        label={t('workbench.settings.newPassword')}
        htmlFor="workbench-settings-new"
        hint={t('workbench.settings.newPasswordHint', {
          min: MIN_PASSWORD_LENGTH,
        })}
      >
        <Input
          id="workbench-settings-new"
          type="password"
          autoComplete="new-password"
          required
          maxLength={MAX_PASSWORD_LENGTH}
          value={next}
          disabled={saving}
          aria-invalid={problem === 'tooShort' || undefined}
          onChange={(event) => setNext(event.target.value)}
        />
      </Field>
      <Field
        label={t('workbench.settings.confirmPassword')}
        htmlFor="workbench-settings-confirm"
      >
        <Input
          id="workbench-settings-confirm"
          type="password"
          autoComplete="new-password"
          required
          value={confirm}
          disabled={saving}
          aria-invalid={problem === 'mismatch' || undefined}
          onChange={(event) => setConfirm(event.target.value)}
        />
      </Field>
      {message ? (
        <div
          role="alert"
          data-testid="workbench-settings-error"
          className="border-destructive/30 bg-destructive/5 text-destructive rounded-xl border px-3.5 py-2.5 text-sm"
        >
          {message}
        </div>
      ) : null}
      {changed ? (
        <p
          role="status"
          data-testid="workbench-settings-changed"
          className="text-muted-foreground flex items-center gap-1.5 text-sm"
        >
          <CheckIcon className="size-4" aria-hidden="true" />
          {t('workbench.settings.passwordChanged')}
        </p>
      ) : null}
      <div className="flex justify-end">
        <Button
          type="submit"
          disabled={saving || !current || !next || !confirm}
          data-testid="workbench-settings-save"
        >
          {saving ? (
            <Loader2Icon
              className="animate-spin motion-reduce:animate-none"
              aria-hidden="true"
            />
          ) : null}
          {t('workbench.settings.changePassword')}
        </Button>
      </div>
    </form>
  );
}

/** The employee's own settings: UI language, theme, notifications and password. */
export function SettingsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="workbench-settings"
        className="max-h-[calc(100dvh-4rem)] overflow-y-auto rounded-2xl sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle>{t('workbench.settings.title')}</DialogTitle>
          <DialogDescription>
            {t('workbench.settings.description')}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-8">
          <Section title={t('workbench.settings.languageSection')}>
            <LanguageField />
            <ThemeField />
          </Section>
          <Section title={t('workbench.settings.notificationSection')}>
            <NotificationField />
          </Section>
          <Section title={t('workbench.settings.passwordSection')}>
            <PasswordForm />
          </Section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
