const { createClient } = require('redis');
const crypto = require('crypto');
let client;
exports.db = async () => {
  if (!client) { client = createClient({ url: process.env.REDIS_URL }); client.on('error', () => {}); }
  if (!client.isOpen) await client.connect();
  return client;
};
exports.cors = (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,x-admin-key');
  if (req.method === 'OPTIONS') { res.status(204).end(); return true; }
  return false;
};
exports.isAdmin = req => !!process.env.ADMIN_KEY && req.headers['x-admin-key'] === process.env.ADMIN_KEY;
exports.body = req => (typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {});

// Limite simple par adresse réseau (hachée, jamais affichée)
exports.rateLimit = async (r, req, bucket, max, seconds) => {
  const ip = String(req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || 'unknown').split(',')[0].trim();
  const key = 'rl:' + bucket + ':' + crypto.createHash('sha256').update(ip).digest('hex').slice(0, 24);
  const n = await r.incr(key);
  if (n === 1) await r.expire(key, seconds);
  return n <= max;
};

// Catalogue partagé : produits, catégories, réglages (banque, livraison), avis
const CATALOG_KEY = 'farah:catalog';
exports.getCatalog = async r => {
  const raw = await r.get(CATALOG_KEY);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
};
exports.setCatalog = async (r, catalog) => { await r.set(CATALOG_KEY, JSON.stringify(catalog)); };

const str = (v, n) => String(v == null ? '' : v).slice(0, n);
const numOrNull = v => (v == null || v === '' ? null : Math.max(0, Number(v) || 0));
const list = v => (Array.isArray(v) ? v.slice(0, 30).map(x => str(x, 60)).filter(Boolean) : []);
const imgOk = v => {
  const s = str(v, 900000);
  return /^(assets\/[\w.\-]+|https:\/\/[^\s"']+|data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+)$/.test(s) ? s : '';
};
exports.sanitizeCatalog = input => {
  const c = input || {};
  const products = (Array.isArray(c.products) ? c.products : []).slice(0, 500).map(p => ({
    id: str(p.id, 60), name: str(p.name, 160), cat: str(p.cat, 60),
    price: numOrNull(p.price), oldPrice: numOrNull(p.oldPrice),
    img: imgOk(p.img), img2: imgOk(p.img2),
    ig: /^https:\/\/(www\.)?instagram\.com\//.test(str(p.ig, 300)) ? str(p.ig, 300) : '',
    sizes: list(p.sizes), colors: list(p.colors),
    badge: ['new', 'sale', 'best'].includes(p.badge) ? p.badge : '',
    likes: Math.max(0, parseInt(p.likes, 10) || 0), desc: str(p.desc, 600)
  })).filter(p => p.id && p.name);
  const cats = (Array.isArray(c.cats) ? c.cats : []).slice(0, 60)
    .map(x => ({ id: str(x.id, 60), name: str(x.name, 80) })).filter(x => x.id);
  const delivery = [0, 1, 2, 3].map(i => Math.max(0, Number((c.settings || {}).delivery && c.settings.delivery[i]) || 0));
  const reviews = (Array.isArray(c.reviews) ? c.reviews : []).slice(0, 1000).map(r => ({
    id: str(r.id, 60), pid: str(r.pid, 60), name: str(r.name, 60),
    gmail: str(r.gmail, 120), stars: Math.min(5, Math.max(1, parseInt(r.stars, 10) || 0)),
    text: str(r.text, 600), at: Number(r.at) || Date.now(),
    verified: !!r.verified, helpful: Math.max(0, parseInt(r.helpful, 10) || 0),
    size: str(r.size, 60), color: str(r.color, 60),
    img: /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(str(r.img, 400000)) ? str(r.img, 400000) : ''
  })).filter(r => r.id && r.pid && r.text);
  const notifyEmail = str((c.settings || {}).notifyEmail, 120).trim().toLowerCase();
  const notifyPhone = str((c.settings || {}).notifyPhone, 30).replace(/[^+\d]/g, '');
  const pr = (c.settings || {}).promo || {};
  const promoCode = str(pr.code, 30).trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  const promoPct = Math.min(90, Math.max(0, Number(pr.percent) || 0));
  const promo = { on: !!pr.on && !!promoCode && promoPct > 0, text: str(pr.text, 140),
    code: promoCode, percent: promoPct,
    minTotal: Math.max(0, Number(pr.minTotal) || 0),
    endsAt: Math.max(0, Number(pr.endsAt) || 0) };
  const bn = (c.settings || {}).banner || {};
  const banner = { on: !!bn.on, title: str(bn.title, 120), text: str(bn.text, 220) };
  return { products, cats, settings: { bank: str((c.settings || {}).bank, 600), delivery, promo, banner,
    deliveryDays: str((c.settings || {}).deliveryDays, 20).trim(),
    notifyEmail: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(notifyEmail) ? notifyEmail : '',
    notifyPhone: notifyPhone.replace(/\D/g, '').length >= 9 ? notifyPhone : '',
    googleClientId: /^[\w-]+\.apps\.googleusercontent\.com$/.test(str((c.settings || {}).googleClientId, 120).trim()) ? str((c.settings || {}).googleClientId, 120).trim() : '' }, reviews, updatedAt: Date.now() };
};

// إشعار طلب جديد للمالكة: جيمايل فابور بلا مفتاح (FormSubmit، تفعيل مرة وحدة
// من جيمايلها) + واتساب CallMeBot إلا تحط المفتاح في Vercel + Gmail SMTP إلا تضبط.
// بلا معلومات شخصية ديال الزبونة: غير رقم الطلب والمجموع والمنتوجات.
const SITE = 'https://farah-shop-www.vercel.app';
const DEFAULT_EMAIL = 'bakhouyafatima2@gmail.com';
const DEFAULT_PHONE = '212646529098';

async function mailFormSubmit(to, subject, lines) {
  try {
    const r = await fetch('https://formsubmit.co/ajax/' + encodeURIComponent(process.env.FORMSUBMIT_ALIAS || to), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json',
        Origin: SITE, Referer: SITE + '/', 'User-Agent': 'FarahShop/1.0' },
      body: JSON.stringify({ _subject: subject, _template: 'table', _captcha: 'false', _url: SITE,
        'الطلب': lines.join('\n'), 'الأدمين': SITE }),
      signal: AbortSignal.timeout(30000)
    });
    const data = await r.json().catch(() => ({}));
    if (String(data.success) === 'true') return 'sent';
    if (/activ/i.test(String(data.message || ''))) return 'activation';
    return 'failed';
  } catch (e) { return 'failed'; }
}

