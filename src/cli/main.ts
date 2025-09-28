#!/usr/bin/env node
import { Command } from 'commander'
import type {
  DaemonStatus,
  ListMCPResponse,
  MCPEvent,
  MCPInstance,
  SignalName,
  StartMCPRequest,
  StopMCPRequest,
} from '../common/types.js'
import { VERSION } from '../common/version.js'
import type { StoredMCPDefinition, StoredPluginDefinition } from '../config/configStore.js'
import {
  createDefinitionFromRequest,
  definitionToStartRequest,
  getMCPDefinition,
  getPluginDefinition,
  listMCPDefinitions,
  listPlugins,
  removeMCPDefinition,
  removePluginDefinition,
  setPluginEnabled,
  upsertMCPDefinition,
  upsertPluginDefinition,
} from '../config/configStore.js'
import { sendIpcRequest, subscribeToEventStream } from './ipcClient.js'

function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000)
  const seconds = totalSeconds % 60
  const minutes = Math.floor(totalSeconds / 60) % 60
  const hours = Math.floor(totalSeconds / 3600)
  const parts = [] as string[]
  if (hours) parts.push(`${hours}h`)
  if (minutes) parts.push(`${minutes}m`)
  parts.push(`${seconds}s`)
  return parts.join(' ')
}

function formatHeartbeat(lastHeartbeat: number | null): string {
  if (!lastHeartbeat) {
    return 'n/a'
  }
  const diff = Date.now() - lastHeartbeat
  return `${formatDuration(diff)} ago`
}

function formatCommand(instance: MCPInstance): string {
  const args = instance.config.args.map((arg) => (arg.includes(' ') ? `'${arg}'` : arg))
  return [instance.config.command, ...args].join(' ')
}

function formatStoredCommand(definition: StoredMCPDefinition): string {
  const args = definition.args.map((arg) => (arg.includes(' ') ? `'${arg}'` : arg))
  return [definition.command, ...args].join(' ')
}

function formatUpdatedAt(timestamp: number): string {
  const diff = Date.now() - timestamp
  if (diff < 0) {
    return 'just now'
  }
  return `${formatDuration(diff)} ago`
}

function renderInstancesTable(instances: MCPInstance[]): void {
  if (!instances.length) {
    console.log('No MCP instances registered.')
    return
  }

  const header = ['ID', 'Name', 'Status', 'Last heartbeat', 'Command']
  const rows = instances.map((instance) => [
    instance.id,
    instance.name,
    instance.status,
    formatHeartbeat(instance.metrics.lastHeartbeat),
    formatCommand(instance),
  ])

  const widths = header.map((column, index) =>
    Math.max(column.length, ...rows.map((row) => row[index].length))
  )

  const renderRow = (row: string[]) =>
    row.map((cell, index) => cell.padEnd(widths[index])).join('  ')

  console.log(renderRow(header))
  for (const row of rows) {
    console.log(renderRow(row))
  }
}

function renderDefinitionTable(definitions: StoredMCPDefinition[]): void {
  if (!definitions.length) {
    console.log('No MCP definitions stored.')
    return
  }

  const header = ['ID', 'Name', 'Command', 'Updated']
  const rows = definitions.map((definition) => [
    definition.id,
    definition.name ?? definition.id,
    formatStoredCommand(definition),
    formatUpdatedAt(definition.updatedAt),
  ])

  const widths = header.map((column, index) =>
    Math.max(column.length, ...rows.map((row) => row[index].length))
  )

  const renderRow = (row: string[]) =>
    row.map((cell, index) => cell.padEnd(widths[index])).join('  ')

  console.log(renderRow(header))
  for (const row of rows) {
    console.log(renderRow(row))
  }
}

function renderDefinition(definition: StoredMCPDefinition): void {
  console.log(`ID: ${definition.id}`)
  console.log(`Name: ${definition.name ?? definition.id}`)
  console.log(`Version: ${definition.version ?? 'unknown'}`)
  console.log(`Command: ${formatStoredCommand(definition)}`)
  console.log(`Working directory: ${definition.cwd ?? '-'}`)
  console.log(`Heartbeat: ${definition.heartbeatIntervalMs} ms`)
  console.log(`Stop signal: ${definition.stopSignal}`)
  console.log(`Stop timeout: ${definition.stopTimeoutMs} ms`)
  console.log(
    `Capabilities: ${definition.capabilities.length ? definition.capabilities.join(', ') : '-'}`
  )
  console.log(`Updated: ${formatUpdatedAt(definition.updatedAt)}`)
  const envEntries = Object.entries(definition.env)
  if (envEntries.length) {
    console.log('Environment variables:')
    for (const [key, value] of envEntries) {
      console.log(`  ${key}=${value}`)
    }
  }
}

