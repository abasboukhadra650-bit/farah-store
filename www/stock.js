const { db, cors, isAdmin, body } = require('./_lib');
module.exports = async (req, res) => {
  if (cors(req, res)) return;
  if (!isAdmin(req)) return res.status(401).json({ error: 'code' });
  try {
    const r = await db();
    if (req.method === 'POST') {
      const { name, qty } = body(req), n = String(name).slice(0, 120);
      if (qty === '' || qty == null) await r.hDel('stock', n);
      else await r.hSet('stock', n, String(Math.max(0, parseInt(qty, 10) || 0)));
    }
    res.status(200).json(await r.hGetAll('stock'));
  } catch (e) { res.status(500).json({ error: 'db' }); }
};
