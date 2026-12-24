import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isPrivate, parseGateway, parseHop, parseMac, parseRoutes } from '../src/network.js';

test('reads the default route on macOS and Linux', () => {
  assert.equal(parseGateway('   route to: default\n    gateway: 192.168.1.1\n  interface: en0\n'), '192.168.1.1');
  assert.equal(parseGateway('default via 192.168.1.1 dev eth0 proto dhcp metric 100\n'), '192.168.1.1');
  assert.equal(parseGateway('route: writing to routing socket: not in table\n'), null);
});

test('reads every default route, and skips one without a gateway address', () => {
  const macos = 'default            192.168.1.1        UGScg    en0\ndefault            link#20            UCSIg    utun4\ndefault            192.168.7.1        UGScIg   en1\n127                127.0.0.1          UCS      lo0\n';
  const linux = 'default via 192.168.1.1 dev eth0 proto dhcp metric 100\ndefault via 192.168.7.1 dev wlan0 proto dhcp metric 600\n';
  assert.deepEqual(parseRoutes(macos), [{ address: '192.168.1.1', through: 'en0' }, { address: '192.168.7.1', through: 'en1' }]);
  assert.deepEqual(parseRoutes(linux), [{ address: '192.168.1.1', through: 'eth0' }, { address: '192.168.7.1', through: 'wlan0' }]);
});

test('reads and pads MAC addresses, and knows when there is none', () => {
  assert.equal(parseMac('? (192.168.1.1) at 2:0:0:a:b:1 on en0 ifscope [ethernet]'), '02:00:00:0a:0b:01');
  assert.equal(parseMac('192.168.1.1 dev eth0 lladdr 02:00:00:0A:0B:01 REACHABLE'), '02:00:00:0a:0b:01');
  assert.equal(parseMac('? (192.168.1.1) at (incomplete) on en0 ifscope [ethernet]'), null);
  assert.equal(parseMac('192.168.1.1 dev eth0  FAILED'), null);
});

test('reads which router a ping died at, not one that arrived', () => {
  assert.equal(parseHop('92 bytes from 10.0.0.1: Time to live exceeded\nVr HL TOS'), '10.0.0.1');
  assert.equal(parseHop('From 10.0.0.1 icmp_seq=1 Time to live exceeded'), '10.0.0.1');
  assert.equal(parseHop('64 bytes from 10.0.0.1: icmp_seq=0 ttl=64 time=1 ms'), null);
});

test('tells home routers from the provider', () => {
  for (const address of ['10.1.2.3', '172.16.0.1', '172.31.0.1', '192.168.0.1']) assert.ok(isPrivate(address));
  for (const address of ['172.32.0.1', '100.64.0.1', '192.0.2.1', 'x']) assert.ok(!isPrivate(address));
});
