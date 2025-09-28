import { randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { resolveConfigDir } from '../config/configPaths.js'

const TOKEN_FILE_NAME = 'daemon.token'

export function ensureDaemonToken(): string {
  const directory = resolveConfigDir()
  mkdirSync(directory, { recursive: true })
  const filePath = join(directory, TOKEN_FILE_NAME)
  if (existsSync(filePath)) {
    return readFileSync(filePath, 'utf8').trim()
  }
  const token = randomBytes(32).toString('hex')
  writeFileSync(filePath, `${token}\n`, { encoding: 'utf8', mode: 0o600 })
  try {
    chmodSync(filePath, 0o600)
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code !== 'ENOTSUP') {
      console.warn('[security] Unable to set strict permissions on daemon token file:', error)
    }
  }
  return token
}

export function readClientToken(): string | undefined {
  try {
    const filePath = join(resolveConfigDir(), TOKEN_FILE_NAME)
    if (!existsSync(filePath)) {
      return undefined
    }
    return readFileSync(filePath, 'utf8').trim()
  } catch {
    return undefined
  }
}
