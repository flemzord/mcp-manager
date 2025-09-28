#!/usr/bin/env node
import {
  getMCPDefinition,
  getWorkspaceDefinition,
  type StoredMCPDefinition,
} from '../config/configStore.js'
import { WorkspaceAggregator } from './aggregator.js'
import { WorkspaceServer } from './server.js'
import type { WorkspaceProcessConfig } from './types.js'

interface WorkspaceServeOptions {
  env?: Record<string, string>
  cwd?: string
  dryRun?: boolean
}

export async function serveWorkspace(
  workspaceId: string,
  options: WorkspaceServeOptions = {}
): Promise<void> {
  const workspace = getWorkspaceDefinition(workspaceId)
  if (!workspace) {
    throw new Error(`Workspace ${workspaceId} not found`)
  }

  const configs: WorkspaceProcessConfig[] = []
  const missingMembers: string[] = []

  for (const memberId of workspace.members) {
    const definition = getMCPDefinition(memberId)
    if (!definition) {
      missingMembers.push(memberId)
      continue
    }

    const config = convertToProcessConfig(definition, workspace.env, options.env)
    configs.push(config)
  }

  if (missingMembers.length > 0) {
    throw new Error(
      `Missing MCP definitions for workspace ${workspaceId}: ${missingMembers.join(', ')}`
    )
  }

  if (configs.length === 0) {
    throw new Error(`Workspace ${workspaceId} has no valid MCP members`)
  }

  if (options.dryRun) {
    const _aggregator = new WorkspaceAggregator(workspaceId, configs)
    console.log('Dry run mode - showing combined manifest that would be served:')
    console.log(
      JSON.stringify(
        {
          workspaceId,
          members: configs.map((c) => ({ id: c.id, command: c.command, args: c.args })),
          totalMcps: configs.length,
          env: workspace.env,
        },
        null,
        2
      )
    )
    return
  }

  const aggregator = new WorkspaceAggregator(workspaceId, configs)
  const server = new WorkspaceServer(workspaceId, aggregator)

  let shutdownInProgress = false

  const shutdown = async (signal?: string) => {
    if (shutdownInProgress) return
    shutdownInProgress = true

    console.error(
      `\n[workspace-${workspaceId}] Received ${signal || 'shutdown signal'}, stopping...`
    )

    try {
      await server.shutdown()
      await aggregator.shutdown()
      console.error(`[workspace-${workspaceId}] Shutdown complete`)
      process.exit(0)
    } catch (error) {
      console.error(`[workspace-${workspaceId}] Error during shutdown:`, error)
      process.exit(1)
    }
  }

  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))
  process.on('SIGHUP', () => shutdown('SIGHUP'))

  process.on('uncaughtException', (error) => {
    console.error(`[workspace-${workspaceId}] Uncaught exception:`, error)
    shutdown('uncaughtException')
  })

  process.on('unhandledRejection', (reason, promise) => {
    console.error(`[workspace-${workspaceId}] Unhandled rejection at:`, promise, 'reason:', reason)
    shutdown('unhandledRejection')
  })

  try {
    await aggregator.start()
    await server.start()

    console.error(`[workspace-${workspaceId}] Ready - serving ${configs.length} MCP(s) via STDIO`)
    console.error(`[workspace-${workspaceId}] Members: ${configs.map((c) => c.id).join(', ')}`)
  } catch (error) {
    console.error(`[workspace-${workspaceId}] Failed to start:`, error)
    await shutdown('startup-error')
  }
}

function convertToProcessConfig(
  definition: StoredMCPDefinition,
  workspaceEnv: Record<string, string>,
  overrideEnv?: Record<string, string>
): WorkspaceProcessConfig {
  let command = definition.command
  let args = [...definition.args]

  if (args.length === 0 && command.includes(' ')) {
    const parts = command.trim().split(/\s+/)
    command = parts.shift() ?? command
    args = parts
  }

  const hasClientFlag = args.some((arg) => arg === '--client' || arg.startsWith('--client='))
  if (!hasClientFlag && command !== 'stdio' && !command.endsWith('/stdio')) {
    const needsClientFlag = ['npx', 'node', 'python', 'python3', 'ruby', 'deno', 'bun'].some(
      (cmd) => command === cmd || command.endsWith(`/${cmd}`)
    )

    if (
      needsClientFlag ||
      args.some((arg) => arg.includes('.js') || arg.includes('.py') || arg.includes('.rb'))
    ) {
      args.push('--client', 'stdio')
    }
  }

  return {
    id: definition.id,
    command,
    args,
    env: {
      ...workspaceEnv,
      ...definition.env,
      ...overrideEnv,
    },
    cwd: definition.cwd,
    capabilities: definition.capabilities,
  }
}
