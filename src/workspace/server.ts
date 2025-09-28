import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import {
  CallToolRequestSchema,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js'
import { VERSION } from '../common/version.js'
import type { WorkspaceAggregator } from './aggregator.js'

type ServerResult = Record<string, unknown>

export class WorkspaceServer {
  private server: Server
  private transport: StdioServerTransport

  constructor(
    private workspaceId: string,
    private aggregator: WorkspaceAggregator
  ) {
    this.server = new Server(
      {
        name: `workspace-${workspaceId}`,
        version: VERSION,
      },
      {
        capabilities: {
          tools: {},
          prompts: {},
          resources: {},
          logging: {},
        },
      }
    )

    this.transport = new StdioServerTransport()
    this.setupHandlers()
    this.setupNotifications()
  }

  private setupHandlers(): void {
    this.server.setRequestHandler(ListToolsRequestSchema, async () => {
      const manifest = this.aggregator.getCombinedManifest()
      return {
        tools: manifest.tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
        })),
      }
    })

    this.server.setRequestHandler(CallToolRequestSchema, async (request): Promise<ServerResult> => {
      if (!request.params || typeof request.params !== 'object') {
        throw new Error('Invalid request parameters')
      }
      const params = request.params as { name: string; arguments?: unknown }

      if (!params.name) {
        throw new Error('Tool name is required')
      }

      try {
        const result = await this.aggregator.routeToolCall(params.name, params.arguments)
        return result as ServerResult
      } catch (error) {
        return {
          content: [
            {
              type: 'text',
              text: `Error calling tool: ${error instanceof Error ? error.message : String(error)}`,
            },
          ],
          isError: true,
        }
      }
    })

    this.server.setRequestHandler(ListPromptsRequestSchema, async () => {
      const manifest = this.aggregator.getCombinedManifest()
      return {
        prompts: manifest.prompts.map((prompt) => ({
          name: prompt.name,
          description: prompt.description,
          arguments: prompt.arguments,
        })),
      }
    })

    this.server.setRequestHandler(
      GetPromptRequestSchema,
      async (request): Promise<ServerResult> => {
        if (!request.params || typeof request.params !== 'object') {
          throw new Error('Invalid request parameters')
        }
        const params = request.params as { name: string; arguments?: unknown }

        if (!params.name) {
          throw new Error('Prompt name is required')
        }

        try {
          const result = await this.aggregator.routePromptGet(params.name, params.arguments)
          return result as ServerResult
        } catch (error) {
          return {
            messages: [
              {
                role: 'user',
                content: {
                  type: 'text',
                  text: `Error getting prompt: ${error instanceof Error ? error.message : String(error)}`,
                },
              },
            ],
          }
        }
      }
    )

    this.server.setRequestHandler(ListResourcesRequestSchema, async () => {
      const manifest = this.aggregator.getCombinedManifest()
      return {
        resources: manifest.resources.map((resource) => ({
          uri: resource.uri,
          name: resource.name,
          description: resource.description,
          mimeType: resource.mimeType,
        })),
      }
    })

    this.server.setRequestHandler(
      ReadResourceRequestSchema,
      async (request): Promise<ServerResult> => {
        if (!request.params || typeof request.params !== 'object') {
          throw new Error('Invalid request parameters')
        }
        const params = request.params as { uri: string }

        if (!params.uri) {
          throw new Error('Resource URI is required')
        }

        try {
          const result = await this.aggregator.routeResourceRead(params.uri)
          return result as ServerResult
        } catch (error) {
          return {
            contents: [
              {
                uri: params.uri,
                mimeType: 'text/plain',
                text: `Error reading resource: ${error instanceof Error ? error.message : String(error)}`,
              },
            ],
          }
        }
      }
    )

    // Sampling is not yet implemented
    // this.server.setRequestHandler(SamplingCreateMessageRequestSchema, async (request) => {
    //   const manifest = this.aggregator.getCombinedManifest()
    //   if (!manifest.capabilities.sampling) {
    //     throw new Error('Sampling capability not supported')
    //   }
    //   throw new Error('Sampling not yet implemented in workspace aggregator')
    // })
  }

  private setupNotifications(): void {
    this.aggregator.onNotification((mcpId, method, params) => {
      if (method === 'notifications/message' && params && typeof params === 'object') {
        const p = params as Record<string, unknown>
        this.server.sendLoggingMessage({
          level: (p.level as 'debug' | 'info' | 'warning' | 'error') || 'info',
          data: (p.message as string) || `Notification from ${mcpId}`,
          logger: `workspace-${this.workspaceId}-${mcpId}`,
        })
      }
    })

    this.aggregator.onToolsChanged(() => {
      this.server.sendToolListChanged()
    })

    this.aggregator.onPromptsChanged(() => {
      this.server.sendPromptListChanged()
    })

    this.aggregator.onResourcesChanged(() => {
      this.server.sendResourceListChanged()
    })
  }

  async start(): Promise<void> {
    await this.server.connect(this.transport)
    console.error(`[workspace-${this.workspaceId}] Server started in STDIO mode`)
  }

  async shutdown(): Promise<void> {
    await this.server.close()
  }

  getServer(): Server {
    return this.server
  }
}
