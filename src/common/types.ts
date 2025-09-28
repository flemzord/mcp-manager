export type MCPStatus = 'running' | 'stopped' | 'error';

export type SignalName =
  | 'SIGTERM'
  | 'SIGINT'
  | 'SIGKILL'
  | 'SIGQUIT'
  | 'SIGABRT'
  | 'SIGBREAK'
  | 'SIGHUP';

export interface MCPConfig {
  backend: 'binary' | 'npm' | 'docker';
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd?: string;
  heartbeatIntervalMs: number;
  stopSignal: SignalName;
  stopTimeoutMs: number;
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

export interface StartMCPRequest {
  id: string;
  name?: string;
  version?: string;
  command: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
  heartbeatIntervalMs?: number;
  stopSignal?: SignalName;
  stopTimeoutMs?: number;
  capabilities?: string[];
}

export interface StopMCPRequest {
  id: string;
  force?: boolean;
  timeoutMs?: number;
}

export interface ListMCPResponse {
  instances: MCPInstance[];
}

export interface IPCRequestPing {
  id: string;
  method: 'ping';
  payload?: undefined;
}

export interface IPCRequestStatus {
  id: string;
  method: 'status';
  payload?: undefined;
}

export interface IPCRequestList {
  id: string;
  method: 'list';
  payload?: undefined;
}

export interface IPCRequestStart {
  id: string;
  method: 'start';
  payload: StartMCPRequest;
}

export interface IPCRequestStop {
  id: string;
  method: 'stop';
  payload: StopMCPRequest;
}

export type IPCRequest =
  | IPCRequestPing
  | IPCRequestStatus
  | IPCRequestList
  | IPCRequestStart
  | IPCRequestStop;

export interface IPCResponse<T = unknown> {
  id: string;
  ok: boolean;
  result?: T;
  error?: string;
}
