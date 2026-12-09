import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import type { Assistant, AssistantClient, WechatLogin } from './client';
import { type Notice, NoticeLine, Section, errorNotice } from './section';

// How often a login in progress is checked while its QR code is shown.
const POLL_MS = 2000;

const STATUS_BADGE = {
  unbound: 'secondary',
  running: 'default',
  error: 'destructive',
  stopped: 'secondary',
} as const;

/** Binds the employee's personal WeChat account to the assistant by QR code. */
export default function WechatSection({
  client,
  assistant,
  onChanged,
}: {
  client: AssistantClient;
  assistant: Assistant | null;
  onChanged: () => Promise<void>;
}) {
  const { t } = useTranslation();
  // The login in progress, while it waits for its QR code to be scanned.
  const [login, setLogin] = useState<WechatLogin | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const status = assistant?.wechat.status ?? 'unbound';

  const settle = useCallback(
    async (next: WechatLogin) => {
      if (next.status === 'pending' || next.status === 'waiting') {
        setLogin(next);
        return;
      }
      setLogin(null);
      if (next.status === 'success') {
        await onChanged();
        setNotice({ text: 'embedAssistant.wechat.bound' });
      } else if (next.status === 'error') {
        setNotice({
          text:
            next.error === 'expired'
              ? 'embedAssistant.wechat.expired'
              : 'embedAssistant.wechat.failed',
          error: true,
        });
      }
    },
    [onChanged],
  );

  useEffect(() => {
    if (!login) return;
    let current = true;
    const timer = setTimeout(() => {
      client.wechatLogin().then(
        (next) => {
          if (current) settle(next);
        },
        (error) => {
          if (!current) return;
          setLogin(null);
          setNotice(errorNotice(error));
        },
      );
    }, POLL_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [client, login, settle]);

  async function start() {
    setBusy(true);
    setNotice(null);
    try {
      await settle(await client.startWechatLogin());
    } catch (error) {
      setNotice(errorNotice(error));
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    setLogin(null);
    try {
      await client.cancelWechatLogin();
    } catch (error) {
      setNotice(errorNotice(error));
    }
  }

  async function unbind() {
    setBusy(true);
    setNotice(null);
    try {
      await client.unbindWechat();
      await onChanged();
      setNotice({ text: 'embedAssistant.wechat.unbindDone' });
    } catch (error) {
      setNotice(errorNotice(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section
      title={t('embedAssistant.wechat.title')}
      description={t('embedAssistant.wechat.description')}
      action={
        assistant && (
          <Badge variant={STATUS_BADGE[status]}>
            {t(`embedAssistant.wechat.status.${status}`)}
          </Badge>
        )
      }
    >
      {!assistant ? (
        <p className="text-sm text-muted-foreground">
          {t('embedAssistant.saveFirst')}
        </p>
      ) : login ? (
        <div className="flex flex-col items-center gap-3 py-2 text-center">
          {login.qr_data_url ? (
            <img
              src={login.qr_data_url}
              alt={t('embedAssistant.wechat.qrAlt')}
              className="size-48 rounded-lg border bg-white p-2"
            />
          ) : (
            <div className="flex size-48 items-center justify-center rounded-lg border">
              <Loader2 className="size-5 animate-spin text-muted-foreground" />
            </div>
          )}
          <p className="text-sm text-muted-foreground">
            {t(
              login.qr_data_url
                ? 'embedAssistant.wechat.scan'
                : 'embedAssistant.wechat.preparing',
            )}
          </p>
          <Button variant="outline" size="sm" onClick={cancel}>
            {t('common.cancel')}
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={busy} onClick={start}>
            {busy && <Loader2 className="animate-spin" />}
            {t(
              status === 'unbound'
                ? 'embedAssistant.wechat.bind'
                : 'embedAssistant.wechat.rebind',
            )}
          </Button>
          {status !== 'unbound' && (
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => setConfirming(true)}
            >
              {t('embedAssistant.wechat.unbind')}
            </Button>
          )}
        </div>
      )}
      <NoticeLine notice={notice} />

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('embedAssistant.wechat.unbindTitle')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('embedAssistant.wechat.unbindDescription')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              className={buttonVariants({ variant: 'destructive' })}
              onClick={unbind}
            >
              {t('embedAssistant.wechat.unbind')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Section>
  );
}
