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
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,OPTIONS');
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
    text: str(r.text, 600), at: Number(r.at) || Date.now()
  })).filter(r => r.id && r.pid && r.text);
  return { products, cats, settings: { bank: str((c.settings || {}).bank, 600), delivery }, reviews, updatedAt: Date.now() };
};

// message WhatsApp à la propriétaire ; sans donnée personnelle de la cliente
exports.notify = async text => {
  const { WA_PHONE: p, WA_APIKEY: k } = process.env;
  if (!p || !k) return;
  try {
    await fetch('https://api.callmebot.com/whatsapp.php?phone=' + encodeURIComponent(p) + '&apikey=' + encodeURIComponent(k) + '&text=' + encodeURIComponent(text), { signal: AbortSignal.timeout(6000) });
  } catch (e) {}
};

// e-mail à la propriétaire via son propre compte Gmail
exports.mail = async (subject, text) => {
  const { GMAIL_USER: user, GMAIL_APP_PASSWORD: pass } = process.env;
  if (!user || !pass) return;
  try {
    const t = require('nodemailer').createTransport({ service: 'gmail', auth: { user, pass: pass.replace(/\s/g, '') } });
    await t.sendMail({ from: user, to: user, subject, text });
  } catch (e) { console.error('mail', e.message); }
};
