# Initial Architecture

This repository provides the CLI/daemon foundation for MCP Orchestrator, now capable of launching, monitoring, and stopping MCP processes from a single binary interface.

## Components
- **Daemon (`src/daemon/`)**: long-running process exposing a local socket (`mcpd.sock`) and delegating orchestration to the `ProcessManager`. It now handles `ping`, `status`, `list`, `start`, and `stop` IPC commands.
- **ProcessManager (`src/core/processManager.ts`)**: lifecycle manager that spawns MCP processes, tracks heartbeats, updates status on exit, and coordinates graceful shutdown.
- **CLI (`src/cli/`)**: user-facing interface (binary `mcp`) built with Commander. Subcommands `status`, `list`, `start`, `stop`, and `watch` communicate with the daemon through IPC helpers.
- **Configuration store (`src/config/`)**: YAML-backed definitions persisted under `~/.config/mcp-orchestrator/config.yaml`. CLI subcommands (`mcp config ...`) manage stored MCP definitions that the daemon can start dynamically.
- **Plugin manager (`src/plugins/`)**: dynamic loader for user-defined extensions. Registered plugins (via `mcp plugin ...`) are initialized by the daemon, receive lifecycle hooks, and can react to orchestrator events.
- **Shared types (`src/common/`)**: shared contracts (`MCPInstance`, IPC messages, application version) and platform-aware helpers for the socket path.
- **Security (`src/security/token.ts`)**: daemon generates a shared token persisted alongside the config; the CLI automatically reads it so only local clients with filesystem access can issue IPC commands.

## Development Workflow
1. `npm run dev:daemon` starts the daemon via `tsx`.
2. `npm run dev:cli -- <command>` interacts with the daemon in development mode.
3. `npm run build` emits JavaScript into `dist/` (consumed by the `mcp` binary).
4. `npm test` runs the Vitest suite and `npm run lint` enforces ESLint checks.

This iteration introduces real MCP lifecycle management, event streaming for `mcp watch`, and persisted MCP definitions. The structure remains modular so real-time event streaming and the plugin system can be layered on without major refactors.
