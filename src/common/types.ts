export type SignalName =
  | 'SIGTERM'
  | 'SIGINT'
  | 'SIGKILL'
  | 'SIGQUIT'
  | 'SIGABRT'
  | 'SIGBREAK'
  | 'SIGHUP'

export interface StartMCPRequest {
  id: string
  name?: string
  version?: string
  command: string
  args?: string[]
  env?: Record<string, string>
  cwd?: string
  heartbeatIntervalMs?: number
  stopSignal?: SignalName
  stopTimeoutMs?: number
  capabilities?: string[]
}

export interface MCPRunResult {
  id: string
  exitCode: number | null
  signal: NodeJS.Signals | null
  durationMs: number
}

export interface WorkspaceRunOptions {
  env?: Record<string, string>
  abortOnError?: boolean
}
