import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import process from 'node:process';
import {
  MCPInstance,
  MCPStatus,
  MCPConfig,
  MCPMetrics,
  SignalName,
  StartMCPRequest
} from '../common/types.js';

const DEFAULT_HEARTBEAT_INTERVAL_MS = 5_000;
const DEFAULT_STOP_TIMEOUT_MS = 5_000;
const DEFAULT_STOP_SIGNAL: SignalName = 'SIGTERM';

type IntervalHandle = ReturnType<typeof setInterval>;

interface ManagedProcess {
  instance: MCPInstance;
  config: MCPConfig;
  child: ChildProcess | null;
  monitor: IntervalHandle | null;
}

interface StopOptions {
  force?: boolean;
  timeoutMs?: number;
}

function now(): number {
  return Date.now();
}

function cloneInstance(instance: MCPInstance): MCPInstance {
  return {
    ...instance,
    config: {
      ...instance.config,
      args: [...instance.config.args],
      env: { ...instance.config.env },
      capabilities: [...instance.config.capabilities]
    },
    metrics: { ...instance.metrics }
  };
}

export class ProcessManager {
  private readonly instances = new Map<string, ManagedProcess>();
  private readonly bootTimestamp = now();

  get uptimeMs(): number {
    return now() - this.bootTimestamp;
  }

  listInstances(): MCPInstance[] {
    return Array.from(this.instances.values()).map(({ instance }) => cloneInstance(instance));
  }

  getInstance(id: string): MCPInstance | undefined {
    const managed = this.instances.get(id);
    return managed ? cloneInstance(managed.instance) : undefined;
  }

  async startInstance(request: StartMCPRequest): Promise<MCPInstance> {
    const id = request.id.trim();
    if (!id) {
      throw new Error('MCP id is required');
    }

    const existing = this.instances.get(id);
    if (existing?.child && existing.instance.status === 'running') {
      throw new Error(`MCP ${id} is already running`);
    }

    if (existing) {
      this.disposeManagedProcess(existing);
      this.instances.delete(id);
    }

    const config = this.buildConfig(request);
    const instance = this.buildInstance(id, request, config);

    const child = spawn(config.command, config.args, {
      cwd: config.cwd ?? process.cwd(),
      env: { ...process.env, ...config.env },
      stdio: ['ignore', 'pipe', 'pipe']
    });

    const managed: ManagedProcess = {
      instance,
      config,
      child,
      monitor: null
    };

    this.instances.set(id, managed);
    this.attachChildListeners(id, managed);

    try {
      await this.waitForSpawn(child);
    } catch (error) {
      this.handleSpawnFailure(id, managed, error);
      throw error instanceof Error ? error : new Error(String(error));
    }

    managed.instance.metrics.lastHeartbeat = now();
    managed.instance.status = 'running';
    managed.monitor = this.startHeartbeatMonitor(id, managed);

    return cloneInstance(managed.instance);
  }

  async stopInstance(id: string, options: StopOptions = {}): Promise<void> {
    const managed = this.instances.get(id);
    if (!managed) {
      throw new Error(`Unknown MCP id: ${id}`);
    }

    const child = managed.child;
    if (!child) {
      managed.instance.status = 'stopped';
      managed.instance.metrics.lastHeartbeat = now();
      return;
    }

    const signal: SignalName = options.force ? 'SIGKILL' : managed.config.stopSignal;
    const timeoutMs = options.timeoutMs ?? managed.config.stopTimeoutMs;

    const exitPromise = once(child, 'exit');
    const errorPromise = once(child, 'error').then(([error]) => {
      throw error;
    });

    const didSendSignal = child.kill(signal);
    if (!didSendSignal) {
      throw new Error(`Failed to send ${signal} to MCP ${id}`);
    }

    try {
      const waiters: Array<Promise<unknown>> = [exitPromise, errorPromise];
      if (timeoutMs > 0) {
        waiters.push(
          delay(timeoutMs).then(() => {
            throw new Error(`Timeout waiting for MCP ${id} to stop`);
          })
        );
      }
      await Promise.race(waiters);
    } catch (error) {
      if (!options.force) {
        child.kill('SIGKILL');
        await exitPromise.catch(() => undefined);
      }
      throw error instanceof Error ? error : new Error(String(error));
    }
  }

  async shutdownAll(force = false): Promise<void> {
    const ids = Array.from(this.instances.keys());
    await Promise.all(
      ids.map(async (id) => {
        try {
          await this.stopInstance(id, { force });
        } catch (error) {
          console.error(`[ProcessManager] failed to stop ${id}:`, error);
        }
      })
    );
  }

