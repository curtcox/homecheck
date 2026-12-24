import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judge, routersBehind } from '../src/judge.js';

const routers = [
  { name: 'near', address: '192.168.1.1', hop: 1, mac: '02:00:00:00:00:01', page: 'P', keys: [] },
  { name: 'far', address: '10.0.0.1', hop: 2, keys: [{ kind: 'ssh', port: 22, sha256: 'A' }, { kind: 'tls', port: 443, sha256: 'B' }] },
];
const seen = ({ gateway = '192.168.1.1', near = {}, far = {} } = {}) => ({
  gateway,
  routers: [
    { mac: '02:00:00:00:00:01', page: 'P', hop: '192.168.1.1', keys: [], ...near },
    { mac: null, page: null, hop: '10.0.0.1', keys: ['A', 'B'], ...far },
  ],
});
const verdict = (changes) => judge(routers, seen(changes));

test('home when the routers match', () => {
  assert.deepEqual(verdict(), { verdict: 'home', faults: [] });
});

test('home with a fault when one port is silent, a router moved in the route, or neither shows', () => {
  assert.deepEqual(verdict({ far: { keys: ['A', null] } }), { verdict: 'home', faults: [] });
  assert.deepEqual(verdict({ far: { hop: '10.0.0.9' } }), {
    verdict: 'home',
    faults: [{ router: 'far', problem: 'route-changed' }],
  });
  assert.deepEqual(verdict({ far: { hop: null } }), { verdict: 'home', faults: [] });
});

test('either hint is enough for the first router, and a changed page is only a fault', () => {
  assert.deepEqual(verdict({ near: { mac: null } }), { verdict: 'home', faults: [] });
  assert.deepEqual(verdict({ near: { page: 'Q' } }), {
    verdict: 'home',
    faults: [{ router: 'near', problem: 'page-changed' }],
  });
  assert.equal(verdict({ near: { mac: null, page: 'Q' } }).verdict, 'unproved');
});

test('elsewhere when another router answers, even if the rest matches', () => {
  for (const [changes, problem] of [
    [{ gateway: '192.168.0.1' }, 'other-address'],
    [{ near: { mac: '02:00:00:00:00:02' } }, 'other-mac'],
    [{ far: { keys: ['A', 'X'] } }, 'other-key'],
  ]) {
    const result = verdict(changes);
    assert.equal(result.verdict, 'elsewhere');
    assert.equal(result.faults[0].problem, problem);
  }
});

test('unproved when no key answers, the first router is not seen, or there is no network', () => {
  assert.deepEqual(verdict({ far: { keys: [null, null] } }), {
    verdict: 'unproved',
    faults: [{ router: 'far', problem: 'not-answering' }],
  });
  assert.equal(verdict({ near: { mac: null, page: null } }).verdict, 'unproved');
  assert.equal(verdict({ gateway: null }).verdict, 'unproved');
});

test('another learned nearest router is as good, and has to match as well', () => {
  const wifi = { name: 'wifi', address: '192.168.7.1', hop: 1, mac: '02:00:00:00:00:07', keys: [] };
  const behind = (gateway, near) =>
    judge(routersBehind({ routers, alternates: [wifi] }, gateway), seen({ gateway, near }));
  assert.deepEqual(behind('192.168.7.1', { mac: '02:00:00:00:00:07', hop: '192.168.7.1' }), { verdict: 'home', faults: [] });
  assert.deepEqual(behind('192.168.7.1', { mac: '02:00:00:00:00:08' }), {
    verdict: 'elsewhere',
    faults: [{ router: 'wifi', problem: 'other-mac' }],
  });
  assert.equal(behind('192.168.1.1').verdict, 'home');
  assert.equal(behind('192.168.9.1').faults[0].problem, 'other-address');
  assert.equal(behind(null).verdict, 'unproved');
  assert.deepEqual(routersBehind({ routers }, '192.168.7.1'), routers);
});
