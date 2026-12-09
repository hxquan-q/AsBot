import type { WorkspaceBootstrapResponse } from '@/app/infra/entities/workspace';
import { getBackendBaseUrl } from '@/app/infra/http/backendUrl';
import type { WorkbenchArtifact, WorkbenchTurn } from './turns';

// The browser's one session, shared with the administration pages.
const TOKEN_KEY = 'token';
const BASE_PATH = '/api/v1/workbench';
// 503 codes that leave the token valid; the request is tried again.
const RETRY_CODES = new Set(['authentication_unavailable', 'busy']);
const MAX_ATTEMPTS = 3;

export interface WorkbenchEmployee {
  user_id: string;
  user_name: string;
}

export interface WorkbenchBot {
  uuid: string;
  name: string;
  description: string;
  kind: 'digital_employee' | 'assistant';
  /** The group a digital employee is listed under; null when unset and for assistants. */
  category: string | null;
  /** Suggestions offered when the bot is picked; empty for assistants. */
  starter_prompts: string[];
  /** `preset:<id>` or `image:<key>` an admin chose; null (or absent on older servers) for the default. */
  avatar?: string | null;
}

/** A tool a bot's runs can call; `group` names the MCP server or plugin, '' for the other sources. */
export interface WorkbenchTool {
  name: string;
  description: string;
  source: 'builtin' | 'skill' | 'mcp' | 'plugin' | 'platform';
  group: string;
}

/** What a bot's runs can use for the employee, and the employee's tokens with it this month. */
export interface WorkbenchCapabilities {
  skills: { name: string; display_name: string; description: string }[];
  knowledge_bases: { name: string }[];
  tools: WorkbenchTool[];
  /** `limit` 0 means no monthly limit. */
  month_tokens: { used: number; limit: number };
}

/** A file one of the employee's tasks keeps, with the task it belongs to. */
export interface WorkbenchTaskArtifact extends WorkbenchArtifact {
  task_uuid: string;
  task_title: string;
}

/** How the task's latest run went; null before its first run. */
export type TaskRunStatus = 'running' | 'completed' | 'failed' | 'cancelled';

export interface WorkbenchTask {
  uuid: string;
  bot_uuid: string;
  title: string;
  created_at: string;
  updated_at: string;
  status?: TaskRunStatus | null;
  last_run_at?: string | null;
  /** Listed first, in its own group; only the task list carries it. */
  pinned?: boolean;
  /** A reply ended after the employee last opened the task; only the task list carries it. */
  unread?: boolean;
}

export interface HistoryPage {
  turns: WorkbenchTurn[];
  next_before: string | null;
}

/** When a schedule fires; weekdays run from 1 (Monday) to 7 (Sunday). */
export interface ScheduleSpec {
  frequency: 'daily' | 'weekdays' | 'weekly';
  /** HH:MM in the schedule's time zone. */
  time: string;
  weekdays?: number[];
}

/** An employee's schedule: it sends `instruction` into its task at the preset times. */
export interface WorkbenchSchedule {
  uuid: string;
  task_uuid: string;
  bot_uuid: string;
  instruction: string;
  schedule: ScheduleSpec;
  timezone: string;
  status: 'active' | 'paused';
  next_run_at: string | null;
  last_run_at: string | null;
  last_run_status: string | null;
  created_at: string;
}

/** One firing of a schedule; `status_reason` is a code, never the error text. */
export interface ScheduleRun {
  uuid: string;
  scheduled_for: string | null;
  started_at: string | null;
  finished_at: string | null;
  status: string;
  status_reason: string | null;
}

export interface SchedulePreview {
  /** The next firings, UTC ISO times. */
  next_runs: string[];
  timezone: string;
}

/** A failed request; `code` is the server's error code, which selects the text shown. */
export class WorkbenchError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const tokenListeners = new Set<() => void>();

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

/** Called when the token is set or cleared; a cleared token means "go to the login page". */
export function subscribeToken(listener: () => void): () => void {
  tokenListeners.add(listener);
  return () => {
    tokenListeners.delete(listener);
  };
}

function clearToken(expected: string | null) {
  if (!expected || getToken() !== expected) return;
  localStorage.removeItem(TOKEN_KEY);
  tokenListeners.forEach((listener) => listener());
}

