const { db, cors, isAdmin, body, notifyOrder, rateLimit, getCatalog } = require('./_lib');
const crypto = require('crypto');
// رمز سري خاص بكل طلب: هو مفتاح رابط الفاتورة QR، ما كيتخمنش من رقم الطلب
const newInvoiceToken = () => crypto.randomBytes(24).toString('base64url');
const digits = v => String(v || '').replace(/\D/g, '');
async function ensureInvoiceToken(r, o) {
  if (!/^[A-Za-z0-9_-]{32,}$/.test(String(o.invoiceToken || ''))) {
    o.invoiceToken = newInvoiceToken();
    await r.hSet('orders', o.id, JSON.stringify(o));
  }
  return o.invoiceToken;
}
// numéro de facture unique et croissant
async function number(r, o) {
  if (!o.invoice) o.invoice = 'F-' + new Date(o.at).getFullYear() + '-' + String(await r.incr('invoiceSeq')).padStart(5, '0');
  return o;
}
const str = (v, n) => String(v == null ? '' : v).slice(0, n);
// même calcul de zone que l'application, refait côté serveur
function zoneOf(city, addr) {
  const norm = s => String(s || '').toLowerCase().replace(/[أإآ]/g, 'ا');
  const c = norm(city), all = c + ' ' + norm(addr);
  const g = all.match(/\?q=(-?[\d.]+),(-?[\d.]+)/);
  if (g) { const km = Math.hypot((g[1] - 32.74) * 111, (g[2] + 5.52) * 94); return km < 6 ? 0 : km < 60 ? 1 : km < 220 ? 2 : 3; }
  if (/القباب|kbab/.test(all)) return 0;
  if (/خنيفرة|khenifra|كروشن|kerrouchen|تيغسالين|tighassaline|مريرت|mrirt|اكلموس|aguelmous/.test(c)) return 1;
  if (/بني ملال|beni.?mellal|ميدلت|midelt|مكناس|meknes|فاس|\bfes\b|ازرو|azrou|خريبكة|khouribga/.test(c)) return 2;
  return 3;
}

// إلغاء/تبديل/تأكيد الزبونة: غير في يوم واحد من الطلب. «تجهيز الطلبية»
// (status=1) ما كيسدش الباب: كيطلب من الزبونة التأكيد ولا التبديل مع
// الوقت الباقي. الباب كيتسد ملي تأكد الزبونة، ولا يسالي النهار
// (تأكيد أوتوماتيك)، ولا يخرج الطلب للتوصيل.
// status 4 = ملغي من الزبونة، ما يتحسبش بيعة والمخزون كيرجع.
const EDIT_WINDOW = 24 * 3600 * 1000;
const orderDeadline = o => (Number(o.at) || 0) + EDIT_WINDOW;
function lockReason(o) {
  if (Number(o.status) === 4) return 'cancelled';
  if (o.confirmedAt) return 'confirmed';
  if (Number(o.status) >= 2) return 'shipped';
  if (Date.now() > orderDeadline(o)) return 'expired';
  return '';
}
async function ownOrder(r, input) {
  if (!/^o\d+$/.test(String(input.id || ''))) return { err: [400, 'data'] };
  const raw = await r.hGet('orders', String(input.id));
  if (!raw) return { err: [404, 'not-found'] };
  const o = JSON.parse(raw);
  const phone9 = digits(input.phone).slice(-9);
  if (phone9.length === 9 && digits(o.phone).slice(-9) === phone9) return { o };
  // ولا بحسابها: جلسة صالحة ونمرة الحساب هي نمرة الطلب
  const token = str(input.token, 200);
  if (token) {
    const sessRaw = await r.hGet('sessions', crypto.createHash('sha256').update(token).digest('hex'));
    if (sessRaw) {
      const sess = JSON.parse(sessRaw);
      if (Number(sess.exp) > Date.now()) {
        const accRaw = await r.hGet('accounts', sess.gmail);
        if (accRaw && digits(JSON.parse(accRaw).phone).slice(-9) === digits(o.phone).slice(-9)) return { o };
      }
    }
  }
  return { err: [403, 'phone'] };
}
function publicOrder(o) {
  return { ok: true, id: o.id, code: o.code, status: Number(o.status) || 0, at: o.at,
    items: o.items, subtotal: o.subtotal, discount: o.discount || 0, promoCode: o.promoCode || '',
    delivery: o.delivery, total: o.total, confirmedAt: o.confirmedAt || 0,
    cancelledAt: o.cancelledAt || 0, deadline: orderDeadline(o), lock: lockReason(o),
    preparing: Number(o.status) === 1, autoConfirmed: !o.confirmedAt && Number(o.status) !== 4 && Date.now() > orderDeadline(o) };
}
async function markCustomerChange(r, o, type) {
  o.customerChange = { type, at: Date.now() };
  await r.hSet('orders', o.id, JSON.stringify(o));
}

