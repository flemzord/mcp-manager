import type { ChildProcess } from 'node:child_process'
import type { Client } from '@modelcontextprotocol/sdk/client/index.js'
import type { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
// Type for JSON Schema (simplified for MCP use)

export interface WorkspaceProcessConfig {
  id: string
  command: string
  args: string[]
  env: Record<string, string>
  cwd?: string
  capabilities?: string[]
}

export interface MemberContext {
  id: string
  transport: StdioClientTransport
  client: Client
  process: ChildProcess | undefined
  manifest: MemberManifest
}

export interface MemberManifest {
  tools: Array<{
    name: string
    description?: string
    inputSchema?: Record<string, unknown>
  }>
  prompts: Array<{
    name: string
    description?: string
    arguments?: Array<{
      name: string
      description?: string
      required?: boolean
    }>
  }>
  resources: Array<{
    uri: string
    name?: string
    description?: string
    mimeType?: string
  }>
  capabilities?: {
    tools?: boolean
    prompts?: boolean
    resources?: boolean
    logging?: boolean
    sampling?: boolean
  }
}

export interface CombinedManifest {
  tools: Array<{
    name: string
    description?: string
    inputSchema?: Record<string, unknown>
    _meta?: {
      workspaceId: string
      originalMcpId: string
      originalName: string
    }
  }>
  prompts: Array<{
    name: string
    description?: string
    arguments?: Array<{
      name: string
      description?: string
      required?: boolean
    }>
    _meta?: {
      workspaceId: string
      originalMcpId: string
      originalName: string
    }
  }>
  resources: Array<{
    uri: string
    name?: string
    description?: string
    mimeType?: string
    _meta?: {
      workspaceId: string
      originalMcpId: string
    }
  }>
  capabilities: {
    tools?: boolean
    prompts?: boolean
    resources?: boolean
    logging?: boolean
    sampling?: boolean
  }
}