function renderPluginTable(plugins: StoredPluginDefinition[]): void {
  if (!plugins.length) {
    console.log('No plugins registered.')
    return
  }

  const header = ['ID', 'Enabled', 'Path', 'Updated']
  const rows = plugins.map((plugin) => [
    plugin.id,
    plugin.enabled ? 'yes' : 'no',
    plugin.path,
    formatUpdatedAt(plugin.updatedAt),
  ])

  const widths = header.map((column, index) =>
    Math.max(column.length, ...rows.map((row) => row[index].length))
  )

  const renderRow = (row: string[]) =>
    row.map((cell, index) => cell.padEnd(widths[index])).join('  ')

  console.log(renderRow(header))
  for (const row of rows) {
    console.log(renderRow(row))
  }
}

function renderPlugin(plugin: StoredPluginDefinition): void {
  console.log(`ID: ${plugin.id}`)
  console.log(`Path: ${plugin.path}`)
  console.log(`Description: ${plugin.description ?? '-'}`)
  console.log(`Enabled: ${plugin.enabled ? 'yes' : 'no'}`)
  console.log(`Updated: ${formatUpdatedAt(plugin.updatedAt)}`)
}

function renderStatus(status: DaemonStatus): void {
  console.log(`MCP daemon v${status.version}`)
  console.log(`Uptime: ${formatDuration(status.uptimeMs)}`)
  renderInstancesTable(status.managedInstances)
}

function renderWatchSnapshot(
  version: string,
  startedAt: number,
  instances: Map<string, MCPInstance>
): void {
  const uptime = Date.now() - startedAt
  console.log(`MCP daemon v${version}`)
  console.log(`Uptime: ${formatDuration(uptime)}`)
  renderInstancesTable(Array.from(instances.values()))
}

async function handleStatus(json: boolean): Promise<void> {
  const status = await sendIpcRequest<'status', DaemonStatus>('status')
  if (json) {
    console.log(JSON.stringify(status, null, 2))
    return
  }
  renderStatus(status)
}

async function handleList(json: boolean): Promise<void> {
  const result = await sendIpcRequest<'list', ListMCPResponse>('list')
  if (json) {
    console.log(JSON.stringify(result, null, 2))
    return
  }
  renderInstancesTable(result.instances)
}

async function handleWatch(json: boolean): Promise<void> {
  let status: DaemonStatus
  try {
    status = await sendIpcRequest<'status', DaemonStatus>('status')
  } catch (error) {
    console.error(
      `Failed to fetch status: ${error instanceof Error ? error.message : String(error)}`
    )
    process.exitCode = 1
    return
  }

  const startedAt = Date.now() - status.uptimeMs
  const instances = new Map<string, MCPInstance>()
  status.managedInstances.forEach((instance) => {
    instances.set(instance.id, instance)
  })

  if (json) {
    console.log(
      JSON.stringify({
        type: 'snapshot',
        data: status,
      })
    )
  } else {
    console.clear()
    renderWatchSnapshot(status.version, startedAt, instances)
  }

  const unsubscribe = await subscribeToEventStream(
    (event) => {
      applyEventToInstances(instances, event)
      if (json) {
        console.log(JSON.stringify({ type: 'event', data: event }))
      } else {
        console.clear()
        renderWatchSnapshot(status.version, startedAt, instances)
      }
    },
    { since: Date.now() }
  )

  const stop = () => {
    unsubscribe()
    process.exit(0)
  }

  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
}

interface StartCommandOptions {
  command?: string
  name?: string
  version?: string
  arg?: string[]
  env?: Record<string, string>
  cwd?: string
  heartbeat?: string
  stopSignal?: string
  stopTimeout?: string
  capability?: string[]
  useConfig?: boolean
  save?: boolean
}

interface StopCommandOptions {
  force?: boolean
  timeout?: string
}

type ConfigDefinitionOptions = StartCommandOptions

interface PluginRegisterOptions {
  path: string
  description?: string
  enable?: boolean
}

function collectEnv(value: string, previous?: Record<string, string>): Record<string, string> {
  const index = value.indexOf('=')
  if (index <= 0) {
    throw new Error('Environment variables must follow KEY=VALUE format.')
  }
  const key = value.slice(0, index).trim()
  const rawValue = value.slice(index + 1)
  if (!key) {
    throw new Error('Environment variable key cannot be empty.')
  }
  return {
    ...(previous ?? {}),
    [key]: rawValue,
  }
}

