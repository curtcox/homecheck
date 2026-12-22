/**
 * The key a router's management port presents. Each is read from a completed handshake, which the
 * other side can only finish with the private key: a copy of the public key or certificate is not
 * enough. Nothing signs in.
 */
import { createHash } from 'node:crypto';
import { connect } from 'node:tls';
import { run } from './run.js';

export const PORTS = [
  { kind: 'ssh', port: 22 },
  { kind: 'tls', port: 443 },
  { kind: 'tls', port: 8443 },
];

const fingerprint = (der) => `SHA256:${createHash('sha256').update(der).digest('base64').replaceAll('=', '')}`;

/**
 * The key is compared, not the certificate: routers sign their own, and leave them expired. Old
 * routers only speak old TLS, so that is allowed; nothing secret is ever sent.
 */
export function tlsKey(host, port, timeoutMs = 5000) {
  return new Promise((resolve) => {
    const socket = connect({
      host,
      port,
      rejectUnauthorized: false,
      minVersion: 'TLSv1',
      ciphers: 'DEFAULT:!aNULL:!PSK:@SECLEVEL=0',
    });
    const finish = (key) => {
      clearTimeout(timer);
      socket.destroy();
      resolve(key);
    };
    const timer = setTimeout(finish, timeoutMs, null);
    socket.on('error', () => finish(null));
    socket.on('close', () => finish(null));
    socket.on('secureConnect', () => {
      const key = socket.getPeerX509Certificate()?.publicKey;
      finish(key ? { sha256: fingerprint(key.export({ type: 'spki', format: 'der' })) } : null);
    });
  });
}

/** After this line ssh has checked the router's signature. The next step would be to sign in. */
const PROVED = /SSH2_MSG_NEWKEYS received/;

export function parseSshKey(output) {
  const found = output.match(/Server host key: (\S+) (SHA256:[A-Za-z0-9+/]+)/);
  return found && PROVED.test(output) ? { type: found[1], sha256: found[2] } : null;
}

/** The names under which a key of a type may be offered. */
const algorithms = (type) => (type === 'ssh-rsa' ? 'rsa-sha2-512,rsa-sha2-256,ssh-rsa' : type);

/**
 * `type` asks for the kind of key learned earlier: a router can have several, and which one ssh
 * prefers may change with its version. ssh is stopped before it signs in.
 */
export async function sshKey(host, port, type) {
  const options = {
    BatchMode: 'yes',
    ConnectTimeout: '5',
    StrictHostKeyChecking: 'no',
    UserKnownHostsFile: '/dev/null',
    GlobalKnownHostsFile: '/dev/null',
    PreferredAuthentications: 'none',
    HostKeyAlgorithms: type ? algorithms(type) : '+ssh-rsa',
    KexAlgorithms: '+diffie-hellman-group14-sha1',
  };
  const flags = Object.entries(options).flatMap(([name, value]) => ['-o', `${name}=${value}`]);
  const argv = ['ssh', '-v', '-F', '/dev/null', ...flags, '-p', String(port), '-l', 'homecheck', host, 'exit'];
  return parseSshKey((await run(argv, { until: PROVED })).output);
}

export const readKey = (host, { kind, port, type }) =>
  kind === 'ssh' ? sshKey(host, port, type) : tlsKey(host, port);