/** Send a workbench request with the employee token; resolves only with a 2xx response. */
export function workbenchFetch(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  return tokenFetch(`${BASE_PATH}${path}`, init);
}

/** Send a request to any API route with the employee token; resolves only with a 2xx response. */
async function tokenFetch(path: string, init: RequestInit): Promise<Response> {
  const token = getToken();
  for (let attempt = 1; ; attempt++) {
    if (getToken() !== token)
      throw new DOMException('Session changed', 'AbortError');
    const headers = new Headers(init.headers);
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const response = await fetch(`${getBackendBaseUrl()}${path}`, {
      ...init,
      headers,
    });
    if (getToken() !== token)
      throw new DOMException('Session changed', 'AbortError');
    if (response.ok) return response;
    if (response.status === 401) clearToken(token);
    const body = await response.json();
    if (
      response.status === 503 &&
      RETRY_CODES.has(body.code) &&
      attempt < MAX_ATTEMPTS
    ) {
      const seconds = Number(response.headers.get('Retry-After') ?? 1);
      await new Promise<void>((resolve, reject) => {
        const signal = init.signal;
        signal?.throwIfAborted();
        const timer = setTimeout(() => {
          signal?.removeEventListener('abort', abort);
          resolve();
        }, seconds * 1000);
        function abort() {
          clearTimeout(timer);
          reject(signal?.reason);
        }
        signal?.addEventListener('abort', abort, { once: true });
      });
      continue;
    }
    throw new WorkbenchError(response.status, String(body.code), body.msg);
  }
}

async function call<T>(method: string, path: string, body?: unknown) {
  const response = await workbenchFetch(
    path,
    body === undefined
      ? { method }
      : {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
  );
  return (await response.json()).data as T;
}

/** Check an employee ID and password; resolves with the account token for the caller to store. */
export async function login(userId: string, password: string) {
  const data = await call<{ token: string }>('POST', '/auth/login', {
    user_id: userId,
    password,
  });
  return data.token;
}

export async function getWorkspaceAccess() {
  const response = await tokenFetch('/api/v1/workspaces/bootstrap', {});
  const { workspaces }: WorkspaceBootstrapResponse = (await response.json())
    .data;
  // Employee accounts belong to the single local execution workspace.
  return {
    isMember: workspaces.length > 0,
    canManage: workspaces.some(
      (entry) =>
        entry.workspace.source === 'local' &&
        entry.permissions.includes('resource.manage'),
    ),
  };
}

/** There is no logout endpoint; dropping the token is enough. */
export function logout() {
  clearToken(getToken());
}

export function getMe() {
  return call<WorkbenchEmployee>('GET', '/me');
}

/**
 * Change the employee's password through the upstream account route, which
 * takes the employee token. It answers 403 when the instance forbids it and 400
 * when the current password is wrong.
 */
export async function changePassword(
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  await tokenFetch('/api/v1/user/change-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      current_password: currentPassword,
      new_password: newPassword,
    }),
  });
}

export async function listBots(signal?: AbortSignal): Promise<WorkbenchBot[]> {
  const response = await workbenchFetch('/bots', { signal });
  return (await response.json()).data.bots;
}

export function getCapabilities(botUuid: string) {
  return call<WorkbenchCapabilities>('GET', `/bots/${botUuid}/capabilities`);
}

/** Every file the employee's tasks keep, newest first, at most 200. */
export async function listAllArtifacts() {
  return (
    await call<{ artifacts: WorkbenchTaskArtifact[] }>('GET', '/artifacts')
  ).artifacts;
}

export async function listTasks(
  signal?: AbortSignal,
): Promise<WorkbenchTask[]> {
  const response = await workbenchFetch('/tasks', { signal });
  return (await response.json()).data.tasks;
}

export function createTask(botUuid: string) {
  return call<WorkbenchTask>('POST', '/tasks', { bot_uuid: botUuid });
}

export function getTask(taskUuid: string) {
  return call<WorkbenchTask>('GET', `/tasks/${taskUuid}`);
}

export function renameTask(taskUuid: string, title: string) {
  return call<WorkbenchTask>('PATCH', `/tasks/${taskUuid}`, { title });
}

export async function pinTask(taskUuid: string, pinned: boolean) {
  await call(pinned ? 'PUT' : 'DELETE', `/tasks/${taskUuid}/pin`);
}

