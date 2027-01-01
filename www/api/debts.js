// دفتر الدين ديال فاطمة: أدمين بوحدو، محفوظ في Redis، ما كيبان والو للعامة.
const { db, cors, isAdmin, body } = require('./_lib');
const str = (v, n) => String(v == null ? '' : v).slice(0, n).trim();
const money = v => Math.round((Number(v) || 0) * 100) / 100;

module.exports = async (req, res) => {
  if (cors(req, res)) return;
  if (!isAdmin(req)) return res.status(401).json({ error: 'code' });
  try {
    const r = await db();
    if (req.method === 'POST') {
      const input = body(req);
      const name = str(input.name, 120);
      const amount = money(input.amount);
      if (!name || !(amount > 0) || amount > 1000000) return res.status(400).json({ error: 'data' });
      const phone = str(input.phone, 40).replace(/[^\d+]/g, '');
      const date = /^\d{4}-\d{2}-\d{2}$/.test(str(input.date, 10)) ? str(input.date, 10) : new Date().toISOString().slice(0, 10);
      const d = {
        id: 'd' + Date.now() + Math.floor(Math.random() * 1000),
        name, phone, amount, paid: 0, note: str(input.note, 300), date, at: Date.now()
      };
      await r.hSet('debts', d.id, JSON.stringify(d));
      return res.status(200).json({ ok: true, debt: d });
    }
    if (req.method === 'PATCH') {
      // خلاص كلي أو جزئي: pay هو المبلغ المدفوع دابا، كينقص من الباقي
      const { id, pay } = body(req);
      const raw = await r.hGet('debts', str(id, 40));
      if (!raw) return res.status(404).json({ error: 'notfound' });
      const d = JSON.parse(raw);
      const left = money(d.amount - (d.paid || 0));
      const p = money(pay);
      if (!(p > 0) || p > left) return res.status(400).json({ error: 'amount', left });
      d.paid = money((d.paid || 0) + p);
      d.lastPayAt = Date.now();
      await r.hSet('debts', d.id, JSON.stringify(d));
      return res.status(200).json({ ok: true, debt: d, left: money(d.amount - d.paid) });
    }
    if (req.method === 'DELETE') {
      const { id, confirm } = body(req);
      if (confirm !== true) return res.status(400).json({ error: 'confirm' });
      const deleted = await r.hDel('debts', str(id, 40));
      return res.status(200).json({ ok: true, deleted });
    }
    const all = Object.values(await r.hGetAll('debts')).map(x => { try { return JSON.parse(x); } catch (e) { return null; } }).filter(Boolean);
    all.sort((a, b) => b.at - a.at);
    res.status(200).json(all);
  } catch (e) { res.status(500).json({ error: 'db' }); }
};
