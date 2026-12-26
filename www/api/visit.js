const { db, cors, isAdmin, body, mail } = require('./_lib');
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
      // un seul message par téléphone et par jour
      if (await r.set('seen:' + String(b.id || '').slice(0, 20), '1', { NX: true, EX: 86400 }))
        await mail('👀 زيارة جديدة — فراح شوب', 'دخل شي واحد للموقع' + (h['x-vercel-ip-city'] ? ' من ' + decodeURIComponent(h['x-vercel-ip-city']) : ''));
      return res.status(200).json({ ok: true });
    }
    if (!isAdmin(req)) return res.status(401).json({ error: 'code' });
    res.status(200).json((await r.lRange('visits', 0, 199)).map(x => JSON.parse(x)));
  } catch (e) { res.status(500).json({ error: 'db' }); }
};