const ALLOWED_SIGNALS: readonly SignalName[] = [
  'SIGTERM',
  'SIGINT',
  'SIGKILL',
  'SIGQUIT',
  'SIGABRT',
  'SIGBREAK',
  'SIGHUP',
]

function buildStartPayload(
  id: string,
  options: StartCommandOptions,
  base?: StartMCPRequest
): StartMCPRequest {
  const heartbeat = options.heartbeat ? parsePositiveInt(options.heartbeat, 'heartbeat') : undefined
  const stopTimeout = options.stopTimeout
    ? parseNonNegativeInt(options.stopTimeout, 'stop timeout')
    : undefined
  const stopSignal = options.stopSignal ? parseSignal(options.stopSignal) : base?.stopSignal

  const command = options.command ?? base?.command
  if (!command) {
    throw new Error(
      'Command is required. Provide --command or store a definition with `mcp config add`.'
    )
  }

  const env = mergeEnv(base?.env, options.env)
  const args = options.arg ?? base?.args ?? []
  const capabilities = options.capability ?? base?.capabilities ?? []

  return {
    id,
    name: options.name ?? base?.name,
    version: options.version ?? base?.version ?? 'unknown',
    command,
    args,
    env,
    cwd: options.cwd ?? base?.cwd,
    heartbeatIntervalMs: heartbeat ?? base?.heartbeatIntervalMs ?? 5_000,
    stopSignal: stopSignal ?? 'SIGTERM',
    stopTimeoutMs: stopTimeout ?? base?.stopTimeoutMs ?? 5_000,
    capabilities,
  } satisfies StartMCPRequest
}

function parseSignal(value?: string): SignalName | undefined {
  if (!value) {
    return undefined
  }
  const upper = value.toUpperCase()
  if (!ALLOWED_SIGNALS.includes(upper as SignalName)) {
    throw new Error(
      `Unsupported signal "${value}". Allowed signals: ${ALLOWED_SIGNALS.join(', ')}.`
    )
  }
  return upper as SignalName
}

function parsePositiveInt(value: string, field: string): number {
  const num = Number(value)
  if (!Number.isFinite(num) || num <= 0) {
    throw new Error(`${field} must be a positive integer.`)
  }
  return Math.floor(num)
}

function parseNonNegativeInt(value: string, field: string): number {
  const num = Number(value)
  if (!Number.isFinite(num) || num < 0) {
    throw new Error(`${field} must be zero or a positive integer.`)
  }
  return Math.floor(num)
}

function mergeEnv(
  base: Record<string, string> | undefined,
  overrides?: Record<string, string>
): Record<string, string> {
  if (!base && !overrides) {
    return {}
  }
  return {
    ...(base ?? {}),
    ...(overrides ?? {}),
  }
}

async function notifyDaemonReload(): Promise<void> {
  try {
    await sendIpcRequest<'reload-plugins', { reloaded: boolean }>('reload-plugins')
  } catch (error) {
    console.warn(
      `Warning: unable to notify daemon to reload plugins (${
        error instanceof Error ? error.message : String(error)
      }). Restart the daemon to apply changes.`
    )
  }
}

function applyEventToInstances(instances: Map<string, MCPInstance>, event: MCPEvent): void {
  switch (event.type) {
    case 'instance-starting':
    case 'instance-running':
    case 'instance-stopped':
    case 'instance-error':
      instances.set(event.id, event.instance)
      break
    case 'instance-heartbeat': {
      const existing = instances.get(event.id)
      if (existing) {
        instances.set(event.id, {
          ...existing,
          metrics: {
            ...event.metrics,
          },
        })
      }
      break
    }
    default:
      break
  }
}

const program = new Command()
program.name('mcp').description('MCP Orchestrator CLI (local daemon only)').version(VERSION)

program
  .command('status')
  .description('Display the current MCP daemon status')
  .option('--json', 'Print raw JSON response', false)
  .action(async (options: { json?: boolean }) => {
    await handleStatus(Boolean(options.json))
  })

program
  .command('list')
  .description('List managed MCP instances')
  .option('--json', 'Print raw JSON response', false)
  .action(async (options: { json?: boolean }) => {
    await handleList(Boolean(options.json))
  })

