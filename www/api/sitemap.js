const { db, getCatalog } = require('./_lib');

// Sitemap ديناميكية من الكتالوج الحي: الرئيسية + الأقسام + كل منتوج
const BASE = 'https://farah-shop-www.vercel.app';
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
module.exports = async (req, res) => {
  let urls = [{ loc: BASE + '/', pri: '1.0', freq: 'weekly' }];
  try {
    const r = await db();
    const catalog = await getCatalog(r);
    if (catalog) {
      const cats = (catalog.cats || []).filter(c =>
        (catalog.products || []).some(p => p.cat === c.id));
      cats.forEach(c => urls.push({ loc: BASE + '/?cat=' + encodeURIComponent(c.id), pri: '0.8', freq: 'weekly' }));
      (catalog.products || []).forEach(p =>
        urls.push({ loc: BASE + '/?p=' + encodeURIComponent(p.id), pri: '0.7', freq: 'weekly' }));
    }
  } catch (e) { /* الرئيسية بوحدها إلا تعذر الكتالوج */ }
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map(u => '  <url>\n    <loc>' + esc(u.loc) + '</loc>\n    <changefreq>' + u.freq +
      '</changefreq>\n    <priority>' + u.pri + '</priority>\n  </url>').join('\n') +
    '\n</urlset>\n';
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.status(200).send(xml);
};
