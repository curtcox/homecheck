/** The two things a job does: look and judge, and report the result. */
import { createHash } from 'node:crypto';
import { judge, routersBehind } from './judge.js';
import { gateway } from './network.js';
import { observe } from './observe.js';
import { buildReport, remember } from './report.js';
import { run } from './run.js';
import { read, write } from './store.js';

export async function known() {
  const network = await read('network.json');
  if (!network?.routers?.length) throw new Error('nothing learned yet: run `homecheck learn`');
  return network;
}

export async function look() {
  const network = await known();
  const now = await gateway();
  const routers = routersBehind(network, now);
  return { network, result: judge(routers, { gateway: now, routers: await observe(routers, network.target) }) };
}

/** Tells one "send" command from another without repeating it: it may hold a secret. */
export const sendId = (send) => createHash('sha256').update(JSON.stringify(send)).digest('hex').slice(0, 16);

/**
 * Check, and give the report to the "send" command. sent.json says when that last worked, and
 * when it last did for the job itself.
 */
export async function report({ by = 'job' } = {}) {
  const { network, result } = await look();
  const { send, baseline } = network;
  if (!Array.isArray(send) || !send.length) throw new Error('no "send" command in network.json');
  const at = new Date().toISOString();
  const missed = await read('state.json');
  const input = `${JSON.stringify(buildReport({ baseline, result, at, missed }))}\n`;
  const { code, output } = await run(send, { input, timeoutMs: 30_000 });
  if (code !== 0) {
    await write('state.json', remember(missed, { at, ...result }));
    throw new Error(`the report was not sent (${code ?? 'could not run'}): ${output.trim().slice(0, 500)}`);
  }
  if (missed) await write('state.json', null);
  const jobAt = by === 'job' ? at : (await read('sent.json'))?.jobAt;
  await write('sent.json', { at, jobAt, baseline, send: sendId(send), ...result });
  return result;
}
