import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import type { ChatClient } from './client';

export function PersonalKnowledgePanel({
  client,
  selected,
  onSelect,
}: {
  client: ChatClient;
  selected: string;
  onSelect: (id: string) => void;
}) {
  const { t } = useTranslation();
  const secret = useRef<HTMLInputElement>(null);
  const [libraries, setLibraries] = useState<{ id: string; name: string }[]>(
    [],
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    onSelect('');
  }, [client, onSelect]);
  async function update(method: 'GET' | 'POST' | 'DELETE') {
    setBusy(true);
    setMessage('');
    onSelect('');
    setLibraries([]);
    const token = secret.current?.value;
    if (secret.current) secret.current.value = '';
    try {
      const rows = await client.personalLibraries(method, token);
      setLibraries(rows);
      setMessage(
        method === 'DELETE'
          ? t('embedChat.knowledgeDisconnected')
          : rows.length
            ? ''
            : t('embedChat.knowledgeEmpty'),
      );
    } catch {
      setMessage(t('embedChat.knowledgeError'));
    } finally {
      setBusy(false);
    }
  }
  if (!window.isSecureContext)
    return <p className="mb-2 text-sm">{t('embedChat.knowledgeHttps')}</p>;
  return (
    <details className="mb-2 text-sm">
      <summary>
        {t('embedChat.personalKnowledge')}
        {selected && ' · ' + libraries.find((k) => k.id === selected)?.name}
      </summary>
      <div className="flex flex-wrap items-center gap-2 py-2">
        <input
          ref={secret}
          type="password"
          autoComplete="off"
          placeholder={t('embedChat.knowledgeGrant')}
          aria-label={t('embedChat.knowledgeGrant')}
        />
        <Button size="sm" disabled={busy} onClick={() => update('POST')}>
          {t('embedChat.knowledgeBind')}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => update('GET')}
        >
          {t('embedChat.knowledgeLoad')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => update('DELETE')}
        >
          {t('embedChat.knowledgeDisconnect')}
        </Button>
        <select
          value={selected}
          aria-label={t('embedChat.personalKnowledge')}
          onChange={(e) => onSelect(e.target.value)}
        >
          <option value="">{t('embedChat.normalChat')}</option>
          {libraries.map((k) => (
            <option key={k.id} value={k.id}>
              {k.name}
            </option>
          ))}
        </select>
      </div>
      {selected && <p>{t('embedChat.knowledgeMode')}</p>}
      <p role="status">{message}</p>
    </details>
  );
}
