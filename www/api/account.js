const { db, cors, isAdmin, body, rateLimit, getCatalog, sendCodeMail } = require('./_lib');
const crypto = require('crypto');

// حسابات الزبونات: تسجيل اختياري، الشراء بلا حساب يبقى خدام.
// كلمة السر ما كتتخزنش: غير بصمة scrypt بملح. الجلسة رمز عشوائي،
// وكيتخزن غير الهاش ديالو. النقاط من الطلبات الحقيقية بنفس النمرة:
// نقطة على كل 10 دراهم من مجموع الطلبات.
const str = (v, n) => String(v == null ? '' : v).slice(0, n);
const digits = v => String(v || '').replace(/\D/g, '');
const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 64).toString('hex');
const tokenHash = t => crypto.createHash('sha256').update(String(t)).digest('hex');

async function accountView(r, acc) {
  const phone9 = digits(acc.phone).slice(-9);
  let points = 0;
  const orders = [];
  try {
    Object.values(await r.hGetAll('orders')).forEach(raw => {
      try {
        const o = JSON.parse(raw);
        if (digits(o.phone).slice(-9) === phone9 && phone9.length === 9) {
          if (Number(o.status) !== 4) points += Math.floor((Number(o.total) || 0) / 10);
          orders.push({ id: o.id, code: o.code, invoice: o.invoice || '', total: Number(o.total) || 0,
            subtotal: Number(o.subtotal) || 0, discount: Number(o.discount) || 0, delivery: Number(o.delivery) || 0,
            phone: o.phone || '', at: Number(o.at) || 0, status: Number(o.status) || 0,
            confirmedAt: Number(o.confirmedAt) || 0, cancelledAt: Number(o.cancelledAt) || 0,
            items: o.items || [] });
        }
      } catch (e) {}
    });
  } catch (e) {}
  orders.sort((a, b) => b.at - a.at);
  return { name: acc.name, phone: acc.phone, gmail: acc.gmail, points, orders: orders.slice(0, 30) };
}

async function newSession(r, gmail) {
  const token = crypto.randomBytes(32).toString('hex');
  await r.hSet('sessions', tokenHash(token), JSON.stringify({ gmail, exp: Date.now() + 90 * 864e5 }));
  return token;
}

