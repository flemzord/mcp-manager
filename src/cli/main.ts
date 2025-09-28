#!/usr/bin/env node
import { Command } from 'commander';
import { VERSION } from '../common/version.js';
import {
  DaemonStatus,
  ListMCPResponse,
  MCPInstance,
  SignalName,
  StartMCPRequest,
  StopMCPRequest
} from '../common/types.js';
import { sendIpcRequest } from './ipcClient.js';

function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const seconds = totalSeconds % 60;
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const hours = Math.floor(totalSeconds / 3600);
  const parts = [] as string[];
  if (hours) parts.push(`${hours}h`);
  if (minutes) parts.push(`${minutes}m`);
  parts.push(`${seconds}s`);
  return parts.join(' ');
}

function formatHeartbeat(lastHeartbeat: number | null): string {
  if (!lastHeartbeat) {
    return 'n/a';
  }
  const diff = Date.now() - lastHeartbeat;
  return `${formatDuration(diff)} ago`;
}

function formatCommand(instance: MCPInstance): string {
  const args = instance.config.args.map((arg) => (arg.includes(' ') ? `'${arg}'` : arg));
  return [instance.config.command, ...args].join(' ');
}

function renderInstancesTable(instances: MCPInstance[]): void {
  if (!instances.length) {
    console.log('No MCP instances registered.');
    return;
  }

  const header = ['ID', 'Name', 'Status', 'Last heartbeat', 'Command'];
  const rows = instances.map((instance) => [
    instance.id,
    instance.name,
    instance.status,
    formatHeartbeat(instance.metrics.lastHeartbeat),
    formatCommand(instance)
  ]);

  const widths = header.map((column, index) =>
    Math.max(
      column.length,
      ...rows.map((row) => row[index].length)
    )
  );

  const renderRow = (row: string[]) =>
    row
      .map((cell, index) => cell.padEnd(widths[index]))
      .join('  ');

  console.log(renderRow(header));
  rows.forEach((row) => console.log(renderRow(row)));
}

function renderStatus(status: DaemonStatus): void {
  console.log(`MCP daemon v${status.version}`);
  console.log(`Uptime: ${formatDuration(status.uptimeMs)}`);
  renderInstancesTable(status.managedInstances);
}

async function handleStatus(json: boolean): Promise<void> {
  const status = await sendIpcRequest<'status', DaemonStatus>('status');
  if (json) {
    console.log(JSON.stringify(status, null, 2));
    return;
  }
  renderStatus(status);
}

