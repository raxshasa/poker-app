// Vercel serverless function: the whole bank lives in one Redis key as JSON.
//   GET  /api/data                         -> { rev, data }   (data is null until the history is loaded)
//   POST /api/data { action: "check" }     -> 200 if the x-admin-pin header is right, else 401
//   PUT  /api/data { rev, data }           -> { rev }        (needs x-admin-pin; 409 if rev is stale)
// Every write also keeps the previous version in a list of the last 30, as an undo safety net.
// Env: ADMIN_PIN, plus the Upstash REST URL/token that the Vercel Marketplace integration sets
// (KV_REST_API_URL / KV_REST_API_TOKEN, or UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN).
const crypto = require('crypto');

const KEY = 'poker:bank';
const HISTORY = 'poker:history';

function redisConfig() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ''), token } : null;
}

async function redis(cfg, path, body) {
  const r = await fetch(cfg.url + path, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + cfg.token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!r.ok) throw new Error('Storage error ' + r.status);
  return r.json();
}

function pinOk(req) {
  const want = process.env.ADMIN_PIN || '';
  const got = String(req.headers['x-admin-pin'] || '');
  if (!want || !got) return false;
  const a = crypto.createHash('sha256').update(want).digest();
  const b = crypto.createHash('sha256').update(got).digest();
  return crypto.timingSafeEqual(a, b);
}

function valid(d) {
  return d && typeof d === 'object' && d.settings && typeof d.settings === 'object' &&
    Array.isArray(d.players) && Array.isArray(d.nights) &&
    d.players.every(p => p && typeof p.id === 'string' && typeof p.name === 'string') &&
    d.nights.every(n => n && typeof n.id === 'string' && typeof n.date === 'string' && Array.isArray(n.entries));
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  let raw = '';
  for await (const chunk of req) raw += chunk;
  return raw ? JSON.parse(raw) : {};
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const cfg = redisConfig();
  if (!cfg) return res.status(500).json({ error: 'Storage is not connected. Add Upstash Redis to this Vercel project.' });

  try {
    if (req.method === 'GET') {
      const { result } = await redis(cfg, '', ['GET', KEY]);
      const stored = result ? JSON.parse(result) : null;
      return res.status(200).json(stored || { rev: 0, data: null });
    }

    let body;
    try { body = await readBody(req); } catch (e) { return res.status(400).json({ error: 'Body is not JSON' }); }

    if (req.method === 'POST' && body.action === 'check') {
      if (!process.env.ADMIN_PIN) return res.status(500).json({ error: 'ADMIN_PIN is not set in Vercel.' });
      return pinOk(req) ? res.status(200).json({ ok: true }) : res.status(401).json({ error: 'Wrong PIN' });
    }

    if (req.method === 'PUT') {
      if (!process.env.ADMIN_PIN) return res.status(500).json({ error: 'ADMIN_PIN is not set in Vercel.' });
      if (!pinOk(req)) return res.status(401).json({ error: 'Wrong PIN' });
      if (!valid(body.data)) return res.status(400).json({ error: 'That is not a valid bank' });
      const { result } = await redis(cfg, '', ['GET', KEY]);
      const current = result ? JSON.parse(result) : { rev: 0 };
      if ((body.rev || 0) !== current.rev) return res.status(409).json({ error: 'Changed elsewhere', rev: current.rev });
      const next = JSON.stringify({ rev: current.rev + 1, savedAt: new Date().toISOString(), data: body.data });
      const cmds = [['SET', KEY, next]];
      if (result) cmds.push(['LPUSH', HISTORY, result], ['LTRIM', HISTORY, 0, 29]);
      await redis(cfg, '/pipeline', cmds);
      return res.status(200).json({ rev: current.rev + 1 });
    }

    res.setHeader('Allow', 'GET, POST, PUT');
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    return res.status(502).json({ error: e.message || 'Storage error' });
  }
};
