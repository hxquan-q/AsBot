import {
  formatDateTime,
  parseUTCTimestamp,
} from '@/app/home/monitoring/utils/dateUtils';

/** The server's message of a rejected request, shown under the toast title. */
export function errorMessage(error: unknown): string | undefined {
  if (error && typeof error === 'object') {
    return (error as { msg?: string }).msg || undefined;
  }
  return undefined;
}

export function formatTime(value: string | null): string {
  return value ? formatDateTime(parseUTCTimestamp(value)) : '—';
}
