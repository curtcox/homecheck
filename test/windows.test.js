/** What only a real Windows can show. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { isIPv4 } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { jobText, thisJob } from '../src/job.js';
import { gateway, routes } from '../src/network.js';

const skip = process.platform !== 'win32' && 'needs Windows';

test('finds the gateway', { skip }, async () => {
  const address = await gateway();
  assert.ok(isIPv4(address), String(address));
  assert.equal((await routes())[0].address, address);
});

test('Task Scheduler takes the task', { skip: skip || (!process.env.CI && 'installs a task: only on CI') }, () => {
  const file = join(mkdtempSync(join(tmpdir(), 'homecheck-')), 'task.xml');
  writeFileSync(file, `\ufeff${jobText(thisJob())}`, 'utf16le');
  const schtasks = (...args) => spawnSync('schtasks', [...args, '/TN', 'homecheck-test'], { encoding: 'utf8' });
  const made = schtasks('/Create', '/XML', file);
  assert.equal(made.status, 0, made.stderr);
  assert.equal(schtasks('/Delete', '/F').status, 0);
});
