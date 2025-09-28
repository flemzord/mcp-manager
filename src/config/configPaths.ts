import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const APP_DIR_NAME = 'mcp-orchestrator'
const CONFIG_FILE_NAME = 'config.yaml'

export function resolveConfigFilePath(): string {
  const explicitPath = process.env.MCP_CONFIG_PATH
  if (explicitPath && explicitPath.trim().length > 0) {
    return explicitPath
  }

  const xdg = process.env.XDG_CONFIG_HOME
  if (xdg && xdg.trim().length > 0) {
    return join(xdg, APP_DIR_NAME, CONFIG_FILE_NAME)
  }

  return join(homedir(), '.config', APP_DIR_NAME, CONFIG_FILE_NAME)
}

export function resolveConfigDir(): string {
  return dirname(resolveConfigFilePath())
}
