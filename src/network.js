/** What this computer can see of its network (IPv4), from the tools the system comes with. */
import { isIPv4 } from 'node:net';
import { run } from './run.js';

const IP = String.raw`(\d{1,3}(?:\.\d{1,3}){3})`;
const mac = process.platform === 'darwin';
const windows = process.platform === 'win32';
/** macOS's own tools are outside the short PATH that launchd gives a job. */
const tool = (name, path) => (mac ? path : name);

export const parseGateway = (text) =>
  (text.match(new RegExp(`gateway: ${IP}`)) ?? text.match(new RegExp(`^default via ${IP}`, 'm')))?.[1] ?? null;

/** Every default route: the gateway's address and the interface it is reached through. */
export function parseRoutes(text) {
  const line = new RegExp(String.raw`^default\s+(?:via\s+)?${IP}\s+(?:dev\s+(\S+)|\S+\s+(\S+))`, 'gm');
  return [...text.matchAll(line)].map(([, address, linux, macos]) => ({ address, through: linux ?? macos }));
}

/**
 * Windows' `route print -4`, whose columns are the same in every language: destination, mask,
 * gateway, own address, metric. The lowest metric is in use, so it comes first.
 */
export const parseWindowsRoutes = (text) =>
  [...text.matchAll(new RegExp(String.raw`^\s*0\.0\.0\.0\s+0\.0\.0\.0\s+${IP}\s+${IP}\s+(\d+)\s*$`, 'gm'))]
    .map(([, address, through, metric]) => ({ address, through, metric: Number(metric) }))
    .sort((a, b) => a.metric - b.metric)
    .map(({ address, through }) => ({ address, through }));

const windowsRoutes = async () => parseWindowsRoutes((await run(['route', 'print', '-4', '0.0.0.0'])).output);

/** macOS drops leading zeros (`0:1b:…`), so every part is padded. Windows separates with `-`. */
export function parseMac(text) {
  const found = text.match(/\b([0-9a-f]{1,2}(?:([:-])[0-9a-f]{1,2})(?:\2[0-9a-f]{1,2}){4})\b/i)?.[1];
  return found ? found.toLowerCase().split(/[:-]/).map((part) => part.padStart(2, '0')).join(':') : null;
}

/** Who said that a ping ran out of hops. */
export const parseHop = (text) =>
  text.match(new RegExp(`from ${IP}[: ].*(?:time to live exceeded|ttl ?expired)`, 'i'))?.[1] ?? null;

/** Private (RFC 1918) addresses: the routers of a home, before its provider's. */
export function isPrivate(address) {
  if (!isIPv4(address)) return false;
  const [a, b] = address.split('.').map(Number);
  return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

export async function gateway() {
  if (windows) return (await windowsRoutes())[0]?.address ?? null;
  const argv = mac ? ['/sbin/route', '-n', 'get', 'default'] : ['ip', '-4', 'route', 'show', 'default'];
  return parseGateway((await run(argv)).output);
}

/** A computer on both Ethernet and Wi-Fi has a default route through each. */
export async function routes() {
  if (windows) return windowsRoutes();
  const argv = mac ? ['/usr/sbin/netstat', '-rn', '-f', 'inet'] : ['ip', '-4', 'route', 'show', 'default'];
  return parseRoutes((await run(argv)).output);
}

/** The MAC address that answers for `address`, when it is on this computer's own network segment. */
export async function macOf(address) {
  await run([tool('ping', '/sbin/ping'), '-n', ...(windows ? ['1'] : ['-c', '1']), address], { timeoutMs: 2000 });
  if (windows) return parseMac((await run(['arp', '-a', address])).output);
  const argv = mac ? ['/usr/sbin/arp', '-n', address] : ['ip', '-4', 'neigh', 'show', address];
  return parseMac((await run(argv)).output);
}

/**
 * The router `hop` steps towards `target`, asked twice before it counts as silent.
 * `through` names an interface other than the one in use (on Windows, by its address).
 */
export async function hopAt(hop, target, through) {
  if (windows) return windowsHopAt(hop, target, through);
  const ttl = [mac ? '-m' : '-t', String(hop), ...(through ? [mac ? '-b' : '-I', through] : [])];
  for (let tries = 0; tries < 2; tries += 1) {
    const { output } = await run([tool('ping', '/sbin/ping'), '-n', '-c', '1', ...ttl, target], {
      timeoutMs: 2000,
    });
    const found = parseHop(output);
    if (found) return found;
  }
  return null;
}

/**
 * Windows' ping answers in the system's language, so .NET is asked, which does not. Only ping can
 * choose the interface: on a Windows that is not in English, another way out is not learned.
 */
async function windowsHopAt(hop, target, through) {
  const send = `$r = (New-Object Net.NetworkInformation.Ping).Send($env:HOMECHECK_TARGET, 2000, (New-Object byte[] 32), (New-Object Net.NetworkInformation.PingOptions ${Number(hop)}, $false)); "from $($r.Address): $($r.Status)"`;
  const argv = through
    ? ['ping', '-n', '1', '-w', '2000', '-i', String(hop), '-S', through, target]
    : ['powershell', '-NoProfile', '-NonInteractive', '-Command', send];
  for (let tries = 0; tries < 2; tries += 1) {
    const found = parseHop((await run(argv, { env: { HOMECHECK_TARGET: target } })).output);
    if (found) return found;
  }
  return null;
}
