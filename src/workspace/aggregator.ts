import type { ChildProcess } from 'node:child_process'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import {
  CallToolResultSchema,
  GetPromptResultSchema,
  ListPromptsResultSchema,
  ListResourcesResultSchema,
  ListToolsResultSchema,
  LoggingMessageNotificationSchema,
  PromptListChangedNotificationSchema,
  ReadResourceResultSchema,
  ResourceListChangedNotificationSchema,
  ToolListChangedNotificationSchema,
} from '@modelcontextprotocol/sdk/types.js'
import type {
  CombinedManifest,
  MemberContext,
  MemberManifest,
  WorkspaceProcessConfig,
} from './types.js'

export class WorkspaceAggregator {
  private members = new Map<string, MemberContext>()
  private combinedManifest: CombinedManifest = {
    tools: [],
    prompts: [],
    resources: [],
    capabilities: {},
  }
  private onNotificationCallback?: (mcpId: string, method: string, params?: unknown) => void
  private onToolsChangedCallback?: () => void
  private onPromptsChangedCallback?: () => void
  private onResourcesChangedCallback?: () => void

  constructor(
    private workspaceId: string,
    private configs: WorkspaceProcessConfig[]
  ) {}

  async start(): Promise<void> {
    for (const config of this.configs) {
      try {
        await this.startMember(config)
      } catch (error) {
        console.error(`[${this.workspaceId}] Failed to start ${config.id}:`, error)
        throw error
      }
    }
    this.updateCombinedManifest()
  }

  private async startMember(config: WorkspaceProcessConfig): Promise<void> {
    let command = config.command
    let args = [...config.args]

    if (args.length === 0 && config.command.includes('--client')) {
      args = config.command.split(/\s+/)
      command = args.shift() ?? config.command
    }

    if (!args.some((arg) => arg.includes('--client'))) {
      args.push('--client', 'stdio')
    }

    const transport = new StdioClientTransport({
      command,
      args,
      env: {
        ...process.env,
        ...config.env,
      } as Record<string, string>,
      cwd: config.cwd,
    })

    const client = new Client(
      {
        name: `workspace-${this.workspaceId}-client-${config.id}`,
        version: '1.0.0',
      },
      {
        capabilities: {},
      }
    )

    await client.connect(transport)

    const manifest = await this.fetchMemberManifest(client)

    // Get the child process from the transport (internal property)
    const childProcess =
      (transport as unknown as { _process?: ChildProcess; process?: ChildProcess })._process ||
      (transport as unknown as { _process?: ChildProcess; process?: ChildProcess }).process

    const context: MemberContext = {
      id: config.id,
      transport,
      client,
      process: childProcess,
      manifest,
    }

    this.setupMemberNotifications(config.id, client)

    this.members.set(config.id, context)
    console.log(
      `[${this.workspaceId}] Started ${config.id} (pid ${childProcess?.pid || 'unknown'})`
    )
  }

  private async fetchMemberManifest(client: Client): Promise<MemberManifest> {
    const manifest: MemberManifest = {
      tools: [],
      prompts: [],
      resources: [],
      capabilities: {},
    }

    try {
      const toolsResponse = await client.request(
        { method: 'tools/list' as const, params: {} },
        ListToolsResultSchema
      )
      if ('tools' in toolsResponse && Array.isArray(toolsResponse.tools)) {
        manifest.tools = toolsResponse.tools
        if (!manifest.capabilities) manifest.capabilities = {}
        manifest.capabilities.tools = true
      }
    } catch {}

    try {
      const promptsResponse = await client.request(
        { method: 'prompts/list' as const, params: {} },
        ListPromptsResultSchema
      )
      if ('prompts' in promptsResponse && Array.isArray(promptsResponse.prompts)) {
        manifest.prompts = promptsResponse.prompts
        if (!manifest.capabilities) manifest.capabilities = {}
        manifest.capabilities.prompts = true
      }
    } catch {}

    try {
      const resourcesResponse = await client.request(
        { method: 'resources/list' as const, params: {} },
        ListResourcesResultSchema
      )
      if ('resources' in resourcesResponse && Array.isArray(resourcesResponse.resources)) {
        manifest.resources = resourcesResponse.resources
        if (!manifest.capabilities) manifest.capabilities = {}
        manifest.capabilities.resources = true
      }
    } catch {}

    return manifest
  }

  private updateCombinedManifest(): void {
    this.combinedManifest = {
      tools: [],
      prompts: [],
      resources: [],
      capabilities: {},
    }

    for (const [mcpId, context] of this.members) {
      for (const tool of context.manifest.tools) {
        this.combinedManifest.tools.push({
          ...tool,
          name: `${mcpId}.${tool.name}`,
          _meta: {
            workspaceId: this.workspaceId,
            originalMcpId: mcpId,
            originalName: tool.name,
          },
        })
      }

      for (const prompt of context.manifest.prompts) {
        this.combinedManifest.prompts.push({
          ...prompt,
          name: `${mcpId}.${prompt.name}`,
          _meta: {
            workspaceId: this.workspaceId,
            originalMcpId: mcpId,
            originalName: prompt.name,
          },
        })
      }

      for (const resource of context.manifest.resources) {
        this.combinedManifest.resources.push({
          ...resource,
          _meta: {
            workspaceId: this.workspaceId,
            originalMcpId: mcpId,
          },
        })
      }

      Object.assign(this.combinedManifest.capabilities, context.manifest.capabilities)
    }
  }

