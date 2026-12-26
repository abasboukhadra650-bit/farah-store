const { db, cors, isAdmin, body } = require('./_lib');
module.exports = async (req, res) => {
  if (cors(req, res)) return;
  try {
    const r = await db();
    if (req.method === 'POST') {
      const o = body(req);
      if (!/^o\d+$/.test(o.id) || !o.name || !o.phone || !Array.isArray(o.items) || JSON.stringify(o).length > 8000)
        return res.status(400).json({ error: 'data' });
      // identifiants et nombres vérifiés : ils sont affichés dans l'admin
      o.code = 'FS-' + o.id.slice(-6); o.status = 0; o.at = Date.now();
      for (const k of ['total', 'subtotal', 'delivery']) o[k] = Number(o[k]) || 0;
      o.items = o.items.map(i => ({ ...i, qty: Number(i.qty) || 1, price: i.price == null ? null : Number(i.price) || 0 }));
      await r.hSetNX('orders', o.id, JSON.stringify(o));
      return res.status(200).json({ ok: true });
    }
    if (!isAdmin(req)) return res.status(401).json({ error: 'code' });
    if (req.method === 'PATCH') {
      const { id, status } = body(req);
      const raw = await r.hGet('orders', String(id));
      if (raw) await r.hSet('orders', String(id), JSON.stringify({ ...JSON.parse(raw), status: Number(status) || 0 }));
      return res.status(200).json({ ok: true });
    }
    const all = Object.values(await r.hGetAll('orders')).map(x => JSON.parse(x));
    res.status(200).json(all.sort((a, b) => b.at - a.at));
  } catch (e) { res.status(500).json({ error: 'db' }); }
};
