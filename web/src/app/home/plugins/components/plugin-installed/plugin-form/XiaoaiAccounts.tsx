import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { UUID } from 'uuidjs';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { xiaoaiCreateUrl } from '@/app/home/knowledge/components/kb-form/XiaoaiLibrarySelect';

type Account = { name: string; api_key: string };
type Config = Record<string, unknown>;
export function XiaoaiAccounts({
  config,
  onSave,
}: {
  config: Config;
  onSave: (v: Config) => Promise<void>;
}) {
  const { t } = useTranslation();
  const id = useId();
  const original = (config.accounts ?? {}) as Record<string, Account>;
  const [url, setUrl] = useState(String(config.api_base_url ?? ''));
  const [entries, setEntries] = useState<Record<string, Account>>(() => ({
    ...Object.fromEntries(
      Object.entries(original).map(([k, v]) => [
        k,
        { name: v.name, api_key: '' },
      ]),
    ),
    default: {
      name: String(
        config.default_account_name || t('knowledge.xiaoai.default'),
      ),
      api_key: '',
    },
  }));
  const [active, setActive] = useState('default');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const owners = [
    'default',
    ...Object.keys(entries).filter((k) => k !== 'default'),
  ];
  const current = entries[active];
  const hasSavedKey = (k: string) =>
    Boolean(k === 'default' ? config.api_key : original[k]?.api_key);
  const update = (patch: Partial<Account>) => {
    setEntries((prev) => ({
      ...prev,
      [active]: { ...prev[active], ...patch },
    }));
    setError('');
  };
  const add = () => {
    const k = UUID.generate();
    setEntries((prev) => ({ ...prev, [k]: { name: '', api_key: '' } }));
    setActive(k);
    setError('');
  };
  async function save() {
    if (saving) return;
    let base: URL;
    try {
      base = new URL(url.trim());
      if (
        !['http:', 'https:'].includes(base.protocol) ||
        base.username ||
        base.password ||
        base.search ||
        base.hash
      )
        throw new Error();
    } catch {
      setError('invalidUrl');
      return;
    }
    const endpointChanged =
      url.trim().replace(/\/+$/, '') !==
      String(config.api_base_url ?? '')
        .trim()
        .replace(/\/+$/, '');
    const keys: Record<string, Account> = {};
    let used = false;
    for (const k of owners) {
      const a = entries[k],
        key = a.api_key.trim(),
        name = a.name.trim();
      if (
        !name ||
        (endpointChanged && hasSavedKey(k) && !key) ||
        key === '***' ||
        (k !== 'default' && !hasSavedKey(k) && !key)
      ) {
        setActive(k);
        setError(
          !name
            ? 'nameRequired'
            : endpointChanged && hasSavedKey(k) && !key
              ? 'replaceKeys'
              : 'keyRequired',
        );
        return;
      }
      used ||= Boolean(key) || hasSavedKey(k);
      keys[k] = { name, api_key: key || (hasSavedKey(k) ? '***' : '') };
    }
    if (!used) {
      setError('keyRequired');
      return;
    }
    const { default: primary, ...accounts } = keys;
    setSaving(true);
    setError('');
    try {
      await onSave({
        ...config,
        api_base_url: url.trim(),
        default_account_name: primary.name,
        api_key: primary.api_key,
        accounts,
      });
    } catch {
      setError('saveFailed');
    } finally {
      setSaving(false);
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('knowledge.xiaoai.manage')}</CardTitle>
      </CardHeader>
      <CardContent>
        <fieldset disabled={saving} className="grid min-w-0 gap-4">
          <div className="grid gap-2">
            <Label htmlFor={id + '-url'}>{t('knowledge.xiaoai.url')}</Label>
            <Input
              id={id + '-url'}
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </div>
          <div
            className="flex flex-wrap gap-1"
            role="group"
            aria-label={t('knowledge.xiaoai.accounts')}
          >
            {owners.map((k) => (
              <Button
                key={k}
                type="button"
                size="sm"
                variant={k === active ? 'secondary' : 'ghost'}
                aria-pressed={k === active}
                onClick={() => {
                  setActive(k);
                  setError('');
                }}
              >
                {entries[k].name || t('knowledge.xiaoai.new')}
              </Button>
            ))}
            <Button type="button" size="sm" variant="outline" onClick={add}>
              {t('knowledge.xiaoai.add')}
            </Button>
          </div>
          <div className="grid gap-2">
            <Label htmlFor={id + '-name'}>{t('knowledge.xiaoai.name')}</Label>
            <Input
              id={id + '-name'}
              value={current.name}
              onChange={(e) => update({ name: e.target.value })}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor={id + '-key'}>{t('knowledge.xiaoai.key')}</Label>
            <Input
              id={id + '-key'}
              type="password"
              autoComplete="new-password"
              value={current.api_key}
              placeholder={hasSavedKey(active) ? '••••••••' : undefined}
              onChange={(e) => update({ api_key: e.target.value })}
            />
          </div>
          {active !== 'default' && !original[active] && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setEntries((prev) => {
                  const next = { ...prev };
                  delete next[active];
                  return next;
                });
                setActive('default');
                setError('');
              }}
            >
              {t('common.cancel')}
            </Button>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {t('knowledge.xiaoai.' + error)}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            {owners.some(hasSavedKey) && (
              <Button asChild variant="outline">
                <Link to={xiaoaiCreateUrl}>
                  {t('knowledge.selectKnowledgeBases')}
                </Link>
              </Button>
            )}
            <Button type="button" onClick={save}>
              {t('knowledge.xiaoai.saveChoose')}
            </Button>
          </div>
        </fieldset>
      </CardContent>
    </Card>
  );
}
