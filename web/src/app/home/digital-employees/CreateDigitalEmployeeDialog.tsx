import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ChevronRight, Loader2, RotateCcw } from 'lucide-react';
import { httpClient } from '@/app/infra/http/HttpClient';
import type { Bot } from '@/app/infra/entities/api';
import type { IDynamicFormItemSchema } from '@/app/infra/entities/form/dynamic';
import DynamicFormComponent from '@/app/home/components/dynamic-form/DynamicFormComponent';
import EmployeeAvatarPicker from '@/components/employee-avatar/EmployeeAvatarPicker';
import { Button } from '@/components/ui/button';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { createDigitalEmployee, createdBotUuid, showFailure } from './actions';
import {
  BIZSYSTEM_ADAPTER,
  CONNECTION_FIELDS,
  type Values,
  adapterConfigOf,
  identityTemplate,
  latestDigitalEmployee,
  pickFields,
} from './model';

/**
 * Creates a digital employee: who it is (avatar, name, one line, identity
 * prompt) and how its business system signs users in, by default the
 * connection of the most recently created one.
 */
export default function CreateDigitalEmployeeDialog({
  open,
  onOpenChange,
  bots,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bots: Bot[];
  onCreated: (botUuid: string) => void;
}) {
  const { t } = useTranslation();
  const source = useMemo(() => latestDigitalEmployee(bots), [bots]);
  const inherited = useMemo(() => {
    const config = source ? adapterConfigOf(source) : {};
    return Object.fromEntries(
      CONNECTION_FIELDS.filter((name) => name in config).map((name) => [
        name,
        config[name],
      ]),
    ) as Values;
  }, [source]);
  const canInherit = Boolean(String(inherited.jwt_public_key ?? '').trim());

  const [schema, setSchema] = useState<IDynamicFormItemSchema[]>([]);
  const [schemaState, setSchemaState] = useState<
    'loading' | 'ready' | 'failed'
  >('loading');
  const validateRef = useRef<(() => Promise<boolean>) | null>(null);
  const keepValidate = useCallback((validate: () => Promise<boolean>) => {
    validateRef.current = validate;
  }, []);
  const [avatar, setAvatar] = useState('');
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  // The identity follows the name until it is edited.
  const [identity, setIdentity] = useState<string | null>(null);
  const [connection, setConnection] = useState<Values>(inherited);
  const [editConnection, setEditConnection] = useState(!canInherit);
  const [nameError, setNameError] = useState(false);
  const [keyError, setKeyError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const nameInput = useRef<HTMLInputElement>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setSchemaState('loading');
    httpClient
      .getAdapter(BIZSYSTEM_ADAPTER)
      .then((response) => {
        if (cancelled) return;
        setSchema(response.adapter.spec.config);
        setSchemaState('ready');
      })
      .catch(() => {
        if (!cancelled) setSchemaState('failed');
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const identityText = identity ?? identityTemplate(t, name);
  const connectionFields = useMemo(
    () => pickFields(schema, CONNECTION_FIELDS),
    [schema],
  );
  const connectionValue = (field: string) => {
    const value = connection[field];
    if (value !== undefined) return String(value ?? '');
    const item = schema.find((entry) => entry.name === field);
    return String(item?.default ?? '');
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || uploadingAvatar || schemaState !== 'ready') return;
    const form = event.currentTarget;
    const trimmed = name.trim();
    const missingName = !trimmed;
    const missingKey = !connectionValue('jwt_public_key').trim();
    // Mount the connection form so its validator marks the missing key.
    if (missingKey && !editConnection) flushSync(() => setEditConnection(true));
    const formValid =
      (editConnection || missingKey) && validateRef.current
        ? await validateRef.current()
        : true;
    setNameError(missingName);
    setKeyError(missingKey);
    if (missingName) {
      nameInput.current?.focus();
    } else if (missingKey) {
      form.querySelector<HTMLElement>('[name="jwt_public_key"]')?.focus();
    }
    if (missingName || missingKey || !formValid) return;

    setSubmitting(true);
    try {
      const uuid = await createDigitalEmployee(
        {
          name: trimmed,
          description: description.trim(),
          avatar,
          identity: identityText.trim(),
          connection: Object.fromEntries(
            CONNECTION_FIELDS.map((field) => [field, connectionValue(field)]),
          ),
        },
        schema,
      );
      toast.success(t('asbot.digitalEmployees.created'));
      onOpenChange(false);
      onCreated(uuid);
    } catch (error) {
      if (error instanceof Error && error.message === 'no_runner') {
        toast.error(t('asbot.digitalEmployees.noRunner'));
        return;
      }
      showFailure(error, t('asbot.digitalEmployees.createFailed'), t);
      const created = createdBotUuid(error);
      if (created) {
        onOpenChange(false);
        onCreated(created);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!submitting) onOpenChange(next);
      }}
    >
      {/* Only the form scrolls, so the actions stay in view. */}
      <DialogContent className="flex max-h-[90dvh] flex-col overflow-hidden sm:max-w-2xl">
        <DialogHeader className="shrink-0 pr-5">
          <DialogTitle>{t('asbot.digitalEmployees.create')}</DialogTitle>
          <DialogDescription>
            {t('asbot.digitalEmployees.createDescription')}
          </DialogDescription>
        </DialogHeader>
        <form
          id="create-digital-employee"
          className="-mx-6 min-h-0 flex-1 overflow-y-auto px-6 py-1"
          aria-busy={submitting}
          onSubmit={(event) => void submit(event)}
          noValidate
        >
          <fieldset className="min-w-0 space-y-5" disabled={submitting}>
            <div className="space-y-2">
              <Label htmlFor="digital-employee-name">
                {t('asbot.digitalEmployees.name')}
                <span aria-hidden="true" className="text-destructive">
                  *
                </span>
              </Label>
              <Input
                id="digital-employee-name"
                ref={nameInput}
                required
                aria-describedby={
                  nameError ? 'digital-employee-name-error' : undefined
                }
                value={name}
                maxLength={100}
                placeholder={t('asbot.digitalEmployees.namePlaceholder')}
                aria-invalid={nameError}
                onChange={(event) => {
                  setName(event.target.value);
                  setNameError(false);
                }}
              />
              {nameError && (
                <p
                  id="digital-employee-name-error"
                  role="alert"
                  className="text-xs text-destructive"
                >
                  {t('asbot.digitalEmployees.nameRequired')}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="digital-employee-description">
                {t('asbot.digitalEmployees.oneLine')}
              </Label>
              <Input
                id="digital-employee-description"
                value={description}
                maxLength={200}
                placeholder={t('asbot.digitalEmployees.oneLinePlaceholder')}
                onChange={(event) => setDescription(event.target.value)}
              />
            </div>
            <div
              role="group"
              aria-labelledby="digital-employee-avatar-label"
              className="space-y-2"
            >
              <span
                id="digital-employee-avatar-label"
                className="block text-sm leading-none font-medium"
              >
                {t('employeeAvatar.label')}
              </span>
              {/* The form's own padding leaves room for the selection rings,
                  so the picker lines up with the fields around it. */}
              <EmployeeAvatarPicker
                className="-m-1"
                value={avatar}
                onChange={setAvatar}
                onUploadingChange={setUploadingAvatar}
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="digital-employee-identity">
                  {t('asbot.digitalEmployees.identity')}
                </Label>
                {identity !== null && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() => setIdentity(null)}
                  >
                    <RotateCcw />
                    {t('asbot.digitalEmployees.resetIdentity')}
                  </Button>
                )}
              </div>
              <Textarea
                id="digital-employee-identity"
                rows={5}
                value={identityText}
                onChange={(event) => setIdentity(event.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                {t('asbot.digitalEmployees.identityHint')}
              </p>
            </div>

            <Collapsible open={editConnection} onOpenChange={setEditConnection}>
              <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
                {schemaState === 'failed' && (
                  <div
                    role="alert"
                    className="flex flex-wrap items-center justify-between gap-2 text-sm"
                  >
                    {t('asbot.digitalEmployees.connectionLoadFailed')}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setAttempt((n) => n + 1)}
                    >
                      {t('common.retry')}
                    </Button>
                  </div>
                )}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-medium">
                      {t('asbot.digitalEmployees.connection')}
                    </p>
                    <p
                      className="text-xs text-muted-foreground"
                      data-testid="digital-employee-connection-source"
                    >
                      {canInherit && source
                        ? t('asbot.digitalEmployees.connectionInherited', {
                            name: source.name,
                          })
                        : t('asbot.digitalEmployees.connectionNew')}
                    </p>
                  </div>
                  {canInherit && (
                    <CollapsibleTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 shrink-0 text-xs"
                      >
                        {t('asbot.digitalEmployees.editConnection')}
                        <ChevronRight
                          className={cn(
                            'transition-transform',
                            editConnection && 'rotate-90',
                          )}
                        />
                      </Button>
                    </CollapsibleTrigger>
                  )}
                </div>
                <CollapsibleContent className="space-y-3 pt-2">
                  {/* The token settings, as the adapter describes them; the
                    form starts once they are known, so it shows and keeps
                    their defaults. */}
                  {schemaState === 'ready' ? (
                    <DynamicFormComponent
                      key={connectionFields.map((item) => item.name).join(',')}
                      itemConfigList={connectionFields}
                      initialValues={connection}
                      onValidate={keepValidate}
                      onSubmit={(values) => {
                        setConnection(values as Values);
                        if (
                          String((values as Values).jwt_public_key ?? '').trim()
                        )
                          setKeyError(false);
                      }}
                    />
                  ) : schemaState === 'loading' ? (
                    <span
                      role="status"
                      className="flex items-center gap-2 text-sm text-muted-foreground"
                    >
                      <Loader2 className="size-4 animate-spin" />
                      {t('common.loading')}
                    </span>
                  ) : null}
                  {keyError && (
                    <p className="text-xs text-destructive">
                      {t('asbot.digitalEmployees.keyRequired')}
                    </p>
                  )}
                </CollapsibleContent>
              </div>
            </Collapsible>
          </fieldset>
        </form>
        <DialogFooter className="shrink-0 [@media(max-height:30rem)]:flex-row [@media(max-height:30rem)]:flex-wrap [@media(max-height:30rem)]:justify-end">
          <Button
            type="button"
            variant="outline"
            disabled={submitting}
            onClick={() => onOpenChange(false)}
          >
            {t('common.cancel')}
          </Button>
          <Button
            type="submit"
            form="create-digital-employee"
            disabled={submitting || uploadingAvatar || schemaState !== 'ready'}
          >
            {submitting && <Loader2 className="animate-spin" />}
            {t('asbot.digitalEmployees.createSubmit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
