import { useState } from 'react';
import { useExtensionCapacityCheck } from './useExtensionCapacityCheck';
import { useWorkspaceQuotaStatus } from './useWorkspaceQuotaStatus';

export function usePickerInstallCapacity(scope: string, disabled: boolean) {
  const [open, setOpen] = useState(false);
  const [checkingPluginId, setCheckingPluginId] = useState<string | null>(null);
  const quota = useWorkspaceQuotaStatus();
  const { check, cancel } = useExtensionCapacityCheck(
    quota.extensions,
    open && !disabled ? scope : null,
  );

  const canInstall = async (pluginId: string) => {
    if (!open || disabled || checkingPluginId) return false;
    setCheckingPluginId(pluginId);
    if (!(await check(() => setCheckingPluginId(null)))) return false;
    setCheckingPluginId(null);
    return true;
  };
  const onOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) cancel();
    setOpen(nextOpen);
  };
  return { open, onOpenChange, checkingPluginId, canInstall };
}
