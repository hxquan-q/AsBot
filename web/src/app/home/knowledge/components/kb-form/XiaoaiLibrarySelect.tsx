import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { httpClient } from '@/app/infra/http/HttpClient';
import { Button } from '@/components/ui/button';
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

type Library = { id: string; name: string };
type Catalog =
  | { status: 'ready'; libraries: Library[] }
  | { status: 'loading' | 'denied' | 'unconfigured' | 'failed' };

export function XiaoaiLibrarySelect({
  value,
  onSelect,
}: {
  value: string;
  onSelect: (library: Library) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [catalog, setCatalog] = useState<Catalog>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setCatalog({ status: 'loading' });
    httpClient
      .pluginPageApi(
        'asbot',
        'WeKnoraConnector',
        'libraries',
        '/libraries',
        'GET',
      )
      .then((result) => {
        if (!active) return;
        const response = result as Catalog | null;
        setCatalog(response ?? { status: 'failed' });
      })
      .catch(() => {
        if (active) setCatalog({ status: 'failed' });
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  if (catalog.status === 'ready' && catalog.libraries.length) {
    return (
      <div className="grid max-w-md gap-2">
        <Label htmlFor={id}>{t('knowledge.selectKnowledgeBase')}</Label>
        <Select
          value={value}
          onValueChange={(selected) => {
            const library = catalog.libraries.find(
              (item) => item.id === selected,
            );
            if (library) onSelect(library);
          }}
        >
          <SelectTrigger id={id} className="w-full" aria-required="true">
            <SelectValue placeholder={t('knowledge.selectKnowledgeBase')} />
          </SelectTrigger>
          <SelectContent>
            {catalog.libraries.map((library) => (
              <SelectItem key={library.id} value={library.id}>
                {library.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    );
  }
  if (catalog.status === 'loading')
    return <p role="status">{t('common.loading')}</p>;
  const needsConfig =
    catalog.status === 'unconfigured' || catalog.status === 'denied';
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span role="status">
        {t(`knowledge.libraryCatalog.${catalog.status}`)}
      </span>
      {needsConfig && (
        <Button asChild variant="outline" size="sm">
          <Link to={configUrl}>{t('plugins.pluginConfig')}</Link>
        </Button>
      )}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => setAttempt((n) => n + 1)}
      >
        {t('common.retry')}
      </Button>
    </div>
  );
}
