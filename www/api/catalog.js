const { db, cors, isAdmin, body, rateLimit, getCatalog, setCatalog, sanitizeCatalog } = require('./_lib');

// Catalogue partagé entre toutes les clientes et l'admin de Fatima.
// GET public : produits, catégories, réglages, avis (sans les Gmail).
// POST admin : enregistre tout le catalogue (produits, prix, photos, banque…).
// POST public {action:'review'} : ajoute un avis, limité par adresse réseau.
module.exports = async (req, res) => {
  if (cors(req, res)) return;
  try {
    const r = await db();
    if (req.method === 'GET') {
      const catalog = await getCatalog(r);
      if (!catalog) return res.status(200).json({ seeded: false });
      const out = { seeded: true, ...catalog };
      // الأكثر طلبًا من الطلبات الحقيقية فقط (كمية لكل منتوج، بلا معلومات الزبونات)
      try {
        const counts = {};
        Object.values(await r.hGetAll('orders')).forEach(raw => {
          try { (JSON.parse(raw).items || []).forEach(i => { counts[i.pid] = (counts[i.pid] || 0) + (Number(i.qty) || 0); }); } catch (e) {}
        });
        const stock = await r.hGetAll('stock').catch(() => ({}));
        out.products = (catalog.products || []).map(p => ({ ...p, ordered: counts[p.id] || 0,
          stock: stock[p.name] == null ? null : Number(stock[p.name]) }));
      } catch (e) {}
      if (!isAdmin(req)) out.reviews = (catalog.reviews || []).map(({ gmail, ...rest }) => rest);
      return res.status(200).json(out);
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
    const b = body(req);
    if (b.action === 'review') {
      if (!(await rateLimit(r, req, 'review', 10, 3600))) return res.status(429).json({ error: 'limit' });
      const catalog = await getCatalog(r);
      if (!catalog) return res.status(409).json({ error: 'seed' });
      const gmail = String(b.gmail || '').trim().toLowerCase();
      const text = String(b.text || '').trim().slice(0, 600);
      const stars = Math.min(5, Math.max(1, parseInt(b.stars, 10) || 0));
      const pid = String(b.pid || '').slice(0, 60);
      if (!/^[^\s@]+@gmail\.com$/.test(gmail) || !text || !catalog.products.some(p => p.id === pid))
        return res.status(400).json({ error: 'data' });
      const review = { id: 'r' + Date.now() + Math.random().toString(36).slice(2, 7), pid,
        name: gmail.split('@')[0].slice(0, 60), gmail, stars, text, at: Date.now() };
      catalog.reviews = [...(catalog.reviews || []), review].slice(-1000);
      catalog.updatedAt = Date.now();
      await setCatalog(r, catalog);
      const { gmail: _g, ...pub } = review;
      return res.status(200).json({ ok: true, review: pub });
    }
    if (!isAdmin(req)) return res.status(401).json({ error: 'code' });
    if (JSON.stringify(b).length > 3800000) return res.status(413).json({ error: 'big' });
    const catalog = sanitizeCatalog(b.catalog || b);
    if (!catalog.products.length) return res.status(400).json({ error: 'empty' });
    await setCatalog(r, catalog);
    return res.status(200).json({ ok: true, seeded: true, updatedAt: catalog.updatedAt, products: catalog.products.length });
  } catch (e) { res.status(500).json({ error: 'db' }); }
};
