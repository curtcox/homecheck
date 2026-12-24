#!/usr/bin/env node
import { createInterface } from 'node:readline/promises';
import { look, report } from './check.js';
import { jobText, thisJob } from './job.js';
import { accept, allRouters, describe, unusable } from './learn.js';
import { discover } from './observe.js';
import { directory, read } from './store.js';

const HELP = `homecheck: is this computer still behind the routers it knows?

  homecheck setup       Set everything up, step by step, in a browser on this computer
  homecheck learn       Look at the routers, compare them with their labels, and accept them
  homecheck check       Print the verdict: home (exit 0), elsewhere (2) or unproved (3)
  homecheck report      Check, and give the report to the "send" command (exit 1 if it fails)
  homecheck schedule    Print the launchd, systemd or Task Scheduler job that reports every five minutes

Files are in ${directory()} (or HOMECHECK_DIR).
`;
const EXIT = { home: 0, elsewhere: 2, unproved: 3 };

async function learn() {
  // Accepting new routers is for whoever is at the machine, not for a script or a remote shell.
  if (!process.stdin.isTTY || process.env.SSH_CONNECTION)
    throw new Error('learn has to be run at this computer, in a terminal');
  const old = await read('network.json');
  const target = old?.target ?? '1.1.1.1';
  console.log('Looking at the routers…\n');
  const found = await discover(target);
  const { routers, alternates, unrelated } = found;
  if (!routers.length) throw new Error(unusable(found));
  if (old?.routers?.length) console.log(`Known now (baseline ${old.baseline}):\n${allRouters(old).map(describe).join('\n')}\n`);
  console.log(`Found:\n${routers.map(describe).join('\n')}\n`);
  if (alternates.length)
    console.log(`Also nearest, on another connection to the same routers:\n${alternates.map(describe).join('\n')}\n`);
  for (const address of unrelated)
    console.log(`Left out: ${address}, on another connection, does not lead to the same routers.\n`);
  if (!routers[0].mac)
    console.log(`The nearest router's MAC address is not visible. On macOS, run this from Terminal itself, with a Node from nodejs.org.\n`);
  const reason = unusable(found);
  if (reason) throw new Error(reason);
  const ask = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const names = [];
    for (const { name } of allRouters(found)) names.push(await ask.question(`Name for ${name} [${name}]: `));
    const answer = await ask.question('\nDo these match the labels on your routers? Type "accept" to trust them: ');
    if (answer.trim() !== 'accept') throw new Error('not accepted; nothing changed');
    console.log(`Saved as baseline ${await accept({ target, ...found }, names)} in ${directory()}.`);
  } finally {
    ask.close();
  }
}

async function check() {
  const { result } = await look();
  console.log(result.verdict);
  for (const { router, problem } of result.faults) console.log(`  ${router}: ${problem}`);
  return EXIT[result.verdict];
}

async function schedule() {
  if (process.platform === 'win32' && process.env.HOMECHECK_DIR)
    throw new Error('on Windows the job always uses the default folder: unset HOMECHECK_DIR');
  console.log(jobText(thisJob()));
}

const commands = {
  learn,
  check,
  schedule,
  report: async () => {
    await report();
  },
  setup: async () => (await import('./setup/start.js')).start(),
};
const command = Object.hasOwn(commands, process.argv[2] ?? '') ? commands[process.argv[2]] : null;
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