program
  .command('start')
  .description('Start an MCP instance by launching a binary command')
  .argument('<id>', 'Unique identifier of the MCP instance')
  .option('-c, --command <command>', 'Command or executable to run')
  .option('-n, --name <name>', 'Human readable name for the instance')
  .option('-v, --version <version>', 'Version label for the MCP')
  .option('--arg <value...>', 'Arguments passed to the command')
  .option('--env <KEY=VALUE>', 'Environment variable (repeatable)', collectEnv)
  .option('--cwd <path>', 'Working directory for the command')
  .option('--heartbeat <ms>', 'Heartbeat interval in milliseconds')
  .option('--stop-signal <signal>', 'Signal used to stop the process gracefully')
  .option('--stop-timeout <ms>', 'Graceful shutdown timeout in milliseconds')
  .option('--capability <value...>', 'Declared capability for the MCP')
  .option('--use-config', 'Load stored configuration for this MCP id', false)
  .option('--save', 'Persist resolved configuration to the config store', false)
  .action(async (id: string, options: StartCommandOptions) => {
    try {
      const shouldUseConfig = Boolean(options.useConfig) || !options.command
      const storedDefinition = shouldUseConfig ? getMCPDefinition(id) : undefined
      if (shouldUseConfig && !storedDefinition && !options.command) {
        console.error(
          'No stored configuration found. Provide --command or add a definition with `mcp config add`.'
        )
        process.exitCode = 1
        return
      }

      const baseRequest = storedDefinition ? definitionToStartRequest(storedDefinition) : undefined
      const payload = buildStartPayload(id, options, baseRequest)
      const instance = await sendIpcRequest<'start', MCPInstance>('start', payload)
      console.log(`Started MCP ${instance.name} (${instance.id}) [${instance.status}]`)

      if (options.save) {
        const definition = createDefinitionFromRequest(payload)
        upsertMCPDefinition(definition)
        console.log(`Stored definition for MCP ${definition.id}.`)
      }
    } catch (error) {
      console.error(
        `Failed to start MCP: ${error instanceof Error ? error.message : String(error)}`
      )
      process.exitCode = 1
    }
  })

program
  .command('stop')
  .description('Stop a running MCP instance')
  .argument('<id>', 'Identifier of the MCP instance to stop')
  .option('-f, --force', 'Force kill the process with SIGKILL', false)
  .option('-t, --timeout <ms>', 'Time to wait before failing (ms)', undefined)
  .action(async (id: string, options: StopCommandOptions) => {
    const payload: StopMCPRequest = {
      id,
      force: Boolean(options.force),
    }
    if (typeof options.timeout === 'string') {
      const timeout = Number(options.timeout)
      if (!Number.isFinite(timeout) || timeout < 0) {
        console.error('Timeout must be a non-negative integer value.')
        process.exitCode = 1
        return
      }
      payload.timeoutMs = timeout
    }

    try {
      const instance = await sendIpcRequest<'stop', MCPInstance | null>('stop', payload)
      if (instance) {
        console.log(`Stopped MCP ${instance.name} (${instance.id}) [${instance.status}]`)
      } else {
        console.log(`MCP ${id} stopped.`)
      }
    } catch (error) {
      console.error(`Failed to stop MCP: ${error instanceof Error ? error.message : String(error)}`)
      process.exitCode = 1
    }
  })

const configCommand = program.command('config').description('Manage stored MCP definitions')

configCommand
  .command('list')
  .description('List MCP definitions stored on disk')
  .option('--json', 'Print JSON output', false)
  .action((options: { json?: boolean }) => {
    const definitions = listMCPDefinitions()
    if (options.json) {
      console.log(JSON.stringify(definitions, null, 2))
      return
    }
    renderDefinitionTable(definitions)
  })

configCommand
  .command('show <id>')
  .description('Display a stored MCP definition')
  .option('--json', 'Print JSON output', false)
  .action((id: string, options: { json?: boolean }) => {
    const definition = getMCPDefinition(id)
    if (!definition) {
      console.error(`No stored configuration found for MCP ${id}.`)
      process.exitCode = 1
      return
    }
    if (options.json) {
      console.log(JSON.stringify(definition, null, 2))
      return
    }
    renderDefinition(definition)
  })

