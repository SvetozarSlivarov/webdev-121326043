import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

export function resolveCommand(command, args) {
  if (process.platform === 'win32' && command === 'npm') {
    const npm =
      process.env.npm_execpath ?? join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
    if (existsSync(npm)) return [process.execPath, [npm, ...args]];
  }
  return [command, args];
}
