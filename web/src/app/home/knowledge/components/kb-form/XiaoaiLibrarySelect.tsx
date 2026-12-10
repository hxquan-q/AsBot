import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { httpClient } from '@/app/infra/http/HttpClient';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export const xiaoaiEngine = 'asbot/WeKnoraConnector';
export const xiaoaiCreateUrl =
  '/home/knowledge?id=new&engine=' + encodeURIComponent(xiaoaiEngine);
const configUrl = '/home/extensions?id=' + encodeURIComponent(xiaoaiEngine);

export type Library = {
  account_id: string;
  account_name?: string;
  id: string;
  name: string;
};
type Account = { id: string; name: string };
type Catalog =
  | { status: 'ready'; libraries: { id: string; name: string }[] }
  | { status: 'denied' | 'unconfigured' | 'failed' | 'loading' };
const request = (path: string) =>
  httpClient.pluginPageApi(
    'asbot',
    'WeKnoraConnector',
    'libraries',
    path,
    'GET',
  );

export function XiaoaiLibrarySelect({
  value,
  onChange,
  readOnly = false,
}: {
  value: Library[];
  onChange: (items: Library[]) => void;
  readOnly?: boolean;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [accounts, setAccounts] = useState<Account[]>();
  const [account, setAccount] = useState('');
  const [query, setQuery] = useState('');
  const [catalog, setCatalog] = useState<Catalog>({ status: 'loading' });
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    if (readOnly) return;
    setAccounts(undefined);
    setCatalog({ status: 'loading' });
    request('/accounts')
      .then((result) => {
        if (!active) return;
        const rows = (result as { accounts: Account[] }).accounts;
        setAccount((current) =>
          rows.some((row) => row.id === current)
            ? current
            : (rows[0]?.id ?? ''),
        );
        setAccounts(rows);
      })
      .catch(() => {
        if (active) setCatalog({ status: 'failed' });
      });
    return () => {
      active = false;
    };
  }, [attempt, readOnly]);
  useEffect(() => {
    let active = true;
    if (readOnly || !account || !accounts?.some((row) => row.id === account))
      return;
    setCatalog({ status: 'loading' });
    request('/libraries/' + encodeURIComponent(account))
      .then((result) => {
        if (active) setCatalog(result as Catalog);
      })
      .catch(() => {
        if (active) setCatalog({ status: 'failed' });
      });
    return () => {
      active = false;
    };
  }, [accounts, account, readOnly]);
  const remove = (a: string, i: string) =>
    onChange(value.filter((v) => v.account_id !== a || v.id !== i));
  const visible =
    catalog.status === 'ready'
      ? catalog.libraries.filter((v) =>
          v.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
        )
      : [];
  return (
    <div className="grid gap-4">
      {!readOnly && (
        <>
          <div className="flex flex-wrap items-end justify-between gap-3">
            {accounts?.length ? (
              <div className="grid min-w-48 gap-2">
                <Label htmlFor={id}>{t('knowledge.xiaoai.accounts')}</Label>
                <Select
                  value={account}
                  onValueChange={(v) => {
                    if (v !== account) {
                      setCatalog({ status: 'loading' });
                      setQuery('');
                      setAccount(v);
                    }
                  }}
                >
                  <SelectTrigger id={id}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {accounts.map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            <Button asChild variant="outline" size="sm">
              <Link to={configUrl}>{t('knowledge.xiaoai.manage')}</Link>
            </Button>
          </div>
          {catalog.status === 'ready' ? (
            <div className="grid gap-2">
              <Input
                type="search"
                value={query}
                aria-label={t('knowledge.xiaoai.search')}
                placeholder={t('knowledge.xiaoai.search')}
                onChange={(e) => setQuery(e.target.value)}
              />
              <div
                role="group"
                aria-label={t('knowledge.selectKnowledgeBases')}
                className="max-h-64 overflow-auto rounded-md border divide-y"
              >
                {visible.map((item) => (
                  <label
                    key={item.id}
                    className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-accent"
                  >
                    <Checkbox
                      aria-label={item.name}
                      checked={value.some(
                        (v) => v.account_id === account && v.id === item.id,
                      )}
                      onCheckedChange={(checked) =>
                        checked === true
                          ? onChange([
                              ...value,
                              {
                                ...item,
                                account_id: account,
                                account_name: accounts?.find(
                                  (row) => row.id === account,
                                )?.name,
                              },
                            ])
                          : remove(account, item.id)
                      }
                    />
                    {item.name}
                  </label>
                ))}
                {!visible.length && (
                  <p role="status" className="p-3 text-muted-foreground">
                    {t(
                      query
                        ? 'knowledge.noResults'
                        : 'knowledge.libraryCatalog.ready',
                    )}
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div role="status" className="flex items-center gap-2 text-sm">
              {t(
                accounts?.length === 0
                  ? 'knowledge.libraryCatalog.unconfigured'
                  : catalog.status === 'loading'
                    ? 'common.loading'
                    : 'knowledge.libraryCatalog.' + catalog.status,
              )}
              {catalog.status !== 'loading' && (
                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  onClick={() => retry((n) => n + 1)}
                >
                  {t('common.retry')}
                </Button>
              )}
            </div>
          )}
        </>
      )}
      {!!value.length && (
        <div
          className="flex flex-wrap gap-2"
          role="group"
          aria-label={t('knowledge.xiaoai.selected')}
        >
          {value.map((v) => {
            const label = [
              accounts?.find((a) => a.id === v.account_id)?.name ??
                v.account_name,
              v.name,
            ]
              .filter(Boolean)
              .join(' / ');
            const key = JSON.stringify([v.account_id, v.id]);
            return readOnly ? (
              <span key={key} className="rounded-md border px-2 py-1 text-sm">
                {label}
              </span>
            ) : (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                key={key}
                aria-label={t('knowledge.xiaoai.remove', { name: label })}
                onClick={() => remove(v.account_id, v.id)}
              >
                {label} ×
              </Button>
            );
          })}
        </div>
      )}
    </div>
  );
}
