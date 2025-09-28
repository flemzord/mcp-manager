import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname } from 'node:path'
import YAML from 'yaml'
import type { SignalName, StartMCPRequest } from '../common/types.js'
import { resolveConfigFilePath } from './configPaths.js'

export interface StoredMCPDefinition {
  id: string
  name?: string
  version?: string
  command: string
  args: string[]
  env: Record<string, string>
  cwd?: string
  heartbeatIntervalMs: number
  stopSignal: SignalName
  stopTimeoutMs: number
  capabilities: string[]
  updatedAt: number
}

export interface StoredPluginDefinition {
  id: string
  path: string
  description?: string
  enabled: boolean
  updatedAt: number
}

interface ConfigFileShape {
  mcp: Record<string, StoredMCPDefinition>
  profiles: Record<string, ConfigProfile>
  plugins: Record<string, StoredPluginDefinition>
}

interface ConfigProfile {
  description?: string
  members: string[]
  shared?: string[]
}

const DEFAULT_CONFIG: ConfigFileShape = {
  mcp: {},
  profiles: {},
  plugins: {},
}

let cachedConfig: ConfigFileShape | null = null

export function listMCPDefinitions(): StoredMCPDefinition[] {
  const config = loadConfig()
  return Object.values(config.mcp).sort((a, b) => a.id.localeCompare(b.id))
}

export function getMCPDefinition(id: string): StoredMCPDefinition | undefined {
  const config = loadConfig()
  return config.mcp[id]
}

export function upsertMCPDefinition(definition: StoredMCPDefinition): void {
  const config = loadConfig()
  config.mcp[definition.id] = {
    ...definition,
    updatedAt: definition.updatedAt ?? Date.now(),
  }
  saveConfig(config)
}

export function removeMCPDefinition(id: string): boolean {
  const config = loadConfig()
  if (!(id in config.mcp)) {
    return false
  }
  delete config.mcp[id]
  saveConfig(config)
  return true
}

export function definitionToStartRequest(definition: StoredMCPDefinition): StartMCPRequest {
  return {
    id: definition.id,
    name: definition.name,
    version: definition.version,
    command: definition.command,
    args: [...definition.args],
    env: { ...definition.env },
    cwd: definition.cwd,
    heartbeatIntervalMs: definition.heartbeatIntervalMs,
    stopSignal: definition.stopSignal,
    stopTimeoutMs: definition.stopTimeoutMs,
    capabilities: [...definition.capabilities],
  } satisfies StartMCPRequest
}

export function createDefinitionFromRequest(
  request: StartMCPRequest,
  overrides: Partial<StoredMCPDefinition> = {}
): StoredMCPDefinition {
  if (!request.command) {
    throw new Error('Command is required to persist an MCP definition.')
  }

  return {
    id: request.id,
    name: request.name,
    version: request.version,
    command: request.command,
    args: request.args ?? [],
    env: request.env ?? {},
    cwd: request.cwd,
    heartbeatIntervalMs: request.heartbeatIntervalMs ?? 5_000,
    stopSignal: request.stopSignal ?? 'SIGTERM',
    stopTimeoutMs: request.stopTimeoutMs ?? 5_000,
    capabilities: request.capabilities ?? [],
    updatedAt: Date.now(),
    ...overrides,
  } satisfies StoredMCPDefinition
}

export function loadConfigSnapshot(): ConfigFileShape {
  return structuredClone(loadConfig())
}

export function resetConfigCache(): void {
  cachedConfig = null
}

export function listPlugins(): StoredPluginDefinition[] {
  const config = loadConfig()
  return Object.values(config.plugins).sort((a, b) => a.id.localeCompare(b.id))
}

export function getPluginDefinition(id: string): StoredPluginDefinition | undefined {
  const config = loadConfig()
  return config.plugins[id]
}

export function upsertPluginDefinition(definition: StoredPluginDefinition): void {
  const config = loadConfig()
  config.plugins[definition.id] = {
    ...definition,
    updatedAt: definition.updatedAt ?? Date.now(),
  }
  saveConfig(config)
}

export function removePluginDefinition(id: string): boolean {
  const config = loadConfig()
  if (!(id in config.plugins)) {
    return false
  }
  delete config.plugins[id]
  saveConfig(config)
  return true
}

export function setPluginEnabled(id: string, enabled: boolean): boolean {
  const config = loadConfig()
  const definition = config.plugins[id]
  if (!definition) {
    return false
  }
  definition.enabled = enabled
  definition.updatedAt = Date.now()
  saveConfig(config)
  return true
}