  async routeToolCall(toolName: string, args: unknown): Promise<unknown> {
    const [mcpId, ...nameParts] = toolName.split('.')
    const originalName = nameParts.join('.')

    const member = this.members.get(mcpId)
    if (!member) {
      throw new Error(`MCP ${mcpId} not found in workspace`)
    }

    try {
      const response = await member.client.request(
        {
          method: 'tools/call',
          params: {
            name: originalName,
            arguments: args,
          },
        } as const,
        CallToolResultSchema
      )
      return response
    } catch (error) {
      console.error(`[${this.workspaceId}] Error calling tool ${toolName}:`, error)
      throw error
    }
  }

  async routePromptGet(promptName: string, args: unknown): Promise<unknown> {
    const [mcpId, ...nameParts] = promptName.split('.')
    const originalName = nameParts.join('.')

    const member = this.members.get(mcpId)
    if (!member) {
      throw new Error(`MCP ${mcpId} not found in workspace`)
    }

    try {
      const response = await member.client.request(
        {
          method: 'prompts/get',
          params: {
            name: originalName,
            arguments: args,
          },
        } as const,
        GetPromptResultSchema
      )
      return response
    } catch (error) {
      console.error(`[${this.workspaceId}] Error getting prompt ${promptName}:`, error)
      throw error
    }
  }

  async routeResourceRead(uri: string): Promise<unknown> {
    for (const [mcpId, member] of this.members) {
      const hasResource = member.manifest.resources.some((r) => r.uri === uri)
      if (hasResource) {
        try {
          const response = await member.client.request(
            {
              method: 'resources/read',
              params: { uri },
            } as const,
            ReadResourceResultSchema
          )
          return response
        } catch (error) {
          console.error(`[${this.workspaceId}] Error reading resource ${uri} from ${mcpId}:`, error)
          throw error
        }
      }
    }
    throw new Error(`Resource ${uri} not found in workspace`)
  }

  private setupMemberNotifications(mcpId: string, client: Client): void {
    client.setNotificationHandler(LoggingMessageNotificationSchema, (notification) => {
      const prefixedParams = {
        ...notification.params,
        data: `[${mcpId}] ${notification.params.data || ''}`,
      }
      this.onNotificationCallback?.(mcpId, 'notifications/message', prefixedParams)
    })

    client.setNotificationHandler(ToolListChangedNotificationSchema, () => {
      console.log(`[${this.workspaceId}] Tools changed in ${mcpId}, updating manifest`)
      this.updateMemberManifest(mcpId).then(() => {
        this.updateCombinedManifest()
        this.onToolsChangedCallback?.()
      })
    })

    client.setNotificationHandler(PromptListChangedNotificationSchema, () => {
      console.log(`[${this.workspaceId}] Prompts changed in ${mcpId}, updating manifest`)
      this.updateMemberManifest(mcpId).then(() => {
        this.updateCombinedManifest()
        this.onPromptsChangedCallback?.()
      })
    })

    client.setNotificationHandler(ResourceListChangedNotificationSchema, () => {
      console.log(`[${this.workspaceId}] Resources changed in ${mcpId}, updating manifest`)
      this.updateMemberManifest(mcpId).then(() => {
        this.updateCombinedManifest()
        this.onResourcesChangedCallback?.()
      })
    })
  }

  private async updateMemberManifest(mcpId: string): Promise<void> {
    const member = this.members.get(mcpId)
    if (!member) return

    const manifest = await this.fetchMemberManifest(member.client)
    member.manifest = manifest
  }

  onNotification(callback: (mcpId: string, method: string, params?: unknown) => void): void {
    this.onNotificationCallback = callback
  }

  onToolsChanged(callback: () => void): void {
    this.onToolsChangedCallback = callback
  }

  onPromptsChanged(callback: () => void): void {
    this.onPromptsChangedCallback = callback
  }

  onResourcesChanged(callback: () => void): void {
    this.onResourcesChangedCallback = callback
  }

  getCombinedManifest(): CombinedManifest {
    return this.combinedManifest
  }

  async shutdown(): Promise<void> {
    console.log(`[${this.workspaceId}] Shutting down workspace...`)

    for (const [mcpId, member] of this.members) {
      try {
        await member.client.close()
        if (member.process && typeof member.process.kill === 'function') {
          member.process.kill('SIGTERM')
        }
        console.log(`[${this.workspaceId}] Stopped ${mcpId}`)
      } catch (error) {
        console.error(`[${this.workspaceId}] Error stopping ${mcpId}:`, error)
        if (member.process && typeof member.process.kill === 'function') {
          try {
            member.process.kill('SIGKILL')
          } catch {}
        }
      }
    }

    this.members.clear()
  }
}
