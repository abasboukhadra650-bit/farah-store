const { db, cors, rateLimit } = require('./_lib');
const crypto = require('crypto');
const QRCode = require('qrcode');

// صفحة الفاتورة اللي كيفتحها QR: الرابط فيه رمز سري خاص بالطلب،
// بلا رمز ولا برمز غلط كترفض. ما كاين لا دخول لا كود أدمين.
const SITE = 'https://farah-shop-www.vercel.app';
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const invoiceUrl = (o, lang) => SITE + '/api/facture?id=' + encodeURIComponent(o.id) +
  '&t=' + encodeURIComponent(o.invoiceToken || '') + '&lang=' + encodeURIComponent(lang || 'da');
const shopName = lang => (lang === 'fr' || lang === 'en') ? 'Farah Shop' : 'فراح شوب';

function tokenOk(given, real) {
  const a = Buffer.from(String(given || ''));
  const b = Buffer.from(String(real || ''));
  return b.length >= 32 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function qrSvg(o, lang) {
  return QRCode.toString(invoiceUrl(o, lang), { type: 'svg', margin: 1, width: 190,
    errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } });
}

function invoicePage(o, svg, lang) {
  const rows = (o.items || []).map(it =>
    '<tr><td>' + esc(it.qty) + '× ' + esc(it.name) + ' ' +
    esc([it.size, it.color].filter(Boolean).join(' · ')) + '</td><td>' +
    (it.price != null ? esc(it.price * it.qty) : '—') + '</td></tr>').join('');
  const pay = { cod: 'كاش عند التوصيل', before: 'الدفع قبل التوصيل', bank: 'تحويل بنكي' }[o.pay] || 'كاش عند التوصيل';
  return '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="robots" content="noindex,nofollow">' +
    '<title>فاتورة ' + esc(o.invoice || o.code) + ' — ' + shopName(lang) + '</title>' +
    '<style>@page{size:80mm auto;margin:0}body{margin:0;font:14px sans-serif;color:#000;background:#f6f0ee}' +
    '.tk{width:min(72mm,92vw);margin:14px auto;background:#fff;padding:5mm;text-align:center;overflow-wrap:anywhere;box-shadow:0 2px 14px #0002}' +
    'table{width:100%;text-align:start}hr{border:0;border-top:1px dashed #000}' +
    '.qr svg{width:190px;height:190px;max-width:80vw}button{font:inherit;font-weight:800;padding:10px 22px;border:0;border-radius:12px;background:#5b1220;color:#fff;cursor:pointer}' +
    '@media print{body{background:#fff}.tk{box-shadow:none;margin:auto}button{display:none}}</style></head><body>' +
    '<div class="tk"><b>' + shopName(lang) + '</b><br>حي المصلى، القباب<br>+212 646-529098<hr>' +
    esc(o.invoice || o.code) + ' · ' + esc(o.code) + '<br>' +
    esc(new Date(o.at).toLocaleString('fr-MA')) + '<br>' +
    esc(o.name) + ' · ' + esc(o.phone) + '<br>' + esc(o.city) + ' — ' + esc(o.addr) +
    '<hr><table>' + rows + '</table><hr>' +
    'المنتوجات: ' + esc(o.subtotal) + ' DH<br>' +
    (o.discount ? 'تخفيض الكود: −' + esc(o.discount) + ' DH<br>' : '') +
    'التوصيل: ' + esc(o.delivery) + ' DH<br>' +
    '<b>المجموع: ' + esc(o.total) + ' DH</b><br>الدفع: ' + esc(pay) +
    '<hr><div class="qr">' + svg + '</div>' +
    '<div>سكاني هاد الكود بالهاتف باش تفتح الفاتورة<br><b>' + esc(o.code) + '</b></div>' +
    '<br>شكرًا على ثقتك<br><br><button onclick="window.print()">طبعي الفاتورة</button></div></body></html>';
}

module.exports = async (req, res) => {
  if (cors(req, res)) return;
  try {
    if (req.method !== 'GET') return res.status(405).json({ error: 'method' });
    const r = await db();
    if (!(await rateLimit(r, req, 'facture', 120, 3600))) return res.status(429).json({ error: 'limit' });
    const id = String((req.query && req.query.id) || '');
    const t = String((req.query && req.query.t) || '');
    if (!/^o\d+$/.test(id)) return res.status(404).json({ error: 'not-found' });
    const raw = await r.hGet('orders', id);
    if (!raw) return res.status(404).json({ error: 'not-found' });
    const o = JSON.parse(raw);
    if (!tokenOk(t, o.invoiceToken)) return res.status(403).json({ error: 'token' });
    const lang = ['da','ar','fr','en'].includes(String((req.query && req.query.lang) || '')) ? String(req.query.lang) : 'da';
    const svg = await qrSvg(o, lang);
    if (req.query && req.query.qr) {
      res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
      return res.status(200).send(svg);
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(200).send(invoicePage(o, svg, lang));
  } catch (e) { return res.status(500).json({ error: 'db' }); }
};
