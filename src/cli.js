#!/usr/bin/env node
import { homedir, userInfo } from 'node:os';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { judge, routersBehind } from './judge.js';
import { gateway } from './network.js';
import { discover, observe } from './observe.js';
import { buildReport, remember } from './report.js';
import { run } from './run.js';
import { launchd, systemd } from './schedule.js';
import { directory, read, write } from './store.js';

const HELP = `homecheck: is this computer still behind the routers it knows?

  homecheck learn       Look at the routers, compare them with their labels, and accept them
  homecheck check       Print the verdict: home (exit 0), elsewhere (2) or unproved (3)
  homecheck report      Check, and give the report to the "send" command (exit 1 if it fails)
  homecheck schedule    Print the launchd or systemd job that reports every five minutes

Files are in ${directory()} (or HOMECHECK_DIR).
`;
const EXIT = { home: 0, elsewhere: 2, unproved: 3 };

const describe = ({ name, address, hop, mac, page, keys }) =>
  [
    `${name}: ${address}, hop ${hop}`,
    `  MAC address  ${mac ?? 'not visible from here'}`,
    ...(page ? [`  page         ${page}`] : []),
    ...keys.map(({ kind, port, type, sha256 }) => `  ${kind} port ${port}  ${type ? `${type} ` : ''}${sha256}`),
    ...(keys.length ? [] : ['  no management key: it cannot prove itself']),
  ].join('\n');

const all = ({ routers, alternates = [] }) => [...routers, ...alternates];

async function known() {
  const network = await read('network.json');
  if (!network?.routers?.length) throw new Error('nothing learned yet: run `homecheck learn`');
  return network;
}

async function learn() {
  // Accepting new routers is for whoever is at the machine, not for a script or a remote shell.
  if (!process.stdin.isTTY || process.env.SSH_CONNECTION)
    throw new Error('learn has to be run at this computer, in a terminal');
  const old = await read('network.json');
  const target = old?.target ?? '1.1.1.1';
  console.log('Looking at the routers…\n');
  const { routers, alternates, unrelated } = await discover(target);
  if (!routers.length) throw new Error('no router found: is this computer online?');
  if (old?.routers?.length) console.log(`Known now (baseline ${old.baseline}):\n${all(old).map(describe).join('\n')}\n`);
  console.log(`Found:\n${routers.map(describe).join('\n')}\n`);
  if (alternates.length)
    console.log(`Also nearest, on another connection to the same routers:\n${alternates.map(describe).join('\n')}\n`);
  for (const address of unrelated)
    console.log(`Left out: ${address}, on another connection, does not lead to the same routers.\n`);
  if (!routers[0].mac)
    console.log(`The nearest router's MAC address is not visible. On macOS, run this from Terminal itself.\n`);
  if (!routers.some(({ keys }) => keys.length))
    throw new Error('no router presents a key, so the verdict could never be "home". Turn on HTTPS or SSH management on one');
  const ask = createInterface({ input: process.stdin, output: process.stdout });
  try {
    for (const router of all({ routers, alternates })) router.name = (await ask.question(`Name for ${router.name} [${router.name}]: `)).trim() || router.name;
    const answer = await ask.question('\nDo these match the labels on your routers? Type "accept" to trust them: ');
    if (answer.trim() !== 'accept') throw new Error('not accepted; nothing changed');
  } finally {
    ask.close();
  }
  const baseline = (old?.baseline ?? 0) + 1;
  await write('network.json', { send: null, ...old, target, baseline, routers, alternates });
  console.log(`Saved as baseline ${baseline} in ${directory()}.`);
}

async function look() {
  const network = await known();
  const now = await gateway();
  const routers = routersBehind(network, now);
  return { network, result: judge(routers, { gateway: now, routers: await observe(routers, network.target) }) };
}

async function check() {
  const { result } = await look();
  console.log(result.verdict);
  for (const { router, problem } of result.faults) console.log(`  ${router}: ${problem}`);
  return EXIT[result.verdict];
}

async function report() {
  const { network, result } = await look();
  const { send, baseline } = network;
  if (!Array.isArray(send) || !send.length) throw new Error('no "send" command in network.json');
  const at = new Date().toISOString();
  const missed = await read('state.json');
  const input = `${JSON.stringify(buildReport({ baseline, result, at, missed }))}\n`;
  const { code, output } = await run(send, { input, timeoutMs: 30_000 });
  if (code === 0) {
    if (missed) await write('state.json', null);
    return 0;
  }
  await write('state.json', remember(missed, { at, ...result }));
  throw new Error(`the report was not sent (${code ?? 'could not run'}): ${output.trim().slice(0, 500)}`);
}

function schedule() {
  const job = {
    node: process.execPath,
    script: fileURLToPath(import.meta.url),
    path: process.env.PATH ?? '',
    user: userInfo().username,
    home: homedir(),
    dir: directory(),
  };
  console.log((process.platform === 'darwin' ? launchd : systemd)(job));
}

const commands = { learn, check, report, schedule };
const command = commands[process.argv[2]];
if (!command) {
  console.log(HELP);
  process.exitCode = process.argv[2] && process.argv[2] !== 'help' ? 1 : 0;
} else {
  try {
    process.exitCode = (await command()) ?? 0;
  } catch (error) {
    console.error(`homecheck: ${error.message}`);
    process.exitCode = 1;
  }
}
