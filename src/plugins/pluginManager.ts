import type { Console } from 'node:console'
import { isAbsolute, resolve as resolvePath } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { MCPEvent } from '../common/types.js'
import { resolveConfigDir } from '../config/configPaths.js'
import {
  getPluginDefinition,
  listPlugins,
  resetConfigCache,
  type StoredPluginDefinition,
} from '../config/configStore.js'
import { subscribe as subscribeToEvents } from '../core/eventBus.js'

export interface PluginContext {
  id: string
  definition: StoredPluginDefinition
  logger: Console
}

export interface MCPPlugin {
  name: string
  description?: string
  init?(context: PluginContext): Promise<void> | void
  start?(context: PluginContext): Promise<void> | void
  stop?(context: PluginContext): Promise<void> | void
  destroy?(context: PluginContext): Promise<void> | void
  onEvent?(event: MCPEvent, context: PluginContext): Promise<void> | void
}

interface LoadedPlugin {
  definition: StoredPluginDefinition
  plugin: MCPPlugin
  context: PluginContext
}

const loadedPlugins = new Map<string, LoadedPlugin>()
let unsubscribeEvents: (() => void) | null = null
let initialized = false

export async function initializePlugins(): Promise<void> {
  if (!initialized) {
    await reloadPlugins()
    unsubscribeEvents = subscribeToEvents((event) => {
      dispatchEvent(event)
    })
    initialized = true
  }
}

export async function reloadPlugins(): Promise<void> {
  await shutdownPlugins()
  resetConfigCache()
  const definitions = listPlugins().filter((definition) => definition.enabled)
  for (const definition of definitions) {
    await loadAndStartPlugin(definition)
  }
}

export async function shutdownPlugins(): Promise<void> {
  for (const { plugin, context } of loadedPlugins.values()) {
    await safelyInvoke(plugin, 'stop', context)
    await safelyInvoke(plugin, 'destroy', context)
  }
  loadedPlugins.clear()
}

export async function refreshSinglePlugin(id: string): Promise<void> {
  const existing = loadedPlugins.get(id)
  if (existing) {
    await safelyInvoke(existing.plugin, 'stop', existing.context)
    await safelyInvoke(existing.plugin, 'destroy', existing.context)
    loadedPlugins.delete(id)
  }

  resetConfigCache()
  const definition = getPluginDefinition(id)
  if (!definition) {
    return
  }
  if (!definition.enabled) {
    return
  }
  await loadAndStartPlugin(definition)
}

function dispatchEvent(event: MCPEvent): void {
  for (const { plugin, context } of loadedPlugins.values()) {
    void safelyInvoke(plugin, 'onEvent', context, event)
  }
}

async function loadAndStartPlugin(definition: StoredPluginDefinition): Promise<void> {
  try {
    const plugin = await importPlugin(definition)
    const context: PluginContext = {
      id: definition.id,
      definition,
      logger: console,
    }
    await safelyInvoke(plugin, 'init', context)
    await safelyInvoke(plugin, 'start', context)
    loadedPlugins.set(definition.id, { definition, plugin, context })
  } catch (error) {
    console.error(`[plugins] Failed to load ${definition.id}:`, error)
  }
}

async function importPlugin(definition: StoredPluginDefinition): Promise<MCPPlugin> {
  const fullPath = resolvePluginPath(definition.path)
  const module = await import(pathToFileURL(fullPath).href)
  const exported = (module.default ?? module.plugin ?? module) as MCPPlugin | undefined
  if (!exported || typeof exported !== 'object') {
    throw new Error('Module does not export a plugin object')
  }
  return exported
}

function resolvePluginPath(pluginPath: string): string {
  if (isAbsolute(pluginPath)) {
    return pluginPath
  }
  return resolvePath(resolveConfigDir(), pluginPath)
}

async function safelyInvoke(
  plugin: MCPPlugin,
  method: keyof MCPPlugin,
  context: PluginContext,
  event?: MCPEvent
): Promise<void> {
  const candidate = plugin[method]
  if (typeof candidate !== 'function') {
    return
  }
  try {
    if (method === 'onEvent' && event) {
      const handler = candidate as (event: MCPEvent, context: PluginContext) => void | Promise<void>
      await handler.call(plugin, event, context)
    } else {
      const handler = candidate as (context: PluginContext) => void | Promise<void>
      await handler.call(plugin, context)
    }
  } catch (error) {
    console.error(`[plugins] Plugin ${context.id} failed during ${String(method)}:`, error)
  }
}

export async function dispose(): Promise<void> {
  await shutdownPlugins()
  unsubscribeEvents?.()
  unsubscribeEvents = null
  initialized = false
}
