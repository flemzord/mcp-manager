import net from 'node:net';
import { randomUUID } from 'node:crypto';
import { getSocketPath } from '../common/ipc.js';
import { type IPCRequest, IPCResponse } from '../common/types.js';

const socketPath = getSocketPath();

type PayloadFor<M extends IPCRequest['method']> = Extract<IPCRequest, { method: M }> extends {
  payload: infer P;
}
  ? P
  : undefined;

export async function sendIpcRequest<M extends IPCRequest['method'], T = unknown>(
  method: M,
  payload?: PayloadFor<M>
): Promise<T> {
  const request = {
    id: randomUUID(),
    method,
    ...(payload !== undefined ? { payload } : {})
  } as IPCRequest;

  return new Promise<T>((resolve, reject) => {
    const client = net.createConnection(socketPath);
    let resolved = false;
    let buffer = '';

    client.setEncoding('utf8');

    client.on('connect', () => {
      client.write(`${JSON.stringify(request)}\n`);
    });

    client.on('error', (error) => {
      if (!resolved) {
        reject(new Error(`Unable to reach MCP daemon (${socketPath}): ${error instanceof Error ? error.message : String(error)}`));
      }
      client.destroy();
    });

    client.on('data', (chunk: string) => {
      buffer += chunk;
      const newlineIndex = buffer.indexOf('\n');
      if (newlineIndex === -1) {
        return;
      }

      const raw = buffer.slice(0, newlineIndex);
      buffer = buffer.slice(newlineIndex + 1);

      try {
        const response = JSON.parse(raw) as IPCResponse<T>;
        resolved = true;
        client.end();
        if (!response.ok) {
          reject(new Error(response.error ?? 'Unknown error returned by daemon'));
          return;
        }
        resolve(response.result as T);
      } catch (error) {
        resolved = true;
        client.end();
        reject(new Error(`Invalid response from daemon: ${error instanceof Error ? error.message : String(error)}`));
      }
    });

    client.on('close', () => {
      if (!resolved) {
        reject(new Error('Connection to daemon closed without response. Ensure it is running.'));
      }
    });
  });
}
