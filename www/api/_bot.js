// روبو المحادثة: كيجاوب غير من بيانات التطبيق (الكتالوج والإعدادات والطلبات)
// بلا خدمة خارجية وبلا مفتاح. إلا ما لقاش الجواب كيقولها بصراحة
// وكتخلى الرسالة لفاطمة في الأدمين.

const norm = s => String(s || '').toLowerCase()
  .replace(/[؟،؛:!?.…«»"']/g, ' ')
  .replace(/[ً-ٰٟ]/g, '')
  .replace(/[إأآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9؀-ۿ]+/g, ' ').trim();

const SYN = {
  'ساك': ['ساك', 'حقيبه', 'شنطه', 'sac', 'bag'],
  'صباط': ['صباط', 'حذاء', 'احذيه', 'chaussure', 'soulier'],
  'سبرديله': ['سبرديله', 'باسكيت', 'baskets', 'sneakers'],
  'صنداله': ['صنداله', 'sandale'],
  'تريكو': ['تريكو', 'pull', 'sweat'],
  'مونطو': ['مونطو', 'معطف', 'manteau', 'veste', 'جاكيت'],
  'كسوه': ['كسوه', 'فستان', 'robe'],
  'سروال': ['سروال', 'pantalon', 'jean', 'جين'],
  'قميجه': ['قميجه', 'قميص', 'chemise'],
  'حوايج': ['حوايج', 'ملابس', 'vetement', 'vetements'],
  'دراري': ['دراري', 'اطفال', 'صغار', 'enfant', 'enfants', 'kids', 'بيبي'],
  'نساء': ['نساء', 'بنات', 'femme', 'femmes', 'women'],
  'رجال': ['رجال', 'homme', 'hommes', 'men'],
  'اكسسوارات': ['اكسسوارات', 'accessoire', 'accessoires'],
  'داخليه': ['داخليه', 'sous vetement', 'lingerie']
};
const expand = toks => {
  const out = new Set(toks);
  for (const [k, vs] of Object.entries(SYN))
    if (vs.some(v => toks.includes(norm(v)))) { out.add(norm(k)); vs.forEach(v => out.add(norm(v))); }
  return [...out];
};
const STOP = new Set(('واش كاين كاينه عندكم عندك بغيت بغينا نشري الثمن ثمن بشحال شحال مقاس مقاسات لون الوان متوفر متوفره موجود موجوده هي هو هما انا نتي نتوما ' +
  'في ف من على ديال هاد هادي هادا شنو اشنو كيفاش امتى فين علاش لو سمحت عفاك مرحبا السلام عليكم اهلا ' +
  'est ce que vous avez je veux prix combien taille couleur disponible bonjour salut merci pour les des une un dans avec').split(' ').map(norm));

const CATNAMES = { women: 'نساء', men: 'رجال', kids: 'دراري', shoes: 'أحذية', accessories: 'أكسسوارات', underwear: 'ملابس داخلية' };
const STATUS = ['توصلنا بالطلب', 'كيتحضّر', 'خرج للتوصيل', 'وصل'];
const SUGG = ['شنو المنتوجات اللي عندكم؟', 'بشحال التوصيل؟', 'كيفاش نخلّص؟', 'فين كاين المحل؟'];

function prodLine(p, catName) {
  const bits = [];
  bits.push(p.price != null ? 'الثمن ' + p.price + ' درهم' + (p.oldPrice > p.price ? ' (كان ' + p.oldPrice + ' درهم)' : '') : 'الثمن باقي ما تحطش، غادي نأكدوه معاك قبل التوصيل');
  if (p.sizes && p.sizes.length) bits.push('المقاسات: ' + p.sizes.join('، '));
  if (p.colors && p.colors.length) bits.push('الألوان: ' + p.colors.join('، '));
  if (p.stock != null) bits.push(p.stock > 0 ? 'باقي في المخزون: ' + p.stock : 'سالي من المخزون دابا');
  if (catName) bits.push('القسم: ' + catName);
  return '«' + p.name + '» — ' + bits.join(' · ') + '.';
}

// catalog: {products(with stock), cats, settings} ; orders: [order] ; history: [{f,t,pids}]
function answer(text, catalog, orders, history) {
  const q = norm(text);
  const toks = q.split(' ').filter(Boolean).map(w => w.replace(/^ال/, ''));
  const has = (...ws) => ws.some(w => q.includes(norm(w)));
  const fr = /\b(bonjour|salut|livraison|prix|combien|taille|couleur|disponible|commande|paiement|merci|avez|robe|manteau|sac|chaussure)\b/.test(q);
  const products = (catalog && catalog.products) || [];
  const settings = (catalog && catalog.settings) || {};
  const cats = (catalog && catalog.cats) || [];
  const catName = id => (cats.find(c => c.id === id) || {}).name || CATNAMES[id] || id;
  const lastPids = [...(history || [])].reverse().find(m => m.pids && m.pids.length);
  const lastProd = lastPids ? products.find(p => p.id === lastPids.pids[0]) : null;
  const ok = (t, pids, sugg) => ({ t, pids: pids || [], sugg: sugg || SUGG, known: true });
  const unknown = () => ({
    t: fr ? "Je n'ai pas cette information dans l'application. Je laisse votre message à Fatima, elle vous répondra ici."
          : 'ما عنديش هاد المعلومة في التطبيق. خليت رسالتك لفاطمة، وغادي تجاوبك هنا.',
    pids: [], sugg: SUGG, known: false
  });

  // تتبع الطلب برقم الطلب
  const codeM = String(text).toUpperCase().match(/FS[-\s]?(\d{4,8})/);
  if (codeM || has('تتبع', 'فين وصل', 'حاله الطلب', 'suivi', 'ma commande', 'وصلات الكوموند', 'الكوموند ديالي')) {
    if (!codeM) return ok('باش نتتبع ليك الطلب، كتبي رقم الطلب ديالك (كيبدا بـ FS-).', [], ['بشحال التوصيل؟', 'كيفاش نخلّص؟']);
    const code = 'FS-' + codeM[1];
    const o = (orders || []).find(x => String(x.code || '').toUpperCase() === code);
    if (!o) return ok('ما لقيت حتى طلب برقم ' + code + ' في التطبيق. تأكدي من الرقم، ولا خلي رسالة لفاطمة هنا وغادي تجاوبك.', [], SUGG);
    return ok('الطلب ' + code + ': الحالة دابا «' + (STATUS[Math.min(3, Math.max(0, o.status || 0))]) + '»' +
      (o.total != null ? '، والمجموع ' + o.total + ' درهم' : '') + '.', [], ['بشحال التوصيل؟', 'شنو المنتوجات اللي عندكم؟']);
  }

  // التوصيل
  if (has('توصيل', 'livraison', 'livrer', 'يوصل', 'توصل ل', 'المدن', 'مدينه', 'شحال كياخد', 'مده', 'امتى يوصل', 'delai')) {
    const d = Array.isArray(settings.delivery) && settings.delivery.length ? settings.delivery : [30, 50, 70, 100];
    let t = fr
      ? 'Livraison partout au Maroc, selon la distance depuis El Kbabe : ' + d.join(' / ') + ' DH. Gratuite au-delà de 500 DH avec 3 articles ou plus.'
      : 'التوصيل للمغرب كامل، والثمن على حساب البعد على القباب: ' + d.join(' / ') + ' درهم، ومجاني فوق 500 درهم مع 3 منتوجات أو أكثر. الثمن بالضبط كيبان ليك عند الطلب على حساب مدينتك.';
    t += settings.deliveryDays
      ? (fr ? ' Délai estimé : ' + settings.deliveryDays + ' jours.' : ' المدة التقديرية: ' + settings.deliveryDays + ' أيام على حساب المدينة وشركة التوصيل.')
      : (fr ? ' Le délai dépend de la ville et du transporteur.' : ' المدة على حساب المدينة وشركة التوصيل.');
    return ok(t, [], ['كيفاش نخلّص؟', 'شنو المنتوجات اللي عندكم؟', 'فين كاين المحل؟']);
  }

  // الدفع
  if (has('دفع', 'نخلص', 'خلاص', 'paiement', 'payer', 'كاش', 'بنكي', 'بنك', 'تحويل', 'virement', 'especes')) {
    let t = fr
      ? 'Paiement en espèces à la livraison, avant la livraison, ou par virement bancaire.'
      : 'الدفع كاش عند التوصيل، ولا قبل التوصيل، ولا بتحويل بنكي.';
    t += settings.bank
      ? (fr ? ' Coordonnées bancaires : ' + settings.bank : ' معلومات البنك: ' + settings.bank)
      : (fr ? ' Les coordonnées bancaires vous seront envoyées sur WhatsApp après confirmation.' : ' معلومات البنك غادي توصلك في الواتساب بعد تأكيد الطلب.');
    return ok(t, [], ['بشحال التوصيل؟', 'شنو المنتوجات اللي عندكم؟']);
  }

  // التبديل / الإرجاع
  if (has('تبديل', 'نبدل', 'ارجاع', 'نرجع', 'رجعو', 'echange', 'retour', 'rembours')) {
    return ok(fr
      ? "L'échange est possible dans un délai de 3 jours. Pour un retour ou un remboursement, laissez un message à Fatima ici."
      : 'التبديل ممكن في حدود 3 أيام. إلا بغيتي ترجعي ولا يتعوض ليك، خلي رسالة لفاطمة هنا وغادي تجاوبك.', [], SUGG);
  }

  // المحل: عنوان، أوقات، تواصل
  if (has('محل', 'عنوان', 'فين كاين', 'فين جات', 'اوقات', 'وقتاش كتحلو', 'ساعه', 'هاتف', 'تيليفون', 'واتساب', 'whatsapp', 'telephone', 'adresse', 'horaire', 'ouvert', 'انستغرام', 'instagram')) {
    return ok(fr
      ? 'La boutique est à Hay El Msalla, rue principale, El Kbabe (province de Khénifra), ouverte tous les jours 10h-12h et 14h-22h. WhatsApp : +212 646-529098, Instagram : @bakhouyafatima2.'
      : 'المحل في حي المصلى، الشارع الرئيسي، القباب (إقليم خنيفرة)، وكيفتح كل نهار 10:00–12:00 و14:00–22:00. الهاتف والواتساب: +212 646-529098، وإنستغرام: @bakhouyafatima2.',
      [], ['بشحال التوصيل؟', 'شنو المنتوجات اللي عندكم؟']);
  }

  // العروض والكوبونات
  if (has('عرض', 'عروض', 'كوبون', 'تخفيض', 'صولد', 'promo', 'coupon', 'solde', 'reduction')) {
    const pr = settings.promo || {};
    const sale = products.filter(p => p.badge === 'sale' || (p.oldPrice && p.price != null && p.oldPrice > p.price)).slice(0, 4);
    let t = '';
    if (pr.on && pr.code) t = 'كاين عرض: ' + (pr.text ? pr.text + ' — ' : '') + 'كود «' + pr.code + '» كينقص ' + pr.percent + '%' +
      (pr.minTotal ? ' على طلب فوق ' + pr.minTotal + ' درهم' : '') + '.';
    else t = 'ما كاين حتى كوبون خدام دابا في التطبيق.';
    if (sale.length) t += ' وهادو منتوجات في التخفيض:\n' + sale.map(p => '• ' + prodLine(p)).join('\n');
    return ok(t, sale.map(p => p.id), ['شنو المنتوجات اللي عندكم؟', 'بشحال التوصيل؟']);
  }

  // الحساب والنقاط
  if (has('حساب', 'نقاط', 'تسجيل', 'نسجل', 'compte', 'points', 'inscription', 'fidelite')) {
    return ok(fr
      ? "L'inscription est facultative, vous pouvez acheter sans compte. Avec un compte, vous gagnez 1 point de fidélité par 10 DH d'achats réels, et vos commandes restent réunies dans « Mon compte »."
      : 'التسجيل اختياري، وتقدري تشري بلا حساب. إلا سجلتي، كتربحي نقطة ولاء على كل 10 دراهم من طلباتك الحقيقية، وطلباتك ونقاطك كيبقاو مجموعين في «حسابي».',
      [], ['كيفاش نطلب؟', 'شنو المنتوجات اللي عندكم؟']);
  }

  // كيفاش نطلب
  if (has('كيفاش نطلب', 'كيفاش نشري', 'نكوموندي', 'commander', 'acheter', 'طريقه الطلب')) {
    return ok(fr
      ? "Choisissez un produit, la taille et la couleur, ajoutez au panier puis remplissez vos informations. Vous recevrez un numéro de commande pour le suivi."
      : 'اختاري المنتوج والمقاس واللون، زيديه للسلة وعمّري معلوماتك في الطلب. غادي يوصلك رقم الطلب باش تتبعيه، والدفع كاش عند التوصيل ممكن.',
      [], ['شنو المنتوجات اللي عندكم؟', 'بشحال التوصيل؟', 'كيفاش نخلّص؟']);
  }

  // الأقسام / شنو عندكم
  const catHit = Object.keys(CATNAMES).find(id => expand(toks).includes(norm(CATNAMES[id])) || toks.includes(id));
  if (has('شنو عندكم', 'شنو المنتوجات', 'الاقسام', 'categories', 'produits', 'تشكيله') || (catHit && has('عندكم', 'كاين', 'شنو', 'وريني', 'بغيت'))) {
    if (catHit) {
      const list = products.filter(p => p.cat === catHit).slice(0, 5);
      if (!list.length) return ok('قسم «' + catName(catHit) + '» خاوي دابا في التطبيق، ما فيه حتى منتوج.', [], SUGG);
      return ok('في قسم «' + catName(catHit) + '» كاين ' + products.filter(p => p.cat === catHit).length + ' منتوج، منهم:\n' +
        list.map(p => '• ' + prodLine(p)).join('\n') + '\nبركي على منتوج باش تشوفيه وتطلبيه.',
        list.map(p => p.id), ['بشحال التوصيل؟', 'كيفاش نخلّص؟']);
    }
    const counts = cats.map(c => catName(c.id) + ' (' + products.filter(p => p.cat === c.id).length + ')').join('، ');
    const best = [...products].sort((a, b) => (b.ordered || 0) - (a.ordered || 0)).slice(0, 4);
    return ok('عندنا ' + products.length + ' منتوج في الأقسام: ' + counts + '. من الأكثر طلبًا:\n' +
      best.map(p => '• ' + prodLine(p, catName(p.cat))).join('\n') + '\nقولي ليا شنو كتقلبي عليه بالضبط.',
      best.map(p => p.id), ['عندكم ساكات؟', 'عندكم حوايج نساء؟', 'بشحال التوصيل؟']);
  }

  // أرخص / جديد
  if (has('ارخص', 'اقل ثمن', 'moins cher', 'pas cher')) {
    const priced = products.filter(p => p.price != null).sort((a, b) => a.price - b.price).slice(0, 4);
    if (!priced.length) return ok('الأثمنة باقي ما تحطاتش في التطبيق، غادي نأكدو الثمن معاك قبل التوصيل.', [], SUGG);
    return ok('أرخص المنتوجات اللي عندهم ثمن في التطبيق:\n' + priced.map(p => '• ' + prodLine(p, catName(p.cat))).join('\n'),
      priced.map(p => p.id), ['بشحال التوصيل؟', 'شنو المنتوجات اللي عندكم؟']);
  }
  if (has('جديد', 'جديده', 'nouveau', 'nouveaute', 'اخر ما')) {
    const list = products.filter(p => p.badge === 'new').slice(0, 5);
    const show = list.length ? list : products.slice(0, 4);
    return ok((list.length ? 'المنتوجات الجداد:\n' : 'من المنتوجات اللي في التطبيق:\n') +
      show.map(p => '• ' + prodLine(p, catName(p.cat))).join('\n'), show.map(p => p.id), SUGG);
  }

  // سؤال متابعة على آخر منتوج تذكر: مقاس / لون / ثمن / متوفر
  const follow = has('مقاس', 'taille') ? 'sizes' : has('لون', 'الوان', 'couleur') ? 'colors'
    : has('ثمن', 'بشحال', 'prix', 'combien') ? 'price' : has('متوفر', 'باقي', 'مخزون', 'disponible', 'stock') ? 'stock' : null;

  // البحث على منتوج بالاسم/الكلمات
  const bare = w => w.replace(/^ال/, '');
  const keys = expand(toks.filter(t => !STOP.has(t) && t.length > 1)).map(bare);
  let scored = [];
  if (keys.length) {
    const words = s => new Set(norm(s).split(' ').filter(Boolean).map(bare));
    scored = products.map(p => {
      const hay = words([catName(p.cat), p.desc || '', (p.colors || []).join(' '), (p.sizes || []).join(' ')].join(' '));
      const nameW = words(p.name);
      let s = 0;
      for (const k of keys) { if (nameW.has(k)) s += 3; else if (hay.has(k)) s += 1; }
      return { p, s };
    }).filter(x => x.s >= 3).sort((a, b) => b.s - a.s);
  }
  if (scored.length) {
    const top = scored.slice(0, 4).map(x => x.p);
    const similar = products.filter(p => p.cat === top[0].cat && !top.includes(p)).slice(0, 2);
    let t = (scored.length === 1 ? 'إيه، كاين:\n' : 'لقيت ليك هادو في التطبيق:\n') +
      top.map(p => '• ' + prodLine(p, catName(p.cat))).join('\n');
    if (similar.length) t += '\nومنتوجات مشابهة:\n' + similar.map(p => '• ' + prodLine(p)).join('\n');
    t += '\nبركي على المنتوج باش تشوفيه وتزيديه للسلة.';
    return ok(t, [...top, ...similar].map(p => p.id),
      ['بشحال التوصيل؟', 'كيفاش نخلّص؟', 'شنو المقاسات اللي كاينة؟']);
  }

  if (follow && lastProd) {
    if (follow === 'sizes') return ok(lastProd.sizes && lastProd.sizes.length
      ? 'مقاسات «' + lastProd.name + '»: ' + lastProd.sizes.join('، ') + '.'
      : 'مقاسات «' + lastProd.name + '» باقي ما تحطاتش في التطبيق. خلي رسالة لفاطمة هنا وغادي تأكد ليك.', [lastProd.id], SUGG);
    if (follow === 'colors') return ok(lastProd.colors && lastProd.colors.length
      ? 'ألوان «' + lastProd.name + '»: ' + lastProd.colors.join('، ') + '.'
      : 'ألوان «' + lastProd.name + '» باقي ما تحطاتش في التطبيق. خلي رسالة لفاطمة هنا وغادي تأكد ليك.', [lastProd.id], SUGG);
    if (follow === 'price') return ok(lastProd.price != null
      ? 'ثمن «' + lastProd.name + '» هو ' + lastProd.price + ' درهم.'
      : 'ثمن «' + lastProd.name + '» باقي ما تحطش في التطبيق، غادي نأكدوه معاك قبل التوصيل.', [lastProd.id], SUGG);
    return ok(lastProd.stock != null
      ? (lastProd.stock > 0 ? '«' + lastProd.name + '» باقي متوفر، في المخزون: ' + lastProd.stock + '.' : '«' + lastProd.name + '» سالي من المخزون دابا.')
      : '«' + lastProd.name + '» كاين في التطبيق، والمخزون بالضبط غادي تأكدو فاطمة عند الطلب.', [lastProd.id], SUGG);
  }

  // سلام
  if (has('سلام', 'مرحبا', 'اهلا', 'bonjour', 'salut', 'صباح', 'مساء') && toks.length <= 4) {
    return ok(fr ? 'Bonjour et bienvenue chez Farah Shop ! Posez-moi une question sur un produit, la livraison ou le paiement.'
                 : 'مرحبا بيك في فراح شوب! سوليني على منتوج، التوصيل، ولا الدفع، وغادي نجاوبك من التطبيق.', [], SUGG);
  }

  // سؤال على منتوج ما كاينش
  if (has('عندكم', 'كاين', 'بغيت', 'كنقلب', 'avez', 'cherche') && keys.length) {
    const best = [...products].sort((a, b) => (b.ordered || 0) - (a.ordered || 0)).slice(0, 3);
    return { ...ok('ما لقيتش هاد المنتوج في التطبيق دابا. هادو من الأكثر طلبًا عندنا:\n' +
      best.map(p => '• ' + prodLine(p, catName(p.cat))).join('\n') +
      '\nوإلا بغيتي، خلي رسالة لفاطمة هنا وغادي تجاوبك.', best.map(p => p.id), SUGG), known: false };
  }

  return unknown();
}

module.exports = { answer, norm, expand };