  private buildConfig(request: StartMCPRequest): MCPConfig {
    const heartbeatIntervalMs = request.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS;
    const stopTimeoutMs = request.stopTimeoutMs ?? DEFAULT_STOP_TIMEOUT_MS;
    const stopSignal = request.stopSignal ?? DEFAULT_STOP_SIGNAL;

    if (!request.command) {
      throw new Error('Command is required to start an MCP');
    }

    if (heartbeatIntervalMs <= 0) {
      throw new Error('Heartbeat interval must be greater than 0ms');
    }

    if (stopTimeoutMs < 0) {
      throw new Error('Stop timeout cannot be negative');
    }

    return {
      backend: 'binary',
      command: request.command,
      args: request.args ?? [],
      env: request.env ?? {},
      cwd: request.cwd,
      heartbeatIntervalMs,
      stopSignal,
      stopTimeoutMs,
      capabilities: request.capabilities ?? []
    };
  }

  private buildInstance(id: string, request: StartMCPRequest, config: MCPConfig): MCPInstance {
    const metrics: MCPMetrics = {
      cpu: 0,
      memory: 0,
      lastHeartbeat: null
    };

    return {
      id,
      name: request.name?.trim() || id,
      version: request.version?.trim() || 'unknown',
      status: 'stopped',
      config,
      metrics
    };
  }

  private startHeartbeatMonitor(id: string, managed: ManagedProcess): IntervalHandle {
    const interval = setInterval(() => {
      if (!managed.child?.pid) {
        return;
      }
      try {
        process.kill(managed.child.pid, 0);
        managed.instance.metrics.lastHeartbeat = now();
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code === 'ESRCH') {
          this.handleUnexpectedExit(id, managed, 'Process disappeared');
        }
      }
    }, managed.config.heartbeatIntervalMs);

    interval.unref();
    return interval;
  }

  private attachChildListeners(id: string, managed: ManagedProcess): void {
    const { child } = managed;
    if (!child) {
      return;
    }

    child.stdout?.on('data', (chunk: Buffer) => {
      const text = chunk.toString();
      if (text.includes('__MCP_HEARTBEAT__')) {
        managed.instance.metrics.lastHeartbeat = now();
      }
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      const text = chunk.toString();
      console.error(`[mcpd:${id}] ${text.trim()}`);
    });

    child.on('exit', (code: number | null, signal: string | null) => {
      this.handleExit(id, managed, code, signal);
    });
  }

  private handleExit(id: string, managed: ManagedProcess, code: number | null, signal: string | null): void {
    if (managed.monitor) {
      clearInterval(managed.monitor);
      managed.monitor = null;
    }

    managed.child = null;
    managed.instance.metrics.lastHeartbeat = now();
    managed.instance.metrics.cpu = 0;
    managed.instance.metrics.memory = 0;

    const status = this.evaluateExitStatus(code, signal);
    managed.instance.status = status;
  }

  private handleUnexpectedExit(id: string, managed: ManagedProcess, reason: string): void {
    if (managed.monitor) {
      clearInterval(managed.monitor);
      managed.monitor = null;
    }
    managed.child = null;
    managed.instance.status = 'error';
    managed.instance.metrics.lastHeartbeat = now();
    console.error(`[mcpd:${id}] ${reason}`);
  }

  private evaluateExitStatus(code: number | null, signal: string | null): MCPStatus {
    if (signal === 'SIGTERM' || signal === 'SIGINT' || signal === 'SIGKILL') {
      return 'stopped';
    }
    if (code === 0) {
      return 'stopped';
    }
    return 'error';
  }

  private disposeManagedProcess(managed: ManagedProcess): void {
    if (managed.monitor) {
      clearInterval(managed.monitor);
      managed.monitor = null;
    }
    if (managed.child && !managed.child.killed) {
      managed.child.kill('SIGKILL');
    }
  }

  private async waitForSpawn(child: ChildProcess): Promise<void> {
    await Promise.race([
      once(child, 'spawn'),
      once(child, 'error').then(([error]) => {
        throw error;
      })
    ]);
  }

  private handleSpawnFailure(id: string, managed: ManagedProcess, error: unknown): void {
    this.disposeManagedProcess(managed);
    this.instances.delete(id);
    console.error(`[mcpd:${id}] failed to start:`, error);
  }
}

export const processManager = new ProcessManager();
