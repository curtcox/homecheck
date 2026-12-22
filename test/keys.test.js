import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { createServer as tcp } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createServer } from 'node:tls';
import { parseSshKey, sshKey, tlsKey } from '../src/keys.js';

const dir = mkdtempSync(join(tmpdir(), 'homecheck-'));
const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));

test('reads the key of an expired, self-signed router certificate', async (t) => {
  const [key, cert] = [join(dir, 'tls.key'), join(dir, 'tls.crt')];
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=router', '-keyout', key, '-out', cert], { stdio: 'ignore' });
  const server = createServer({ key: readFileSync(key), cert: readFileSync(cert) });
  server.on('tlsClientError', () => {});
  const port = await listen(server);
  t.after(() => server.close());
  const der = new X509Certificate(readFileSync(cert)).publicKey.export({ type: 'spki', format: 'der' });
  const expected = `SHA256:${createHash('sha256').update(der).digest('base64').replaceAll('=', '')}`;
  assert.deepEqual(await tlsKey('127.0.0.1', port), { sha256: expected });
});

test('a port that is closed, silent or not TLS has no key', async (t) => {
  const silent = tcp(() => {});
  const plain = tcp((socket) => socket.end('HTTP/1.1 400 Bad Request\r\n\r\n').on('error', () => {}));
  const ports = [await listen(silent), await listen(plain)];
  t.after(() => [silent, plain].map((server) => server.close()));
  for (const port of [...ports, 1]) assert.equal(await tlsKey('127.0.0.1', port, 500), null);
});

test('an ssh key counts only once the router has signed with it', () => {
  const offered = 'debug1: Server host key: ssh-ed25519 SHA256:abc+/9\n';
  assert.equal(parseSshKey(offered), null);
  assert.deepEqual(parseSshKey(`${offered}debug1: SSH2_MSG_NEWKEYS received\n`), { type: 'ssh-ed25519', sha256: 'SHA256:abc+/9' });
});

const sshd = ['/usr/sbin/sshd', '/usr/bin/sshd'].find(existsSync);
test('reads the learned type of key from a real ssh server', { skip: !sshd && 'no sshd' }, async (t) => {
  const make = (type) => {
    const file = join(dir, `ssh-${type}`);
    execFileSync('ssh-keygen', ['-q', '-t', type, '-N', '', '-f', file]);
    return { file, sha256: execFileSync('ssh-keygen', ['-lf', file]).toString().split(' ')[1] };
  };
  const [ed25519, rsa] = [make('ed25519'), make('rsa')];
  const free = tcp();
  const port = await listen(free);
  await new Promise((resolve) => free.close(resolve));
  const server = spawn(sshd, ['-D', '-e', '-f', '/dev/null', '-p', String(port), '-o', 'ListenAddress=127.0.0.1', '-o', 'PidFile=none', '-h', ed25519.file, '-h', rsa.file]);
  let log = '';
  server.stderr.on('data', (chunk) => { log += chunk; });
  t.after(() => server.kill());
  for (let i = 0; i < 50 && !log.includes('listening') && server.exitCode === null; i += 1) await new Promise((resolve) => setTimeout(resolve, 100));
  if (server.exitCode !== null) return t.skip(`sshd did not start: ${log.trim()}`);
  assert.deepEqual(await sshKey('127.0.0.1', port), { type: 'ssh-ed25519', sha256: ed25519.sha256 });
  assert.deepEqual(await sshKey('127.0.0.1', port, 'ssh-rsa'), { type: 'ssh-rsa', sha256: rsa.sha256 });
});
