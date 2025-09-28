#!/usr/bin/env node
import { Command } from 'commander';
import { VERSION } from '../common/version.js';
import { DaemonStatus } from '../common/types.js';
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

function renderStatus(status: DaemonStatus): void {
  console.log(`MCP daemon v${status.version}`);
  console.log(`Uptime: ${formatDuration(status.uptimeMs)}`);
  if (!status.managedInstances.length) {
    console.log('No MCP instances managed yet.');
    return;
  }

  console.log('Active instances:');
  status.managedInstances.forEach((instance) => {
    console.log(`- ${instance.name} (${instance.id}) [${instance.status}]`);
  });
}

async function handleStatus(json: boolean): Promise<void> {
  const status = await sendIpcRequest<DaemonStatus>('status');
  if (json) {
    console.log(JSON.stringify(status, null, 2));
    return;
  }
  renderStatus(status);
}

async function handleWatch(intervalMs: number, json: boolean): Promise<void> {
  const render = async () => {
    try {
      const status = await sendIpcRequest<DaemonStatus>('status');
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
