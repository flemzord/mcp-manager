# Workspace Serve - MCP Aggregator

The `workspace serve` command allows you to serve multiple MCP servers as a single aggregated MCP endpoint via STDIO. This is particularly useful for tools like Cursor that can connect to MCP servers.

## Overview

The workspace aggregator:
- Starts all MCP members defined in a workspace
- Combines their tools, prompts, and resources into a single manifest
- Routes requests to the appropriate MCP member
- Handles notifications and logging from all members
- Manages lifecycle (startup/shutdown) of all MCPs

## Usage

### Basic Usage

```bash
# Serve a workspace named "dev"
mcp-manager workspace serve dev

# With additional environment variables
mcp-manager workspace serve dev --env API_KEY=xxx --env DEBUG=true

# Dry run to see what would be served
mcp-manager workspace serve dev --dry-run
```

### Configuration in Cursor

To use a workspace in Cursor, add it to your MCP configuration:

```json
{
  "mcpServers": {
    "dev-workspace": {
      "command": "mcp-manager",
      "args": ["workspace", "serve", "dev"]
    }
  }
}
```

Or with npx (if installed from npm):

```json
{
  "mcpServers": {
    "dev-workspace": {
      "command": "npx",
      "args": ["@flemzord/mcp-manager", "workspace", "serve", "dev"]
    }
  }
}
```

## How It Works

### 1. Workspace Definition

First, create MCP definitions:

```bash
# Add individual MCPs
mcp-manager mcp add memory \
  --command "npx" \
  --arg "@modelcontextprotocol/server-memory"

mcp-manager mcp add github \
  --command "npx" \
  --arg "@modelcontextprotocol/server-github" \
  --env GITHUB_TOKEN=$GITHUB_TOKEN

mcp-manager mcp add filesystem \
  --command "npx" \
  --arg "@modelcontextprotocol/server-filesystem" \
  --arg "/path/to/project"
```

Then create a workspace:

```bash
# Create workspace with members
mcp-manager workspace add dev \
  --description "Development workspace" \
  --member memory \
  --member github \
  --member filesystem
```

### 2. Tool Naming

Tools from each MCP are prefixed with the MCP ID to avoid conflicts:

- `memory` MCP with tool `create_entities` → `memory.create_entities`
- `github` MCP with tool `search_issues` → `github.search_issues`
- `filesystem` MCP with tool `read_file` → `filesystem.read_file`

### 3. Request Routing

When a client calls `memory.create_entities`, the aggregator:
1. Identifies the target MCP (`memory`)
2. Strips the prefix to get the original tool name (`create_entities`)
3. Routes the request to the memory MCP
4. Returns the response to the client

### 4. Notifications

Notifications from member MCPs are:
- Prefixed with the MCP ID for clarity
- Forwarded to the client as logging messages
- Tool/prompt/resource list changes trigger manifest updates

### 5. Lifecycle Management

- **Startup**: All MCPs are started in parallel when the workspace starts
- **Shutdown**: Graceful shutdown on SIGINT/SIGTERM, forceful after timeout
- **Error Handling**: If any MCP fails to start, the entire workspace fails

## Features

### Combined Capabilities

The workspace aggregator combines capabilities from all members:
- Tools from all MCPs are available
- Prompts from all MCPs are available
- Resources from all MCPs are available
- Logging is aggregated from all sources

### Auto STDIO Mode

The aggregator automatically adds `--client stdio` to MCP commands that don't specify a client mode, ensuring compatibility with the STDIO transport.

### Environment Variables

Environment variables are applied in this order (later overrides earlier):
1. Workspace-level environment variables
2. MCP-specific environment variables
3. Runtime overrides via `--env` flag

### Dry Run Mode

Use `--dry-run` to see what would be served without actually starting:

```bash
mcp-manager workspace serve dev --dry-run
```

This shows:
- Which MCPs would be started
- The combined manifest structure
- Environment variables that would be used

## Example Workflow

```bash
# 1. Setup MCPs
mcp-manager mcp add memory --command "npx" --arg "@modelcontextprotocol/server-memory"
mcp-manager mcp add github --command "npx" --arg "@modelcontextprotocol/server-github" --env GITHUB_TOKEN=$GITHUB_TOKEN

# 2. Create workspace
mcp-manager workspace add dev --member memory --member github

# 3. Test with dry run
mcp-manager workspace serve dev --dry-run

# 4. Serve the workspace
mcp-manager workspace serve dev

# 5. Configure in Cursor
# Add to your MCP configuration as shown above
```

## Troubleshooting

### MCP Not Starting

If an MCP fails to start:
- Check the error messages in stderr
- Verify the MCP command works standalone
- Ensure required environment variables are set
- Try running the MCP directly with `mcp-manager mcp run <id>`

### Tool Not Found

If tools aren't appearing:
- Check that the MCP supports the tools capability
- Verify the MCP started successfully
- Look for errors in the aggregator logs
- Use `--dry-run` to inspect the manifest

### Performance

For best performance:
- Keep the number of MCPs reasonable (5-10)
- Use local MCPs when possible
- Consider splitting large workspaces

## Advanced Usage

### Custom Working Directory

```bash
mcp-manager workspace serve dev --cwd /path/to/project
```

### Multiple Workspaces

You can define multiple workspaces for different contexts:

```bash
# Development workspace
mcp-manager workspace add dev --member memory --member filesystem --member github

# Support workspace
mcp-manager workspace add support --member slack --member jira --member docs

# Data workspace
mcp-manager workspace add data --member postgres --member redis --member elasticsearch
```

Then configure each in Cursor as needed.

## Implementation Details

The workspace aggregator:
- Uses the MCP SDK's Client for connecting to member MCPs via StdioClientTransport
- Uses the MCP SDK's Server for exposing the aggregated interface via StdioServerTransport
- Maintains a routing table mapping prefixed names to original MCP tools/prompts/resources
- Handles process lifecycle with proper signal handling (SIGINT, SIGTERM, SIGHUP)
- Provides comprehensive error reporting and logging with MCP ID prefixes
- Automatically updates manifest when member MCPs report changes
- Supports all standard MCP capabilities (tools, prompts, resources, logging)