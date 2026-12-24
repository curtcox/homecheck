import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildReport, remember } from '../src/report.js';
import { lastingNode, launchd, systemd, taskXml } from '../src/schedule.js';

const at = (minute) => new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString();
const home = { verdict: 'home', faults: [] };
const fault = { verdict: 'home', faults: [{ router: 'far', problem: 'not-answering' }] };

test('keeps what could not be sent for a day, counting repeats once', () => {
  let missed = null;
  for (const [minute, result] of [[0, home], [5, home], [10, fault]]) missed = remember(missed, { at: at(minute), ...result });
  assert.deepEqual(missed.entries, [
    { since: at(0), until: at(5), ...home },
    { since: at(10), until: at(10), ...fault },
  ]);
  assert.equal(remember(missed, { at: at(24 * 60 + 8), ...home }).entries.length, 2);
  assert.deepEqual(buildReport({ baseline: 2, result: home, at: at(15), missed }).missed, missed.entries);
  assert.ok(!('missed' in buildReport({ baseline: 2, result: home, at: at(15), missed: null })));
});

test('gives the report to the send command without addresses or keys, and keeps it when that fails', () => {
  const dir = mkdtempSync(join(tmpdir(), 'homecheck-'));
  const out = join(dir, 'sent');
  const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
  const report = (send) => {
    // 192.0.2.1 is reserved for documentation: no computer's gateway.
    const routers = [{ name: 'near', address: '192.0.2.1', hop: 1, mac: '02:00:00:00:00:01', keys: [] }];
    writeFileSync(join(dir, 'network.json'), JSON.stringify({ baseline: 3, target: '192.0.2.2', routers, send }));
    return spawnSync(process.execPath, [cli, 'report'], { env: { ...process.env, HOMECHECK_DIR: dir }, encoding: 'utf8' });
  };
  const node = (script) => [process.execPath, '-e', script];
  const failed = report(node('process.exit(1)'));
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /not sent/);
  if (process.platform !== 'win32') assert.equal(statSync(join(dir, 'state.json')).mode & 0o777, 0o600);
  assert.equal(report(node(`process.stdin.pipe(require('fs').createWriteStream(${JSON.stringify(out)}))`)).status, 0);
  const sent = readFileSync(out, 'utf8');
  assert.equal(JSON.parse(sent).baseline, 3);
  assert.equal(JSON.parse(sent).missed.length, 1);
  assert.doesNotMatch(sent, /192\.0\.2|02:00/);
  assert.equal(JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8')), null);
  const kept = JSON.parse(readFileSync(join(dir, 'sent.json'), 'utf8'));
  assert.equal(kept.jobAt, kept.at);
  assert.ok(!JSON.stringify(kept).includes('process.stdin'));
});

test('learning needs a person at a terminal', () => {
  const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
  const { status, stderr } = spawnSync(process.execPath, [cli, 'learn'], { input: 'accept\n', encoding: 'utf8' });
  assert.equal(status, 1);
  assert.match(stderr, /at this computer/);
});

test('the printed jobs escape their paths', () => {
  const job = { node: '/a & b/node', script: '/c d/cli.js', path: '/bin', user: 'me', home: '/h', dir: '/h/x' };
  assert.match(launchd(job), /<string>\/a &amp; b\/node<\/string>/);
  assert.match(launchd(job), /<key>UserName<\/key>\s*<string>me</);
  assert.match(systemd(job), /ExecStart="\/a & b\/node" "\/c d\/cli.js" "report"/);
  const task = taskXml({ ...job, user: 'PC\\me' });
  assert.match(task, /<Command>\/a &amp; b\/node<\/Command>\s*<Arguments>&quot;\/c d\/cli.js&quot; report</);
  assert.match(task, /<UserId>PC\\me</);
});

test("a job uses Homebrew's lasting link to Node, when it leads to the same one", () => {
  const cellar = '/opt/homebrew/Cellar/node@24/24.1.0/bin/node';
  assert.equal(lastingNode(cellar, () => cellar), '/opt/homebrew/opt/node@24/bin/node');
  assert.equal(lastingNode(cellar, (path) => path), cellar);
  assert.equal(lastingNode(cellar, () => { throw new Error('missing'); }), cellar);
  assert.equal(lastingNode('/usr/bin/node', () => 'x'), '/usr/bin/node');
});
