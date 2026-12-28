'use strict';

const { createHmac } = require('node:crypto');
const { isIP } = require('node:net');
const EMAIL = /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/;
const MAX_BYTES = 16384;
const ACTION = 'contact';
// Atomic fixed-window counters. Rejected requests never consume another quota.
// The optional third key also prevents reusing a successful challenge token.
const LIMIT_SCRIPT = [
  "if #KEYS == 3 and redis.call('EXISTS', KEYS[3]) == 1 then return {-1, 0} end",
  "local wait = 0",
  "for i = 1, 2 do",
  "  if tonumber(redis.call('GET', KEYS[i]) or '0') >= tonumber(ARGV[(i-1)*2+1]) then",
  "    local ttl = redis.call('TTL', KEYS[i])",
  "    if ttl < 0 then ttl = tonumber(ARGV[i*2]); redis.call('EXPIRE', KEYS[i], ttl) end",
  "    wait = math.max(wait, ttl, 1)",
  "  end",
  "end",
  "if wait > 0 then return {0, wait} end",
  "for i = 1, 2 do",
  "  local n = redis.call('INCR', KEYS[i])",
  "  if n == 1 or redis.call('TTL', KEYS[i]) < 0 then redis.call('EXPIRE', KEYS[i], tonumber(ARGV[i*2])) end",
  "end",
  "if #KEYS == 3 then redis.call('SET', KEYS[3], '1', 'EX', 300) end",
  "return {1, 0}"
].join('\n');

function config(env) {
  const mode = env.VERCEL_ENV;
  const enabled = (mode === 'preview' && env.CONTACT_PREVIEW_ENABLED === 'true') ||
    (mode === 'production' && env.CONTACT_PRODUCTION_ENABLED === 'true');
  const hosts = (env.CONTACT_ALLOWED_HOSTS || '').split(',').map(h => h.trim().toLowerCase()).filter(Boolean);
  let redis;
  try { redis = new URL(env.UPSTASH_REDIS_REST_URL); } catch { return null; }
  if (!enabled || !EMAIL.test(env.CONTACT_TO || '') || !EMAIL.test(env.CONTACT_FROM || '') ||
      !env.RESEND_API_KEY || !env.TURNSTILE_SITE_KEY || !env.TURNSTILE_SECRET_KEY ||
      !env.UPSTASH_REDIS_REST_TOKEN || (env.CONTACT_RATE_LIMIT_SECRET || '').length < 32 ||
      redis.protocol !== 'https:' || !redis.hostname.endsWith('.upstash.io') ||
      redis.username || redis.password || redis.search || redis.hash || redis.pathname !== '/' ||
      !hosts.length || hosts.some(h => !/^[a-z0-9.-]+$/.test(h))) return null;
  return { env, mode, hosts, redis: redis.origin };
}

function hash(secret, value) {
  return createHmac('sha256', secret).update(value).digest('hex');
}

function clientIP(headers) {
  const ip = headers['x-vercel-forwarded-for'];
  if (typeof ip !== 'string' || !isIP(ip)) return null;
  if (isIP(ip) === 4) return ip;
  // Normalize IPv6 and group a /64 to avoid trivial address rotation.
  const canonical = new URL('http://[' + ip + ']/').hostname.slice(1, -1);
  const halves = canonical.split('::');
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const words = halves.length === 2 ? [...left, ...Array(8-left.length-right.length).fill('0'), ...right] : left;
  return words.slice(0, 4).map(w => w.padStart(4, '0')).join(':') + '::/64';
}

async function limits(cfg, keys, args) {
  const response = await fetch(cfg.redis, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + cfg.env.UPSTASH_REDIS_REST_TOKEN, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(2500),
    body: JSON.stringify(['EVAL', LIMIT_SCRIPT, keys.length, ...keys, ...args])
  });
  if (!response.ok) throw new Error('Limiter unavailable');
  const payload = await response.json();
  const result = payload.result;
  if (payload.error || !Array.isArray(result) || result.length !== 2 ||
      ![-1, 0, 1].includes(result[0]) || !Number.isInteger(result[1])) throw new Error('Limiter unavailable');
  return result;
}

