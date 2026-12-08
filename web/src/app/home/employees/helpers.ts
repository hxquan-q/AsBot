import type { TFunction } from 'i18next';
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

// The codes the department routes answer with, as text keys.
const DEPARTMENT_ERRORS: Record<string, string> = {
  bad_request: 'employeesAdmin.departments.badName',
  department_exists: 'employeesAdmin.departments.exists',
  department_not_found: 'employeesAdmin.departments.notFound',
  employee_not_found: 'employeesAdmin.tasks.employeeNotFound',
};

// The codes the employee role routes answer with, as text keys.
const ROLE_ERRORS: Record<string, string> = {
  bad_request: 'employeesAdmin.roles.badName',
  role_exists: 'employeesAdmin.roles.exists',
  role_not_found: 'employeesAdmin.roles.notFound',
  invalid_bot: 'employeesAdmin.roles.invalidBot',
  employee_not_found: 'employeesAdmin.tasks.employeeNotFound',
};

/** The text of a rejected request: the known error code's, else the server's message. */
function codedError(
  errors: Record<string, string>,
  error: unknown,
  t: TFunction,
): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  const key = typeof code === 'string' ? errors[code] : undefined;
  return key ? t(key) : errorMessage(error);
}

/** The text of a rejected department request. */
export function departmentError(
  error: unknown,
  t: TFunction,
): string | undefined {
  return codedError(DEPARTMENT_ERRORS, error, t);
}

/** The text of a rejected employee role request. */
export function roleError(error: unknown, t: TFunction): string | undefined {
  return codedError(ROLE_ERRORS, error, t);
}

export function formatTime(value: string | null): string {
  return value ? formatDateTime(parseUTCTimestamp(value)) : '—';
}

// A cell starting with one of these may be run as a formula by a spreadsheet.
const FORMULA_START = /^[=+\-@\t\r]/;

/** One CSV field (RFC 4180); a cell that could start a formula gets a leading `'`. */
function csvField(value: string): string {
  const text = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** The rows as CSV text, one CRLF-ended line each. */
export function toCsv(rows: string[][]): string {
  return rows.map((row) => row.map(csvField).join(',') + '\r\n').join('');
}
