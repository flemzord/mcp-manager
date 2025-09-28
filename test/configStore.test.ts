import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { StartMCPRequest } from '../src/common/types.js'
import {
  createDefinitionFromRequest,
  definitionToStartRequest,
  getMCPDefinition,
  getWorkspaceDefinition,
  listMCPDefinitions,
  listWorkspaces,
  removeMCPDefinition,
  removeWorkspaceDefinition,
  resetConfigCache,
  upsertMCPDefinition,
  upsertWorkspaceDefinition,
  WorkspaceDefinition,
} from '../src/config/configStore.js'

const ORIGINAL_PATH = process.env.MCP_CONFIG_PATH

const BASE_REQUEST: StartMCPRequest = {
  id: 'test-mcp',
  name: 'Test MCP',
  version: '1.0.0',
  command: process.execPath,
  args: ['-e', 'setInterval(() => {}, 1000);'],
  env: { FOO: 'bar' },
  heartbeatIntervalMs: 1000,
  stopSignal: 'SIGTERM',
  stopTimeoutMs: 1000,
  capabilities: ['example'],
}

describe('configStore', () => {
  let configPath: string

  beforeEach(() => {
    configPath = join(tmpdir(), `mcp-config-test-${randomUUID()}.yaml`)
    process.env.MCP_CONFIG_PATH = configPath
    resetConfigCache()
  })

  afterEach(() => {
    if (ORIGINAL_PATH === undefined) {
      delete process.env.MCP_CONFIG_PATH
    } else {
      process.env.MCP_CONFIG_PATH = ORIGINAL_PATH
    }
    if (existsSync(configPath)) {
      rmSync(configPath)
    }
    resetConfigCache()
  })

  it('persists and retrieves MCP definitions', () => {
    expect(listMCPDefinitions()).toHaveLength(0)

    const definition = createDefinitionFromRequest(BASE_REQUEST)
    upsertMCPDefinition(definition)

    const definitions = listMCPDefinitions()
    expect(definitions).toHaveLength(1)
    expect(definitions[0].command).toBe(BASE_REQUEST.command)

    const stored = getMCPDefinition(BASE_REQUEST.id)
    expect(stored).toBeDefined()
    expect(stored?.env).toMatchObject({ FOO: 'bar' })

    const startPayload = definitionToStartRequest(stored!)
    expect(startPayload.command).toBe(BASE_REQUEST.command)

    const removed = removeMCPDefinition(BASE_REQUEST.id)
    expect(removed).toBe(true)
    expect(listMCPDefinitions()).toHaveLength(0)
  })

  it('manages workspace definitions', () => {
    expect(listWorkspaces()).toHaveLength(0)

    const workspace: WorkspaceDefinition = {
      id: 'dev',
      description: 'Developer workspace',
      members: [BASE_REQUEST.id],
      env: { ORG: 'demo' },
      updatedAt: Date.now(),
    }

    upsertWorkspaceDefinition(workspace)

    const stored = getWorkspaceDefinition('dev')
    expect(stored).toBeDefined()
    expect(stored?.members).toContain(BASE_REQUEST.id)

    const workspaces = listWorkspaces()
    expect(workspaces).toHaveLength(1)

    const removed = removeWorkspaceDefinition('dev')
    expect(removed).toBe(true)
    expect(listWorkspaces()).toHaveLength(0)
  })
})
