// Runs the Next.js CLI as a child process and resolves with its exit code.
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const NEXT_BIN = resolve('node_modules', 'next', 'dist', 'bin', 'next');

export function runNext(args: string[], env: NodeJS.ProcessEnv): Promise<number> {
  return new Promise((done, reject) => {
    const child = spawn(process.execPath, [NEXT_BIN, ...args], { env, stdio: 'inherit' });
    const forward = (signal: NodeJS.Signals) => child.kill(signal);
    process.on('SIGINT', forward);
    process.on('SIGTERM', forward);
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      process.off('SIGINT', forward);
      process.off('SIGTERM', forward);
      done(code ?? (signal ? 1 : 0));
    });
  });
}
