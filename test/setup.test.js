import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { sendCommand } from '../src/setup/actions.js';
import { isReporting, latestVerdict } from '../src/setup/facts.js';
import { trusted } from '../src/setup/handler.js';
import { ACTIONS, allowed, locate, MACHINES, view } from '../src/setup/machine.js';
import { refusal } from '../src/setup/start.js';
import { appleScript, macScript, SYSTEMS, windowsScript } from '../src/setup/system.js';
import { RUN } from '../src/setup/actions.js';
import { serve } from '../vendor/fsrouter.mjs';

const windows = process.platform === 'win32';
const root = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const nothing = (platform) => ({
  platform, tools: [{ name: 'ip', ok: false, needed: true, help: 'Install it.' }], baseline: null, found: null, verdict: null, send: null, tried: false,
  job: { installed: false, started: false, lingers: false, other: false }, reporting: false, commands: {},
});
/** Everything that happens on the way, in order; a system skips what it does not have. */
const HAPPENS = [
  { tools: [{ name: 'ssh', ok: false, needed: false, help: '' }] },
  { baseline: 1 },
  { verdict: { verdict: 'home', faults: [] } },
  { send: ['send'] },
  { tried: true },
  { job: { installed: true, started: false, lingers: false, other: false } },
  { job: { installed: true, started: true, lingers: false, other: false } },
  { job: { installed: true, started: true, lingers: true, other: false } },
  { reporting: true },
];

test('each system goes from nothing to running, one state after another', () => {
  for (const [platform, { states, start }] of Object.entries(MACHINES)) {
    let facts = nothing(platform);
    const been = [locate(facts).current];
    for (const change of HAPPENS) {
      facts = { ...facts, ...change };
      const { current } = locate(facts);
      if (current !== been.at(-1)) been.push(current);
    }
    assert.equal(been[0], start);
    assert.deepEqual(been.filter((id) => !(platform === 'win32' && id.endsWith('.start'))), Object.keys(states));
    assert.ok(states[been.at(-1)].final);
  }
  assert.equal(locate(nothing('plan9')), null);
  assert.deepEqual(view(nothing('plan9')).states, []);
});

test('what stops working leads back to the step that mends it', () => {
  const running = HAPPENS.reduce((facts, change) => ({ ...facts, ...change }), nothing('linux'));
  const at = (change) => locate({ ...running, ...change }).current;
  assert.equal(at({}), 'linux.running');
  assert.equal(at({ reporting: false }), 'linux.reporting');
  assert.equal(at({ verdict: { verdict: 'elsewhere', faults: [] } }), 'linux.home');
  assert.equal(at({ job: { ...running.job, started: false } }), 'linux.start');
});

test('actions run in order: the current step or one already done', () => {
  const facts = { ...nothing('darwin'), ...HAPPENS[0], ...HAPPENS[1] };
  assert.ok(allowed(facts, 'check') && allowed(facts, 'look'));
  for (const later of ['send', 'try', 'install', 'nonsense']) assert.ok(!allowed(facts, later));
});

test('every action a state names exists, with its route and its system part', () => {
  const routes = readdirSync(root('setup/api')).filter((name) => name !== 'state');
  assert.deepEqual(routes.sort(), Object.keys(ACTIONS).sort());
  assert.deepEqual(Object.keys(RUN).sort(), Object.keys(ACTIONS).sort());
  for (const name of routes) {
    const file = root(`setup/api/${name}/POST`);
    assert.match(readFileSync(file, 'utf8'), new RegExp(`^#!/usr/bin/env node\\r?\\n[^]*handle\\('${name}'\\)`));
    if (!windows) assert.ok(statSync(file).mode & 0o100, `${name} is not executable`);
  }
  for (const [platform, { states }] of Object.entries(MACHINES))
    for (const action of new Set(Object.values(states).flatMap(({ actions }) => actions))) {
      assert.ok(ACTIONS[action]);
      if (['install', 'start', 'linger'].includes(action)) assert.equal(typeof SYSTEMS[platform][action], 'function');
    }
});

