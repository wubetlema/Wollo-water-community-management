'use strict';

// Conventional tests (node:test) for the CSRF middleware. No database or network.
const { test } = require('node:test');
const assert = require('node:assert');
const csrfProtection = require('../src/middleware/csrf');

function makeRes() {
  return { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(p) { this.body = p; return this; } };
}
function run(req) {
  return new Promise(resolve => {
    const res = makeRes();
    let nextCalled = false;
    csrfProtection(req, res, () => { nextCalled = true; });
    setImmediate(() => resolve({ nextCalled, res }));
  });
}
const SESSION = 'wello_session=abc; wello_csrf=tok-123';

test('GET is never blocked', async () => {
  const { nextCalled } = await run({ method: 'GET', headers: {} });
  assert.strictEqual(nextCalled, true);
});

test('POST without session cookie (bearer) is skipped', async () => {
  const { nextCalled } = await run({ method: 'POST', headers: { cookie: 'other=1' } });
  assert.strictEqual(nextCalled, true);
});

test('POST with session + matching CSRF is accepted', async () => {
  const { nextCalled } = await run({ method: 'POST', headers: { cookie: SESSION, 'x-csrf-token': 'tok-123' } });
  assert.strictEqual(nextCalled, true);
});

test('POST with session + missing CSRF header is rejected', async () => {
  const { nextCalled, res } = await run({ method: 'POST', headers: { cookie: SESSION } });
  assert.strictEqual(nextCalled, false);
  assert.strictEqual(res.statusCode, 403);
});

test('POST with session + wrong CSRF header is rejected', async () => {
  const { nextCalled, res } = await run({ method: 'POST', headers: { cookie: SESSION, 'x-csrf-token': 'nope' } });
  assert.strictEqual(nextCalled, false);
  assert.strictEqual(res.statusCode, 403);
});

test('PUT with session + wrong CSRF is rejected', async () => {
  const { nextCalled, res } = await run({ method: 'PUT', headers: { cookie: SESSION, 'x-csrf-token': 'x' } });
  assert.strictEqual(nextCalled, false);
  assert.strictEqual(res.statusCode, 403);
});