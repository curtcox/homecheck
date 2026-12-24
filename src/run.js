/** Run a system command: its output and exit code, never an exception. */
import { spawn } from 'node:child_process';

/**
 * @param {string[]} argv
 * @param {{ timeoutMs?: number, input?: string, until?: RegExp, env?: object }} [options] `until` stops the
 *   command as soon as its output matches.
 */
export function run(argv, { timeoutMs = 10_000, input, until, env = {} } = {}) {
  return new Promise((resolve) => {
    const child = spawn(argv[0], argv.slice(1), {
      env: { ...process.env, LC_ALL: 'C', ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let output = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    const collect = (chunk) => {
      output += chunk;
      if (until?.test(output)) child.kill('SIGKILL');
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ code: null, output: error.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, output });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input ?? '');
  });
}
