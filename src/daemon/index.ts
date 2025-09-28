import { rmSync } from 'node:fs';
import net from 'node:net';
import { exit } from 'node:process';
import { IPCRequest, IPCResponse } from '../common/types.js';
import { VERSION } from '../common/version.js';
import { getSocketPath, prepareSocketFile } from '../common/ipc.js';
import { processManager } from '../core/processManager.js';

type ErrnoLike = {
  code?: string;
};

type ShutdownSignal = 'SIGINT' | 'SIGTERM';

const socketPath = getSocketPath();

function cleanupAndExit(code: number): void {
  if (process.platform !== 'win32') {
    try {
      rmSync(socketPath);
    } catch (error: unknown) {
      if ((error as ErrnoLike)?.code !== 'ENOENT') {
        console.error('[mcpd] failed to remove socket:', error);
      }
    }
  }
  exit(code);
}

function handleRequest(request: IPCRequest): IPCResponse {
  switch (request.method) {
    case 'ping':
      return {
        id: request.id,
        ok: true,
        result: { timestamp: Date.now(), version: VERSION }
      } satisfies IPCResponse;
    case 'status':
      return {
        id: request.id,
        ok: true,
        result: {
          version: VERSION,
          uptimeMs: processManager.uptimeMs,
          managedInstances: processManager.listInstances()
        }
      } satisfies IPCResponse;
    default:
      return {
        id: request.id,
        ok: false,
        error: `Unknown method: ${String(request.method)}`
      } satisfies IPCResponse;
  }
}

function startServer(): void {
  if (process.platform !== 'win32') {
    prepareSocketFile(socketPath);
  }

  const server = net.createServer((connection) => {
    connection.setEncoding('utf8');
    let buffer = '';

    connection.on('data', (chunk: string) => {
      buffer += chunk;
      let newlineIndex = buffer.indexOf('\n');
      while (newlineIndex >= 0) {
        const raw = buffer.slice(0, newlineIndex).trim();
        buffer = buffer.slice(newlineIndex + 1);
        newlineIndex = buffer.indexOf('\n');
        if (!raw) {
          continue;
        }

        let request: IPCRequest;
        try {
          request = JSON.parse(raw) as IPCRequest;
        } catch {
          const response = {
            id: 'unknown',
            ok: false,
            error: 'Invalid JSON payload'
          } satisfies IPCResponse;
          connection.write(`${JSON.stringify(response)}\n`);
          continue;
        }

        try {
          const response = handleRequest(request);
          connection.write(`${JSON.stringify(response)}\n`);
        } catch (error) {
          const response = {
            id: request.id,
            ok: false,
            error: error instanceof Error ? error.message : String(error)
          } satisfies IPCResponse;
          connection.write(`${JSON.stringify(response)}\n`);
        }
      }
    });
  });

  server.on('error', (error) => {
    console.error('[mcpd] server error:', error);
    cleanupAndExit(1);
  });

  server.listen(socketPath, () => {
    console.log(`[mcpd] listening on ${socketPath}`);
  });

  const shutdown = (signal: ShutdownSignal) => {
    console.log(`[mcpd] received ${signal}, shutting down`);
    server.close(() => cleanupAndExit(0));
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startServer();
