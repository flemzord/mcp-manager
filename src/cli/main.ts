#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { checkbox, select } from '@inquirer/prompts'
import { Command } from 'commander'
import type { MCPRunResult, SignalName, StartMCPRequest } from '../common/types.js'
import { VERSION } from '../common/version.js'
import type { StoredMCPDefinition, WorkspaceDefinition } from '../config/configStore.js'
import {
  createDefinitionFromRequest,
  definitionToStartRequest,
  getMCPDefinition,
  getWorkspaceDefinition,
  listMCPDefinitions,
  listWorkspaces,
  removeMCPDefinition,
  removeWorkspaceDefinition,
  upsertMCPDefinition,
  upsertWorkspaceDefinition,
} from '../config/configStore.js'

const ALLOWED_SIGNALS: readonly SignalName[] = [
  'SIGTERM',
  'SIGINT',
  'SIGKILL',
  'SIGQUIT',
  'SIGABRT',
  'SIGBREAK',
  'SIGHUP',
]

const program = new Command()
program
  .name('mcp-manager')
  .description('CLI utilities to manage MCP definitions and workspaces')
  .version(VERSION)

const mcpCommand = program.command('mcp').description('Manage individual MCP definitions')

mcpCommand
  .command('list')
  .description('List stored MCP definitions')
  .option('--json', 'Output JSON payload', false)
  .action((options: { json?: boolean }) => {
    const definitions = listMCPDefinitions()
    if (options.json) {
      console.log(JSON.stringify(definitions, null, 2))
      return
    }
    renderMCPTable(definitions)
  })

mcpCommand
  .command('show <id>')
  .description('Show a single MCP definition')
  .option('--json', 'Output JSON payload', false)
  .action((id: string, options: { json?: boolean }) => {
    const definition = getMCPDefinition(id)
    if (!definition) {
      console.error(`No definition found for MCP ${id}.`)
      process.exitCode = 1
      return
    }
    if (options.json) {
      console.log(JSON.stringify(definition, null, 2))
      return
    }
    renderMCPDefinition(definition)
  })

mcpCommand
  .command('add <id>')
  .description('Create or update an MCP definition')
  .requiredOption('-c, --command <command>', 'Executable to launch')
  .option('-n, --name <name>', 'Human readable name')
  .option('-v, --version <version>', 'Version label')
  .option('--arg <value...>', 'Arguments passed to the command')
  .option('--env <KEY=VALUE>', 'Environment variable (repeatable)', collectEnv)
  .option('--cwd <path>', 'Working directory for the command')
  .option('--heartbeat <ms>', 'Heartbeat interval in milliseconds (metadata only)', '5000')
  .option('--stop-signal <signal>', 'Signal used when stopping the process', 'SIGTERM')
  .option('--stop-timeout <ms>', 'Graceful shutdown timeout in milliseconds', '5000')
  .option('--capability <value...>', 'Capabilities metadata for the MCP')
  .action((id: string, options: MCPAddOptions) => {
    try {
      const request = buildMCPRequest(id, options)
      const definition = createDefinitionFromRequest(request)
      upsertMCPDefinition(definition)
      console.log(`Stored definition for MCP ${definition.id}.`)
    } catch (error) {
      console.error(
        `Failed to store definition: ${error instanceof Error ? error.message : String(error)}`
      )
      process.exitCode = 1
    }
  })

mcpCommand
  .command('remove <id>')
  .description('Delete an MCP definition')
  .action((id: string) => {
    if (removeMCPDefinition(id)) {
      console.log(`Removed MCP definition ${id}.`)
    } else {
      console.error(`No definition found for MCP ${id}.`)
      process.exitCode = 1
    }
  })

mcpCommand
  .command('run <id>')
  .description('Run an MCP command as defined in the configuration')
  .option('--env <KEY=VALUE>', 'Override environment variable', collectEnv)
  .action(async (id: string, options: { env?: Record<string, string> }) => {
    const definition = getMCPDefinition(id)
    if (!definition) {
      console.error(`No definition found for MCP ${id}.`)
      process.exitCode = 1
      return
    }
    const request = definitionToStartRequest(definition)
    if (options.env) {
      request.env = { ...(request.env ?? {}), ...options.env }
    }
    try {
      const result = await runMCP(request)
      logRunResult(result)
      if (result.exitCode !== 0) {
        process.exitCode = result.exitCode ?? 1
      }
    } catch (error) {
      console.error(
        `Failed to run MCP ${id}: ${error instanceof Error ? error.message : String(error)}`
      )
      process.exitCode = 1
    }
  })

const workspaceCommand = program
  .command('workspace')
  .description('Manage workspaces composed of multiple MCP definitions')

