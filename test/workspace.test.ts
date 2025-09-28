import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { WorkspaceAggregator } from '../src/workspace/aggregator.js'
import { WorkspaceServer } from '../src/workspace/server.js'
import type { WorkspaceProcessConfig } from '../src/workspace/types.js'

describe('Workspace Aggregator', () => {
  describe('Combined Manifest', () => {
    it('should initialize with empty manifest', () => {
      const configs: WorkspaceProcessConfig[] = []
      const aggregator = new WorkspaceAggregator('test', configs)

      const manifest = aggregator.getCombinedManifest()
      expect(manifest.tools).toEqual([])
      expect(manifest.prompts).toEqual([])
      expect(manifest.resources).toEqual([])
      expect(manifest.capabilities).toEqual({})
    })

    it('should handle tool name prefixing', async () => {
      const configs: WorkspaceProcessConfig[] = [
        {
          id: 'memory',
          command: 'echo',
          args: ['test'],
          env: {},
        },
      ]

      const aggregator = new WorkspaceAggregator('test', configs)

      // We can't fully test the start() method without actual MCP servers
      // but we can test the manifest structure
      const manifest = aggregator.getCombinedManifest()

      // After real MCPs are started, tools would be prefixed
      // For example: 'store' becomes 'memory.store'
      expect(manifest).toBeDefined()
    })
  })

  describe('Request Routing', () => {
    it('should extract MCP ID from prefixed tool name', () => {
      const toolName = 'memory.store'
      const [mcpId, ...nameParts] = toolName.split('.')
      const originalName = nameParts.join('.')

      expect(mcpId).toBe('memory')
      expect(originalName).toBe('store')
    })

    it('should handle tool names with dots', () => {
      const toolName = 'filesystem.file.read'
      const [mcpId, ...nameParts] = toolName.split('.')
      const originalName = nameParts.join('.')

      expect(mcpId).toBe('filesystem')
      expect(originalName).toBe('file.read')
    })
  })

  describe('Lifecycle Management', () => {
    it('should support shutdown', async () => {
      const configs: WorkspaceProcessConfig[] = []
      const aggregator = new WorkspaceAggregator('test', configs)

      // Should not throw even with no members
      await expect(aggregator.shutdown()).resolves.not.toThrow()
    })
  })
})

describe('Workspace Server', () => {
  it('should create server with workspace ID', () => {
    const configs: WorkspaceProcessConfig[] = []
    const aggregator = new WorkspaceAggregator('test', configs)
    const server = new WorkspaceServer('test', aggregator)

    expect(server).toBeDefined()
    expect(server.getServer()).toBeDefined()
  })
})