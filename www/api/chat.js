const { db, cors, isAdmin, body, notifyOrder, getCatalog } = require('./_lib');
const { answer } = require('./_bot');
module.exports = async (req, res) => {
  if (cors(req, res)) return;
  try {
    const r = await db();
    const read = async id => (await r.lRange('chat:' + id, -50, -1)).map(x => JSON.parse(x));
    const add = async (id, f, t, extra) => {
      await r.rPush('chat:' + id, JSON.stringify({ f, t, at: Date.now(), ...(extra || {}) }));
      await r.expire('chat:' + id, 2592000);
      await r.hSet('chats', id, String(Date.now()));
    };
    const b = (req.method === 'POST' || req.method === 'DELETE') ? body(req) : req.query || {};
    const id = /^c[a-z0-9]{16,30}$/.test(b.id) ? b.id : null;
    if (req.method === 'DELETE') {
      if (!isAdmin(req)) return res.status(401).json({ error: 'code' });
      if (b.confirm !== true) return res.status(400).json({ error: 'confirm' });
      let ids = Array.isArray(b.ids) ? b.ids.filter(x => /^c[a-z0-9]{16,30}$/.test(x)).slice(0, 100) : (id ? [id] : []);
      if (b.all === true) ids = Object.keys(await r.hGetAll('chats'));
      let deleted = 0;
      for (const c of ids) {
        deleted += await r.del('chat:' + c);
        await r.hDel('chats', c);
        await r.hDel('chatread', c);
        await r.hDel('chatcread', c);
        await r.del('chatmail:' + c);
      }
      return res.status(200).json({ ok: true, deleted });
    }
    if (req.method === 'POST' && b.admin && b.read) {
      if (!isAdmin(req)) return res.status(401).json({ error: 'code' });
      const ids = Array.isArray(b.ids) ? b.ids.filter(x => /^c[a-z0-9]{16,30}$/.test(x)).slice(0, 30) : (id ? [id] : []);
      for (const c of ids) {
        const m = await read(c);
        const last = m.filter(x => x.f === 'c').reduce((a, x) => Math.max(a, x.at || 0), 0);
        if (last) await r.hSet('chatread', c, String(last));
      }
      return res.status(200).json({ ok: true });
    }
    if (req.method === 'POST' && b.clientRead) {
      if (!id) return res.status(400).json({ error: 'data' });
      const m = await read(id);
      const last = m.filter(x => x.f === 'a').reduce((a, x) => Math.max(a, x.at || 0), 0);
      if (last) await r.hSet('chatcread', id, String(last));
      return res.status(200).json({ ok: true, unread: 0 });
    }
    if (req.method === 'POST') {
      const text = String(b.text || '').trim().slice(0, 500);
      if (!id || !text) return res.status(400).json({ error: 'data' });
      if (b.admin) {
        if (!isAdmin(req)) return res.status(401).json({ error: 'code' });
        await add(id, 'a', text);
        await r.hSet('chatread', id, String(Date.now()));
        return res.status(200).json(await read(id));
      }
      const day = new Date().toISOString().slice(0, 10);
      const count = await r.incr('chatn:' + id + day);
      const total = await r.incr('chatall:' + day);
      if (count > 30 || total > 300) return res.status(429).json({ error: 'limit' });
      await add(id, 'c', text);
      const h = await read(id);
      // الروبو كيجاوب من بيانات التطبيق، إلا كانت مولات المحل كتهضر دابا
      if (!h.some(m => m.f === 'a' && Date.now() - m.at < 600000)) {
        const catalog = await getCatalog(r).catch(() => null);
        if (catalog) {
          const stock = await r.hGetAll('stock').catch(() => ({}));
          const counts = {};
          const orders = Object.values(await r.hGetAll('orders').catch(() => ({})))
            .map(x => { try { return JSON.parse(x); } catch (e) { return null; } }).filter(Boolean);
          orders.forEach(o => (o.items || []).forEach(i => { counts[i.pid] = (counts[i.pid] || 0) + (Number(i.qty) || 0); }));
          catalog.products = (catalog.products || []).map(p => ({ ...p, ordered: counts[p.id] || 0,
            stock: stock[p.name] == null ? null : Number(stock[p.name]) }));
          const a = answer(text, catalog, orders, h.slice(0, -1),
            ['da', 'ar', 'fr', 'en'].includes(b.lang) ? b.lang : undefined);
          await add(id, 'ai', a.t, { pids: a.pids, sugg: a.sugg });
          if (a.known) {
            // تجاوب من التطبيق: ما تبقاش شارة جداد عند فاطمة
            await r.hSet('chatread', id, String(Date.now()));
          } else if (await r.set('chatmail:' + id, '1', { NX: true, EX: 3600 })) {
            await notifyOrder(catalog.settings, 'رسالة جديدة في محادثة فراح شوب', [text]).catch(() => {});
          }
        }
      }
      return res.status(200).json(await read(id));
    }
    if (id && b.unread) {
      const m = await read(id);
      const seen = Number(await r.hGet('chatcread', id) || 0);
      const unread = m.filter(x => x.f === 'a' && (x.at || 0) > seen).length;
      return res.status(200).json({ unread });
    }
    if (id) return res.status(200).json(await read(id));
    if (!isAdmin(req)) return res.status(401).json({ error: 'code' });
    const chats = Object.entries(await r.hGetAll('chats')).sort((a, b) => b[1] - a[1]).slice(0, 30);
    const seen = await r.hGetAll('chatread');
    const out = [];
    let unread = 0;
    for (const [c] of chats) {
      const m = await read(c);
      if (!m.length) continue;
      const u = m.filter(x => x.f === 'c' && (x.at || 0) > Number(seen[c] || 0)).length;
      unread += u;
      out.push({ id: c, m, unread: u });
    }
    if (b.unread) return res.status(200).json({ unread });
    res.status(200).json(out);
  } catch (e) { res.status(500).json({ error: 'db' }); }
};
