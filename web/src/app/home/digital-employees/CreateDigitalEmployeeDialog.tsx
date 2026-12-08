import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ChevronRight, Loader2, RotateCcw } from 'lucide-react';
import { httpClient } from '@/app/infra/http/HttpClient';
import type { Bot } from '@/app/infra/entities/api';
import type { IDynamicFormItemSchema } from '@/app/infra/entities/form/dynamic';
import { extractI18nObject } from '@/i18n/I18nProvider';
import { showBotError } from '@/app/home/bots/bot-error';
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
import { createDigitalEmployee, createdBotUuid } from './actions';
import {
  BIZSYSTEM_ADAPTER,
  CONNECTION_FIELDS,
  type Values,
  adapterConfigOf,
  identityTemplate,
  latestDigitalEmployee,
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
  const [avatar, setAvatar] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  // The identity follows the name until it is edited.
  const [identity, setIdentity] = useState<string | null>(null);
  const [connection, setConnection] = useState<Values>(inherited);
  const [editConnection, setEditConnection] = useState(!canInherit);
  const [nameError, setNameError] = useState(false);
  const [keyError, setKeyError] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    httpClient
      .getAdapter(BIZSYSTEM_ADAPTER)
      .then((response) => {
        if (!cancelled) setSchema(response.adapter.spec.config);
      })
      .catch(() => {
        // Labels fall back to field names; the bot gets backend defaults.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const identityText = identity ?? identityTemplate(t, name);
  const fieldLabel = (field: string) => {
    const item = schema.find((entry) => entry.name === field);
    return item ? extractI18nObject(item.label) : field;
  };
  const fieldHint = (field: string) => {
    const item = schema.find((entry) => entry.name === field);
    return item?.description ? extractI18nObject(item.description) : '';
  };
  const connectionValue = (field: string) => {
    const value = connection[field];
    if (value !== undefined) return String(value ?? '');
    const item = schema.find((entry) => entry.name === field);
    return String(item?.default ?? '');
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    const missingName = !trimmed;
    const missingKey = !connectionValue('jwt_public_key').trim();
    setNameError(missingName);
    setKeyError(missingKey);
    if (missingKey) setEditConnection(true);
    if (missingName || missingKey) return;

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
      showBotError(error, t('asbot.digitalEmployees.createFailed'), t);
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
          className="-mx-6 min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-1"
          onSubmit={(event) => void submit(event)}
          noValidate
        >
          <EmployeeAvatarPicker value={avatar} onChange={setAvatar} />

          <div className="space-y-2">
            <Label htmlFor="digital-employee-name">
              {t('asbot.digitalEmployees.name')}
              <span className="text-destructive">*</span>
            </Label>
            <Input
              id="digital-employee-name"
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
              <p className="text-xs text-destructive">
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
                {CONNECTION_FIELDS.map((field) => {
                  const id = `digital-employee-${field}`;
                  const isKey = field === 'jwt_public_key';
                  return (
                    <div key={field} className="space-y-1.5">
                      <Label htmlFor={id}>
                        {fieldLabel(field)}
                        {isKey && <span className="text-destructive">*</span>}
                      </Label>
                      {isKey ? (
                        <Textarea
                          id={id}
                          rows={4}
                          className="font-mono text-xs"
                          placeholder="-----BEGIN PUBLIC KEY-----"
                          value={connectionValue(field)}
                          aria-invalid={keyError}
                          onChange={(event) => {
                            setConnection((current) => ({
                              ...current,
                              [field]: event.target.value,
                            }));
                            setKeyError(false);
                          }}
                        />
                      ) : (
                        <Input
                          id={id}
                          value={connectionValue(field)}
                          onChange={(event) =>
                            setConnection((current) => ({
                              ...current,
                              [field]: event.target.value,
                            }))
                          }
                        />
                      )}
                      {isKey && keyError ? (
                        <p className="text-xs text-destructive">
                          {t('asbot.digitalEmployees.keyRequired')}
                        </p>
                      ) : (
                        fieldHint(field) && (
                          <p className="text-xs text-muted-foreground">
                            {fieldHint(field)}
                          </p>
                        )
                      )}
                    </div>
                  );
                })}
              </CollapsibleContent>
            </div>
          </Collapsible>
        </form>
        <DialogFooter className="shrink-0">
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
            disabled={submitting}
          >
            {submitting && <Loader2 className="animate-spin" />}
            {t('asbot.digitalEmployees.createSubmit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