function reject(res, status, code) {
  return res.status(status).json({ ok: false, code });
}

module.exports = async function contact(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const cfg = config(process.env);
  const host = typeof req.headers.host === 'string' ? req.headers.host.toLowerCase() : '';
  const enabled = Boolean(cfg && cfg.hosts.includes(host));
  if (req.method === 'GET') return res.status(200).json(enabled ? {
    enabled: true, siteKey: cfg.env.TURNSTILE_SITE_KEY
  } : { enabled: false });
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return reject(res, 405, 'method');
  }
  if (!enabled) return reject(res, 503, 'unavailable');
  if (req.headers.origin !== 'https://' + host || req.headers['sec-fetch-site'] === 'cross-site') {
    return reject(res, 403, 'origin');
  }
  const type = req.headers['content-type'] || '';
  if (typeof type !== 'string' || type.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return reject(res, 415, 'format');
  }
  let data;
  try {
    const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') :
      typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
    if (!raw) return reject(res, 400, 'invalid');
    if (Buffer.byteLength(raw) > MAX_BYTES) return reject(res, 413, 'invalid');
    data = JSON.parse(raw);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return reject(res, 400, 'invalid');
  } catch { return reject(res, 400, 'invalid'); }
  const clean = s => typeof s === 'string' ? s.trim() : '';
  const name = clean(data.name), email = clean(data.email), message = clean(data.message);
  const token = clean(data.challenge);
  if (clean(data.website) || !name || name.length > 100 || /[\r\n]/.test(name) ||
      email.length > 254 || !EMAIL.test(email) || !message || message.length > 2000 ||
      data.privacy !== 'yes' || !token || token.length > 2048) return reject(res, 400, 'invalid');
  const ip = clientIP(req.headers);
  if (!ip) return reject(res, 503, 'unavailable');
  const namespace = 'holisticaustin:contact:{v1:' + cfg.mode + ':}:';
  const ipKey = hash(cfg.env.CONTACT_RATE_LIMIT_SECRET, ip);
  const limited = (result) => {
    if (result[0] === 0) {
      res.setHeader('Retry-After', String(Math.max(1, result[1])));
      return reject(res, 429, 'rate_limit');
    }
    if (result[0] === -1) return reject(res, 403, 'challenge');
    return null;
  };
  try {
    const attempts = await limits(cfg, [namespace + 'attempt:' + ipKey, namespace + 'attempt:global'], [10, 600, 300, 600]);
    if (attempts[0] !== 1) return limited(attempts);
    const check = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(3500),
      body: JSON.stringify({ secret: cfg.env.TURNSTILE_SECRET_KEY, response: token })
    });
    if (!check.ok) return reject(res, 503, 'unavailable');
    const verified = await check.json();
    if (!verified.success || verified.hostname !== host || verified.action !== ACTION) {
      return reject(res, 403, 'challenge');
    }
    const delivery = await limits(cfg, [
      namespace + 'send:' + ipKey, namespace + 'send:global',
      namespace + 'token:' + hash(cfg.env.CONTACT_RATE_LIMIT_SECRET, token)
    ], [3, 900, 50, 86400]);
    if (delivery[0] !== 1) return limited(delivery);
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + cfg.env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(6000),
      body: JSON.stringify({
        from: cfg.env.CONTACT_FROM, to: [cfg.env.CONTACT_TO], reply_to: email,
        subject: 'New Holistic Austin website inquiry',
        text: 'Name: ' + name + '\nEmail: ' + email + '\n\n' + message
      })
    });
    const result = response.ok ? await response.json() : null;
    if (!result?.id) return reject(res, 502, 'delivery');
    return res.status(200).json({ ok: true });
  } catch {
    // Do not log identifying data, credentials, tokens, or upstream response bodies.
    return reject(res, 503, 'unavailable');
  }
};
