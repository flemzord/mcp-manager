import { describe, expect, it } from 'vitest';
import { ProcessManager } from '../src/core/processManager.js';
import type { MCPInstance } from '../src/common/types.js';

describe('ProcessManager', () => {
  const instance: MCPInstance = {
    id: 'test-mcp',
    name: 'Test MCP',
    version: '1.0.0',
    status: 'stopped',
    config: {
      backend: 'npm',
      source: 'test-package',
      env: {},
      capabilities: []
    },
    metrics: {
      cpu: 0,
      memory: 0,
      lastHeartbeat: null
    }
  };

  it('registers and returns instances', () => {
    const manager = new ProcessManager();
    expect(manager.listInstances()).toHaveLength(0);

    manager.registerInstance(instance);
    expect(manager.listInstances()).toEqual([instance]);

    manager.clearInstances();
    expect(manager.listInstances()).toHaveLength(0);
  });

  it('updates uptime over time', async () => {
    const manager = new ProcessManager();
    const initial = manager.uptimeMs;
    await new Promise((resolve) => {
      setTimeout(resolve, 10);
    });
    const after = manager.uptimeMs;
    expect(after).toBeGreaterThanOrEqual(initial);
  });
});
