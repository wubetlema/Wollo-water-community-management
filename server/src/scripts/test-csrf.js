'use strict';

// Deterministic unit tests for the CSRF middleware. No database or network.
// Run with: npm run test:csrf
const assert = require('assert');
const csrfProtection = require('../middleware/csrf');

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
  };
}

function run(req) {
  return new Promise(resolve => {
    const res = makeRes();
    let nextCalled = false;
    csrfProtection(req, res, () => { nextCalled = true; });
    // Middleware is synchronous; resolve on next tick.
    setImmediate(() => resolve({ nextCalled, res }));
  });
}

const SESSION = 'wello_session=abc; wello_csrf=tok-123';

const cases = [
  ['GET is never blocked', { method: 'GET', headers: {} }, { next: true }],
  ['POST without session cookie (bearer) is skipped', { method: 'POST', headers: { cookie: 'other=1' } }, { next: true }],
  ['POST with session + matching CSRF is accepted', { method: 'POST', headers: { cookie: SESSION, 'x-csrf-token': 'tok-123' } }, { next: true }],
  ['POST with session + missing CSRF header is rejected', { method: 'POST', headers: { cookie: SESSION } }, { next: false, status: 403 }],
  ['POST with session + wrong CSRF header is rejected', { method: 'POST', headers: { cookie: SESSION, 'x-csrf-token': 'nope' } }, { next: false, status: 403 }],
  ['POST with session + missing CSRF cookie is rejected', { method: 'POST', headers: { cookie: 'wello_session=abc', 'x-csrf-token': 'tok-123' } }, { next: false, status: 403 }],
  ['DELETE with session + matching CSRF is accepted', { method: 'DELETE', headers: { cookie: SESSION, 'x-csrf-token': 'tok-123' } }, { next: true }],
  ['PUT with session + wrong CSRF is rejected', { method: 'PUT', headers: { cookie: SESSION, 'x-csrf-token': 'x' } }, { next: false, status: 403 }],
];

(async () => {
  let failures = 0;
  for (const [name, req, expected] of cases) {
    const { nextCalled, res } = await run(req);
    try {
      assert.strictEqual(nextCalled, expected.next, `next() expected ${expected.next}`);
      if (expected.status) assert.strictEqual(res.statusCode, expected.status, `status expected ${expected.status}`);
      console.log(`PASS  ${name}`);
    } catch (err) {
      failures += 1;
      console.error(`FAIL  ${name}: ${err.message}`);
    }
  }
  if (failures) { console.error(`\n${failures} CSRF test(s) failed.`); process.exit(1); }
  console.log(`\nAll ${cases.length} CSRF tests passed.`);
})();