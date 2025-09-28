import { mkdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';

const SOCKET_FILENAME = 'mcpd.sock';
const PIPE_NAME = 'mcpd';

type ErrnoLike = {
  code?: string;
};

export function getSocketPath(): string {
  if (process.platform === 'win32') {
    return `\\\\.\\pipe\\${PIPE_NAME}`;
  }

  const baseDir = process.env.XDG_RUNTIME_DIR ?? join(tmpdir(), 'mcp-manager');
  return join(baseDir, SOCKET_FILENAME);
}

export function prepareSocketFile(socketPath: string): void {
  if (process.platform === 'win32') {
    return;
  }

  mkdirSync(dirname(socketPath), { recursive: true });
  try {
    const stats = statSync(socketPath);
    if (stats.isSocket()) {
      rmSync(socketPath);
    }
  } catch (error: unknown) {
    if ((error as ErrnoLike)?.code !== 'ENOENT') {
      throw error;
    }
  }
}
