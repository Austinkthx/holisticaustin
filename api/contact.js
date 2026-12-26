'use strict';

const EMAIL = /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/;
const MAX_BYTES = 16384;

module.exports = async function contact(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const { VERCEL_ENV, CONTACT_PREVIEW_ENABLED, CONTACT_TO, CONTACT_FROM, RESEND_API_KEY } = process.env;
  const enabled = VERCEL_ENV === 'preview' && CONTACT_PREVIEW_ENABLED === 'true' &&
    Boolean(RESEND_API_KEY && EMAIL.test(CONTACT_TO || '') && EMAIL.test(CONTACT_FROM || ''));
  if (req.method === 'GET') return res.status(200).json({ enabled });
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ ok: false });
  }
  if (!enabled) return res.status(503).json({ ok: false });
  const type = req.headers['content-type'] || '';
  if (type.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return res.status(415).json({ ok: false });
  }
  if (req.headers['sec-fetch-site'] === 'cross-site') return res.status(403).json({ ok: false });

  let data;
  try {
    const body = req.body;
    const raw = Buffer.isBuffer(body) ? body.toString('utf8') : typeof body === 'string' ? body : JSON.stringify(body);
    if (!raw) return res.status(400).json({ ok: false });
    if (Buffer.byteLength(raw) > MAX_BYTES) return res.status(413).json({ ok: false });
    data = JSON.parse(raw);
  } catch {
    return res.status(400).json({ ok: false });
  }
  const clean = (s) => typeof s === 'string' ? s.trim() : '';
  const { name, email, message } = {
    name: clean(data?.name), email: clean(data?.email), message: clean(data?.message)
  };
  if (clean(data?.website)) return res.status(400).json({ ok: false });
  if (!name || name.length > 100 || email.length > 254 || !EMAIL.test(email) || !message || message.length > 2000) {
    return res.status(400).json({ ok: false });
  }
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + RESEND_API_KEY, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        from: CONTACT_FROM, to: [CONTACT_TO], reply_to: email,
        subject: 'New Holistic Austin website inquiry',
        text: 'Name: ' + name + '\nEmail: ' + email + '\n\n' + message
      })
    });
    const result = response.ok ? await response.json() : null;
    if (!result?.id) return res.status(502).json({ ok: false });
    return res.status(200).json({ ok: true });
  } catch {
    return res.status(502).json({ ok: false });
  }
};