configCommand
  .command('add <id>')
  .description('Create or update an MCP definition in the config store')
  .option('-c, --command <command>', 'Command or executable to run')
  .option('-n, --name <name>', 'Human readable name for the instance')
  .option('-v, --version <version>', 'Version label for the MCP')
  .option('--arg <value...>', 'Arguments passed to the command')
  .option('--env <KEY=VALUE>', 'Environment variable (repeatable)', collectEnv)
  .option('--cwd <path>', 'Working directory for the command')
  .option('--heartbeat <ms>', 'Heartbeat interval in milliseconds')
  .option('--stop-signal <signal>', 'Signal used to stop the process gracefully')
  .option('--stop-timeout <ms>', 'Graceful shutdown timeout in milliseconds')
  .option('--capability <value...>', 'Declared capability for the MCP')
  .action((id: string, options: ConfigDefinitionOptions) => {
    const base = getMCPDefinition(id)
    if (!base && !options.command) {
      console.error('Command is required the first time you add a definition.')
      process.exitCode = 1
      return
    }

    const baseRequest = base ? definitionToStartRequest(base) : undefined
    try {
      const payload = buildStartPayload(id, options, baseRequest)
      const definition = createDefinitionFromRequest(payload)
      upsertMCPDefinition(definition)
      console.log(`Stored definition for MCP ${definition.id}.`)
    } catch (error) {
      console.error(
        `Failed to store definition: ${error instanceof Error ? error.message : String(error)}`
      )
      process.exitCode = 1
    }
  })

configCommand
  .command('remove <id>')
  .description('Delete an MCP definition from the config store')
  .action((id: string) => {
    if (removeMCPDefinition(id)) {
      console.log(`Removed MCP definition ${id}.`)
    } else {
      console.error(`No stored configuration found for MCP ${id}.`)
      process.exitCode = 1
    }
  })

const pluginCommand = program.command('plugin').description('Manage orchestrator plugins')

pluginCommand
  .command('list')
  .description('List registered plugins')
  .option('--json', 'Print JSON output', false)
  .action((options: { json?: boolean }) => {
    const plugins = listPlugins()
    if (options.json) {
      console.log(JSON.stringify(plugins, null, 2))
      return
    }
    renderPluginTable(plugins)
  })

pluginCommand
  .command('show <id>')
  .description('Display plugin details')
  .option('--json', 'Print JSON output', false)
  .action((id: string, options: { json?: boolean }) => {
    const plugin = getPluginDefinition(id)
    if (!plugin) {
      console.error(`No plugin registered with id ${id}.`)
      process.exitCode = 1
      return
    }
    if (options.json) {
      console.log(JSON.stringify(plugin, null, 2))
      return
    }
    renderPlugin(plugin)
  })

pluginCommand
  .command('register <id>')
  .description('Register or update a plugin path')
  .requiredOption('-p, --path <path>', 'Path to the plugin module')
  .option('-d, --description <description>', 'Optional description')
  .option('--enable', 'Enable the plugin after registration', false)
  .action(async (id: string, options: PluginRegisterOptions) => {
    const definition: StoredPluginDefinition = {
      id,
      path: options.path,
      description: options.description,
      enabled: Boolean(options.enable),
      updatedAt: Date.now(),
    }
    upsertPluginDefinition(definition)
    console.log(`Registered plugin ${id}.`)
    await notifyDaemonReload()
  })

pluginCommand
  .command('enable <id>')
  .description('Enable a registered plugin')
  .action(async (id: string) => {
    if (!setPluginEnabled(id, true)) {
      console.error(`No plugin registered with id ${id}.`)
      process.exitCode = 1
      return
    }
    console.log(`Enabled plugin ${id}.`)
    await notifyDaemonReload()
  })

pluginCommand
  .command('disable <id>')
  .description('Disable a registered plugin')
  .action(async (id: string) => {
    if (!setPluginEnabled(id, false)) {
      console.error(`No plugin registered with id ${id}.`)
      process.exitCode = 1
      return
    }
    console.log(`Disabled plugin ${id}.`)
    await notifyDaemonReload()
  })

pluginCommand
  .command('remove <id>')
  .description('Unregister a plugin')
  .action(async (id: string) => {
    if (!removePluginDefinition(id)) {
      console.error(`No plugin registered with id ${id}.`)
      process.exitCode = 1
      return
    }
    console.log(`Removed plugin ${id}.`)
    await notifyDaemonReload()
  })

program
  .command('watch')
  .description('Monitor the MCP daemon and refresh status periodically')
  .option('--json', 'Stream JSON output on every update', false)
  .action(async (options: { json?: boolean }) => {
    await handleWatch(Boolean(options.json))
  })

program.parseAsync(process.argv).catch((error) => {
  console.error(`Command failed: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
})
