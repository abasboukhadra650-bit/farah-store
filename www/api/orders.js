const { db, cors, isAdmin, body, notify, mail } = require('./_lib');
// numéro de facture unique et croissant
async function number(r, o) {
  if (!o.invoice) o.invoice = 'F-' + new Date(o.at).getFullYear() + '-' + String(await r.incr('invoiceSeq')).padStart(5, '0');
  return o;
}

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
      const old = await r.hGet('orders', o.id);
      if (old) return res.status(200).json({ ok: true, invoice: JSON.parse(old).invoice });
      delete o.invoice;
      await r.hSet('orders', o.id, JSON.stringify(await number(r, o)));
      for (const i of o.items) {
        const n = String(i.name).slice(0, 120);
        if (await r.hExists('stock', n)) await r.hIncrBy('stock', n, -i.qty);
      }
      await mail('🛍️ طلب جديد ' + o.code + ' — ' + o.total + ' DH', 'دخلي للأدمن باش تشوفي الطلب:\nhttps://farah-shop-www.vercel.app');
      await notify('🛍️ طلب جديد ' + o.code + ' — ' + o.total + ' DH\nhttps://farah-shop-www.vercel.app');
      return res.status(200).json({ ok: true, invoice: o.invoice });
    }
    // suivi public : seulement le statut et le numéro de facture
    const ids = req.method === 'GET' && req.query && req.query.ids;
    if (ids) {
      const out = [];
      for (const id of String(ids).split(',').slice(0, 30)) {
        const raw = await r.hGet('orders', id);
        if (!raw) continue;
        const o = JSON.parse(raw);
        if (!o.invoice) await r.hSet('orders', id, JSON.stringify(await number(r, o)));
        out.push({ id, status: o.status, invoice: o.invoice });
      }
      return res.status(200).json(out);
    }
    if (!isAdmin(req)) return res.status(401).json({ error: 'code' });
    if (req.method === 'PATCH') {
      const { id, status } = body(req);
      const raw = await r.hGet('orders', String(id));
      if (raw) await r.hSet('orders', String(id), JSON.stringify({ ...JSON.parse(raw), status: Number(status) || 0 }));
      return res.status(200).json({ ok: true });
    }
    const all = Object.values(await r.hGetAll('orders')).map(x => JSON.parse(x));
    for (const o of all.sort((a, b) => a.at - b.at))
      if (!o.invoice) await r.hSet('orders', o.id, JSON.stringify(await number(r, o)));
    res.status(200).json(all.reverse());
  } catch (e) { res.status(500).json({ error: 'db' }); }
};
