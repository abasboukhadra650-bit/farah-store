const { createClient } = require('redis');
let client;
async function db() {
  if (!client) { client = createClient({ url: process.env.REDIS_URL }); client.on('error', () => {}); }
  if (!client.isOpen) await client.connect();
  return client;
}
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const r = await db();
    if (req.method === 'POST') {
      const b = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
      const h = req.headers;
      const v = {
        at: Date.now(),
        id: String(b.id || '').slice(0, 20),
        device: String(b.device || '').slice(0, 60),
        city: decodeURIComponent(h['x-vercel-ip-city'] || ''),
        country: h['x-vercel-ip-country'] || ''
      };
      await r.lPush('visits', JSON.stringify(v));
      await r.lTrim('visits', 0, 999);
      return res.status(200).json({ ok: true });
    }
    if (!process.env.ADMIN_KEY || req.headers['x-admin-key'] !== process.env.ADMIN_KEY)
      return res.status(401).json({ error: 'code' });
    const list = await r.lRange('visits', 0, 199);
    res.status(200).json(list.map(x => JSON.parse(x)));
  } catch (e) {
    res.status(500).json({ error: 'db' });
  }
};