test('the newest verdict on the routers known now counts', () => {
  const check = { at: '2026-01-01T00:00:00Z', baseline: 2, verdict: 'home', faults: [] };
  const sent = { at: '2026-01-01T00:05:00Z', baseline: 2, verdict: 'elsewhere', faults: [] };
  assert.equal(latestVerdict(2, [check, sent]).verdict, 'elsewhere');
  assert.equal(latestVerdict(2, [check, null]).verdict, 'home');
  assert.equal(latestVerdict(3, [check, sent]), null);
});

test('the job reports only by a report of its own, new and after it was installed', () => {
  const now = Date.parse('2026-01-01T01:00:00Z');
  const job = { started: true, since: now - 10 * 60_000 };
  const at = (minutes) => ({ jobAt: new Date(now - minutes * 60_000).toISOString() });
  assert.ok(isReporting(at(5), job, now));
  assert.ok(!isReporting(at(12), job, now));
  assert.ok(!isReporting(at(20), { ...job, since: 0 }, now));
  assert.ok(!isReporting({ at: at(1).jobAt }, job, now));
  assert.ok(!isReporting(at(5), { ...job, started: false }, now));
  assert.ok(!isReporting(null, job, now));
});

test('makes a send command, and refuses what is not one', () => {
  assert.equal(sendCommand({ kind: 'url', value: ' https://example.com/report ' }).at(-1), 'https://example.com/report');
  assert.deepEqual(sendCommand({ kind: 'command', value: '["a","b c"]' }), ['a', 'b c']);
  for (const wrong of [undefined, {}, { kind: 'url', value: 'http://example.com' }, { kind: 'url', value: '-o x' }, { kind: 'command', value: 'rm x' }, { kind: 'command', value: '[]' }, { kind: 'command', value: '[1]' }])
    assert.throws(() => sendCommand(wrong));
  const dir = mkdtempSync(join(tmpdir(), 'homecheck-'));
  const [command, ...args] = sendCommand({ kind: 'file' }, process.execPath, dir);
  for (const input of ['{"a":1}\n', '{"a":2}\n']) assert.equal(spawnSync(command, args, { input }).status, 0);
  assert.equal(readFileSync(join(dir, 'reports.jsonl'), 'utf8'), '{"a":1}\n{"a":2}\n');
});

test('setup is for a person at this computer, as themself', () => {
  const here = { tty: true, env: {}, uid: 501, platform: 'darwin' };
  assert.equal(refusal(here), null);
  assert.equal(refusal({ ...here, uid: undefined, platform: 'win32' }), null);
  for (const change of [{ tty: false }, { env: { SSH_CONNECTION: 'x' } }, { uid: 0 }, { platform: 'win32', env: { HOMECHECK_DIR: 'x' } }])
    assert.equal(typeof refusal({ ...here, ...change }), 'string');
});