async function mailGmail(subject, text) {
  const { GMAIL_USER: user, GMAIL_APP_PASSWORD: pass } = process.env;
  if (!user || !pass) return 'off';
  try {
    const t = require('nodemailer').createTransport({ service: 'gmail', auth: { user, pass: pass.replace(/\s/g, '') } });
    await t.sendMail({ from: user, to: user, subject, text });
    return 'sent';
  } catch (e) { console.error('mail', e.message); return 'failed'; }
}

async function whatsApp(phone, text) {
  const k = process.env.WA_APIKEY;
  if (!k) return 'needs-key';
  try {
    const r = await fetch('https://api.callmebot.com/whatsapp.php?phone=' + encodeURIComponent(phone) +
      '&apikey=' + encodeURIComponent(k) + '&text=' + encodeURIComponent(text),
      { signal: AbortSignal.timeout(8000) });
    return r.ok ? 'sent' : 'failed';
  } catch (e) { return 'failed'; }
}

// settings: إعدادات الكتالوج (notifyEmail / notifyPhone)؛ الفراغ = النمرة والجيمايل اللي في الصفحة
exports.notifyOrder = async (settings, subject, lines) => {
  const st = settings || {};
  const email = process.env.NOTIFY_EMAIL || st.notifyEmail || DEFAULT_EMAIL;
  const phone = String(process.env.WA_PHONE || st.notifyPhone || DEFAULT_PHONE).replace(/\D/g, '');
  const text = lines.join('\n') + '\n' + SITE;
  const [gmail, form, wa] = await Promise.all([
    mailGmail(subject, text),
    mailFormSubmit(email, subject, lines),
    whatsApp(phone, subject + '\n' + text)
  ]);
  return { email: gmail === 'sent' ? 'sent' : form, whatsapp: wa, at: Date.now() };
};

// كود تأكيد التسجيل للزبونة: كيتصيفط غير إلا كان مرسِل مضبوط في Vercel
// (GMAIL_USER + GMAIL_APP_PASSWORD ديال فاطمة، أو RESEND_API_KEY + MAIL_FROM).
// بلا مرسِل كيرجع 'off' وما كاين حتى تأكيد كاذب.
exports.sendCodeMail = async (to, code) => {
  const subject = 'كود تأكيد حسابك في فراح شوب: ' + code;
  const text = 'مرحبًا بيك في فراح شوب.\n\nكود التأكيد ديالك هو: ' + code +
    '\nالكود صالح 10 دقائق. إلا ما طلبتيش التسجيل، تجاهلي هاد الرسالة.';
  const { GMAIL_USER: user, GMAIL_APP_PASSWORD: pass, RESEND_API_KEY: rk, MAIL_FROM: from } = process.env;
  if (user && pass) {
    try {
      const t = require('nodemailer').createTransport({ service: 'gmail', auth: { user, pass: pass.replace(/\s/g, '') } });
      await t.sendMail({ from: 'Farah Shop <' + user + '>', to, subject, text });
      return 'sent';
    } catch (e) { console.error('code mail', e.message); return 'failed'; }
  }
  if (rk && from) {
    try {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + rk, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [to], subject, text }),
        signal: AbortSignal.timeout(10000)
      });
      return r.ok ? 'sent' : 'failed';
    } catch (e) { return 'failed'; }
  }
  return 'off';
};
