import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { WorkspaceServer } from '../../src/workspace/server.js'
import type { WorkspaceAggregator } from '../../src/workspace/aggregator.js'

// Mock the MCP SDK modules
vi.mock('@modelcontextprotocol/sdk/server/index.js', () => ({
  Server: vi.fn().mockImplementation(() => ({
    setRequestHandler: vi.fn(),
    sendLoggingMessage: vi.fn(),
    sendToolListChanged: vi.fn(),
    sendPromptListChanged: vi.fn(),
    sendResourceListChanged: vi.fn(),
    connect: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
  })),
}))

vi.mock('@modelcontextprotocol/sdk/server/stdio.js', () => ({
  StdioServerTransport: vi.fn().mockImplementation(() => ({})),
}))

describe('WorkspaceServer', () => {
  let server: WorkspaceServer
  let mockAggregator: any
  const workspaceId = 'test-workspace'

  beforeEach(() => {
    vi.clearAllMocks()

    // Create a mock aggregator
    mockAggregator = {
      getCombinedManifest: vi.fn().mockReturnValue({
        tools: [
          { name: 'tool1', description: 'Test tool 1', inputSchema: {} },
          { name: 'tool2', description: 'Test tool 2' },
        ],
        prompts: [
          { name: 'prompt1', description: 'Test prompt', arguments: [] },
        ],
        resources: [
          { uri: 'resource://test', name: 'Test Resource', description: 'A test resource' },
        ],
        capabilities: {},
      }),
      routeToolCall: vi.fn().mockResolvedValue({
        content: [{ type: 'text', text: 'Tool result' }],
      }),
      routePromptGet: vi.fn().mockResolvedValue({
        messages: [{ role: 'user', content: 'Prompt result' }],
      }),
      routeResourceRead: vi.fn().mockResolvedValue({
        contents: [{ uri: 'resource://test', text: 'Resource content' }],
      }),
      onNotification: vi.fn(),
      onToolsChanged: vi.fn(),
      onPromptsChanged: vi.fn(),
      onResourcesChanged: vi.fn(),
    }
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  describe('initialization', () => {
    it('should create server with correct configuration', async () => {
      const { Server } = await import('@modelcontextprotocol/sdk/server/index.js')

      server = new WorkspaceServer(workspaceId, mockAggregator)

      expect(Server).toHaveBeenCalledWith(
        expect.objectContaining({
          name: `workspace-${workspaceId}`,
          version: expect.any(String),
        }),
        expect.objectContaining({
          capabilities: {
            tools: {},
            prompts: {},
            resources: {},
            logging: {},
          },
        })
      )
    })

    it('should setup notification callbacks', async () => {
      // Need to provide a more complete mock for this test
      const { Server } = await import('@modelcontextprotocol/sdk/server/index.js')
      ;(Server as any).mockImplementation(() => ({
        setRequestHandler: vi.fn(),
        sendLoggingMessage: vi.fn(),
        sendToolListChanged: vi.fn(),
        sendPromptListChanged: vi.fn(),
        sendResourceListChanged: vi.fn(),
        connect: vi.fn().mockResolvedValue(undefined),
        close: vi.fn().mockResolvedValue(undefined),
      }))

      server = new WorkspaceServer(workspaceId, mockAggregator)

      expect(mockAggregator.onNotification).toHaveBeenCalled()
      expect(mockAggregator.onToolsChanged).toHaveBeenCalled()
      expect(mockAggregator.onPromptsChanged).toHaveBeenCalled()
      expect(mockAggregator.onResourcesChanged).toHaveBeenCalled()
    })
  })

  describe('request handlers', () => {
    let mockServerInstance: any
    let requestHandlers: Map<any, Function>

    beforeEach(async () => {
      requestHandlers = new Map()

      const { Server } = await import('@modelcontextprotocol/sdk/server/index.js')
      ;(Server as any).mockImplementation(() => {
        mockServerInstance = {
          setRequestHandler: vi.fn((schema, handler) => {
            requestHandlers.set(schema, handler)
          }),
          sendLoggingMessage: vi.fn(),
          sendToolListChanged: vi.fn(),
          sendPromptListChanged: vi.fn(),
          sendResourceListChanged: vi.fn(),
          connect: vi.fn().mockResolvedValue(undefined),
          close: vi.fn().mockResolvedValue(undefined),
        }
        return mockServerInstance
      })

      server = new WorkspaceServer(workspaceId, mockAggregator)
    })

    describe('tools/list handler', () => {
      it('should return list of tools from manifest', async () => {
        const { ListToolsRequestSchema } = await import('@modelcontextprotocol/sdk/types.js')
        const handler = requestHandlers.get(ListToolsRequestSchema)

        const result = await handler({})

        expect(result).toEqual({
          tools: [
            { name: 'tool1', description: 'Test tool 1', inputSchema: {} },
            { name: 'tool2', description: 'Test tool 2', inputSchema: undefined },
          ],
        })
      })
    })

    describe('tools/call handler', () => {
      it('should route tool calls to aggregator', async () => {
        const { CallToolRequestSchema } = await import('@modelcontextprotocol/sdk/types.js')
        const handler = requestHandlers.get(CallToolRequestSchema)

        const request = {
          params: {
            name: 'test.tool',
            arguments: { arg1: 'value1' },
          },
        }

        const result = await handler(request)

        expect(mockAggregator.routeToolCall).toHaveBeenCalledWith('test.tool', { arg1: 'value1' })
        expect(result).toEqual({
          content: [{ type: 'text', text: 'Tool result' }],
        })
      })

      it('should handle missing tool name', async () => {
        const { CallToolRequestSchema } = await import('@modelcontextprotocol/sdk/types.js')
        const handler = requestHandlers.get(CallToolRequestSchema)

        const request = {
          params: {
            arguments: { arg1: 'value1' },
          },
        }

        await expect(handler(request)).rejects.toThrow('Tool name is required')
      })

      it('should handle invalid params', async () => {
        const { CallToolRequestSchema } = await import('@modelcontextprotocol/sdk/types.js')
        const handler = requestHandlers.get(CallToolRequestSchema)

        await expect(handler({})).rejects.toThrow('Invalid request parameters')
        await expect(handler({ params: null })).rejects.toThrow('Invalid request parameters')
      })

      it('should handle tool execution errors gracefully', async () => {
        const { CallToolRequestSchema } = await import('@modelcontextprotocol/sdk/types.js')
        const handler = requestHandlers.get(CallToolRequestSchema)

        mockAggregator.routeToolCall.mockRejectedValueOnce(new Error('Tool failed'))

        const request = {
          params: {
            name: 'failing.tool',
            arguments: {},
          },
        }

        const result = await handler(request)

        expect(result).toEqual({
          content: [
            {
              type: 'text',
              text: 'Error calling tool: Tool failed',
            },
          ],
          isError: true,
        })
      })
    })

    describe('prompts/list handler', () => {
      it('should return list of prompts from manifest', async () => {
        const { ListPromptsRequestSchema } = await import('@modelcontextprotocol/sdk/types.js')
        const handler = requestHandlers.get(ListPromptsRequestSchema)

        const result = await handler({})

        expect(result).toEqual({
          prompts: [
            { name: 'prompt1', description: 'Test prompt', arguments: [] },
          ],
        })
      })
    })

    describe('prompts/get handler', () => {
      it('should route prompt get to aggregator', async () => {
        const { GetPromptRequestSchema } = await import('@modelcontextprotocol/sdk/types.js')
        const handler = requestHandlers.get(GetPromptRequestSchema)

        const request = {
          params: {
            name: 'test.prompt',
            arguments: { var: 'value' },
          },
        }

        const result = await handler(request)

        expect(mockAggregator.routePromptGet).toHaveBeenCalledWith('test.prompt', { var: 'value' })
        expect(result).toEqual({
          messages: [{ role: 'user', content: 'Prompt result' }],
        })
      })

      it('should handle prompt errors gracefully', async () => {
        const { GetPromptRequestSchema } = await import('@modelcontextprotocol/sdk/types.js')
        const handler = requestHandlers.get(GetPromptRequestSchema)

        mockAggregator.routePromptGet.mockRejectedValueOnce(new Error('Prompt not found'))

        const request = {
          params: {
            name: 'missing.prompt',
          },
        }

        const result = await handler(request)

        expect(result).toEqual({
          messages: [
            {
              role: 'user',
              content: {
                type: 'text',
                text: 'Error getting prompt: Prompt not found',
              },
            },
          ],
        })
      })

      it('should validate prompt name', async () => {
        const { GetPromptRequestSchema } = await import('@modelcontextprotocol/sdk/types.js')
        const handler = requestHandlers.get(GetPromptRequestSchema)

        const request = {
          params: {},
        }

        await expect(handler(request)).rejects.toThrow('Prompt name is required')
      })
    })

    describe('resources/list handler', () => {
      it('should return list of resources from manifest', async () => {
        const { ListResourcesRequestSchema } = await import('@modelcontextprotocol/sdk/types.js')
        const handler = requestHandlers.get(ListResourcesRequestSchema)

        const result = await handler({})

        expect(result).toEqual({
          resources: [
            {
              uri: 'resource://test',
              name: 'Test Resource',
              description: 'A test resource',
              mimeType: undefined,
            },
          ],
        })
      })
    })

    describe('resources/read handler', () => {
      it('should route resource read to aggregator', async () => {
        const { ReadResourceRequestSchema } = await import('@modelcontextprotocol/sdk/types.js')
        const handler = requestHandlers.get(ReadResourceRequestSchema)

        const request = {
          params: {
            uri: 'resource://test',
          },
        }

        const result = await handler(request)

        expect(mockAggregator.routeResourceRead).toHaveBeenCalledWith('resource://test')
        expect(result).toEqual({
          contents: [{ uri: 'resource://test', text: 'Resource content' }],
        })
      })

      it('should handle resource read errors', async () => {
        const { ReadResourceRequestSchema } = await import('@modelcontextprotocol/sdk/types.js')
        const handler = requestHandlers.get(ReadResourceRequestSchema)

        mockAggregator.routeResourceRead.mockRejectedValueOnce(new Error('Resource not found'))

        const request = {
          params: {
            uri: 'missing://resource',
          },
        }

        const result = await handler(request)

        expect(result).toEqual({
          contents: [
            {
              uri: 'missing://resource',
              mimeType: 'text/plain',
              text: 'Error reading resource: Resource not found',
            },
          ],
        })
      })

      it('should validate resource URI', async () => {
        const { ReadResourceRequestSchema } = await import('@modelcontextprotocol/sdk/types.js')
        const handler = requestHandlers.get(ReadResourceRequestSchema)

        await expect(handler({ params: {} })).rejects.toThrow('Resource URI is required')
      })
    })
  })

  describe('notification forwarding', () => {
    let notificationCallback: Function
    let toolsChangedCallback: Function
    let promptsChangedCallback: Function
    let resourcesChangedCallback: Function
    let mockServerInstance: any

    beforeEach(async () => {
      const { Server } = await import('@modelcontextprotocol/sdk/server/index.js')
      ;(Server as any).mockImplementation(() => {
        mockServerInstance = {
          setRequestHandler: vi.fn(),
          sendLoggingMessage: vi.fn(),
          sendToolListChanged: vi.fn(),
          sendPromptListChanged: vi.fn(),
          sendResourceListChanged: vi.fn(),
          connect: vi.fn().mockResolvedValue(undefined),
          close: vi.fn().mockResolvedValue(undefined),
        }
        return mockServerInstance
      })

      mockAggregator.onNotification = vi.fn((cb) => {
        notificationCallback = cb
      })
      mockAggregator.onToolsChanged = vi.fn((cb) => {
        toolsChangedCallback = cb
      })
      mockAggregator.onPromptsChanged = vi.fn((cb) => {
        promptsChangedCallback = cb
      })
      mockAggregator.onResourcesChanged = vi.fn((cb) => {
        resourcesChangedCallback = cb
      })

      server = new WorkspaceServer(workspaceId, mockAggregator)
    })

    it('should forward logging messages from MCPs', () => {
      notificationCallback('test-mcp', 'notifications/message', {
        level: 'error',
        message: 'Test error message',
      })

      expect(mockServerInstance.sendLoggingMessage).toHaveBeenCalledWith({
        level: 'error',
        data: 'Test error message',
        logger: `workspace-${workspaceId}-test-mcp`,
      })
    })

    it('should handle missing message level', () => {
      notificationCallback('test-mcp', 'notifications/message', {
        message: 'Test message',
      })

      expect(mockServerInstance.sendLoggingMessage).toHaveBeenCalledWith({
        level: 'info',
        data: 'Test message',
        logger: `workspace-${workspaceId}-test-mcp`,
      })
    })

    it('should forward tools changed notifications', () => {
      toolsChangedCallback()

      expect(mockServerInstance.sendToolListChanged).toHaveBeenCalled()
    })

    it('should forward prompts changed notifications', () => {
      promptsChangedCallback()

      expect(mockServerInstance.sendPromptListChanged).toHaveBeenCalled()
    })

    it('should forward resources changed notifications', () => {
      resourcesChangedCallback()

      expect(mockServerInstance.sendResourceListChanged).toHaveBeenCalled()
    })

    it('should ignore non-message notifications', () => {
      notificationCallback('test-mcp', 'some/other/notification', { data: 'test' })

      expect(mockServerInstance.sendLoggingMessage).not.toHaveBeenCalled()
    })
  })

  describe('lifecycle methods', () => {
    let mockServerInstance: any

    beforeEach(async () => {
      const { Server } = await import('@modelcontextprotocol/sdk/server/index.js')
      ;(Server as any).mockImplementation(() => {
        mockServerInstance = {
          setRequestHandler: vi.fn(),
          sendLoggingMessage: vi.fn(),
          sendToolListChanged: vi.fn(),
          sendPromptListChanged: vi.fn(),
          sendResourceListChanged: vi.fn(),
          connect: vi.fn().mockResolvedValue(undefined),
          close: vi.fn().mockResolvedValue(undefined),
        }
        return mockServerInstance
      })

      server = new WorkspaceServer(workspaceId, mockAggregator)
    })

    it('should start server and connect transport', async () => {
      await server.start()

      expect(mockServerInstance.connect).toHaveBeenCalled()
    })

    it('should shutdown server properly', async () => {
      await server.shutdown()

      expect(mockServerInstance.close).toHaveBeenCalled()
    })

    it('should expose server instance', () => {
      const serverInstance = server.getServer()

      expect(serverInstance).toBe(mockServerInstance)
    })
  })

  describe('edge cases', () => {
    let mockServerInstance: any
    let requestHandlers: Map<any, Function>

    beforeEach(async () => {
      requestHandlers = new Map()

      const { Server } = await import('@modelcontextprotocol/sdk/server/index.js')
      ;(Server as any).mockImplementation(() => {
        mockServerInstance = {
          setRequestHandler: vi.fn((schema, handler) => {
            requestHandlers.set(schema, handler)
          }),
          sendLoggingMessage: vi.fn(),
          sendToolListChanged: vi.fn(),
          sendPromptListChanged: vi.fn(),
          sendResourceListChanged: vi.fn(),
          connect: vi.fn().mockResolvedValue(undefined),
          close: vi.fn().mockResolvedValue(undefined),
        }
        return mockServerInstance
      })

      server = new WorkspaceServer(workspaceId, mockAggregator)
    })

    it('should handle empty manifest', async () => {
      mockAggregator.getCombinedManifest.mockReturnValue({
        tools: [],
        prompts: [],
        resources: [],
        capabilities: {},
      })

      const { ListToolsRequestSchema } = await import('@modelcontextprotocol/sdk/types.js')
      const handler = requestHandlers.get(ListToolsRequestSchema)

      const result = await handler({})

      expect(result).toEqual({ tools: [] })
    })

    it('should handle non-Error exceptions in tool calls', async () => {
      const { CallToolRequestSchema } = await import('@modelcontextprotocol/sdk/types.js')
      const handler = requestHandlers.get(CallToolRequestSchema)

      mockAggregator.routeToolCall.mockRejectedValueOnce('String error')

      const request = {
        params: {
          name: 'test.tool',
          arguments: {},
        },
      }

      const result = await handler(request)

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toBe('Error calling tool: String error')
    })

    it('should handle undefined arguments in tool calls', async () => {
      const { CallToolRequestSchema } = await import('@modelcontextprotocol/sdk/types.js')
      const handler = requestHandlers.get(CallToolRequestSchema)

      const request = {
        params: {
          name: 'test.tool',
        },
      }

      const result = await handler(request)

      expect(mockAggregator.routeToolCall).toHaveBeenCalledWith('test.tool', undefined)
    })

    it('should handle malformed notification params', () => {
      const notificationCallback = mockAggregator.onNotification.mock.calls[0][0]

      // Should not throw
      notificationCallback('test-mcp', 'notifications/message', null)
      notificationCallback('test-mcp', 'notifications/message', 'string')
      notificationCallback('test-mcp', 'notifications/message', 123)

      expect(mockServerInstance.sendLoggingMessage).not.toHaveBeenCalled()
    })
  })
})