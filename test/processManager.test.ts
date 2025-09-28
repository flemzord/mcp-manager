import process from 'node:process';
import { afterEach, describe, expect, it } from 'vitest';
import { ProcessManager } from '../src/core/processManager.js';
import type { StartMCPRequest } from '../src/common/types.js';

const NODE_COMMAND = process.execPath;
const NODE_KEEPALIVE_SCRIPT = 'setInterval(() => {}, 1000);';

function createRequest(id: string, overrides: Partial<StartMCPRequest> = {}): StartMCPRequest {
  return {
    id,
    name: `Instance ${id}`,
    version: 'test',
    command: NODE_COMMAND,
    args: ['-e', NODE_KEEPALIVE_SCRIPT],
    heartbeatIntervalMs: 100,
    stopTimeoutMs: 500,
    ...overrides
  } satisfies StartMCPRequest;
}

describe('ProcessManager', () => {
  const manager = new ProcessManager();

  afterEach(async () => {
    await manager.shutdownAll(true);
  });

  it('starts and tracks a new MCP instance', async () => {
    const instance = await manager.startInstance(createRequest('alpha'));
    expect(instance.status).toBe('running');

    const listed = manager.listInstances();
    expect(listed).toHaveLength(1);
    expect(listed[0].status).toBe('running');
  });

  it('stops a running MCP instance gracefully', async () => {
    await manager.startInstance(createRequest('beta'));
    await manager.stopInstance('beta');

    const instance = manager.getInstance('beta');
    expect(instance?.status).toBe('stopped');
  });

  it('rejects duplicate starts while running', async () => {
    await manager.startInstance(createRequest('gamma'));
    await expect(manager.startInstance(createRequest('gamma'))).rejects.toThrow();
  });

  it('updates heartbeat periodically for a running process', async () => {
    await manager.startInstance(createRequest('delta', { heartbeatIntervalMs: 50 }));
    const before = manager.getInstance('delta')?.metrics.lastHeartbeat;
    expect(before).not.toBeNull();

    await new Promise((resolve) => {
      setTimeout(resolve, 120);
    });

    const after = manager.getInstance('delta')?.metrics.lastHeartbeat;
    expect(after && before && after >= before).toBe(true);
  });

  it('reports uptime increasing over time', async () => {
    const initial = manager.uptimeMs;
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
    const after = manager.uptimeMs;
    expect(after).toBeGreaterThanOrEqual(initial);
  });
});