/** Mark the task's replies so far as seen. */
export async function markTaskRead(taskUuid: string) {
  await call('POST', `/tasks/${taskUuid}/read`);
}

export async function deleteTask(taskUuid: string): Promise<void> {
  await call('DELETE', `/tasks/${taskUuid}`);
}

/** Stop the task's run; false when nothing was running. */
export async function cancelTask(taskUuid: string) {
  return (
    await call<{ cancelled: boolean }>('POST', `/tasks/${taskUuid}/cancel`)
  ).cancelled;
}

/** One page of turns, newest page first, oldest turn first within the page. */
export function getHistory(taskUuid: string, before?: string, limit?: number) {
  const query = new URLSearchParams();
  if (before) query.set('before', before);
  if (limit) query.set('limit', String(limit));
  const search = query.toString();
  return call<HistoryPage>(
    'GET',
    `/tasks/${taskUuid}/history${search ? `?${search}` : ''}`,
  );
}

/** Like or dislike the reply of one of the task's runs; `none` takes it back. */
export async function sendFeedback(
  taskUuid: string,
  runId: string,
  value: 'like' | 'dislike' | 'none',
) {
  return (
    await call<{ value: 'like' | 'dislike' | 'none' }>(
      'POST',
      `/tasks/${taskUuid}/feedback`,
      { run_id: runId, value },
    )
  ).value;
}

/** Every file the task keeps, newest first. */
export async function listArtifacts(taskUuid: string) {
  return (
    await call<{ artifacts: WorkbenchArtifact[] }>(
      'GET',
      `/tasks/${taskUuid}/artifacts`,
    )
  ).artifacts;
}

/** Reads one file's bytes; `inline` asks for the preview route of the types it allows. */
export type ArtifactFetcher = (
  artifactId: string,
  inline: boolean,
) => Promise<Blob>;

/**
 * The bytes of a task's file, fetched with the token header so the token never
 * goes into a URL. `inline` uses the preview route of the types it allows.
 */
export async function getArtifactContent(
  taskUuid: string,
  artifactId: string,
  inline: boolean,
): Promise<Blob> {
  const response = await workbenchFetch(
    `/tasks/${taskUuid}/artifacts/${encodeURIComponent(artifactId)}/content${inline ? '?inline=1' : ''}`,
  );
  return response.blob();
}

/**
 * The image an admin uploaded as a digital employee's avatar. The server
 * lets the browser keep it for an hour, so the address names the upload
 * (`key`, which the server ignores): a new upload is a new address.
 */
export async function getBotAvatar(
  botUuid: string,
  key: string,
): Promise<Blob> {
  const response = await workbenchFetch(
    `/bots/${encodeURIComponent(botUuid)}/avatar?v=${encodeURIComponent(key)}`,
  );
  return response.blob();
}

export async function listSchedules() {
  return (await call<{ schedules: WorkbenchSchedule[] }>('GET', '/schedules'))
    .schedules;
}

/** A new schedule; the server creates the task its instruction goes into. */
export function createSchedule(body: {
  bot_uuid: string;
  instruction: string;
  schedule: ScheduleSpec;
}) {
  return call<WorkbenchSchedule>('POST', '/schedules', body);
}

export function previewSchedule(schedule: ScheduleSpec) {
  return call<SchedulePreview>('POST', '/schedules/preview', { schedule });
}

export function updateSchedule(
  scheduleUuid: string,
  body: { instruction?: string; schedule?: ScheduleSpec },
) {
  return call<WorkbenchSchedule>('PATCH', `/schedules/${scheduleUuid}`, body);
}

/** Delete a schedule; its task and the turns it added stay. */
export async function deleteSchedule(scheduleUuid: string): Promise<void> {
  await call('DELETE', `/schedules/${scheduleUuid}`);
}

export function pauseSchedule(scheduleUuid: string) {
  return call<WorkbenchSchedule>('POST', `/schedules/${scheduleUuid}/pause`);
}

export function resumeSchedule(scheduleUuid: string) {
  return call<WorkbenchSchedule>('POST', `/schedules/${scheduleUuid}/resume`);
}

/** The schedule's latest runs, newest first. */
export async function listScheduleRuns(scheduleUuid: string) {
  return (
    await call<{ runs: ScheduleRun[] }>(
      'GET',
      `/schedules/${scheduleUuid}/runs`,
    )
  ).runs;
}
