import packageJson from '../../package.json' assert { type: 'json' };

export const VERSION: string = (packageJson as { version?: string }).version ?? '0.0.0-dev';
