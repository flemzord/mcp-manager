import { describe, it, expect, vi } from 'vitest'
import {
  createDefinitionFromRequest,
  definitionToStartRequest,
} from '../../src/config/configStore.js'

describe('configStore', () => {
  describe('Conversion Functions', () => {
    describe('createDefinitionFromRequest', () => {
      it('should create definition from request', () => {
        const request = {
          id: 'test',
          name: 'Test MCP',
          version: '1.0.0',
          command: 'echo',
          args: ['hello'],
          env: { TEST: 'true' },
          cwd: '/test',
          heartbeatIntervalMs: 5000,
          stopSignal: 'SIGTERM' as const,
          stopTimeoutMs: 5000,
          capabilities: ['tools'],
        }

        const result = createDefinitionFromRequest(request)

        expect(result.id).toBe('test')
        expect(result.name).toBe('Test MCP')
        expect(result.version).toBe('1.0.0')
        expect(result.command).toBe('echo')
        expect(result.args).toEqual(['hello'])
        expect(result.updatedAt).toBeGreaterThan(0)
      })
    })

    describe('definitionToStartRequest', () => {
      it('should convert definition to start request', () => {
        const definition = {
          id: 'test',
          name: 'Test MCP',
          version: '1.0.0',
          command: 'echo',
          args: ['hello'],
          env: { TEST: 'true' },
          cwd: '/test',
          heartbeatIntervalMs: 5000,
          stopSignal: 'SIGTERM',
          stopTimeoutMs: 5000,
          capabilities: ['tools'],
          updatedAt: Date.now(),
        }

        const result = definitionToStartRequest(definition)

        expect(result.id).toBe('test')
        expect(result.name).toBe('Test MCP')
        expect(result.command).toBe('echo')
        expect(result.args).toEqual(['hello'])
      })
    })
  })

  // Note: Due to complex module caching and file system dependencies,
  // the full CRUD operations for MCP and Workspace definitions
  // would require integration tests rather than unit tests.
  // These conversion functions are the pure functions that can be
  // easily unit tested without side effects.
})