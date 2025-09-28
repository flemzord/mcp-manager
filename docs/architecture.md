# Initial Architecture

This repository provides the CLI/daemon foundation for MCP Orchestrator, designed to evolve toward the capabilities.

## Components
- **Daemon (`src/daemon/`)**: long-running process exposing a local socket (`mcpd.sock`) and delegating MCP orchestration to the `ProcessManager`. Currently supports `ping` and `status` commands.
- **ProcessManager (`src/core/processManager.ts`)**: in-memory registry of MCP instances and daemon uptime calculation. It will later drive lifecycle operations, heartbeats, and supervision.
- **CLI (`src/cli/`)**: user-facing interface (binary `mcp`) built with Commander. The `status` and `watch` subcommands communicate with the daemon through IPC.
- **Shared types (`src/common/`)**: shared contracts (`MCPInstance`, IPC messages, application version) and platform-aware helpers for the socket path.

## Development Workflow
1. `npm run dev:daemon` starts the daemon via `tsx`.
2. `npm run dev:cli -- <command>` interacts with the daemon in development mode.
3. `npm run build` emits JavaScript into `dist/` (consumed by the `mcp` binary).
4. `npm test` runs the Vitest suite and `npm run lint` enforces ESLint checks.

This structure intentionally stays minimal so we can add process management, real-time events, and the plugin system without major refactors.
