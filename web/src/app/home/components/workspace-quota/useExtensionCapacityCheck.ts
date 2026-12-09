import { useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { getCurrentWorkspaceSnapshot, httpClient } from '@/app/infra/http';
import type { WorkspaceQuotaItem } from './useWorkspaceQuotaStatus';

/** A quota read belongs to the open form that initiated it. */
export function useExtensionCapacityCheck(
  quota: WorkspaceQuotaItem,
  form: string | null,
) {
  const { t } = useTranslation();
  const pending = useRef<{ restore?: () => void } | null>(null);
  useLayoutEffect(
    () => () => {
      const attempt = pending.current;
      pending.current = null;
      attempt?.restore?.();
    },
    [form],
  );

  return async (restore?: () => void): Promise<boolean> => {
    if (!form || pending.current) return false;
    const attempt = { restore };
    pending.current = attempt;
    const workspace = getCurrentWorkspaceSnapshot();
    const location = window.location.href;
    try {
      if (
        !workspace ||
        (workspace.workspace.source === 'cloud_projection' &&
          !workspace.limitation)
      ) {
        toast.error(t('limitation.quotaCheckFailed'));
        restore?.();
        return false;
      }
      if (quota.max < 0) return true;
      const [{ plugins }, { servers }] = await Promise.all([
        httpClient.getPlugins(),
        httpClient.getMCPServers(),
      ]);
      if (
        pending.current !== attempt ||
        window.location.href !== location ||
        getCurrentWorkspaceSnapshot()?.workspace.uuid !==
          workspace.workspace.uuid
      )
        return false;
      if (plugins.length + servers.length >= quota.max) {
        toast.error(t('limitation.maxExtensionsReached', { max: quota.max }));
        restore?.();
        return false;
      }
      return true;
    } catch {
      if (pending.current === attempt) {
        toast.error(t('limitation.quotaCheckFailed'));
        restore?.();
      }
      return false;
    } finally {
      if (pending.current === attempt) pending.current = null;
    }
  };
}