async function handleList(json: boolean): Promise<void> {
  const result = await sendIpcRequest<'list', ListMCPResponse>('list');
  if (json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  renderInstancesTable(result.instances);
}

async function handleWatch(intervalMs: number, json: boolean): Promise<void> {
  const render = async () => {
    try {
      const status = await sendIpcRequest<'status', DaemonStatus>('status');
      if (json) {
        console.log(JSON.stringify(status));
      } else {
        console.clear();
        renderStatus(status);
      }
    } catch (error) {
      console.error(`Failed to fetch status: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  await render();
  const timer = setInterval(() => {
    void render();
  }, intervalMs);

  const stop = () => {
    clearInterval(timer);
    process.exit(0);
  };

  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

interface StartCommandOptions {
  command: string;
  name?: string;
  version?: string;
  arg?: string[];
  env: Record<string, string>;
  cwd?: string;
  heartbeat?: string;
  stopSignal?: string;
  stopTimeout?: string;
  capability?: string[];
}

interface StopCommandOptions {
  force?: boolean;
  timeout?: string;
}

function collectEnv(value: string, previous: Record<string, string>): Record<string, string> {
  const index = value.indexOf('=');
  if (index <= 0) {
    throw new Error('Environment variables must follow KEY=VALUE format.');
  }
  const key = value.slice(0, index).trim();
  const rawValue = value.slice(index + 1);
  if (!key) {
    throw new Error('Environment variable key cannot be empty.');
  }
  return {
    ...previous,
    [key]: rawValue
  };
}

const ALLOWED_SIGNALS: readonly SignalName[] = ['SIGTERM', 'SIGINT', 'SIGKILL', 'SIGQUIT', 'SIGABRT', 'SIGBREAK', 'SIGHUP'];

function buildStartPayload(id: string, options: StartCommandOptions): StartMCPRequest {
  const heartbeat = options.heartbeat ? Number(options.heartbeat) : undefined;
  if (heartbeat !== undefined && (!Number.isFinite(heartbeat) || heartbeat <= 0)) {
    throw new Error('Heartbeat interval must be a positive integer.');
  }

  const stopTimeout = options.stopTimeout ? Number(options.stopTimeout) : undefined;
  if (stopTimeout !== undefined && (!Number.isFinite(stopTimeout) || stopTimeout < 0)) {
    throw new Error('Stop timeout must be zero or a positive integer.');
  }

  const stopSignal = parseSignal(options.stopSignal);
  const env = options.env ?? {};

  return {
    id,
    name: options.name,
    version: options.version,
    command: options.command,
    args: options.arg ?? [],
    env,
    cwd: options.cwd,
    heartbeatIntervalMs: heartbeat,
    stopSignal,
    stopTimeoutMs: stopTimeout,
    capabilities: options.capability ?? []
  } satisfies StartMCPRequest;
}

function parseSignal(value?: string): SignalName | undefined {
  if (!value) {
    return undefined;
  }
  const upper = value.toUpperCase();
  if (!ALLOWED_SIGNALS.includes(upper as SignalName)) {
    throw new Error(`Unsupported signal "${value}". Allowed signals: ${ALLOWED_SIGNALS.join(', ')}.`);
  }
  return upper as SignalName;
}

const program = new Command();
program
  .name('mcp')
  .description('MCP Orchestrator CLI (local daemon only)')
  .version(VERSION);

program
  .command('status')
  .description('Display the current MCP daemon status')
  .option('--json', 'Print raw JSON response', false)
  .action(async (options: { json?: boolean }) => {
    await handleStatus(Boolean(options.json));
  });

program
  .command('list')
  .description('List managed MCP instances')
  .option('--json', 'Print raw JSON response', false)
  .action(async (options: { json?: boolean }) => {
    await handleList(Boolean(options.json));
  });

program
  .command('start')
  .description('Start an MCP instance by launching a binary command')
  .argument('<id>', 'Unique identifier of the MCP instance')
  .requiredOption('-c, --command <command>', 'Command or executable to run')
  .option('-n, --name <name>', 'Human readable name for the instance')
  .option('-v, --version <version>', 'Version label for the MCP', 'unknown')
  .option('--arg <value...>', 'Arguments passed to the command')
  .option('--env <KEY=VALUE>', 'Environment variable (repeatable)', collectEnv, {})
  .option('--cwd <path>', 'Working directory for the command')
  .option('--heartbeat <ms>', 'Heartbeat interval in milliseconds', '5000')
  .option('--stop-signal <signal>', 'Signal used to stop the process gracefully', 'SIGTERM')
  .option('--stop-timeout <ms>', 'Graceful shutdown timeout in milliseconds', '5000')
  .option('--capability <value...>', 'Declared capability for the MCP')
  .action(async (id: string, options: StartCommandOptions) => {
    try {
      const payload = buildStartPayload(id, options);
      const instance = await sendIpcRequest<'start', MCPInstance>('start', payload);
      console.log(`Started MCP ${instance.name} (${instance.id}) [${instance.status}]`);
    } catch (error) {
      console.error(`Failed to start MCP: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 1;
    }
  });

program
  .command('stop')
  .description('Stop a running MCP instance')
  .argument('<id>', 'Identifier of the MCP instance to stop')
  .option('-f, --force', 'Force kill the process with SIGKILL', false)
  .option('-t, --timeout <ms>', 'Time to wait before failing (ms)', undefined)
  .action(async (id: string, options: StopCommandOptions) => {
    const payload: StopMCPRequest = {
      id,
      force: Boolean(options.force)
    };
    if (typeof options.timeout === 'string') {
      const timeout = Number(options.timeout);
      if (!Number.isFinite(timeout) || timeout < 0) {
        console.error('Timeout must be a non-negative integer value.');
        process.exitCode = 1;
        return;
      }
      payload.timeoutMs = timeout;
    }

    try {
      const instance = await sendIpcRequest<'stop', MCPInstance | null>('stop', payload);
      if (instance) {
        console.log(`Stopped MCP ${instance.name} (${instance.id}) [${instance.status}]`);
      } else {
        console.log(`MCP ${id} stopped.`);
      }
    } catch (error) {
      console.error(`Failed to stop MCP: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 1;
    }
  });

program
  .command('watch')
  .description('Monitor the MCP daemon and refresh status periodically')
  .option('-i, --interval <ms>', 'Interval in milliseconds (default: 2000)', '2000')
  .option('--json', 'Stream JSON output on every refresh', false)
  .action(async (options: { interval?: string; json?: boolean }) => {
    const intervalMs = Number(options.interval ?? '2000');
    if (!Number.isFinite(intervalMs) || intervalMs <= 0) {
      console.error('Interval must be a positive integer.');
      process.exitCode = 1;
      return;
    }
    await handleWatch(intervalMs, Boolean(options.json));
  });

program.parseAsync(process.argv).catch((error) => {
  console.error(`Command failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
