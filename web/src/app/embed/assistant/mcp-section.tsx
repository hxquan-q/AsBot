import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, RefreshCw, Trash2 } from 'lucide-react';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { Assistant, AssistantClient, AssistantMcpServer } from './client';
import {
  type Notice,
  NoticeLine,
  Section,
  errorCode,
  errorNotice,
} from './section';

const STATUS_BADGE = {
  connecting: 'secondary',
  connected: 'default',
  error: 'destructive',
} as const;

/**
 * Read headers written one per line as `Name: value`. Undefined when there are
 * none, null when a line is not of that form.
 */
function parseHeaders(text: string): Record<string, string> | undefined | null {
  const headers: Record<string, string> = {};
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const colon = line.indexOf(':');
    const name = colon > 0 ? line.slice(0, colon).trim() : '';
    if (!name) return null;
    headers[name] = line.slice(colon + 1).trim();
  }
  return Object.keys(headers).length > 0 ? headers : undefined;
}

/** The employee's own remote MCP servers, whose tools the assistant may use. */
export default function McpSection({
  client,
  assistant,
  onChanged,
}: {
  client: AssistantClient;
  assistant: Assistant | null;
  onChanged: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [label, setLabel] = useState('');
  const [url, setUrl] = useState('');
  const [headers, setHeaders] = useState('');
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<AssistantMcpServer | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const servers = assistant?.mcp_servers ?? [];

  async function add() {
    const parsed = parseHeaders(headers);
    if (parsed === null) {
      setNotice({ text: 'embedAssistant.mcp.badHeaders', error: true });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      await client.addMcpServer({
        label: label.trim(),
        url: url.trim(),
        ...(parsed && { headers: parsed }),
      });
      // Header values are secrets: they are not kept on the page.
      setLabel('');
      setUrl('');
      setHeaders('');
      await onChanged();
      setNotice({ text: 'embedAssistant.mcp.added' });
    } catch (error) {
      setNotice(errorNotice(error, 'embedAssistant.mcp.badRequest'));
    } finally {
      setBusy(false);
    }
  }

  async function remove(server: AssistantMcpServer) {
    setBusy(true);
    setNotice(null);
    try {
      await client.deleteMcpServer(server.id);
      await onChanged();
      setNotice({ text: 'embedAssistant.mcp.removed' });
    } catch (error) {
      // Already removed elsewhere: show the list as it is now.
      if (errorCode(error) === 'not_found') await onChanged();
      setNotice(errorNotice(error));
    } finally {
      setBusy(false);
    }
  }

  async function refresh() {
    setBusy(true);
    setNotice(null);
    await onChanged();
    setBusy(false);
  }

  return (
    <Section
      title={t('embedAssistant.mcp.title')}
      description={t('embedAssistant.mcp.description')}
      action={
        servers.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground"
            disabled={busy}
            onClick={refresh}
          >
            <RefreshCw />
            {t('embedAssistant.mcp.refresh')}
          </Button>
        )
      }
    >
      {!assistant ? (
        <p className="text-sm text-muted-foreground">
          {t('embedAssistant.saveFirst')}
        </p>
      ) : (
        <>
          {servers.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t('embedAssistant.mcp.none')}
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {servers.map((server) => (
                <li
                  key={server.id}
                  className="flex items-start gap-2 rounded-lg border py-2 pl-3 pr-1"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium [overflow-wrap:anywhere]">
                        {server.label}
                      </span>
                      <Badge variant={STATUS_BADGE[server.status]}>
                        {t(`embedAssistant.mcp.status.${server.status}`)}
                      </Badge>
                    </div>
                    <p className="truncate text-xs text-muted-foreground">
                      {server.url}
                    </p>
                    {server.status === 'connected' && (
                      <p className="text-xs text-muted-foreground">
                        {t('embedAssistant.mcp.tools', {
                          n: server.tool_count,
                        })}
                      </p>
                    )}
                    {server.status === 'error' && server.error && (
                      <p className="text-xs text-destructive [overflow-wrap:anywhere]">
                        {server.error}
                      </p>
                    )}
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8 shrink-0 text-muted-foreground"
                    disabled={busy}
                    aria-label={t('embedAssistant.mcp.remove', {
                      name: server.label,
                    })}
                    onClick={() => setRemoving(server)}
                  >
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          )}

          <form
            className="flex flex-col gap-3 border-t pt-3"
            onSubmit={(event) => {
              event.preventDefault();
              add();
            }}
          >
            <span className="text-sm font-medium">
              {t('embedAssistant.mcp.add')}
            </span>
            <div className="flex flex-col gap-2">
              <Label htmlFor="mcp-label">{t('embedAssistant.mcp.label')}</Label>
              <Input
                id="mcp-label"
                maxLength={255}
                value={label}
                placeholder={t('embedAssistant.mcp.labelPlaceholder')}
                onChange={(event) => setLabel(event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="mcp-url">{t('embedAssistant.mcp.url')}</Label>
              <Input
                id="mcp-url"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                value={url}
                placeholder="https://"
                onChange={(event) => setUrl(event.target.value)}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="mcp-headers">
                {t('embedAssistant.mcp.headers')}
              </Label>
              <Textarea
                id="mcp-headers"
                rows={2}
                autoComplete="off"
                spellCheck={false}
                value={headers}
                placeholder="Authorization: Bearer …"
                className="font-mono"
                onChange={(event) => setHeaders(event.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                {t('embedAssistant.mcp.headersHint')}
              </p>
            </div>
            <div className="flex justify-end">
              <Button
                type="submit"
                size="sm"
                disabled={busy || !label.trim() || !url.trim()}
              >
                {busy && <Loader2 className="animate-spin" />}
                {t('embedAssistant.mcp.submit')}
              </Button>
            </div>
          </form>
        </>
      )}
      <NoticeLine notice={notice} />

      <AlertDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
      >
        <AlertDialogContent>
          {removing && (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {t('embedAssistant.mcp.removeTitle', {
                    name: removing.label,
                  })}
                </AlertDialogTitle>
                <AlertDialogDescription>
                  {t('embedAssistant.mcp.removeDescription')}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
                <AlertDialogAction
                  className={buttonVariants({ variant: 'destructive' })}
                  onClick={() => remove(removing)}
                >
                  {t('embedAssistant.mcp.removeConfirm')}
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </Section>
  );
}
