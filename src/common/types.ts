export type MCPStatus = 'running' | 'stopped' | 'error';

export interface MCPConfig {
  backend: 'npm' | 'docker' | 'binary';
  source: string;
  env: Record<string, string>;
  capabilities: string[];
}

export interface MCPMetrics {
  cpu: number;
  memory: number;
  lastHeartbeat: number | null;
}

export interface MCPInstance {
  id: string;
  name: string;
  version: string;
  status: MCPStatus;
  config: MCPConfig;
  metrics: MCPMetrics;
}

export interface DaemonStatus {
  version: string;
  uptimeMs: number;
  managedInstances: MCPInstance[];
}

export interface IPCRequest {
  id: string;
  method: 'ping' | 'status';
  payload?: unknown;
}

export interface IPCResponse<T = unknown> {
  id: string;
  ok: boolean;
  result?: T;
  error?: string;
}
