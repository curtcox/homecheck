/** What this computer shows about how far it is. Quick: the routers are looked at only by actions. */
import { sendId } from '../check.js';
import { thisJob } from '../job.js';
import { run } from '../run.js';
import { read, write } from '../store.js';
import { SYSTEMS } from './system.js';

const FRESH_MS = 15 * 60 * 1000;
const FOUND_MS = 15 * 60 * 1000;
const OPTIONAL = [
  { name: 'ssh', argv: ['ssh', '-V'], needed: false, help: 'homecheck works without it, but cannot read the SSH key of a router.' },
];

/** setup.json keeps what an action found out: the routers looked at, the last check, the install. */
export const readSetup = async () => (await read('setup.json')) ?? {};
export const saveSetup = async (changes) => write('setup.json', { ...(await readSetup()), ...changes });

/** The newest verdict on the routers known now, from a check here or a report. */
export function latestVerdict(baseline, checks) {
  const [last] = checks.filter((check) => check && check.baseline === baseline).sort((a, b) => (a.at < b.at ? 1 : -1));
  return last ? { verdict: last.verdict, faults: last.faults } : null;
}

/** The job itself has reported since it was installed, and lately. */
export const isReporting = (sent, job, now) =>
  Boolean(sent?.jobAt) && job.started && Date.parse(sent.jobAt) > Math.max(job.since, now - FRESH_MS);

async function lookForTools(tools) {
  const all = [...tools, ...OPTIONAL];
  return Promise.all(
    all.map(async ({ argv, ...tool }) => ({ ...tool, ok: (await run(argv, { timeoutMs: 5000 })).code === 0 })),
  );
}

/** @returns {Promise<import('./machine.js').Facts>} */
export async function facts(now = Date.now()) {
  const { platform } = process;
  const system = SYSTEMS[platform];
  if (!system) return { platform };
  const job = thisJob();
  const [network, sent, setup, tools] = await Promise.all([read('network.json'), read('sent.json'), readSetup(), lookForTools(system.tools)]);
  const state = await system.job(job, setup.installedAt);
  const baseline = network?.routers?.length ? network.baseline : null;
  const send = Array.isArray(network?.send) && network.send.length ? network.send : null;
  const found = setup.found && Date.parse(setup.found.at) > now - FOUND_MS ? setup.found : null;
  const cli = `"${job.node}" "${job.script}"`;
  return {
    platform,
    tools,
    baseline,
    found,
    verdict: baseline === null ? null : latestVerdict(baseline, [setup.check, sent]),
    send,
    tried: Boolean(send && sent && sent.send === sendId(send)),
    job: state,
    reporting: isReporting(sent, state, now),
    commands: { check: [`${cli} check`], try: [`${cli} report`], ...system.commands(job) },
  };
}
