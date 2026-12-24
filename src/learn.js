/** Learning: what was found, in words, and saving it once a person has accepted it. */
import { read, write } from './store.js';

export const allRouters = ({ routers, alternates = [] }) => [...routers, ...alternates];

export const describe = ({ name, address, hop, mac, page, keys }) =>
  [
    `${name}: ${address}, hop ${hop}`,
    `  MAC address  ${mac ?? 'not visible from here'}`,
    ...(page ? [`  page         ${page}`] : []),
    ...keys.map(({ kind, port, type, sha256 }) => `  ${kind} port ${port}  ${type ? `${type} ` : ''}${sha256}`),
    ...(keys.length ? [] : ['  no management key: it cannot prove itself']),
  ].join('\n');

/** Why these routers cannot be learned, or null. */
export function unusable({ routers }) {
  if (!routers.length) return 'no router found: is this computer online?';
  if (!routers.some(({ keys }) => keys.length))
    return 'no router presents a key, so the verdict could never be "home". Turn on HTTPS or SSH management on one';
  return null;
}

/** Save accepted routers under the names given, in the order of allRouters. Returns the baseline. */
export async function accept({ target, routers, alternates }, names) {
  const old = await read('network.json');
  const baseline = (old?.baseline ?? 0) + 1;
  const named = allRouters({ routers, alternates }).map((router, i) => ({ ...router, name: names[i]?.trim() || router.name }));
  await write('network.json', {
    send: null,
    ...old,
    target,
    baseline,
    routers: named.slice(0, routers.length),
    alternates: named.slice(routers.length),
  });
  return baseline;
}
