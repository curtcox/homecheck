/** What each button does. An action returns what to say, or throws with why it failed. */
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { look, report } from '../check.js';
import { thisJob } from '../job.js';
import { accept, allRouters, unusable } from '../learn.js';
import { discover } from '../observe.js';
import { directory, read, write } from '../store.js';
import { readSetup, saveSetup } from './facts.js';
import { SYSTEMS } from './system.js';

const idOf = (found) => createHash('sha256').update(JSON.stringify(found)).digest('hex');
const APPEND = "process.stdin.pipe(require('fs').createWriteStream(process.argv[1],{flags:'a',mode:0o600}))";

/** The command for where reports should go. */
export function sendCommand({ kind, value } = {}, node = thisJob().node, dir = directory()) {
  if (kind === 'file') return [node, '-e', APPEND, join(dir, 'reports.jsonl')];
  if (typeof value !== 'string') throw new Error('Say where reports should go.');
  if (kind === 'url') {
    const url = URL.parse(value.trim());
    if (url?.protocol !== 'https:') throw new Error('The address has to start with https://');
    return ['curl', '-sS', '--fail', '--max-time', '20', '-H', 'Content-Type: application/json', '--data-binary', '@-', url.href];
  }
  if (kind !== 'command') throw new Error('Say where reports should go.');
  let argv = null;
  try {
    argv = JSON.parse(value);
  } catch {}
  if (!Array.isArray(argv) || !argv.length || !argv.every((part) => typeof part === 'string' && part) )
    throw new Error('Write the command as a JSON list of texts, like ["curl", "--fail", "https://example.com"].');
  return argv;
}

const install = async () => {
  await SYSTEMS[process.platform].install(thisJob());
  await saveSetup({ installedAt: Date.now() });
  return 'The job is installed.';
};

export const RUN = {
  async look() {
    const target = (await read('network.json'))?.target ?? '1.1.1.1';
    const found = await discover(target);
    const reason = unusable(found);
    if (reason) throw new Error(`${reason[0].toUpperCase()}${reason.slice(1)}.`);
    const seen = { target, ...found };
    await saveSetup({ found: { at: new Date().toISOString(), id: idOf(seen), ...seen } });
    return `Found ${allRouters(found).length} routers. Compare them with their labels.`;
  },

  /** Only what was shown can be accepted: `id` names it. */
  async accept({ id, names, word } = {}) {
    const { found } = await readSetup();
    if (!found || found.id !== id) throw new Error('Look at the routers again: these are not the ones shown last.');
    if (word?.trim() !== 'accept') throw new Error('Type "accept" to trust these routers.');
    if (!Array.isArray(names) || !names.every((name) => typeof name === 'string' && name.length <= 40))
      throw new Error('A router name can have up to 40 characters.');
    const baseline = await accept(found, names);
    await saveSetup({ found: null });
    return `Saved as baseline ${baseline}.`;
  },

  async check() {
    const { network, result } = await look();
    await saveSetup({ check: { at: new Date().toISOString(), baseline: network.baseline, ...result } });
    return `The verdict is "${result.verdict}".`;
  },

  async send(input) {
    const send = sendCommand(input);
    await write('network.json', { ...(await read('network.json')), send });
    return 'Saved. Send one report to try it.';
  },

  async try() {
    const { verdict } = await report({ by: 'setup' });
    return `The report was sent. It said "${verdict}".`;
  },

  install,
  async start() {
    await SYSTEMS.linux.start();
    return 'The timer is on.';
  },
  async linger() {
    await SYSTEMS.linux.linger();
    return 'It keeps running when you are signed out.';
  },
};