module.exports = async (req, res) => {
  if (cors(req, res)) return;
  try {
    const r = await db();
    if (req.method === 'GET') {
      // لائحة الزبونات المسجلات للأدمين بوحدو، بلا بصمات كلمات السر
      if (!isAdmin(req)) return res.status(401).json({ error: 'code' });
      const all = await r.hGetAll('accounts');
      const out = [];
      for (const raw of Object.values(all)) {
        try { const a = JSON.parse(raw); out.push(await accountView(r, a)); } catch (e) {}
      }
      out.sort((a, b) => b.points - a.points);
      return res.status(200).json(out);
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
    const b = body(req);

    if (b.action === 'register' || b.action === 'login') {
      if (!(await rateLimit(r, req, 'account', 20, 3600))) return res.status(429).json({ error: 'limit' });
      const gmail = str(b.gmail, 120).trim().toLowerCase();
      const pw = String(b.password || '');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(gmail) || pw.length < 6 || pw.length > 100)
        return res.status(400).json({ error: 'data' });
      const existing = await r.hGet('accounts', gmail);
      if (b.action === 'register') {
        if (existing) return res.status(409).json({ error: 'exists' });
        const name = str(b.name, 80).trim();
        const phone = str(b.phone, 30).trim();
        if (!name || digits(phone).length < 9) return res.status(400).json({ error: 'data' });
        // تسجيل حقيقي: الحساب ما كيتفتح حتى تأكد الزبونة الكود اللي وصلها في جيمايلها
        const salt = crypto.randomBytes(16).toString('hex');
        const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
        const pend = { name, phone, gmail, salt, hash: hashPw(pw, salt),
          codeHash: tokenHash(code), exp: Date.now() + 10 * 60e3, attempts: 0, at: Date.now() };
        await r.hSet('pending', gmail, JSON.stringify(pend));
        const sent = await sendCodeMail(gmail, code);
        if (sent !== 'sent') {
          await r.hDel('pending', gmail);
          return res.status(503).json({ error: sent === 'off' ? 'mail-off' : 'mail-failed' });
        }
        return res.status(200).json({ ok: true, pending: true, gmail });
      }
      if (!existing) return res.status(401).json({ error: 'login' });
      const acc = JSON.parse(existing);
      if (!acc.salt || !acc.hash) return res.status(401).json({ error: 'login' });
      const given = Buffer.from(hashPw(pw, acc.salt), 'hex');
      const real = Buffer.from(acc.hash, 'hex');
      if (given.length !== real.length || !crypto.timingSafeEqual(given, real))
        return res.status(401).json({ error: 'login' });
      const token = await newSession(r, gmail);
      return res.status(200).json({ ok: true, token, account: await accountView(r, acc) });
    }

    if (b.action === 'verify' || b.action === 'resend') {
      if (!(await rateLimit(r, req, 'account', 20, 3600))) return res.status(429).json({ error: 'limit' });
      const gmail = str(b.gmail, 120).trim().toLowerCase();
      const raw = await r.hGet('pending', gmail);
      if (!raw) return res.status(400).json({ error: 'no-pending' });
      const pend = JSON.parse(raw);
      if (Number(pend.exp) < Date.now()) { await r.hDel('pending', gmail); return res.status(400).json({ error: 'code-expired' }); }
      if (b.action === 'resend') {
        const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
        pend.codeHash = tokenHash(code); pend.exp = Date.now() + 10 * 60e3; pend.attempts = 0;
        await r.hSet('pending', gmail, JSON.stringify(pend));
        const sent = await sendCodeMail(gmail, code);
        if (sent !== 'sent') return res.status(503).json({ error: sent === 'off' ? 'mail-off' : 'mail-failed' });
        return res.status(200).json({ ok: true, pending: true, gmail });
      }
      pend.attempts = Number(pend.attempts || 0) + 1;
      if (pend.attempts > 5) { await r.hDel('pending', gmail); return res.status(429).json({ error: 'code-attempts' }); }
      await r.hSet('pending', gmail, JSON.stringify(pend));
      const given = Buffer.from(tokenHash(str(b.code, 10).trim()), 'hex');
      const real = Buffer.from(String(pend.codeHash || ''), 'hex');
      if (given.length !== real.length || !crypto.timingSafeEqual(given, real))
        return res.status(401).json({ error: 'code' });
      if (await r.hGet('accounts', gmail)) { await r.hDel('pending', gmail); return res.status(409).json({ error: 'exists' }); }
      const acc = { name: pend.name, phone: pend.phone, gmail, salt: pend.salt, hash: pend.hash, at: Date.now(), verified: true };
      await r.hSet('accounts', gmail, JSON.stringify(acc));
      await r.hDel('pending', gmail);
      const token = await newSession(r, gmail);
      return res.status(200).json({ ok: true, token, account: await accountView(r, acc) });
    }

    if (b.action === 'google') {
      // دخول Google حقيقي: كنتحققو من التوكن عند Google، وخاص aud يطابق
      // Client ID اللي حطاتو فاطمة في إعدادات الأدمين. بلا Client ID ما كيخدمش.
      if (!(await rateLimit(r, req, 'account', 20, 3600))) return res.status(429).json({ error: 'limit' });
      const cat = await getCatalog(r);
      const cid = cat && cat.settings && cat.settings.googleClientId;
      const cred = str(b.credential, 4000);
      if (!cid || !cred) return res.status(400).json({ error: 'google-off' });
      let info;
      try {
        const vr = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(cred),
          { signal: AbortSignal.timeout(8000) });
        if (!vr.ok) return res.status(401).json({ error: 'google' });
        info = await vr.json();
      } catch (e) { return res.status(401).json({ error: 'google' }); }
      const gmail = str(info.email, 120).trim().toLowerCase();
      if (info.aud !== cid || info.email_verified !== 'true' && info.email_verified !== true ||
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(gmail) || Number(info.exp) * 1000 < Date.now())
        return res.status(401).json({ error: 'google' });
      let acc;
      const existing = await r.hGet('accounts', gmail);
      if (existing) acc = JSON.parse(existing);
      else {
        acc = { name: str(info.name, 80).trim() || gmail.split('@')[0], phone: '', gmail,
          google: true, at: Date.now() };
        await r.hSet('accounts', gmail, JSON.stringify(acc));
      }
      const token = await newSession(r, gmail);
      return res.status(200).json({ ok: true, token, account: await accountView(r, acc) });
    }

    if (b.action === 'me' || b.action === 'logout') {
      const token = str(b.token, 200);
      if (!token) return res.status(401).json({ error: 'session' });
      const raw = await r.hGet('sessions', tokenHash(token));
      if (!raw) return res.status(401).json({ error: 'session' });
      const sess = JSON.parse(raw);
      if (b.action === 'logout') { await r.hDel('sessions', tokenHash(token)); return res.status(200).json({ ok: true }); }
      if (Number(sess.exp) < Date.now()) { await r.hDel('sessions', tokenHash(token)); return res.status(401).json({ error: 'session' }); }
      const accRaw = await r.hGet('accounts', sess.gmail);
      if (!accRaw) return res.status(401).json({ error: 'session' });
      return res.status(200).json({ ok: true, account: await accountView(r, JSON.parse(accRaw)) });
    }

    return res.status(400).json({ error: 'action' });
  } catch (e) { res.status(500).json({ error: 'db' }); }
};