function loadConfig(): ConfigFileShape {
  if (cachedConfig) {
    return cachedConfig
  }

  const filePath = resolveConfigFilePath()
  if (!existsSync(filePath)) {
    cachedConfig = structuredClone(DEFAULT_CONFIG)
    return cachedConfig
  }

  const raw = readFileSync(filePath, 'utf8')
  const parsed = YAML.parse(raw) as Partial<ConfigFileShape> | undefined
  const config = normalizeConfig(parsed)
  cachedConfig = config
  return cachedConfig
}

function saveConfig(config: ConfigFileShape): void {
  const filePath = resolveConfigFilePath()
  const directory = dirname(filePath)
  mkdirSync(directory, { recursive: true })

  const raw = YAML.stringify(config, { indent: 2 })
  const tempFile = `${tmpdir()}/mcp-config-${randomUUID()}.yaml`
  writeFileSync(tempFile, raw, 'utf8')
  renameSync(tempFile, filePath)
  cachedConfig = config
}

function normalizeConfig(parsed: Partial<ConfigFileShape> | undefined): ConfigFileShape {
  if (!parsed) {
    return structuredClone(DEFAULT_CONFIG)
  }

  const mcpEntries = parsed.mcp ?? {}
  const normalizedMcp: Record<string, StoredMCPDefinition> = {}

  for (const [id, definition] of Object.entries(mcpEntries)) {
    try {
      normalizedMcp[id] = normalizeDefinition(id, definition as Partial<StoredMCPDefinition>)
    } catch (error) {
      console.warn(`[config] Failed to load MCP ${id}:`, error)
    }
  }

  const profilesEntries = parsed.profiles ?? {}
  const normalizedProfiles: Record<string, ConfigProfile> = {}
  for (const [profileId, profile] of Object.entries(profilesEntries)) {
    normalizedProfiles[profileId] = {
      description: profile?.description,
      members: Array.isArray(profile?.members) ? [...profile.members] : [],
      shared: Array.isArray(profile?.shared) ? [...profile.shared] : [],
    }
  }

  const pluginsEntries = parsed.plugins ?? {}
  const normalizedPlugins: Record<string, StoredPluginDefinition> = {}
  for (const [pluginId, plugin] of Object.entries(pluginsEntries)) {
    try {
      normalizedPlugins[pluginId] = normalizePluginDefinition(
        pluginId,
        plugin as Partial<StoredPluginDefinition>
      )
    } catch (error) {
      console.warn(`[config] Failed to load plugin ${pluginId}:`, error)
    }
  }

  return {
    mcp: normalizedMcp,
    profiles: normalizedProfiles,
    plugins: normalizedPlugins,
  } satisfies ConfigFileShape
}

function normalizeDefinition(
  id: string,
  definition: Partial<StoredMCPDefinition>
): StoredMCPDefinition {
  if (!definition.command) {
    throw new Error(`Missing command for MCP ${id}`)
  }

  return {
    id,
    name: definition.name,
    version: definition.version,
    command: definition.command,
    args: Array.isArray(definition.args) ? definition.args.map(String) : [],
    env: normalizeEnv(definition.env),
    cwd: definition.cwd,
    heartbeatIntervalMs: normalizePositiveInt(
      definition.heartbeatIntervalMs,
      5_000,
      'heartbeatIntervalMs'
    ),
    stopSignal: (definition.stopSignal as SignalName) ?? 'SIGTERM',
    stopTimeoutMs: normalizeNonNegativeInt(definition.stopTimeoutMs, 5_000, 'stopTimeoutMs'),
    capabilities: Array.isArray(definition.capabilities) ? definition.capabilities.map(String) : [],
    updatedAt: typeof definition.updatedAt === 'number' ? definition.updatedAt : Date.now(),
  } satisfies StoredMCPDefinition
}

function normalizeEnv(env: unknown): Record<string, string> {
  if (!env || typeof env !== 'object') {
    return {}
  }
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(env as Record<string, unknown>)) {
    result[key] = String(value)
  }
  return result
}

function normalizePositiveInt(value: unknown, fallback: number, field: string): number {
  const num = Number(value)
  if (!Number.isFinite(num) || num <= 0) {
    console.warn(`[config] Invalid ${field}, using fallback ${fallback}`)
    return fallback
  }
  return Math.floor(num)
}

function normalizeNonNegativeInt(value: unknown, fallback: number, field: string): number {
  const num = Number(value)
  if (!Number.isFinite(num) || num < 0) {
    console.warn(`[config] Invalid ${field}, using fallback ${fallback}`)
    return fallback
  }
  return Math.floor(num)
}

function normalizePluginDefinition(
  id: string,
  definition: Partial<StoredPluginDefinition>
): StoredPluginDefinition {
  if (!definition.path) {
    throw new Error(`Missing path for plugin ${id}`)
  }

  return {
    id,
    path: definition.path,
    description: definition.description,
    enabled: definition.enabled ?? false,
    updatedAt: typeof definition.updatedAt === 'number' ? definition.updatedAt : Date.now(),
  }
}