test('the Mac installer writes the job exactly, whatever is in it', { skip: windows && 'needs sh' }, () => {
  const plist = `<string>/a 'b' "c" $(touch x) \\ é</string>\n`;
  const file = join(mkdtempSync(join(tmpdir(), 'homecheck-')), "it's.plist");
  const script = macScript(plist, file);
  // As it is, but for what needs root or a Mac.
  const harmless = script.replace(/^.*(chown|launchctl).*$/gm, ':').replace('/usr/bin/base64 -D', 'openssl base64 -d -A');
  assert.equal(spawnSync('sh', ['-c', harmless], { encoding: 'utf8' }).status, 0);
  assert.equal(readFileSync(file, 'utf8'), plist);
  assert.doesNotMatch(appleScript(script).slice(17, -100), /[^\\]"/);
});

test('the Windows installer carries the whole task', () => {
  const xml = '<Task>é "x"</Task>';
  const decode = (text) => Buffer.from(text, 'base64').toString('utf16le');
  const inner = decode(windowsScript(xml).match(/-EncodedCommand ([\w+/=]+)/)[1]);
  assert.equal(decode(inner.match(/FromBase64String\('([^']+)'/)[1]), xml);
});

test('only the page from the printed link is trusted', () => {
  const env = { HOMECHECK_SETUP_TOKEN: 'secret', HTTP_X_HOMECHECK_TOKEN: 'secret', HTTP_HOST: '127.0.0.1:5', SERVER_PORT: '5' };
  assert.ok(trusted(env));
  assert.ok(trusted({ ...env, HTTP_ORIGIN: 'http://127.0.0.1:5' }));
  for (const change of [{ HTTP_X_HOMECHECK_TOKEN: 'secreT' }, { HTTP_X_HOMECHECK_TOKEN: undefined }, { HTTP_HOST: 'example.com:5' }, { HTTP_ORIGIN: 'https://example.com' }, { HTTP_ORIGIN: 'null' }, { HOMECHECK_SETUP_TOKEN: '', HTTP_X_HOMECHECK_TOKEN: '' }])
    assert.ok(!trusted({ ...env, ...change }));
});

test('the served app: state, refusals, and nothing out of order', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'homecheck-'));
  Object.assign(process.env, { HOMECHECK_DIR: dir, HOMECHECK_SETUP_TOKEN: 'secret' });
  const server = await serve({ routeDir: root('setup'), listen: '127.0.0.1:0', log: () => {} });
  t.after(() => server.close());
  const ask = async (path, { token = 'secret', body, headers } = {}) => {
    const response = await fetch(`http://127.0.0.1:${server.port}${path}`, { method: body ? 'POST' : 'GET', headers: { 'X-Homecheck-Token': token, ...headers }, body });
    return { status: response.status, type: response.headers.get('content-type'), text: await response.text() };
  };
  const page = await ask('/');
  assert.match(page.type, /text\/html/);
  assert.match(page.text, /Content-Security-Policy/);
  const { status, text } = await ask('/api/state');
  assert.equal(status, 200);
  assert.ok(JSON.parse(text).state.states.length >= 7);
  assert.equal((await ask('/api/check')).status, 405);

  const stranger = await ask('/api/send', { token: 'guess', body: '{}' });
  assert.equal(stranger.status, 400);
  assert.deepEqual(Object.keys(JSON.parse(stranger.text)).sort(), ['error', 'stranger']);
  const early = await ask('/api/send', { body: '{"kind":"file"}' });
  assert.equal(early.status, 400);
  assert.match(JSON.parse(early.text).error, /earlier step/);
  // Routers that were never shown cannot be accepted. On a CI runner a tool may be missing first.
  assert.match(JSON.parse((await ask('/api/accept', { body: '{"id":"x","word":"accept","names":[]}' })).text).error, /Look at the routers|earlier step/);
  assert.deepEqual(readdirSync(dir), []);

  // 192.0.2.1 is reserved for documentation: no computer's gateway.
  const found = { at: new Date().toISOString(), id: 'shown', target: '192.0.2.2', unrelated: [], alternates: [], routers: [{ name: 'router 1', address: '192.0.2.1', hop: 1, keys: [{ kind: 'ssh', port: 22, sha256: 'A' }] }] };
  writeFileSync(join(dir, 'setup.json'), JSON.stringify({ found }));
  if (JSON.parse((await ask('/api/state')).text).state.current.endsWith('.tools')) return;
  const accept = (more) => ask('/api/accept', { body: JSON.stringify({ id: 'shown', names: ['door'], word: 'accept', ...more }) });
  assert.equal((await accept({ word: 'yes' })).status, 400);
  assert.equal((await accept({ id: 'other' })).status, 400);
  const { said, state } = JSON.parse((await accept({})).text);
  assert.equal(said, 'Saved as baseline 1.');
  assert.match(state.current, /\.home$/);
  assert.equal(JSON.parse(readFileSync(join(dir, 'network.json'), 'utf8')).routers[0].name, 'door');
});

test('setup refuses to start without a terminal', () => {
  const { status, stderr } = spawnSync(process.execPath, [root('src/cli.js'), 'setup'], { encoding: 'utf8', input: '' });
  assert.equal(status, 1);
  assert.match(stderr, /at this computer/);
});
