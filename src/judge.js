/**
 * Is this computer where it was set up? The rules, apart from how the facts are gathered.
 *
 * - `home`: the first router is the known one, by its MAC address or its page, at least one router
 *   proved its key, and nothing contradicts. Anything else that is off is a fault, named by router.
 * - `elsewhere`: something answers in a known router's place with another address, MAC or key.
 * - `unproved`: not enough answered to tell.
 *
 * Only a key is proof. A MAC address, a page or a route can be copied by someone who knows them: they
 * are strong hints, there to catch a moved computer or a changed router.
 */

/** @typedef {{ name: string, address: string, hop: number, mac?: string, page?: string, keys: { kind: string, port: number, type?: string, sha256: string }[] }} Router */
/** @typedef {{ gateway: string | null, routers: { mac: string | null, page: string | null, hop: string | null, keys: (string | null)[] }[] }} Seen */

/**
 * The routers to expect behind `gateway`. A computer on both Ethernet and Wi-Fi can have another
 * nearest router on each, learned as `alternates`; the routers after it are the same. A gateway that
 * was never learned is judged against the usual one, which it contradicts.
 */
export const routersBehind = ({ routers, alternates = [] }, gateway) => [
  alternates.find(({ address }) => address === gateway) ?? routers[0],
  ...routers.slice(1),
];

/** What contradicts `router`, if anything. */
function contradiction(router, seen, gateway, first) {
  if (first && gateway && gateway !== router.address) return 'other-address';
  if (router.mac && seen.mac && seen.mac !== router.mac) return 'other-mac';
  if (router.keys.some(({ sha256 }, i) => seen.keys[i] && seen.keys[i] !== sha256)) return 'other-key';
  return null;
}

/** The first router, recognised by either hint. One learned with neither has only its address. */
const recognised = (router, seen) =>
  (!router.mac && !router.page) ||
  Boolean(router.mac && seen.mac === router.mac) ||
  Boolean(router.page && seen.page === router.page);

function faultsOf(router, seen) {
  const faults = [];
  const answers = router.keys.length ? seen.keys : [seen.mac, seen.page];
  const silent = (router.keys.length || router.mac || router.page) && answers.every((answer) => !answer);
  if (silent) faults.push('not-answering');
  if (seen.hop && seen.hop !== router.address) faults.push('route-changed');
  // Not a contradiction: an update can change the page.
  if (router.page && seen.page && seen.page !== router.page) faults.push('page-changed');
  return faults.map((problem) => ({ router: router.name, problem }));
}

/** @param {Router[]} routers @param {Seen} seen */
export function judge(routers, seen) {
  const wrong = routers.flatMap((router, i) => {
    const problem = contradiction(router, seen.routers[i], seen.gateway, i === 0);
    return problem ? [{ router: router.name, problem }] : [];
  });
  if (wrong.length) return { verdict: 'elsewhere', faults: wrong };
  const faults = routers.flatMap((router, i) => faultsOf(router, seen.routers[i]));
  const first = routers[0];
  const known = first && seen.gateway === first.address && recognised(first, seen.routers[0]);
  const proved = seen.routers.some(({ keys }) => keys.some(Boolean));
  return { verdict: known && proved ? 'home' : 'unproved', faults };
}
