'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const contact = require('../api/contact.js');

const host = 'preview.example.com';
const defaults = {
  VERCEL_ENV: 'preview', CONTACT_PREVIEW_ENABLED: 'true', CONTACT_PRODUCTION_ENABLED: '',
  CONTACT_TO: 'test@example.com', CONTACT_FROM: 'sender@example.com', RESEND_API_KEY: 'fake',
  CONTACT_ALLOWED_HOSTS: host, TURNSTILE_SITE_KEY: 'public-key', TURNSTILE_SECRET_KEY: 'fake',
  UPSTASH_REDIS_REST_URL: 'https://example.upstash.io', UPSTASH_REDIS_REST_TOKEN: 'fake',
  CONTACT_RATE_LIMIT_SECRET: '0123456789abcdef0123456789abcdef'
};
const form = { name: 'Test User', email: 'reply@example.com', message: 'Fictional request', privacy: 'yes', challenge: 'token' };
function res() {
  return { headers: {}, setHeader(k,v) { this.headers[k] = v; },
    status(n) { this.statusCode = n; return this; }, json(data) { this.data = data; return this; } };
}
async function run({ method = 'POST', body = form, headers = {}, env = {}, replies = [] } = {}) {
  const originalEnv = process.env;
  const originalFetch = global.fetch;
  const calls = [];
  process.env = { ...originalEnv, ...defaults, ...env };
  global.fetch = async (url, options) => {
    calls.push({ url, body: JSON.parse(options.body) });
    const reply = replies[calls.length - 1];
    if (reply instanceof Error) throw reply;
    if (!reply) throw new Error('Unexpected provider request');
    return { ok: reply.ok !== false, json: async () => reply };
  };
  const response = res();
  try {
    await contact({ method, body, headers: { host, origin: 'https://' + host,
      'content-type': 'application/json', 'x-vercel-forwarded-for': '192.0.2.8', ...headers } }, response);
    return { response, calls };
  } finally {
    process.env = originalEnv;
    global.fetch = originalFetch;
  }
}
const pass = { result: [1, 0] };
const challenge = { success: true, hostname: host, action: 'contact' };

test('GET exposes only public site key and readiness', async () => {
  const { response, calls } = await run({ method: 'GET' });
  assert.deepEqual(response.data, { enabled: true, siteKey: 'public-key' });
  assert.equal(calls.length, 0);
});
test('missing security settings fail closed', async () => {
  for (const key of ['TURNSTILE_SECRET_KEY', 'UPSTASH_REDIS_REST_TOKEN', 'CONTACT_RATE_LIMIT_SECRET', 'CONTACT_ALLOWED_HOSTS']) {
    const { response, calls } = await run({ env: { [key]: '' } });
    assert.equal(response.statusCode, 503);
    assert.equal(calls.length, 0);
  }
});
test('production is disabled unless explicit production switch is set', async () => {
  const { response, calls } = await run({ env: { VERCEL_ENV: 'production' } });
  assert.equal(response.statusCode, 503);
  assert.equal(calls.length, 0);
});
test('origin, host, privacy acknowledgement, honeypot and missing IP are enforced', async () => {
  for (const [options, expected] of [
    [{ headers: { origin: 'https://other.example.com' } }, 403],
    [{ headers: { host: 'other.example.com' } }, 503],
    [{ body: { ...form, privacy: '' } }, 400],
    [{ body: { ...form, website: 'spam' } }, 400],
    [{ body: { ...form, challenge: '' } }, 400],
    [{ headers: { 'x-vercel-forwarded-for': '' } }, 503],
    [{ body: { ...form, message: 'x'.repeat(2001) } }, 400],
    [{ body: { ...form, message: 'x'.repeat(20000) } }, 413],
    [{ headers: { 'content-type': 'text/plain' } }, 415],
    [{ method: 'PUT' }, 405]
  ]) {
    const { response, calls } = await run(options);
    assert.equal(response.statusCode, expected);
    assert.equal(calls.length, 0);
  }
});
test('pre-challenge quota rejects with retry-after; limiter outage fails closed', async () => {
  const denied = await run({ replies: [{ result: [0, 45] }] });
  assert.equal(denied.response.statusCode, 429);
  assert.equal(denied.response.headers['Retry-After'], '45');
  assert.equal(denied.calls.length, 1);
  const failed = await run({ replies: [new Error('offline')] });
  assert.equal(failed.response.statusCode, 503);
  assert.equal(failed.calls.length, 1);
});
test('rejects invalid, wrong-host, wrong-action and duplicate challenges', async () => {
  for (const reply of [{ success: false }, { ...challenge, hostname: 'wrong.example.com' }, { ...challenge, action: 'other' }]) {
    const { response, calls } = await run({ replies: [pass, reply] });
    assert.equal(response.statusCode, 403);
    assert.equal(calls.length, 2);
  }
  const replay = await run({ replies: [pass, challenge, { result: [-1, 0] }] });
  assert.equal(replay.response.statusCode, 403);
  assert.equal(replay.calls.length, 3);
});
test('delivery quota blocks send', async () => {
  const { response, calls } = await run({ replies: [pass, challenge, { result: [0, 900] }] });
  assert.equal(response.statusCode, 429);
  assert.equal(calls.length, 3);
});
test('valid inquiry sends only expected fields and privacy-safe counters', async () => {
  const { response, calls } = await run({ replies: [pass, challenge, pass, { id: 'fake-id' }] });
  assert.equal(response.statusCode, 200);
  assert.equal(response.data.ok, true);
  assert.equal(calls.length, 4);
  assert.equal(calls[3].body.reply_to, form.email);
  assert.deepEqual(calls[3].body.to, [defaults.CONTACT_TO]);
  assert.equal(calls[3].body.text, 'Name: Test User\nEmail: reply@example.com\n\nFictional request');
  assert.equal(calls[1].body.remoteip, undefined);
  assert.equal(calls[0].body[0], 'EVAL');
  assert.deepEqual(calls[0].body.slice(-4), [10, 600, 300, 600]);
  assert.deepEqual(calls[2].body.slice(-4), [3, 900, 50, 86400]);
  for (const call of [calls[0], calls[2]]) {
    const serialized = JSON.stringify(call.body);
    assert.ok(!serialized.includes('192.0.2.8'));
    assert.ok(!serialized.includes(form.email));
    assert.ok(!serialized.includes(form.message));
  }
});
test('provider failure never reports success', async () => {
  const { response } = await run({ replies: [pass, challenge, pass, { ok: false }] });
  assert.equal(response.statusCode, 502);
  assert.equal(response.data.ok, false);
});
test('production limits have distinct namespace and require opt-in', async () => {
  const { response, calls } = await run({ env: { VERCEL_ENV: 'production', CONTACT_PRODUCTION_ENABLED: 'true' }, replies: [pass, challenge, pass, { id: 'fake-id' }] });
  assert.equal(response.statusCode, 200);
  assert.ok(calls[0].body[3].includes(':production:'));
});
