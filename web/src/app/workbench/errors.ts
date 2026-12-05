import type { TFunction } from 'i18next';
import { WorkbenchError } from './api';

/** The text shown for a server or stream error code; `runner.*` codes share one text. */
export function errorText(t: TFunction, code: string): string {
  const key = code.startsWith('runner.') ? 'runner' : code;
  return t(`workbench.errors.${key}`, {
    defaultValue: t('workbench.errors.unknown'),
  });
}

/** The text for a failed call; anything but a `WorkbenchError` is a lost connection. */
export function failureText(t: TFunction, error: unknown): string {
  return errorText(t, error instanceof WorkbenchError ? error.code : 'network');
}
