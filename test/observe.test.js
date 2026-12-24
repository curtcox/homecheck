import assert from 'node:assert/strict';
import { test } from 'node:test';
import { samePath } from '../src/observe.js';

test('another connection counts only when it leads through the same routers', () => {
  const path = [{ hop: 2, address: '10.0.0.1' }, { hop: 3, address: '10.0.1.1' }];
  assert.ok(samePath(path, structuredClone(path)));
  assert.ok(!samePath(path, path.slice(0, 1)));
  assert.ok(!samePath(path, [path[0], { hop: 3, address: '10.0.9.1' }]));
  // With no router in common there is nothing to say that both lead home.
  assert.ok(!samePath([], []));
});
