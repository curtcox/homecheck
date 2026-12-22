/** Look at the network: once to learn it, and again before each report. */
import { PORTS, readKey } from './keys.js';
import { gateway, hopAt, isPrivate, macOf } from './network.js';
import { pageOf } from './page.js';

const MAX_ROUTERS = 6;

/** The routers from here to the provider, as they are now. */
export async function discover(target) {
  const first = await gateway();
  if (!first) return [];
  const hops = await Promise.all(Array.from({ length: MAX_ROUTERS }, (_, i) => hopAt(i + 1, target)));
  // The first hop is the gateway even when it does not say so; the rest end where the provider begins.
  const found = [{ hop: 1, address: first }];
  for (const [i, address] of hops.entries()) {
    if (i === 0 || !address) continue;
    if (!isPrivate(address)) break;
    found.push({ hop: i + 1, address });
  }
  return Promise.all(
    found.map(async ({ hop, address }, i) => {
      const [mac, page, ...keys] = await Promise.all([
        macOf(address),
        pageOf(address),
        ...PORTS.map(async (port) => ({ ...port, ...(await readKey(address, port)) })),
      ]);
      return {
        name: `router ${i + 1}`,
        address,
        hop,
        ...(mac ? { mac } : {}),
        ...(page ? { page } : {}),
        keys: keys.filter(({ sha256 }) => sha256),
      };
    }),
  );
}

/** One more try: a busy router can miss a request without being faulty. */
const twice = async (read) => (await read()) ?? read();

/** The learned routers, as they answer now. */
export async function observe({ routers, target }) {
  const [now, seen] = await Promise.all([
    gateway(),
    Promise.all(
      routers.map(async ({ address, hop, mac, page, keys }) => {
        const [macNow, pageNow, hopNow, ...keysNow] = await Promise.all([
          mac ? twice(() => macOf(address)) : null,
          page ? twice(() => pageOf(address)) : null,
          hopAt(hop, target),
          ...keys.map(async (key) => (await twice(() => readKey(address, key)))?.sha256 ?? null),
        ]);
        return { mac: macNow, page: pageNow, hop: hopNow, keys: keysNow };
      }),
    ),
  ]);
  return { gateway: now, routers: seen };
}