workspaceCommand
  .command('list')
  .description('List available workspaces')
  .option('--json', 'Output JSON payload', false)
  .action((options: { json?: boolean }) => {
    const workspaces = listWorkspaces()
    if (options.json) {
      console.log(JSON.stringify(workspaces, null, 2))
      return
    }
    renderWorkspaceTable(workspaces)
  })

workspaceCommand
  .command('show <id>')
  .description('Show workspace details')
  .option('--json', 'Output JSON payload', false)
  .action((id: string, options: { json?: boolean }) => {
    const workspace = getWorkspaceDefinition(id)
    if (!workspace) {
      console.error(`Workspace ${id} not found.`)
      process.exitCode = 1
      return
    }
    if (options.json) {
      console.log(JSON.stringify(workspace, null, 2))
      return
    }
    renderWorkspace(workspace)
  })

workspaceCommand
  .command('add <id>')
  .description('Create or update a workspace')
  .option('-d, --description <text>', 'Workspace description')
  .option('--member <id...>', 'Reference MCP definitions (repeatable)')
  .option('--env <KEY=VALUE>', 'Environment variable shared by all MCPs', collectEnv)
  .action((id: string, options: WorkspaceAddOptions) => {
    const members = options.member ?? []
    const env = options.env ?? {}
    const definition: WorkspaceDefinition = {
      id,
      description: options.description,
      members,
      env,
      updatedAt: Date.now(),
    }
    upsertWorkspaceDefinition(definition)
    console.log(`Stored workspace ${id}.`)
  })

workspaceCommand
  .command('remove <id>')
  .description('Delete a workspace')
  .action((id: string) => {
    if (removeWorkspaceDefinition(id)) {
      console.log(`Removed workspace ${id}.`)
    } else {
      console.error(`Workspace ${id} not found.`)
      process.exitCode = 1
    }
  })

const memberCommand = workspaceCommand
  .command('member')
  .description('Manage MCP membership within a workspace')

memberCommand
  .command('add [workspaceId] [mcpIds...]')
  .description('Attach one or more MCP definitions to a workspace')
  .action(async (workspaceId?: string, mcpIds: string[] = []) => {
    const workspace = await resolveWorkspace(workspaceId, 'Select a workspace to update')
    if (!workspace) {
      return
    }

    let selected = mcpIds
    const allMcp = listMCPDefinitions()
    if (!allMcp.length) {
      console.error('No MCP definitions available. Add some with `mcp-manager mcp add`.')
      process.exitCode = 1
      return
    }

    if (!selected.length) {
      selected = await checkbox({
        message: 'Select MCP definitions to add',
        choices: allMcp.map((definition) => ({
          name: `${definition.id} (${definition.command})`,
          value: definition.id,
          disabled: workspace.members.includes(definition.id),
        })),
      })
    }

    if (!selected.length) {
      console.log('No MCP selected. Nothing to do.')
      return
    }

    const members = new Set(workspace.members)
    for (const id of selected) {
      members.add(id)
    }

    const updatedMembers = Array.from(members)
    upsertWorkspaceDefinition({ ...workspace, members: updatedMembers, updatedAt: Date.now() })
    console.log(
      `Updated workspace ${workspace.id} members: ${updatedMembers.length ? updatedMembers.join(', ') : '-'}`
    )
  })

memberCommand
  .command('remove [workspaceId] [mcpIds...]')
  .description('Detach one or more MCP definitions from a workspace')
  .action(async (workspaceId?: string, mcpIds: string[] = []) => {
    const workspace = await resolveWorkspace(workspaceId, 'Select a workspace to modify')
    if (!workspace) {
      return
    }

    if (!workspace.members.length) {
      console.log(`Workspace ${workspace.id} has no members.`)
      return
    }

    let toRemove = mcpIds
    if (!toRemove.length) {
      toRemove = await checkbox({
        message: 'Select MCP definitions to remove',
        choices: workspace.members.map((id) => ({
          name: id,
          value: id,
        })),
      })
    }

    if (!toRemove.length) {
      console.log('No MCP selected. Nothing to do.')
      return
    }

    const members = new Set(workspace.members)
    let removed = 0
    for (const id of toRemove) {
      if (members.delete(id)) {
        removed += 1
      }
    }

    if (!removed) {
      console.warn('No members removed (none matched the provided IDs).')
    }

    const updatedMembers = Array.from(members)
    upsertWorkspaceDefinition({ ...workspace, members: updatedMembers, updatedAt: Date.now() })
    console.log(
      `Updated workspace ${workspace.id} members: ${updatedMembers.length ? updatedMembers.join(', ') : '-'}`
    )
  })

