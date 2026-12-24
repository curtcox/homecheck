/** `homecheck setup`: serve setup/ to this computer's browser, with fsrouter, until Ctrl-C. */
import { randomBytes } from 'node:crypto';
import { delimiter, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '../../vendor/fsrouter.mjs';

/** A password prompt waits for a person. */
const TIMEOUT_S = 300;
const TELLING = /^(warning|error|exec failed|timeout|\[)/;

/** Why setup cannot run here, or null. It accepts routers, so the rules of `learn` hold. */
export function refusal({ tty, env, uid, platform }) {
  if (!tty || env.SSH_CONNECTION) return 'setup has to be run at this computer, in a terminal';
  if (uid === 0) return 'run setup as yourself, not as root: the job runs as you, and asks when it needs more';
  if (platform === 'win32' && env.HOMECHECK_DIR) return 'on Windows the job always uses the default folder: unset HOMECHECK_DIR';
  return null;
}

export async function start() {
  const reason = refusal({ tty: process.stdin.isTTY, env: process.env, uid: process.getuid?.(), platform: process.platform });
  if (reason) throw new Error(reason);
  const token = randomBytes(24).toString('base64url');
  process.env.HOMECHECK_SETUP_TOKEN = token;
  // The handlers' `env node` has to find this Node: macOS may hide MAC addresses from another one.
  process.env.PATH = `${dirname(process.execPath)}${delimiter}${process.env.PATH ?? ''}`;
  const server = await serve({
    routeDir: fileURLToPath(new URL('../../setup', import.meta.url)),
    listen: '127.0.0.1:0',
    timeoutSeconds: TIMEOUT_S,
    log: (text) => TELLING.test(text) && console.error(text),
  });
  // After the #, so it is never sent, and printed rather than opened: other users can read arguments.
  console.log(`Open this link in a browser on this computer:\n\n  http://127.0.0.1:${server.port}/#${token}\n`);
  console.log('It works until you stop setup with Ctrl-C. The job keeps running without it.');
  await new Promise((stop) => {
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, stop);
  });
  await server.close();
}
