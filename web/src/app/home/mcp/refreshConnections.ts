import { httpClient } from '@/app/infra/http/HttpClient';

const MCP_REFRESH_POLL_INTERVAL_MS = 1000;
const MCP_REFRESH_TIMEOUT_MS = 60000;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForMCPRefreshTask(taskId: number) {
  const deadline = Date.now() + MCP_REFRESH_TIMEOUT_MS;

  while (Date.now() < deadline) {
    const task = await httpClient.getAsyncTask(taskId);
    if (task.runtime.done) return task;
    await sleep(MCP_REFRESH_POLL_INTERVAL_MS);
  }

  throw new Error(`Timed out waiting for MCP refresh task ${taskId}`);
}

/** Re-test every enabled MCP server and wait for the tests to end. */
export async function refreshEnabledMCPConnections() {
  const resp = await httpClient.getMCPServers();
  const enabledServers = resp.servers.filter((server) => server.enable);
  if (enabledServers.length === 0) return;

  const taskResults = await Promise.allSettled(
    enabledServers.map((server) => httpClient.testMCPServer(server.name, {})),
  );
  const taskIds: number[] = [];

  for (const result of taskResults) {
    if (
      result.status === 'fulfilled' &&
      typeof result.value.task_id === 'number'
    ) {
      taskIds.push(result.value.task_id);
    } else if (result.status === 'rejected') {
      console.error('Failed to start MCP refresh task:', result.reason);
    }
  }

  await Promise.allSettled(taskIds.map(waitForMCPRefreshTask));
}
