import { rmSync } from 'node:fs'
import net from 'node:net'
import { exit } from 'node:process'
import { getSocketPath, prepareSocketFile } from '../common/ipc.js'
import type {
  IPCRequest,
  IPCResponse,
  IPCStreamMessage,
  ListMCPResponse,
  MCPEvent,
  StartMCPRequest,
  StopMCPRequest,
} from '../common/types.js'
import { VERSION } from '../common/version.js'
import { getEventHistory, subscribe as subscribeToEvents } from '../core/eventBus.js'
import { processManager } from '../core/processManager.js'
import {
  dispose as disposePlugins,
  initializePlugins,
  reloadPlugins as reloadPluginModules,
} from '../plugins/pluginManager.js'
import { ensureDaemonToken } from '../security/token.js'

type ErrnoLike = {
  code?: string
}

type ShutdownSignal = 'SIGINT' | 'SIGTERM'

const socketPath = getSocketPath()
let shuttingDown = false
const subscribers = new Set<net.Socket>()
const broadcastUnsubscribe = subscribeToEvents((event) => {
  broadcastEvent(event)
})
const authToken = ensureDaemonToken()

function cleanupSocket(): void {
  if (process.platform !== 'win32') {
    try {
      rmSync(socketPath)
    } catch (error: unknown) {
      if ((error as ErrnoLike)?.code !== 'ENOENT') {
        console.error('[mcpd] failed to remove socket:', error)
      }
    }
  }
}

async function gracefulExit(code: number): Promise<void> {
  if (shuttingDown) {
    return
  }
  shuttingDown = true
  try {
    await processManager.shutdownAll(true)
    await disposePlugins()
  } catch (error: unknown) {
    console.error('[mcpd] error while shutting down processes:', error)
  } finally {
    broadcastUnsubscribe()
    subscribers.clear()
    cleanupSocket()
    exit(code)
  }
}

async function handleRequest(request: IPCRequest): Promise<IPCResponse> {
  assertAuthorized(request)
  switch (request.method) {
    case 'ping':
      return {
        id: request.id,
        ok: true,
        result: { timestamp: Date.now(), version: VERSION },
      } satisfies IPCResponse
    case 'status':
      return {
        id: request.id,
        ok: true,
        result: {
          version: VERSION,
          uptimeMs: processManager.uptimeMs,
          managedInstances: processManager.listInstances(),
        },
      } satisfies IPCResponse
    case 'list':
      return {
        id: request.id,
        ok: true,
        result: {
          instances: processManager.listInstances(),
        } satisfies ListMCPResponse,
      } satisfies IPCResponse<ListMCPResponse>
    case 'start': {
      const payload = request.payload as StartMCPRequest | undefined
      if (!payload) {
        throw new Error('Missing payload for start')
      }
      const instance = await processManager.startInstance(payload)
      return {
        id: request.id,
        ok: true,
        result: instance,
      } satisfies IPCResponse
    }
    case 'stop': {
      const payload = request.payload as StopMCPRequest | undefined
      if (!payload) {
        throw new Error('Missing payload for stop')
      }
      await processManager.stopInstance(payload.id, {
        force: payload.force,
        timeoutMs: payload.timeoutMs,
      })
      return {
        id: request.id,
        ok: true,
        result: processManager.getInstance(payload.id) ?? null,
      } satisfies IPCResponse
    }
    case 'reload-plugins': {
      await reloadPluginModules()
      return {
        id: request.id,
        ok: true,
        result: { reloaded: true },
      } satisfies IPCResponse
    }
    case 'subscribe':
      return {
        id: request.id,
        ok: true,
        result: { subscribed: true },
      } satisfies IPCResponse
    default:
      throw new Error('Unknown IPC method')
  }
}

function assertAuthorized(request: IPCRequest): void {
  if (!authToken) {
    return
  }
  if (request.token !== authToken) {
    throw new Error('Unauthorized request')
  }
}

function startServer(): void {
  if (process.platform !== 'win32') {
    prepareSocketFile(socketPath)
  }

  const server = net.createServer((connection) => {
    connection.setEncoding('utf8')
    let buffer = ''
    let queue = Promise.resolve()
    let streaming = false

    connection.on('data', (chunk: string) => {
      if (streaming) {
        return
      }
      buffer += chunk
      let newlineIndex = buffer.indexOf('\n')
      while (newlineIndex >= 0) {
        const raw = buffer.slice(0, newlineIndex).trim()
        buffer = buffer.slice(newlineIndex + 1)
        newlineIndex = buffer.indexOf('\n')
        if (!raw) {
          continue
        }

        queue = queue.then(async () => {
          let request: IPCRequest
          try {
            request = JSON.parse(raw) as IPCRequest
          } catch {
            const response = {
              id: 'unknown',
              ok: false,
              error: 'Invalid JSON payload',
            } satisfies IPCResponse
            connection.write(`${JSON.stringify(response)}\n`)
            return
          }

          try {
            const response = await handleRequest(request)
            connection.write(`${JSON.stringify(response)}\n`)

            if (request.method === 'subscribe') {
              streaming = true
              registerSubscriber(connection, request.payload as { since?: number } | undefined)
            }
          } catch (unknownError) {
            const message =
              unknownError instanceof Error ? unknownError.message : String(unknownError)
            const response = {
              id: request.id,
              ok: false,
              error: message,
            } satisfies IPCResponse
            connection.write(`${JSON.stringify(response)}\n`)
          }
        })
      }
    })

    connection.on('close', () => {
      subscribers.delete(connection)
      queue = Promise.resolve()
    })
  })

  server.on('error', (error) => {
    console.error('[mcpd] server error:', error)
    void gracefulExit(1)
  })

  server.listen(socketPath, () => {
    console.log(`[mcpd] listening on ${socketPath}`)
  })

  const shutdown = (signal: ShutdownSignal) => {
    console.log(`[mcpd] received ${signal}, shutting down`)
    server.close(() => {
      void gracefulExit(0)
    })
  }

  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

async function bootstrap(): Promise<void> {
  try {
    await initializePlugins()
    startServer()
  } catch (error) {
    console.error('[mcpd] failed to initialize plugins:', error)
    await gracefulExit(1)
  }
}

void bootstrap()

function registerSubscriber(connection: net.Socket, options?: { since?: number }): void {
  subscribers.add(connection)
  const since = options?.since ?? 0
  const history = getEventHistory()
  for (const event of history) {
    if (event.timestamp >= since) {
      sendStreamMessage(connection, { type: 'event', data: event })
    }
  }
}

function broadcastEvent(event: MCPEvent): void {
  const message: IPCStreamMessage<MCPEvent> = {
    type: 'event',
    data: event,
  }
  const payload = `${JSON.stringify(message)}\n`
  for (const subscriber of subscribers) {
    if (subscriber.writable) {
      subscriber.write(payload)
    }
  }
}

function sendStreamMessage<T>(connection: net.Socket, message: IPCStreamMessage<T>): void {
  connection.write(`${JSON.stringify(message)}\n`)
}
