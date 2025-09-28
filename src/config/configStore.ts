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

export interface WorkspaceDefinition {
  id: string
  description?: string
  members: string[]
  env: Record<string, string>
  updatedAt: number
}

interface ConfigFileShape {
  mcp: Record<string, StoredMCPDefinition>
  workspaces: Record<string, WorkspaceDefinition>
}

const DEFAULT_CONFIG: ConfigFileShape = {
  mcp: {},
  workspaces: {},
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
  config.mcp[definition.id] = { ...definition, updatedAt: Date.now() }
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

export function createDefinitionFromRequest(request: StartMCPRequest): StoredMCPDefinition {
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
  } satisfies StoredMCPDefinition
}

export function listWorkspaces(): WorkspaceDefinition[] {
  const config = loadConfig()
  return Object.values(config.workspaces).sort((a, b) => a.id.localeCompare(b.id))
}

export function getWorkspaceDefinition(id: string): WorkspaceDefinition | undefined {
  const config = loadConfig()
  return config.workspaces[id]
}

export function upsertWorkspaceDefinition(definition: WorkspaceDefinition): void {
  const config = loadConfig()
  config.workspaces[definition.id] = { ...definition, updatedAt: Date.now() }
  saveConfig(config)
}

export function removeWorkspaceDefinition(id: string): boolean {
  const config = loadConfig()
  if (!(id in config.workspaces)) {
    return false
  }
  delete config.workspaces[id]
  saveConfig(config)
  return true
}

export function loadConfigSnapshot(): ConfigFileShape {
  return structuredClone(loadConfig())
}

export function resetConfigCache(): void {
  cachedConfig = null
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
      normalizedMcp[id] = normalizeMCPDefinition(id, definition as Partial<StoredMCPDefinition>)
    } catch (error) {
      console.warn(`[config] Failed to load MCP ${id}:`, error)
    }
  }

  const workspaceEntries = parsed.workspaces ?? {}
  const normalizedWorkspaces: Record<string, WorkspaceDefinition> = {}
  for (const [id, workspace] of Object.entries(workspaceEntries)) {
    normalizedWorkspaces[id] = normalizeWorkspaceDefinition(
      id,
      workspace as Partial<WorkspaceDefinition>
    )
  }

  return {
    mcp: normalizedMcp,
    workspaces: normalizedWorkspaces,
  }
}

function normalizeMCPDefinition(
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
  }
}

function normalizeWorkspaceDefinition(
  id: string,
  definition: Partial<WorkspaceDefinition>
): WorkspaceDefinition {
  return {
    id,
    description: definition.description,
    members: Array.isArray(definition.members) ? definition.members.map(String) : [],
    env: normalizeEnv(definition.env),
    updatedAt: typeof definition.updatedAt === 'number' ? definition.updatedAt : Date.now(),
  }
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
