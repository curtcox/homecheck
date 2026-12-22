import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { pageOf } from '../src/page.js';

test('describes a sign-in page the same way each time, and a silent port as nothing', async (t) => {
  let visits = 0;
  const server = createServer((_request, response) => {
    visits += 1;
    response.writeHead(401, { server: 'router', 'www-authenticate': `Digest realm="Router", nonce="${visits}"` });
    response.end(`<html><title> Sign in </title>${visits}</html>`);
  });
  const port = await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
  t.after(() => server.close());
  assert.equal(await pageOf('127.0.0.1', port), '[401,"router","Router","Sign in"]');
  assert.equal(await pageOf('127.0.0.1', port), '[401,"router","Router","Sign in"]');
  assert.equal(await pageOf('127.0.0.1', 1), null);
});
