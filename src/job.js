/** The facts of this computer that its job needs, and the job as text for `homecheck schedule`. */
import { homedir, userInfo } from 'node:os';
import { fileURLToPath } from 'node:url';
import { lastingNode, launchd, systemd, taskXml } from './schedule.js';
import { directory } from './store.js';

export const thisJob = () => ({
  node: lastingNode(process.execPath),
  script: fileURLToPath(new URL('./cli.js', import.meta.url)),
  path: process.env.PATH ?? '',
  user: process.platform === 'win32' ? `${process.env.USERDOMAIN}\\${userInfo().username}` : userInfo().username,
  home: homedir(),
  dir: directory(),
});

export const jobText = (job, platform = process.platform) =>
  ({ darwin: launchd, win32: taskXml })[platform]?.(job) ?? systemd(job);
