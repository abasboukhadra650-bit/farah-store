const { createClient } = require('redis');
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