module.exports = async (req, res) => {
  if (cors(req, res)) return;
  try {
    const r = await db();
    if (req.method === 'POST') {
      const input = body(req);
      if (input.action === 'testNotify') {
        if (!isAdmin(req)) return res.status(401).json({ error: 'code' });
        if (!(await rateLimit(r, req, 'testNotify', 5, 3600))) return res.status(429).json({ error: 'limit' });
        const catalog = await getCatalog(r);
        const notify = await notifyOrder(catalog && catalog.settings,
          '🔔 إشعار تجريبي — فراح شوب', ['هادي غير تجربة: إشعارات الطلبات الجديدة خدامة.']);
        return res.status(200).json({ ok: true, notify });
      }
      if (input.action === 'markOrdersRead') {
        if (!isAdmin(req)) return res.status(401).json({ error: 'code' });
        const all = Object.values(await r.hGetAll('orders')).map(x => JSON.parse(x));
        const last = all.reduce((a, o) => Math.max(a, o.at || 0, (o.customerChange && o.customerChange.at) || 0), 0);
        await r.set('ordersSeenAt', String(last || Date.now()));
        return res.status(200).json({ ok: true, unread: 0 });
      }
      if (input.action === 'invoiceToken') {
        // الزبونة القديمة كتجيب رمز فاتورتها برقم هاتفها، غير بعد «وصل»
        if (!(await rateLimit(r, req, 'invoiceToken', 20, 3600))) return res.status(429).json({ error: 'limit' });
        if (!/^o\d+$/.test(String(input.id || ''))) return res.status(400).json({ error: 'data' });
        const raw = await r.hGet('orders', String(input.id));
        if (!raw) return res.status(404).json({ error: 'not-found' });
        const o = JSON.parse(raw);
        const phone9 = digits(input.phone).slice(-9);
        if (phone9.length !== 9 || digits(o.phone).slice(-9) !== phone9)
          return res.status(403).json({ error: 'phone' });
        if (Number(o.status) !== 3) return res.status(403).json({ error: 'not-delivered' });
        if (!o.invoice) { await number(r, o); await r.hSet('orders', o.id, JSON.stringify(o)); }
        return res.status(200).json({ ok: true, invoice: o.invoice, invoiceToken: await ensureInvoiceToken(r, o) });
      }
      if (['cancelOrder', 'editOrder', 'confirmOrder'].includes(input.action)) {
        if (!(await rateLimit(r, req, 'orderChange', 30, 3600))) return res.status(429).json({ error: 'limit' });
        const { o, err } = await ownOrder(r, input);
        if (err) return res.status(err[0]).json({ error: err[1] });
        if (input.action === 'confirmOrder') {
          if (Number(o.status) === 4) return res.status(409).json({ error: 'cancelled' });
          if (!o.confirmedAt) {
            o.confirmedAt = Date.now();
            await markCustomerChange(r, o, 'confirm');
          }
          return res.status(200).json(publicOrder(o));
        }
        const lock = lockReason(o);
        if (lock) return res.status(409).json({ error: 'locked', lock, deadline: orderDeadline(o) });
        if (input.action === 'cancelOrder') {
          if (input.confirm !== true) return res.status(400).json({ error: 'confirm' });
          const stock = await r.hGetAll('stock');
          o.status = 4; o.cancelledAt = Date.now();
          await markCustomerChange(r, o, 'cancel');
          for (const i of o.items || [])
            if (stock[i.name] != null) await r.hIncrBy('stock', i.name, Number(i.qty) || 0);
          const catalog = await getCatalog(r);
          const notifyPromise = notifyOrder(catalog && catalog.settings,
            '❌ الزبونة لغات الطلب ' + o.code, ['رقم الطلب: ' + o.code, 'المجموع كان: ' + o.total + ' درهم', 'المخزون رجع بوحدو.'])
            .catch(() => {});
          try { require('@vercel/functions').waitUntil(notifyPromise); } catch (e) { await notifyPromise; }
          return res.status(200).json(publicOrder(o));
        }
        // editOrder: تبديل المقاس/اللون/الكمية، تحييد ولا زيادة منتوج
        if (!Array.isArray(input.items) || !input.items.length || input.items.length > 50 ||
            JSON.stringify(input).length > 8000) return res.status(400).json({ error: 'data' });
        const catalog = await getCatalog(r);
        if (!catalog) return res.status(409).json({ error: 'seed' });
        const byId = {}; catalog.products.forEach(p => { byId[p.id] = p; });
        const items = [];
        for (const i of input.items) {
          const p = byId[str(i.pid, 60)];
          if (!p) return res.status(400).json({ error: 'product' });
          const qty = Math.min(20, Math.max(1, parseInt(i.qty, 10) || 1));
          const size = str(i.size, 60), color = str(i.color, 60);
          if (p.sizes && p.sizes.length && !p.sizes.includes(size)) return res.status(400).json({ error: 'size' });
          if (p.colors && p.colors.length && !p.colors.includes(color)) return res.status(400).json({ error: 'color' });
          items.push({ pid: p.id, name: p.name, size, color, qty, price: p.price == null ? null : Number(p.price) });
        }
        if (items.some(i => i.price == null) && input.priceConfirmed !== true && !o.priceConfirmed)
          return res.status(400).json({ error: 'price-confirm' });
        const stock = await r.hGetAll('stock');
        const oldWanted = {}, newWanted = {};
        (o.items || []).forEach(i => { oldWanted[i.name] = (oldWanted[i.name] || 0) + (Number(i.qty) || 0); });
        items.forEach(i => { newWanted[i.name] = (newWanted[i.name] || 0) + i.qty; });
        for (const [name, qty] of Object.entries(newWanted))
          if (stock[name] != null && Number(stock[name]) + (oldWanted[name] || 0) < qty)
            return res.status(409).json({ error: 'stock', name });
        const subtotal = items.reduce((a, i) => a + (i.price == null ? 0 : i.price * i.qty), 0);
        const qtyTotal = items.reduce((a, i) => a + i.qty, 0);
        const pr = (catalog.settings && catalog.settings.promo) || {};
        const promoActive = pr.on && pr.code && Number(pr.percent) > 0 && (!pr.endsAt || Number(pr.endsAt) > Date.now());
        const promoOk = promoActive && o.promoCode &&
          String(o.promoCode).trim().toUpperCase() === String(pr.code).trim().toUpperCase() &&
          subtotal >= Number(pr.minTotal || 0);
        const discount = promoOk ? Math.round(subtotal * Math.min(90, Number(pr.percent)) / 100) : 0;
        const zone = zoneOf(o.city, o.addr);
        const deliveryPrices = (catalog.settings && catalog.settings.delivery) || [30, 50, 70, 100];
        const delivery = subtotal - discount > 500 && qtyTotal >= 3 ? 0 : Math.max(0, Number(deliveryPrices[zone]) || 0);
        o.items = items; o.subtotal = subtotal; o.discount = discount;
        o.promoCode = promoOk ? pr.code : ''; o.delivery = delivery; o.zone = zone;
        o.total = subtotal - discount + delivery;
        o.priceConfirmed = items.some(i => i.price == null);
        await markCustomerChange(r, o, 'edit');
        for (const name of new Set([...Object.keys(oldWanted), ...Object.keys(newWanted)]))
          if (stock[name] != null) {
            const delta = (oldWanted[name] || 0) - (newWanted[name] || 0);
            if (delta) await r.hIncrBy('stock', name, delta);
          }
        const notifyPromise = notifyOrder(catalog.settings,
          '✏️ الزبونة بدلات الطلب ' + o.code + ' — ' + o.total + ' DH',
          ['رقم الطلب: ' + o.code, 'المجموع الجديد: ' + o.total + ' درهم (التوصيل ' + o.delivery + ')',
           'المنتوجات: ' + items.map(i => i.name + (i.color ? ' — ' + i.color : '') + (i.size ? ' — ' + i.size : '') + ' × ' + i.qty).join('، ')])
          .catch(() => {});
        try { require('@vercel/functions').waitUntil(notifyPromise); } catch (e) { await notifyPromise; }
        return res.status(200).json(publicOrder(o));
      }
      if (!(await rateLimit(r, req, 'order', 10, 3600))) return res.status(429).json({ error: 'limit' });
      if (!/^o\d+$/.test(input.id) || !input.name || !input.phone || !Array.isArray(input.items) ||
          !input.items.length || input.items.length > 50 || JSON.stringify(input).length > 8000)
        return res.status(400).json({ error: 'data' });
      const old = await r.hGet('orders', input.id);
      if (old) { const o = JSON.parse(old); const samePhone = digits(input.phone).slice(-9).length === 9 && digits(o.phone).slice(-9) === digits(input.phone).slice(-9); return res.status(200).json({ ok: true, invoice: o.invoice, invoiceToken: samePhone ? await ensureInvoiceToken(r, o) : undefined, total: o.total, subtotal: o.subtotal, discount: o.discount || 0, promoCode: o.promoCode || '', delivery: o.delivery }); }
      // Prix et total recalculés depuis le catalogue partagé, jamais depuis la cliente.
      const catalog = await getCatalog(r);
      if (!catalog) return res.status(409).json({ error: 'seed' });
      const byId = {}; catalog.products.forEach(p => { byId[p.id] = p; });
      const items = [];
      for (const i of input.items) {
        const p = byId[str(i.pid, 60)];
        if (!p) return res.status(400).json({ error: 'product' });
        const qty = Math.min(20, Math.max(1, parseInt(i.qty, 10) || 1));
        const size = str(i.size, 60), color = str(i.color, 60);
        if (p.sizes && p.sizes.length && !p.sizes.includes(size)) return res.status(400).json({ error: 'size' });
        if (p.colors && p.colors.length && !p.colors.includes(color)) return res.status(400).json({ error: 'color' });
        items.push({ pid: p.id, name: p.name, size, color, qty, price: p.price == null ? null : Number(p.price) });
      }
      // Stock suivi : refuser si insuffisant, sinon décrémenter après l'enregistrement.
      const stock = await r.hGetAll('stock');
      const wanted = {};
      items.forEach(i => { wanted[i.name] = (wanted[i.name] || 0) + i.qty; });
      for (const [name, qty] of Object.entries(wanted))
        if (stock[name] != null && Number(stock[name]) < qty) return res.status(409).json({ error: 'stock', name });
      // منتوج بلا ثمن: الطلب ما يتقبلش بلا تأكيد واضح من الزبونة أن الثمن يتأكد قبل التوصيل
      if (items.some(i => i.price == null) && input.priceConfirmed !== true)
        return res.status(400).json({ error: 'price-confirm' });
      const subtotal = items.reduce((a, i) => a + (i.price == null ? 0 : i.price * i.qty), 0);
      const qtyTotal = items.reduce((a, i) => a + i.qty, 0);
      // كود التخفيض يتحقق منو الخادم من إعدادات الأدمين، ماشي من الزبونة
      const pr = (catalog.settings && catalog.settings.promo) || {};
      const promoActive = pr.on && pr.code && Number(pr.percent) > 0 && (!pr.endsAt || Number(pr.endsAt) > Date.now());
      const promoOk = promoActive && String(input.promoCode || '').trim().toUpperCase() === String(pr.code).trim().toUpperCase()
        && subtotal >= Number(pr.minTotal || 0);
      const discount = promoOk ? Math.round(subtotal * Math.min(90, Number(pr.percent)) / 100) : 0;
      const zone = zoneOf(input.city, input.addr);
      const deliveryPrices = (catalog.settings && catalog.settings.delivery) || [30, 50, 70, 100];
      const delivery = subtotal - discount > 500 && qtyTotal >= 3 ? 0 : Math.max(0, Number(deliveryPrices[zone]) || 0);
      const o = {
        id: input.id, code: 'FS-' + input.id.slice(-6), at: Date.now(), status: 0,
        name: str(input.name, 120), phone: str(input.phone, 40), city: str(input.city, 120),
        addr: str(input.addr, 300), note: str(input.note, 500), zone,
        pay: ['cod', 'before', 'bank'].includes(input.pay) ? input.pay : 'cod', via: 'admin',
        items, priceConfirmed: items.some(i => i.price == null), subtotal, discount, promoCode: promoOk ? pr.code : '', delivery, total: subtotal - discount + delivery, invoiceToken: newInvoiceToken()
      };
      await r.hSet('orders', o.id, JSON.stringify(await number(r, o)));
      for (const [name, qty] of Object.entries(wanted))
        if (stock[name] != null) await r.hIncrBy('stock', name, -qty);
      // الإشعار في الخلفية باش الزبونة ما تتسناش؛ الحالة كتسجل في الطلب
      const notifyPromise = notifyOrder(catalog.settings,
        '🛍️ طلب جديد ' + o.code + ' — ' + o.total + ' DH',
        ['رقم الطلب: ' + o.code, 'المجموع: ' + o.total + ' درهم (التوصيل ' + o.delivery + ')',
         'المنتوجات: ' + items.map(i => i.name + (i.color ? ' — ' + i.color : '') + (i.size ? ' — ' + i.size : '') + ' × ' + i.qty).join('، '),
         'دخلي للأدمين باش تشوفي التفاصيل.'])
        .then(async n => { o.notify = n; await r.hSet('orders', o.id, JSON.stringify(o)); })
        .catch(() => {});
      try { require('@vercel/functions').waitUntil(notifyPromise); }
      catch (e) { await notifyPromise; }
      return res.status(200).json({ ok: true, invoice: o.invoice, invoiceToken: o.invoiceToken, total: o.total, subtotal, discount, promoCode: o.promoCode, delivery, zone });
    }
    // suivi public : seulement le statut et le numéro de facture
    const ids = req.method === 'GET' && req.query && req.query.ids;
    if (ids) {
      const out = [];
      for (const id of String(ids).split(',').slice(0, 30)) {
        const raw = await r.hGet('orders', id);
        if (!raw) continue;
        const o = JSON.parse(raw);
        if (!o.invoice) await r.hSet('orders', id, JSON.stringify(await number(r, o)));
        out.push({ id, status: o.status, invoice: o.invoice, confirmedAt: o.confirmedAt || 0, cancelledAt: o.cancelledAt || 0, deadline: orderDeadline(o), lock: lockReason(o), preparing: Number(o.status) === 1, total: o.total, subtotal: o.subtotal, discount: o.discount || 0, delivery: o.delivery, items: o.items });
      }
      return res.status(200).json(out);
    }
    if (!isAdmin(req)) return res.status(401).json({ error: 'code' });
    if (req.method === 'GET' && req.query && req.query.unread) {
      const seen = Number(await r.get('ordersSeenAt') || 0);
      const all = Object.values(await r.hGetAll('orders')).map(x => JSON.parse(x));
      return res.status(200).json({ unread: all.filter(o => (o.at || 0) > seen || ((o.customerChange && o.customerChange.at) || 0) > seen).length });
    }
    if (req.method === 'DELETE') {
      const { id, confirm } = body(req);
      if (confirm !== true) return res.status(400).json({ error: 'confirm' });
      if (!/^o\d+$/.test(String(id))) return res.status(400).json({ error: 'data' });
      const deleted = await r.hDel('orders', String(id));
      return res.status(200).json({ ok: true, deleted });
    }
    if (req.method === 'PATCH') {
      const { id, status } = body(req);
      const raw = await r.hGet('orders', String(id));
      if (raw) {
        const cur = JSON.parse(raw);
        if (Number(cur.status) === 4) return res.status(409).json({ error: 'cancelled' });
        await r.hSet('orders', String(id), JSON.stringify({ ...cur, status: Math.min(3, Math.max(0, Number(status) || 0)) }));
      }
      return res.status(200).json({ ok: true });
    }
    const all = Object.values(await r.hGetAll('orders')).map(x => JSON.parse(x));
    for (const o of all.sort((a, b) => a.at - b.at)) {
      let dirty = false;
      if (!o.invoice) { await number(r, o); dirty = true; }
      if (!/^[A-Za-z0-9_-]{32,}$/.test(String(o.invoiceToken || ''))) { o.invoiceToken = newInvoiceToken(); dirty = true; }
      if (dirty) await r.hSet('orders', o.id, JSON.stringify(o));
    }
    res.status(200).json(all.reverse());
  } catch (e) { res.status(500).json({ error: 'db' }); }
};
