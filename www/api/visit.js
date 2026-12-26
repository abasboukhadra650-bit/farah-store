const { db, cors, isAdmin, body } = require('./_lib');
module.exports = async (req, res) => {
  if (cors(req, res)) return;
  try {
    const r = await db();
    if (req.method === 'POST') {
      const b = body(req), h = req.headers;
      await r.lPush('visits', JSON.stringify({
        at: Date.now(), id: String(b.id || '').slice(0, 20), device: String(b.device || '').slice(0, 60),
        src: b.src === 'app' ? 'app' : 'web',
        city: decodeURIComponent(h['x-vercel-ip-city'] || ''), country: h['x-vercel-ip-country'] || ''
      }));
      await r.lTrim('visits', 0, 999);
      return res.status(200).json({ ok: true });
    }
    if (!isAdmin(req)) return res.status(401).json({ error: 'code' });
    res.status(200).json((await r.lRange('visits', 0, 199)).map(x => JSON.parse(x)));
  } catch (e) { res.status(500).json({ error: 'db' }); }
};
