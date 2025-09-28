import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { serveWorkspace, type WorkspaceServeOptions } from '../../src/workspace/serve.js'
import * as configStore from '../../src/config/configStore.js'

// Mock config store
vi.mock('../../src/config/configStore.js', () => ({
  getWorkspaceDefinition: vi.fn(),
  getMCPDefinition: vi.fn(),
}))

// Mock aggregator and server
vi.mock('../../src/workspace/aggregator.js', () => ({
  WorkspaceAggregator: vi.fn().mockImplementation(() => ({
    start: vi.fn().mockResolvedValue(undefined),
    shutdown: vi.fn().mockResolvedValue(undefined),
    getCombinedManifest: vi.fn().mockReturnValue({
      tools: [],
      prompts: [],
      resources: [],
      capabilities: {},
    }),
  })),
}))

vi.mock('../../src/workspace/server.js', () => ({
  WorkspaceServer: vi.fn().mockImplementation(() => ({
    start: vi.fn().mockResolvedValue(undefined),
    shutdown: vi.fn().mockResolvedValue(undefined),
  })),
}))

describe('serveWorkspace', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(process, 'exit').mockImplementation(() => undefined as never)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  describe('validation', () => {
    it('should throw error if workspace not found', async () => {
      vi.mocked(configStore.getWorkspaceDefinition).mockReturnValue(undefined)

      await expect(serveWorkspace('unknown')).rejects.toThrow('Workspace unknown not found')
    })

    it('should throw error if MCP member not found', async () => {
      vi.mocked(configStore.getWorkspaceDefinition).mockReturnValue({
        id: 'test',
        members: ['missing-mcp'],
        env: {},
        updatedAt: Date.now(),
      })
      vi.mocked(configStore.getMCPDefinition).mockReturnValue(undefined)

      await expect(serveWorkspace('test')).rejects.toThrow(
        'Missing MCP definitions for workspace test: missing-mcp'
      )
    })

    it('should throw error if workspace has no members', async () => {
      vi.mocked(configStore.getWorkspaceDefinition).mockReturnValue({
        id: 'test',
        members: [],
        env: {},
        updatedAt: Date.now(),
      })

      await expect(serveWorkspace('test')).rejects.toThrow(
        'Workspace test has no valid MCP members'
      )
    })
  })

  describe('dry run mode', () => {
    it('should output manifest and exit without starting servers', async () => {
      const consoleSpy = vi.spyOn(console, 'log')

      vi.mocked(configStore.getWorkspaceDefinition).mockReturnValue({
        id: 'test',
        members: ['mcp1'],
        env: { TEST_ENV: 'value' },
        updatedAt: Date.now(),
      })

      vi.mocked(configStore.getMCPDefinition).mockReturnValue({
        id: 'mcp1',
        command: 'echo',
        args: ['test'],
        env: {},
        cwd: undefined,
        heartbeatIntervalMs: 5000,
        stopSignal: 'SIGTERM',
        stopTimeoutMs: 5000,
        capabilities: [],
        updatedAt: Date.now(),
      })

      await serveWorkspace('test', { dryRun: true })

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('Dry run mode')
      )
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('"workspaceId": "test"')
      )

      // Verify servers were not started
      const { WorkspaceAggregator } = await import('../../src/workspace/aggregator.js')
      const { WorkspaceServer } = await import('../../src/workspace/server.js')

      // Verify servers were not started by checking that constructors were called
      // but start methods were never invoked
      expect(WorkspaceAggregator).toHaveBeenCalled()
      expect(WorkspaceServer).not.toHaveBeenCalled()
    })
  })

  describe('configuration conversion', () => {
    it('should add --client stdio flag to npx commands', async () => {
      vi.mocked(configStore.getWorkspaceDefinition).mockReturnValue({
        id: 'test',
        members: ['mcp1'],
        env: {},
        updatedAt: Date.now(),
      })

      vi.mocked(configStore.getMCPDefinition).mockReturnValue({
        id: 'mcp1',
        command: 'npx',
        args: ['@modelcontextprotocol/server-memory'],
        env: {},
        cwd: undefined,
        heartbeatIntervalMs: 5000,
        stopSignal: 'SIGTERM',
        stopTimeoutMs: 5000,
        capabilities: [],
        updatedAt: Date.now(),
      })

      await serveWorkspace('test', { dryRun: true })

      const consoleSpy = vi.mocked(console.log)
      const output = consoleSpy.mock.calls.find(call =>
        call[0]?.includes('"args"')
      )?.[0]

      expect(output).toContain('--client')
      expect(output).toContain('stdio')
    })

    it('should split command string into command and args', async () => {
      vi.mocked(configStore.getWorkspaceDefinition).mockReturnValue({
        id: 'test',
        members: ['mcp1'],
        env: {},
        updatedAt: Date.now(),
      })

      vi.mocked(configStore.getMCPDefinition).mockReturnValue({
        id: 'mcp1',
        command: 'node script.js --option',
        args: [],
        env: {},
        cwd: undefined,
        heartbeatIntervalMs: 5000,
        stopSignal: 'SIGTERM',
        stopTimeoutMs: 5000,
        capabilities: [],
        updatedAt: Date.now(),
      })

      await serveWorkspace('test', { dryRun: true })

      const consoleSpy = vi.mocked(console.log)
      const output = consoleSpy.mock.calls.find(call =>
        call[0]?.includes('"command"')
      )?.[0]

      expect(output).toContain('"command": "node"')
      expect(output).toContain('script.js')
      expect(output).toContain('--option')
    })
  })

  describe('environment variables', () => {
    it('should merge environment variables in correct order', async () => {
      vi.mocked(configStore.getWorkspaceDefinition).mockReturnValue({
        id: 'test',
        members: ['mcp1'],
        env: { WORKSPACE_VAR: 'workspace', SHARED: 'workspace' },
        updatedAt: Date.now(),
      })

      vi.mocked(configStore.getMCPDefinition).mockReturnValue({
        id: 'mcp1',
        command: 'echo',
        args: [],
        env: { MCP_VAR: 'mcp', SHARED: 'mcp' },
        cwd: undefined,
        heartbeatIntervalMs: 5000,
        stopSignal: 'SIGTERM',
        stopTimeoutMs: 5000,
        capabilities: [],
        updatedAt: Date.now(),
      })

      const options: WorkspaceServeOptions = {
        env: { RUNTIME_VAR: 'runtime', SHARED: 'runtime' },
        dryRun: true,
      }

      await serveWorkspace('test', options)

      const { WorkspaceAggregator } = await import('../../src/workspace/aggregator.js')
      const aggregatorCall = vi.mocked(WorkspaceAggregator).mock.calls[0]
      const configs = aggregatorCall[1]

      expect(configs[0].env).toEqual({
        WORKSPACE_VAR: 'workspace',
        MCP_VAR: 'mcp',
        RUNTIME_VAR: 'runtime',
        SHARED: 'runtime', // Runtime should override others
      })
    })
  })

  describe('signal handling', () => {
    it('should set up signal handlers', async () => {
      const processOnSpy = vi.spyOn(process, 'on')

      vi.mocked(configStore.getWorkspaceDefinition).mockReturnValue({
        id: 'test',
        members: ['mcp1'],
        env: {},
        updatedAt: Date.now(),
      })

      vi.mocked(configStore.getMCPDefinition).mockReturnValue({
        id: 'mcp1',
        command: 'echo',
        args: [],
        env: {},
        cwd: undefined,
        heartbeatIntervalMs: 5000,
        stopSignal: 'SIGTERM',
        stopTimeoutMs: 5000,
        capabilities: [],
        updatedAt: Date.now(),
      })

      // Mock the event loop to prevent actual server start
      const originalSetImmediate = global.setImmediate
      global.setImmediate = ((fn: Function) => {
        if (fn.name !== 'shutdown') {
          return originalSetImmediate(fn)
        }
      }) as any

      try {
        const promise = serveWorkspace('test')

        // Give it a moment to set up handlers
        await new Promise(resolve => setTimeout(resolve, 10))

        expect(processOnSpy).toHaveBeenCalledWith('SIGINT', expect.any(Function))
        expect(processOnSpy).toHaveBeenCalledWith('SIGTERM', expect.any(Function))
        expect(processOnSpy).toHaveBeenCalledWith('SIGHUP', expect.any(Function))
        expect(processOnSpy).toHaveBeenCalledWith('uncaughtException', expect.any(Function))
        expect(processOnSpy).toHaveBeenCalledWith('unhandledRejection', expect.any(Function))

        // Trigger shutdown to clean up
        const sigintHandler = processOnSpy.mock.calls.find(
          call => call[0] === 'SIGINT'
        )?.[1] as Function
        if (sigintHandler) {
          sigintHandler()
        }

        await promise.catch(() => {}) // Ignore any errors from shutdown
      } finally {
        global.setImmediate = originalSetImmediate
      }
    })
  })

  describe('convertToProcessConfig', () => {
    it('should handle command with spaces and no args', async () => {
      vi.mocked(configStore.getWorkspaceDefinition).mockReturnValue({
        id: 'test',
        members: ['mcp1'],
        env: {},
        updatedAt: Date.now(),
      })

      vi.mocked(configStore.getMCPDefinition).mockReturnValue({
        id: 'mcp1',
        command: 'node /path/to/script.js --option',
        args: [],
        env: {},
        cwd: undefined,
        heartbeatIntervalMs: 5000,
        stopSignal: 'SIGTERM',
        stopTimeoutMs: 5000,
        capabilities: [],
        updatedAt: Date.now(),
      })

      await serveWorkspace('test', { dryRun: true })

      const consoleSpy = vi.mocked(console.log)
      const output = consoleSpy.mock.calls.find(call =>
        call[0]?.includes('command')
      )?.[0]

      expect(output).toContain('"command": "node"')
      expect(output).toContain('/path/to/script.js')
      expect(output).toContain('--option')
      expect(output).toContain('--client')
      expect(output).toContain('stdio')
    })

    it('should not add --client flag when already present', async () => {
      vi.mocked(configStore.getWorkspaceDefinition).mockReturnValue({
        id: 'test',
        members: ['mcp1'],
        env: {},
        updatedAt: Date.now(),
      })

      vi.mocked(configStore.getMCPDefinition).mockReturnValue({
        id: 'mcp1',
        command: 'node',
        args: ['script.js', '--client', 'stdio'],
        env: {},
        cwd: undefined,
        heartbeatIntervalMs: 5000,
        stopSignal: 'SIGTERM',
        stopTimeoutMs: 5000,
        capabilities: [],
        updatedAt: Date.now(),
      })

      await serveWorkspace('test', { dryRun: true })

      const consoleSpy = vi.mocked(console.log)
      const output = consoleSpy.mock.calls.find(call =>
        call[0]?.includes('"args"')
      )?.[0]

      // Should only have one --client flag
      const clientCount = (output.match(/--client/g) || []).length
      expect(clientCount).toBe(1)
    })

    it('should add --client stdio for Python scripts', async () => {
      vi.mocked(configStore.getWorkspaceDefinition).mockReturnValue({
        id: 'test',
        members: ['mcp1'],
        env: {},
        updatedAt: Date.now(),
      })

      vi.mocked(configStore.getMCPDefinition).mockReturnValue({
        id: 'mcp1',
        command: 'python3',
        args: ['server.py'],
        env: {},
        cwd: undefined,
        heartbeatIntervalMs: 5000,
        stopSignal: 'SIGTERM',
        stopTimeoutMs: 5000,
        capabilities: [],
        updatedAt: Date.now(),
      })

      await serveWorkspace('test', { dryRun: true })

      const consoleSpy = vi.mocked(console.log)
      const output = consoleSpy.mock.calls.find(call =>
        call[0]?.includes('"args"')
      )?.[0]

      expect(output).toContain('server.py')
      expect(output).toContain('--client')
      expect(output).toContain('stdio')
    })

    it('should not add --client for stdio command', async () => {
      vi.mocked(configStore.getWorkspaceDefinition).mockReturnValue({
        id: 'test',
        members: ['mcp1'],
        env: {},
        updatedAt: Date.now(),
      })

      vi.mocked(configStore.getMCPDefinition).mockReturnValue({
        id: 'mcp1',
        command: 'stdio',
        args: [],
        env: {},
        cwd: undefined,
        heartbeatIntervalMs: 5000,
        stopSignal: 'SIGTERM',
        stopTimeoutMs: 5000,
        capabilities: [],
        updatedAt: Date.now(),
      })

      await serveWorkspace('test', { dryRun: true })

      const consoleSpy = vi.mocked(console.log)
      const output = consoleSpy.mock.calls.find(call =>
        call[0]?.includes('"args"')
      )?.[0]

      expect(output).not.toContain('--client')
    })

    it('should handle --client=stdio format', async () => {
      vi.mocked(configStore.getWorkspaceDefinition).mockReturnValue({
        id: 'test',
        members: ['mcp1'],
        env: {},
        updatedAt: Date.now(),
      })

      vi.mocked(configStore.getMCPDefinition).mockReturnValue({
        id: 'mcp1',
        command: 'node',
        args: ['script.js', '--client=stdio'],
        env: {},
        cwd: undefined,
        heartbeatIntervalMs: 5000,
        stopSignal: 'SIGTERM',
        stopTimeoutMs: 5000,
        capabilities: [],
        updatedAt: Date.now(),
      })

      await serveWorkspace('test', { dryRun: true })

      const consoleSpy = vi.mocked(console.log)
      const output = consoleSpy.mock.calls.find(call =>
        call[0]?.includes('"args"')
      )?.[0]

      // Should not add another --client flag
      const clientCount = (output.match(/--client/g) || []).length
      expect(clientCount).toBe(1)
    })

    it('should handle Ruby scripts', async () => {
      vi.mocked(configStore.getWorkspaceDefinition).mockReturnValue({
        id: 'test',
        members: ['mcp1'],
        env: {},
        updatedAt: Date.now(),
      })

      vi.mocked(configStore.getMCPDefinition).mockReturnValue({
        id: 'mcp1',
        command: 'ruby',
        args: ['server.rb'],
        env: {},
        cwd: undefined,
        heartbeatIntervalMs: 5000,
        stopSignal: 'SIGTERM',
        stopTimeoutMs: 5000,
        capabilities: [],
        updatedAt: Date.now(),
      })

      await serveWorkspace('test', { dryRun: true })

      const consoleSpy = vi.mocked(console.log)
      const output = consoleSpy.mock.calls.find(call =>
        call[0]?.includes('"args"')
      )?.[0]

      expect(output).toContain('server.rb')
      expect(output).toContain('--client')
      expect(output).toContain('stdio')
    })

    it('should preserve existing cwd', async () => {
      vi.mocked(configStore.getWorkspaceDefinition).mockReturnValue({
        id: 'test',
        members: ['mcp1'],
        env: {},
        updatedAt: Date.now(),
      })

      vi.mocked(configStore.getMCPDefinition).mockReturnValue({
        id: 'mcp1',
        command: 'node',
        args: ['script.js'],
        env: {},
        cwd: '/custom/working/directory',
        heartbeatIntervalMs: 5000,
        stopSignal: 'SIGTERM',
        stopTimeoutMs: 5000,
        capabilities: [],
        updatedAt: Date.now(),
      })

      await serveWorkspace('test', { dryRun: true })

      const { WorkspaceAggregator } = await import('../../src/workspace/aggregator.js')
      const aggregatorCall = vi.mocked(WorkspaceAggregator).mock.calls[0]
      const configs = aggregatorCall[1]

      expect(configs[0].cwd).toBe('/custom/working/directory')
    })

    it('should preserve capabilities', async () => {
      vi.mocked(configStore.getWorkspaceDefinition).mockReturnValue({
        id: 'test',
        members: ['mcp1'],
        env: {},
        updatedAt: Date.now(),
      })

      vi.mocked(configStore.getMCPDefinition).mockReturnValue({
        id: 'mcp1',
        command: 'node',
        args: ['script.js'],
        env: {},
        cwd: undefined,
        heartbeatIntervalMs: 5000,
        stopSignal: 'SIGTERM',
        stopTimeoutMs: 5000,
        capabilities: ['tools', 'prompts'],
        updatedAt: Date.now(),
      })

      await serveWorkspace('test', { dryRun: true })

      const { WorkspaceAggregator } = await import('../../src/workspace/aggregator.js')
      const aggregatorCall = vi.mocked(WorkspaceAggregator).mock.calls[0]
      const configs = aggregatorCall[1]

      expect(configs[0].capabilities).toEqual(['tools', 'prompts'])
    })
  })

  describe('startup', () => {
    it('should start aggregator and server in correct order', async () => {
      vi.mocked(configStore.getWorkspaceDefinition).mockReturnValue({
        id: 'test',
        members: ['mcp1'],
        env: {},
        updatedAt: Date.now(),
      })

      vi.mocked(configStore.getMCPDefinition).mockReturnValue({
        id: 'mcp1',
        command: 'echo',
        args: [],
        env: {},
        cwd: undefined,
        heartbeatIntervalMs: 5000,
        stopSignal: 'SIGTERM',
        stopTimeoutMs: 5000,
        capabilities: [],
        updatedAt: Date.now(),
      })

      const startOrder: string[] = []

      const { WorkspaceAggregator } = await import('../../src/workspace/aggregator.js')
      const { WorkspaceServer } = await import('../../src/workspace/server.js')

      vi.mocked(WorkspaceAggregator).mockImplementation(() => ({
        start: vi.fn().mockImplementation(async () => {
          startOrder.push('aggregator')
        }),
        shutdown: vi.fn(),
        getCombinedManifest: vi.fn(),
      }) as any)

      vi.mocked(WorkspaceServer).mockImplementation(() => ({
        start: vi.fn().mockImplementation(async () => {
          startOrder.push('server')
        }),
        shutdown: vi.fn(),
      }) as any)

      // Start the serve process
      const promise = serveWorkspace('test')

      // Wait a bit for startup
      await new Promise(resolve => setTimeout(resolve, 50))

      expect(startOrder).toEqual(['aggregator', 'server'])

      // Clean up by triggering shutdown
      process.emit('SIGINT', 'SIGINT')
      await promise.catch(() => {})
    })

    it('should handle startup errors', async () => {
      vi.mocked(configStore.getWorkspaceDefinition).mockReturnValue({
        id: 'test',
        members: ['mcp1'],
        env: {},
        updatedAt: Date.now(),
      })

      vi.mocked(configStore.getMCPDefinition).mockReturnValue({
        id: 'mcp1',
        command: 'echo',
        args: [],
        env: {},
        cwd: undefined,
        heartbeatIntervalMs: 5000,
        stopSignal: 'SIGTERM',
        stopTimeoutMs: 5000,
        capabilities: [],
        updatedAt: Date.now(),
      })

      const { WorkspaceAggregator } = await import('../../src/workspace/aggregator.js')

      vi.mocked(WorkspaceAggregator).mockImplementation(() => ({
        start: vi.fn().mockRejectedValue(new Error('Startup failed')),
        shutdown: vi.fn(),
        getCombinedManifest: vi.fn(),
      }) as any)

      const promise = serveWorkspace('test')

      // Wait for the error to be handled
      await new Promise(resolve => setTimeout(resolve, 50))

      expect(console.error).toHaveBeenCalledWith(
        expect.stringContaining('Failed to start'),
        expect.any(Error)
      )

      // Clean up
      await promise.catch(() => {})
    })
  })
})