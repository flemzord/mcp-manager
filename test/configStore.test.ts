import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { rmSync, existsSync } from 'node:fs'
import {
  createDefinitionFromRequest,
  definitionToStartRequest,
  getMCPDefinition,
  getPluginDefinition,
  listMCPDefinitions,
  listPlugins,
  removeMCPDefinition,
  removePluginDefinition,
  resetConfigCache,
  setPluginEnabled,
  upsertMCPDefinition,
  upsertPluginDefinition,
} from '../src/config/configStore.js'
import type { StartMCPRequest } from '../src/common/types.js'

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

  it('manages plugin definitions', () => {
    expect(listPlugins()).toHaveLength(0)

    const pluginId = 'demo-plugin'
    upsertPluginDefinition({
      id: pluginId,
      path: './plugins/demo.js',
      description: 'Demo plugin',
      enabled: false,
      updatedAt: Date.now(),
    })

    expect(listPlugins()).toHaveLength(1)
    const stored = getPluginDefinition(pluginId)
    expect(stored).toBeDefined()
    expect(stored?.enabled).toBe(false)

    const enabled = setPluginEnabled(pluginId, true)
    expect(enabled).toBe(true)
    expect(getPluginDefinition(pluginId)?.enabled).toBe(true)

    const removed = removePluginDefinition(pluginId)
    expect(removed).toBe(true)
    expect(listPlugins()).toHaveLength(0)
  })
})