memberCommand
  .command('list [workspaceId]')
  .description('List MCP definitions attached to a workspace')
  .option('--json', 'Output JSON payload', false)
  .action(async (workspaceId?: string, options: { json?: boolean } = {}) => {
    const workspace = await resolveWorkspace(workspaceId, 'Select a workspace to inspect')
    if (!workspace) {
      return
    }

    if (options.json) {
      console.log(JSON.stringify(workspace.members, null, 2))
      return
    }

    if (!workspace.members.length) {
      console.log(`Workspace ${workspace.id} has no members.`)
      return
    }

    console.log(`Workspace ${workspace.id} members:`)
    for (const member of workspace.members) {
      console.log(`- ${member}`)
    }
  })

workspaceCommand
  .command('run <id>')
  .description('Run all MCPs defined in a workspace sequentially')
  .option('--abort-on-error', 'Stop execution on the first failing MCP', false)
  .option('--env <KEY=VALUE>', 'Extra environment variable for the run', collectEnv)
  .action(async (id: string, options: WorkspaceRunCLIOptions) => {
    const workspace = getWorkspaceDefinition(id)
    if (!workspace) {
      console.error(`Workspace ${id} not found.`)
      process.exitCode = 1
      return
    }
    const definitions: StoredMCPDefinition[] = workspace.members
      .map((memberId) => {
        const definition = getMCPDefinition(memberId)
        if (!definition) {
          console.error(`Missing MCP definition ${memberId} referenced in workspace ${id}.`)
        }
        return definition
      })
      .filter((definition): definition is StoredMCPDefinition => Boolean(definition))

    if (!definitions.length) {
      console.error(`Workspace ${id} has no valid MCP definitions.`)
      process.exitCode = 1
      return
    }

    console.log(`Running workspace ${id} (${definitions.length} MCPs)...`)
    const sharedEnv = { ...workspace.env, ...(options.env ?? {}) }

    for (const definition of definitions) {
      console.log(`\n👉  Running ${definition.name ?? definition.id}`)
      const request = definitionToStartRequest(definition)
      request.env = { ...(request.env ?? {}), ...sharedEnv }
      try {
        const result = await runMCP(request)
        logRunResult(result)
        if ((options.abortOnError ?? false) && result.exitCode !== 0) {
          process.exitCode = result.exitCode ?? 1
          console.log('Aborting workspace execution due to failure.')
          return
        }
      } catch (error) {
        console.error(
          `Failed to run MCP ${definition.id}: ${error instanceof Error ? error.message : String(error)}`
        )
        process.exitCode = 1
        if (options.abortOnError ?? false) {
          console.log('Aborting workspace execution due to failure.')
          return
        }
      }
    }
  })

