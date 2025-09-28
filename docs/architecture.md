# Initial Architecture

This repository provides the CLI foundation for MCP Orchestrator, now focused on lightweight configuration and workspace execution—no background daemon required.

## Components
- **CLI (`src/cli/`)**: single entry point (binary `mcp`) to manage MCP definitions, workspaces, and to launch commands directly.
- **Configuration store (`src/config/`)**: YAML-backed definitions persisted under `~/.config/mcp-orchestrator/config.yaml`. Subcommands (`mcp-manager mcp …`, `mcp-manager workspace …`) manipulate this file.
- **Shared types (`src/common/`)**: basic contracts reused across the CLI and configuration utilities.

## Development Workflow
1. `npm run dev -- <command>` executes the CLI in watch mode via `tsx`.
2. `npm run build` emits JavaScript into `dist/` (consumed by the `mcp` binary).
3. `npm test` runs the Vitest suite and `npm run lint` enforces formatting/rules.

## CLI Primer
- `mcp-manager mcp add <id> --command <cmd> [options]` stores an MCP definition.
- `mcp-manager mcp run <id>` executes the stored command with inherited STDIO.
- `mcp-manager workspace add <name> --member <mcpId> [--member …]` assemble un workspace initial.
- `mcp-manager workspace manage` ouvre un sélecteur interactif pour ajouter/enlever des MCP d’un workspace donné (et `workspace members` liste les membres actuels).
- `mcp-manager workspace run <name>` runs each MCP in sequence, optionally aborting on error or extending the environment.

This simplified architecture keeps everything in a single executable, mirroring flows like `claude mcp add` while still offering composable workspaces.
