import { randomUUID } from 'node:crypto'
import net from 'node:net'
import { getSocketPath } from '../common/ipc.js'
import type { IPCRequest, IPCResponse, IPCStreamMessage, MCPEvent } from '../common/types.js'
import { readClientToken } from '../security/token.js'

const socketPath = getSocketPath()

type PayloadFor<M extends IPCRequest['method']> = Extract<IPCRequest, { method: M }> extends {
  payload: infer P
}
  ? P
  : undefined

type EventStreamCallback = (_event: MCPEvent) => void

export async function sendIpcRequest<M extends IPCRequest['method'], T = unknown>(
  method: M,
  payload?: PayloadFor<M>
): Promise<T> {
  const token = readClientToken()
  const request = {
    id: randomUUID(),
    method,
    ...(token ? { token } : {}),
    ...(payload !== undefined ? { payload } : {}),
  } as IPCRequest

  return new Promise<T>((resolve, reject) => {
    const client = net.createConnection(socketPath)
    let resolved = false
    let buffer = ''

    client.setEncoding('utf8')

    client.on('connect', () => {
      client.write(`${JSON.stringify(request)}\n`)
    })

    client.on('error', (error) => {
      if (!resolved) {
        reject(
          new Error(
            `Unable to reach MCP daemon (${socketPath}): ${error instanceof Error ? error.message : String(error)}`
          )
        )
      }
      client.destroy()
    })

    client.on('data', (chunk: string) => {
      buffer += chunk
      const newlineIndex = buffer.indexOf('\n')
      if (newlineIndex === -1) {
        return
      }

      const raw = buffer.slice(0, newlineIndex)
      buffer = buffer.slice(newlineIndex + 1)

      try {
        const response = JSON.parse(raw) as IPCResponse<T>
        resolved = true
        client.end()
        if (!response.ok) {
          reject(new Error(response.error ?? 'Unknown error returned by daemon'))
          return
        }
        resolve(response.result as T)
      } catch (error) {
        resolved = true
        client.end()
        reject(
          new Error(
            `Invalid response from daemon: ${error instanceof Error ? error.message : String(error)}`
          )
        )
      }
    })

    client.on('close', () => {
      if (!resolved) {
        reject(new Error('Connection to daemon closed without response. Ensure it is running.'))
      }
    })
  })
}

export async function subscribeToEventStream(
  callback: EventStreamCallback,
  options?: { since?: number }
): Promise<() => void> {
  const token = readClientToken()
  const request = {
    id: randomUUID(),
    method: 'subscribe' as const,
    ...(token ? { token } : {}),
    ...(options?.since !== undefined ? { payload: { since: options.since } } : {}),
  } satisfies IPCRequest

  return new Promise<() => void>((resolve, reject) => {
    const client = net.createConnection(socketPath)
    let buffer = ''
    let acknowledged = false
    let resolved = false

    client.setEncoding('utf8')

    client.on('connect', () => {
      client.write(`${JSON.stringify(request)}\n`)
    })

    client.on('error', (error) => {
      if (!resolved) {
        reject(
          new Error(
            `Unable to subscribe to daemon events: ${error instanceof Error ? error.message : String(error)}`
          )
        )
        resolved = true
      }
      client.destroy()
    })

    client.on('data', (chunk: string) => {
      buffer += chunk
      let newlineIndex = buffer.indexOf('\n')
      while (newlineIndex >= 0) {
        const raw = buffer.slice(0, newlineIndex).trim()
        buffer = buffer.slice(newlineIndex + 1)
        newlineIndex = buffer.indexOf('\n')
        if (!raw) {
          continue
        }

        try {
          if (!acknowledged) {
            const response = JSON.parse(raw) as IPCResponse
            if (!response.ok) {
              throw new Error(response.error ?? 'Subscription rejected by daemon')
            }
            acknowledged = true
            if (!resolved) {
              resolved = true
              resolve(() => {
                client.end()
              })
            }
            continue
          }

          const message = JSON.parse(raw) as IPCStreamMessage<MCPEvent>
          if (message.type === 'event' && message.data) {
            callback(message.data)
          } else if (message.type === 'error') {
            console.error(`Daemon stream error: ${message.error ?? 'unknown error'}`)
          }
        } catch (error) {
          if (!resolved) {
            resolved = true
            reject(
              new Error(
                `Invalid stream payload: ${error instanceof Error ? error.message : String(error)}`
              )
            )
          }
          client.end()
          return
        }
      }
    })

    client.on('close', () => {
      if (!resolved) {
        resolved = true
        reject(new Error('Subscription closed before acknowledgement.'))
      }
    })
  })
}
