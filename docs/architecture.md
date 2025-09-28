# Architecture

This repository provides the CLI foundation for MCP Manager, focused on lightweight configuration, workspace management, and MCP aggregation—no background daemon required.

## Components
- **CLI (`src/cli/`)**: single entry point (binary `mcp-manager`) to manage MCP definitions, workspaces, serve aggregated MCPs, and launch commands directly.
- **Configuration store (`src/config/`)**: YAML-backed definitions persisted platform-specifically:
  - macOS: `~/Library/Application Support/mcp-manager/config.yaml`
  - Linux: `~/.config/mcp-manager/config.yaml`
  - Windows: `%APPDATA%\mcp-manager\config.yaml`
- **Workspace aggregator (`src/workspace/`)**: serves multiple MCPs as a single aggregated endpoint via STDIO.
- **Shared types (`src/common/`)**: basic contracts reused across the CLI and configuration utilities.

## Development Workflow
1. `npm run dev -- <command>` executes the CLI in watch mode via `tsx`.
2. `npm run build` emits JavaScript into `dist/` (consumed by the `mcp` binary).
3. `npm test` runs the Vitest suite and `npm run lint` enforces formatting/rules.

## CLI Commands Overview

### MCP Management
- `mcp-manager mcp add <id> --command <cmd> [options]` - stores an MCP definition
- `mcp-manager mcp list` - lists all stored MCP definitions
- `mcp-manager mcp show <id>` - displays details of a specific MCP
- `mcp-manager mcp remove <id>` - removes an MCP definition
- `mcp-manager mcp run <id>` - executes the stored command with inherited STDIO

### Workspace Management
- `mcp-manager workspace add <name> --member <mcpId> [--member …]` - creates a workspace with specified MCPs
- `mcp-manager workspace list` - lists all workspaces
- `mcp-manager workspace show <name>` - displays workspace details
- `mcp-manager workspace manage [name]` - opens an interactive selector to add/remove MCPs
- `mcp-manager workspace members <name>` - lists current members of a workspace
- `mcp-manager workspace run <name>` - runs each MCP in sequence
- `mcp-manager workspace serve <name>` - **serves the workspace as a single aggregated MCP via STDIO**
- `mcp-manager workspace remove <name>` - removes a workspace

## Key Features

### Workspace Aggregation (New)
The `workspace serve` command is the core innovation that enables:
- **Single connection point** for multiple MCPs
- **Automatic request routing** to the appropriate MCP
- **Tool namespacing** to prevent conflicts (e.g., `memory.store`, `github.search_issues`)
- **Combined manifests** with all tools, prompts, and resources
- **Unified logging and notifications** from all member MCPs

This architecture keeps everything in a single executable while offering powerful workspace composition and aggregation capabilities.
