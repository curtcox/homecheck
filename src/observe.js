/** Look at the network: once to learn it, and again before each report. */
import { PORTS, readKey } from './keys.js';
import { gateway, hopAt, isPrivate, macOf, routes } from './network.js';
import { pageOf } from './page.js';

const MAX_ROUTERS = 6;

/** The routers after the nearest one, up to where the provider begins. */
async function routersAfter(target, through) {
  const hops = await Promise.all(
    Array.from({ length: MAX_ROUTERS - 1 }, (_, i) => hopAt(i + 2, target, through)),
  );
  const found = [];
  for (const [i, address] of hops.entries()) {
    if (!address) continue;
    if (!isPrivate(address)) break;
    found.push({ hop: i + 2, address });
  }
  return found;
}

async function describe({ hop, address }, name) {
  const [mac, page, ...keys] = await Promise.all([
    macOf(address),
    pageOf(address),
    ...PORTS.map(async (port) => ({ ...port, ...(await readKey(address, port)) })),
  ]);
  return {
    name,
    address,
    hop,
    ...(mac ? { mac } : {}),
    ...(page ? { page } : {}),
    keys: keys.filter(({ sha256 }) => sha256),
  };
}

/** Another way out counts only when it leads through the very same routers after the nearest one. */
export const samePath = (one, other) =>
  one.length > 0 &&
  one.length === other.length &&
  one.every(({ hop, address }, i) => hop === other[i].hop && address === other[i].address);

/**
 * The routers from here to the provider, as they are now, and the other nearest routers
 * (`alternates`) that lead to the same ones. `unrelated` are the gateways that do not.
 */
export async function discover(target) {
  const first = await gateway();
  if (!first) return { routers: [], alternates: [], unrelated: [] };
  // The first hop is the gateway even when it does not say so.
  const after = await routersAfter(target);
  const others = [...new Map((await routes()).map((route) => [route.address, route])).values()].filter(
    ({ address }) => address !== first,
  );
  const ways = await Promise.all(
    others.map(async ({ address, through }) => ({
      address,
      same: samePath(after, await routersAfter(target, through)),
    })),
  );
  const [routers, alternates] = await Promise.all([
    Promise.all([{ hop: 1, address: first }, ...after].map((found, i) => describe(found, `router ${i + 1}`))),
    Promise.all(
      ways
        .filter(({ same }) => same)
        .map(({ address }, i) => describe({ hop: 1, address }, `other router ${i + 1}`)),
    ),
  ]);
  return { routers, alternates, unrelated: ways.filter(({ same }) => !same).map(({ address }) => address) };
}

/** One more try: a busy router can miss a request without being faulty. */
const twice = async (read) => (await read()) ?? read();

/** `routers`, as they answer now. */
export const observe = (routers, target) =>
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
  );
