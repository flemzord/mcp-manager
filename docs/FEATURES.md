# MCP Manager Features

## Core Features

### 🔧 MCP Management
Store, configure, and manage individual MCP server definitions:
- Add MCPs with custom commands, arguments, and environment variables
- List, show, update, and remove MCP definitions
- Test run MCPs directly with inherited STDIO
- Support for any MCP server (npm packages, local scripts, etc.)

### 📦 Workspace Management
Group multiple MCPs into logical workspaces:
- Create workspaces with multiple MCP members
- Interactive management UI for adding/removing members
- List workspaces and their members
- Run all MCPs in a workspace sequentially (for testing)
- Remove workspaces when no longer needed

### 🚀 Workspace Aggregation (NEW)
**The killer feature** - Serve multiple MCPs as a single aggregated endpoint:
- `workspace serve` command creates a unified MCP interface
- Combines tools, prompts, and resources from all member MCPs
- Automatic request routing to the appropriate MCP
- Tool namespacing prevents conflicts (e.g., `memory.store`, `github.search`)
- Perfect for Cursor/Claude integration - one connection, many capabilities

## Technical Features

### Configuration Management
- Platform-specific configuration storage
- YAML-based configuration for easy editing
- Automatic configuration migration
- Environment variable support at multiple levels

### Process Management
- Reliable STDIO transport for all MCPs
- Graceful shutdown handling
- Process lifecycle management
- Error recovery and reporting

### Developer Experience
- TypeScript with full type safety
- Comprehensive CLI with help for all commands
- Dry-run mode for testing configurations
- Interactive prompts for complex operations
- JSON output for scripting

## Integration Features

### Cursor/Claude Compatible
```json
{
  "mcpServers": {
    "workspace": {
      "command": "mcp-manager",
      "args": ["workspace", "serve", "dev"]
    }
  }
}
```

### NPM Package
- Published as `@flemzord/mcp-manager`
- Works with `npx` without installation
- Global installation via `npm install -g`

### Environment Variables
Three-level environment variable system:
1. MCP-level (specific to one MCP)
2. Workspace-level (shared by all MCPs)
3. Runtime-level (override for current session)

## Use Cases

### Development Workspace
Combine filesystem, GitHub, and memory MCPs for a complete dev environment:
```bash
mcp-manager workspace add dev \
  --member filesystem \
  --member github \
  --member memory
```

### Support Workspace
Aggregate communication and tracking tools:
```bash
mcp-manager workspace add support \
  --member slack \
  --member jira \
  --member docs
```

### Data Analysis Workspace
Unite database and analytics tools:
```bash
mcp-manager workspace add data \
  --member postgres \
  --member elasticsearch \
  --member jupyter
```

## Comparison with Alternatives

### vs Individual MCP Configurations
- **Before**: Configure each MCP separately in Cursor
- **After**: One configuration for all MCPs in a workspace

### vs Manual MCP Management
- **Before**: Manually track MCP commands and environments
- **After**: Centralized storage and management

### vs Static Configurations
- **Before**: Edit JSON files for each change
- **After**: Interactive CLI with validation

## Future Roadmap

Potential enhancements (not yet implemented):
- HTTP bridge for non-STDIO clients
- Auto-restart for crashed MCPs
- Watch mode for configuration changes
- MCP marketplace integration
- Cloud sync for configurations
- Team workspace sharing