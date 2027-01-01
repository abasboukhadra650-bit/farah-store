const { db, cors, isAdmin, body, mail } = require('./_lib');
const SYSTEM = `أنت مساعد متجر "فراح شوب" (حي المصلى، القباب، إقليم خنيفرة). جاوب باختصار وبلغة الزبونة (الدارجة غالباً).
معلومات: حوايج نساء ورجال ودراري، أحذية، ساكات وأكسسوارات. الطلب من الموقع. التوصيل للمغرب كامل، والثمن كيبان عند الطلب حسب المدينة. الدفع عند التوصيل ممكن. التبديل في 3 أيام. الهاتف +212 646-529098.
ما تخترعش أثمنة ولا توفر السلعة ولا مواعيد. إلا ما عرفتيش، قول بلي مولات المحل غادي تجاوب هنا.`;
const WELCOME = 'مرحبا بيك فـ فراح شوب 🌸 توصلنا برسالتك، ومولات المحل غادي تجاوبك هنا.';

async function ai(history) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST', signal: AbortSignal.timeout(8000),
    headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: 'claude-haiku-5-5', max_tokens: 400, system: SYSTEM,
      messages: history.slice(-8).map(m => ({ role: m.f === 'c' ? 'user' : 'assistant', content: m.t })).filter((m, i, a) => a.slice(0, i + 1).some(x => x.role === 'user')) })
  });
  if (!res.ok) throw new Error(res.status);
  return (await res.json()).content.filter(c => c.type === 'text').map(c => c.text).join('');
}

module.exports = async (req, res) => {
  if (cors(req, res)) return;
  try {
    const r = await db();
    const read = async id => (await r.lRange('chat:' + id, -50, -1)).map(x => JSON.parse(x));
    const add = async (id, f, t) => {
      await r.rPush('chat:' + id, JSON.stringify({ f, t, at: Date.now() }));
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
      if (await r.set('chatmail:' + id, '1', { NX: true, EX: 3600 }))
        await mail('💬 رسالة جديدة فالموقع', text);
      const h = await read(id);
      // ما يجاوبش الذكاء الاصطناعي إلا كانت مولات المحل كتهضر
      if (!h.some(m => m.f === 'a' && Date.now() - m.at < 600000)) {
        let answer = '';
        if (process.env.ANTHROPIC_API_KEY) { try { answer = await ai(h); } catch (e) { console.error('ai', e.message); } }
        if (!answer && !h.some(m => m.f === 'ai')) answer = WELCOME;
        if (answer) await add(id, 'ai', answer);
      }
      return res.status(200).json(await read(id));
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