program.parseAsync(process.argv).catch((error) => {
  console.error(`Command failed: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
})

type MCPAddOptions = {
  command: string
  name?: string
  version?: string
  arg?: string[]
  env?: Record<string, string>
  cwd?: string
  heartbeat?: string
  stopSignal?: string
  stopTimeout?: string
  capability?: string[]
}

type WorkspaceAddOptions = {
  description?: string
  member?: string[]
  env?: Record<string, string>
}

type WorkspaceRunCLIOptions = {
  abortOnError?: boolean
  env?: Record<string, string>
}

function buildMCPRequest(id: string, options: MCPAddOptions): StartMCPRequest {
  const heartbeat = options.heartbeat ? parsePositiveInt(options.heartbeat, 'heartbeat') : 5000
  const stopSignal = parseSignal(options.stopSignal)
  const stopTimeout = options.stopTimeout
    ? parseNonNegativeInt(options.stopTimeout, 'stop timeout')
    : 5000
  return {
    id,
    name: options.name,
    version: options.version,
    command: options.command,
    args: options.arg ?? [],
    env: options.env ?? {},
    cwd: options.cwd,
    heartbeatIntervalMs: heartbeat,
    stopSignal,
    stopTimeoutMs: stopTimeout,
    capabilities: options.capability ?? [],
  }
}

async function runMCP(request: StartMCPRequest): Promise<MCPRunResult> {
  const start = Date.now()
  const child = spawn(request.command, request.args ?? [], {
    cwd: request.cwd,
    env: {
      ...process.env,
      ...(request.env ?? {}),
    },
    stdio: 'inherit',
    shell: false,
  })

  return await new Promise<MCPRunResult>((resolve, reject) => {
    child.on('error', (error) => reject(error))
    child.on('exit', (code, signal) => {
      resolve({
        id: request.id,
        exitCode: code,
        signal,
        durationMs: Date.now() - start,
      })
    })
  })
}

async function resolveWorkspace(
  workspaceId: string | undefined,
  message: string
): Promise<WorkspaceDefinition | undefined> {
  const workspaces = listWorkspaces()
  if (!workspaces.length) {
    console.error('No workspaces defined. Create one with `mcp-manager workspace add`.')
    process.exitCode = 1
    return undefined
  }

  if (workspaceId) {
    const workspace = getWorkspaceDefinition(workspaceId)
    if (!workspace) {
      console.error(`Workspace ${workspaceId} not found.`)
      process.exitCode = 1
      return undefined
    }
    return workspace
  }

  const selectedId = await select({
    message,
    choices: workspaces.map((workspace) => ({
      name: workspace.description ? `${workspace.id} — ${workspace.description}` : workspace.id,
      value: workspace.id,
    })),
  })
  return workspaces.find((workspace) => workspace.id === selectedId)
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

function parseSignal(value?: string): SignalName {
  if (!value) {
    return 'SIGTERM'
  }
  const upper = value.toUpperCase()
  if (!ALLOWED_SIGNALS.includes(upper as SignalName)) {
    throw new Error(`Unsupported signal "${value}".`)
  }
  return upper as SignalName
}

function renderMCPTable(definitions: StoredMCPDefinition[]): void {
  if (!definitions.length) {
    console.log('No MCP definitions stored.')
    return
  }
  const header = ['ID', 'Name', 'Command', 'Updated']
  const rows = definitions.map((definition) => [
    definition.id,
    definition.name ?? definition.id,
    [definition.command, ...definition.args].join(' '),
    formatRelativeTime(definition.updatedAt),
  ])
  printTable(header, rows)
}

function renderMCPDefinition(definition: StoredMCPDefinition): void {
  console.log(`ID: ${definition.id}`)
  console.log(`Name: ${definition.name ?? definition.id}`)
  console.log(`Version: ${definition.version ?? 'unknown'}`)
  console.log(`Command: ${definition.command} ${definition.args.join(' ')}`)
  console.log(`Working directory: ${definition.cwd ?? '-'}`)
  console.log(`Heartbeat metadata: ${definition.heartbeatIntervalMs} ms`)
  console.log(`Stop signal: ${definition.stopSignal}`)
  console.log(`Stop timeout: ${definition.stopTimeoutMs} ms`)
  console.log(
    `Capabilities: ${definition.capabilities.length ? definition.capabilities.join(', ') : '-'}`
  )
  console.log(`Updated: ${formatRelativeTime(definition.updatedAt)}`)
  const envEntries = Object.entries(definition.env)
  if (envEntries.length) {
    console.log('Environment variables:')
    for (const [key, value] of envEntries) {
      console.log(`  ${key}=${value}`)
    }
  }
}

function renderWorkspaceTable(workspaces: WorkspaceDefinition[]): void {
  if (!workspaces.length) {
    console.log('No workspaces stored.')
    return
  }
  const header = ['ID', 'Members', 'Updated']
  const rows = workspaces.map((workspace) => [
    workspace.id,
    workspace.members.join(', '),
    formatRelativeTime(workspace.updatedAt),
  ])
  printTable(header, rows)
}

function renderWorkspace(workspace: WorkspaceDefinition): void {
  console.log(`ID: ${workspace.id}`)
  console.log(`Description: ${workspace.description ?? '-'}`)
  console.log(`Members: ${workspace.members.join(', ') || '-'}`)
  console.log(`Updated: ${formatRelativeTime(workspace.updatedAt)}`)
  const envEntries = Object.entries(workspace.env)
  if (envEntries.length) {
    console.log('Environment variables:')
    for (const [key, value] of envEntries) {
      console.log(`  ${key}=${value}`)
    }
  }
}

function printTable(header: string[], rows: string[][]): void {
  const widths = header.map((column, index) =>
    Math.max(column.length, ...rows.map((row) => row[index]?.length ?? 0))
  )
  const renderRow = (row: string[]) =>
    row.map((cell, index) => cell.padEnd(widths[index])).join('  ')
  console.log(renderRow(header))
  for (const row of rows) {
    console.log(renderRow(row))
  }
}

function formatRelativeTime(timestamp: number): string {
  const diff = Date.now() - timestamp
  if (diff < 1000) {
    return 'just now'
  }
  const seconds = Math.floor(diff / 1000) % 60
  const minutes = Math.floor(diff / 60000) % 60
  const hours = Math.floor(diff / 3_600_000)
  const parts: string[] = []
  if (hours) parts.push(`${hours}h`)
  if (minutes) parts.push(`${minutes}m`)
  parts.push(`${seconds}s ago`)
  return parts.join(' ')
}

function logRunResult(result: MCPRunResult): void {
  const status =
    result.exitCode === 0 ? '✅ completed' : `❌ exited (${result.exitCode ?? result.signal})`
  console.log(`
${result.id}: ${status} in ${formatDuration(result.durationMs)}`)
}

function formatDuration(durationMs: number): string {
  const seconds = Math.floor(durationMs / 1000) % 60
  const minutes = Math.floor(durationMs / 60000) % 60
  const hours = Math.floor(durationMs / 3_600_000)
  const parts: string[] = []
  if (hours) parts.push(`${hours}h`)
  if (minutes) parts.push(`${minutes}m`)
  parts.push(`${seconds}s`)
  return parts.join(' ')
}
