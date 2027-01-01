// روبو المحادثة: كيقلب في معلومات التطبيق كاملة (الكتالوج، الإعدادات، المحل،
// التوصيل، الدفع، العروض، الحساب، الطلبات) وكيجاوب بلغة التطبيق المختارة.
// بلا خدمة خارجية وبلا مفتاح وبلا أسئلة واجدة. إلا قلب وما لقاش، كيقولها
// بصراحة وكتخلى الرسالة لفاطمة في الأدمين.

const norm = s => String(s || '').toLowerCase()
  .replace(/[؟،؛:!?.…«»"']/g, ' ')
  .replace(/[ً-ٰٟ]/g, '')
  .replace(/[إأآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  // صياغات دارجة لنفس المعنى
  .replace(/محال|حانوت|دكان|بوتيك/g, 'محل')
  .replace(/الوقات|وقات/g, 'اوقات')
  .replace(/كايحل|كايتحل|كيتحل|تحلون|كتحلون/g, 'كيحل')
  .replace(/كايسد|كايتسد/g, 'كيسد')
  .replace(/[^a-z0-9؀-ۿ]+/g, ' ').trim();

const stem = w => w.replace(/^ال/, '').replace(/(ات|ين|ون|ها|هم|كم|نا|ي)$/, '');

const SYN = {
  'ساك': ['ساك', 'حقيبه', 'شنطه', 'sac', 'bag', 'handbag'],
  'صباط': ['صباط', 'حذاء', 'احذيه', 'chaussure', 'chaussures', 'soulier', 'shoes', 'shoe'],
  'سبرديله': ['سبرديله', 'باسكيت', 'baskets', 'sneakers', 'basket'],
  'صنداله': ['صنداله', 'sandale', 'sandales', 'sandal'],
  'تريكو': ['تريكو', 'pull', 'sweat', 'sweater'],
  'مونطو': ['مونطو', 'معطف', 'manteau', 'veste', 'جاكيت', 'coat', 'jacket'],
  'كسوه': ['كسوه', 'فستان', 'robe', 'dress'],
  'سروال': ['سروال', 'pantalon', 'jean', 'جين', 'trousers', 'pants'],
  'قميجه': ['قميجه', 'قميص', 'chemise', 'shirt'],
  'حوايج': ['حوايج', 'ملابس', 'vetement', 'vetements', 'clothes', 'clothing'],
  'دراري': ['دراري', 'اطفال', 'صغار', 'enfant', 'enfants', 'kids', 'بيبي', 'children'],
  'نساء': ['نساء', 'بنات', 'femme', 'femmes', 'women', 'woman'],
  'رجال': ['رجال', 'homme', 'hommes', 'men', 'man'],
  'اكسسوارات': ['اكسسوارات', 'accessoire', 'accessoires', 'accessories'],
  'داخليه': ['داخليه', 'sous vetement', 'lingerie', 'underwear'],
  'مخطط': ['مخطط', 'raye', 'striped'],
  'طويل': ['طويل', 'long', 'longue'],
  'قصير': ['قصير', 'court', 'short']
};
const expand = toks => {
  const out = new Set(toks);
  for (const [k, vs] of Object.entries(SYN))
    if (vs.some(v => toks.includes(norm(v)))) { out.add(norm(k)); vs.forEach(v => out.add(norm(v))); }
  return [...out];
};
// كلمات عامة على المحل/التطبيق: ما تطلقش بحث منتوجات بوحدها وما تحسبش
// صلة بمنتوج غير حيت سميتو فيها «المحل» بحال «سيكان في المحل».
const GENERIC = new Set(('محل متجر بوتيك تطبيق فراح شوب magasin boutique shop store application app ' +
  'شكون مول مولات صاحب صاحبه ديالمن لمن').split(' ').map(norm));
const STOP = new Set(('واش كاين كاينه عندكم عندك بغيت بغينا نشري الثمن ثمن بشحال شحال مقاس مقاسات لون الوان متوفر متوفره موجود موجوده هي هو هما انا نتي نتوما ' +
  'في ف من على ديال هاد هادي هادا شنو اشنو كيفاش امتى وقتاش فين علاش لو سمحت عفاك مرحبا السلام عليكم اهلا لي اللي ' +
  'est ce que vous avez je veux prix combien taille couleur disponible bonjour salut merci pour les des une un dans avec quel quelle quels quelles ' +
  'the a an is are do you have i want price how much size color colour available hello please for in of').split(' ').map(norm));
GENERIC.forEach(w => STOP.add(w));

const CATNAMES = {
  da: { women: 'نساء', men: 'رجال', kids: 'دراري', shoes: 'أحذية', accessories: 'أكسسوارات', underwear: 'ملابس داخلية' },
  ar: { women: 'نساء', men: 'رجال', kids: 'أطفال', shoes: 'أحذية', accessories: 'إكسسوارات', underwear: 'ملابس داخلية' },
  fr: { women: 'Femmes', men: 'Hommes', kids: 'Enfants', shoes: 'Chaussures', accessories: 'Accessoires', underwear: 'Sous-vêtements' },
  en: { women: 'Women', men: 'Men', kids: 'Kids', shoes: 'Shoes', accessories: 'Accessories', underwear: 'Underwear' }
};
const STATUS = {
  da: ['توصلنا بالطلب', 'كيتحضّر', 'خرج للتوصيل', 'وصل', 'ملغي'],
  ar: ['تم استلام الطلب', 'قيد التحضير', 'خرج للتوصيل', 'تم التوصيل', 'ملغي'],
  fr: ['Commande reçue', 'En préparation', 'En cours de livraison', 'Livrée', 'Annulée'],
  en: ['Order received', 'Being prepared', 'Out for delivery', 'Delivered', 'Cancelled']
};
const SHOP = {
  hours: { da: 'كل نهار 10:00–12:00 و14:00–22:00', ar: 'كل يوم 10:00–12:00 و14:00–22:00',
    fr: 'tous les jours de 10h00 à 12h00 et de 14h00 à 22h00', en: 'every day 10:00–12:00 and 14:00–22:00' },
  addr: { da: 'حي المصلى، الشارع الرئيسي، القباب (إقليم خنيفرة)', ar: 'حي المصلى، الشارع الرئيسي، القباب (إقليم خنيفرة)',
    fr: 'Hay El Msalla, rue principale, El Kbabe (province de Khénifra)', en: 'Hay El Msalla, main street, El Kbabe (Khénifra province)' },
  phone: '+212 646-529098', email: 'bakhouyafatima2@gmail.com', ig: '@bakhouyafatima2'
};

function prodLine(p, catName, L, cur) {
  const bits = [];
  bits.push(p.price != null
    ? L('الثمن ', 'الثمن ', 'Prix ', 'Price ') + p.price + cur + (p.oldPrice > p.price ? ' (' + L('كان ', 'كان ', 'au lieu de ', 'was ') + p.oldPrice + cur + ')' : '')
    : L('الثمن باقي ما تحطش، غادي نأكدوه معاك قبل التوصيل', 'الثمن لم يُوضع بعد، سنؤكده معك قبل التوصيل',
        "prix pas encore affiché, nous le confirmerons avant la livraison", 'price not set yet, we will confirm it before delivery'));
  if (p.sizes && p.sizes.length) bits.push(L('المقاسات: ', 'المقاسات: ', 'Tailles : ', 'Sizes: ') + p.sizes.join('، '));
  if (p.colors && p.colors.length) bits.push(L('الألوان: ', 'الألوان: ', 'Couleurs : ', 'Colors: ') + p.colors.join('، '));
  if (p.stock != null) bits.push(p.stock > 0
    ? L('متوفر دابا', 'متوفر حاليًا', 'disponible', 'available')
    : L('سالي دابا', 'نفد حاليًا', 'rupture de stock', 'out of stock'));
  if (catName) bits.push(L('القسم: ', 'القسم: ', 'Catégorie : ', 'Category: ') + catName);
  return '«' + p.name + '» — ' + bits.join(' · ') + '.';
}

// catalog: {products(with stock), cats, settings, reviews} ; orders: [order]
// history: [{f,t,pids}] ; lang: da|ar|fr|en (لغة التطبيق)
function answer(text, catalog, orders, history, lang) {
  const q = norm(text);
  const toks = q.split(' ').filter(Boolean);
  const has = (...ws) => ws.some(w => q.includes(norm(w)));
  if (!['da', 'ar', 'fr', 'en'].includes(lang))
    lang = /\b(bonjour|livraison|prix|combien|commande|paiement|horaires|merci)\b/.test(q) ? 'fr'
      : /\b(hello|delivery|price|order|payment|hours|thanks)\b/.test(q) ? 'en' : 'da';
  const L = (da, ar, fr, en) => ({ da, ar, fr, en })[lang];
  const cur = L(' درهم', ' درهم', ' DH', ' MAD');
  const products = (catalog && catalog.products) || [];
  const settings = (catalog && catalog.settings) || {};
  const cats = (catalog && catalog.cats) || [];
  const reviews = (catalog && catalog.reviews) || [];
  const catName = id => CATNAMES[lang][id] || (cats.find(c => c.id === id) || {}).name || id;
  const lastPids = [...(history || [])].reverse().find(m => m.pids && m.pids.length);
  const lastProd = lastPids ? products.find(p => p.id === lastPids.pids[0]) : null;
  const ok = (t, pids) => ({ t, pids: pids || [], sugg: [], known: true });
  const unknown = () => ({
    t: L('قلبت في التطبيق وما لقيتش هاد المعلومة. خليت رسالتك لفاطمة، وغادي تجاوبك هنا.',
         'بحثت في التطبيق ولم أجد هذه المعلومة. تركت رسالتك لفاطمة، وسترد عليك هنا.',
         "J'ai cherché dans l'application et je n'ai pas trouvé cette information. Je laisse votre message à Fatima, elle vous répondra ici.",
         'I searched the app and could not find this information. I left your message for Fatima, she will reply here.'),
    pids: [], sugg: [], known: false
  });
  const line = (p, withCat) => prodLine(p, withCat ? catName(p.cat) : '', L, cur);

  // الخصوصية قبل كلشي: الروبو كيجاوب غير بالمعلومات العامة اللي باينة
  // للزبونات في التطبيق. أي معلومة سرية/ديال الأدمين كترفض بلا تأكيد
  // ولا نفي ديال تفاصيلها.
  const secretAsk =
    has('كود الادمين', 'كود ادمين', 'كلمه سر', 'كلمة سر', 'mot de passe', 'password', 'مفتاح', 'مفاتيح', 'api key', 'secret', 'سري', 'سكري') ||
    has('المبيعات', 'مبيعات', 'دفتر الدين', 'الديون', 'دين الزبونات', 'الارباح', 'ربح المحل', 'المداخيل', 'chiffre d affaires', 'ventes', 'sales total', 'revenue', 'profit') ||
    has('احصائيات', 'الاحصائيات', 'statistiques', 'statistics', 'زوار', 'visiteurs', 'visitors', 'ip ديال', 'عنوان ip', 'adresse ip') ||
    has('معلومات زبونه', 'معلومات الزبونات', 'ارقام الزبونات', 'هواتف الزبونات', 'عناوين الزبونات', 'طلبات الزبونات', 'liste des clientes', 'customer list', 'other customers') ||
    (has('ادمين', 'admin') && has('كود', 'دخول', 'code', 'acces', 'accès', 'login'));
  if (secretAsk) {
    return ok(L('هاد المعلومة ماشي من المعلومات العامة اللي في التطبيق، فما نقدرش نعطيها. نقدر نعاونك في المنتوجات والأثمنة الظاهرة والتوصيل والدفع وأوقات المحل.',
      'هذه المعلومة ليست من المعلومات العامة في التطبيق، فلا أستطيع إعطاءها. أستطيع مساعدتك في المنتجات والأثمنة الظاهرة والتوصيل والدفع وأوقات المحل.',
      "Cette information ne fait pas partie des informations publiques de l'application, je ne peux pas la donner. Je peux vous aider pour les produits, les prix affichés, la livraison, le paiement et les horaires.",
      'That is not public information in the app, so I cannot give it. I can help with products, shown prices, delivery, payment and shop hours.'));
  }

  // صاحبة المحل: قبل أي بحث في المنتوجات، باش «شكون مول المحال» ما تجيبش
  // منتوجات سميتها فيها «المحل».
  const shopWord = has('محل', 'متجر', 'بوتيك', 'فراح', 'magasin', 'boutique', 'shop', 'store');
  if (has('proprietaire', 'propriétaire', 'owner', 'who owns', 'a qui appartient', 'à qui appartient') ||
      (shopWord && has('شكون', 'مول', 'مولات', 'صاحب', 'صاحبه', 'ديال من', 'ديالمن', 'لمن', 'سميت', 'اسم')) ||
      has('شكون فاطمه', 'من هي فاطمه', 'qui est fatima', 'who is fatima')) {
    let t = L('مولات المحل هي فاطمة، صاحبة فراح شوب في القباب. المحل في ' + SHOP.addr.da + '، وكيفتح ' + SHOP.hours.da + '.',
      'صاحبة المحل هي فاطمة، صاحبة فراح شوب في القباب. المحل في ' + SHOP.addr.ar + '، ويفتح ' + SHOP.hours.ar + '.',
      'La propriétaire est Fatima, de Farah Shop à El Kbabe. La boutique est à ' + SHOP.addr.fr + ', ouverte ' + SHOP.hours.fr + '.',
      'The owner is Fatima, of Farah Shop in El Kbabe. The shop is at ' + SHOP.addr.en + ', open ' + SHOP.hours.en + '.');
    if (has('توصيل', 'livraison', 'delivery')) {
      const d = Array.isArray(settings.delivery) && settings.delivery.length ? settings.delivery : [30, 50, 70, 100];
      t += L(' والتوصيل على حساب البعد: ' + d.join(' / ') + ' درهم، ومجاني فوق 500 درهم مع 3 منتوجات أو أكثر.',
        ' والتوصيل حسب البعد: ' + d.join(' / ') + ' درهم، ومجاني فوق 500 درهم مع 3 منتجات أو أكثر.',
        ' Livraison selon la distance : ' + d.join(' / ') + ' DH, gratuite au-delà de 500 DH avec 3 articles ou plus.',
        ' Delivery by distance: ' + d.join(' / ') + ' MAD, free over 500 MAD with 3+ items.');
    }
    return ok(t);
  }
  // سؤال عام على المحل/التطبيق: جواب من معلومات التطبيق، ماشي لائحة منتوجات
  if ((shopWord || has('تطبيق', 'application', 'app')) &&
      has('شنو', 'معلومات', 'على', 'عرف', 'تقديم', 'quoi', 'about', 'presentation', 'présentation') &&
      !has('عندكم', 'منتوج', 'منتجات', 'produits', 'products')) {
    return ok(L('فراح شوب محل فاطمة في القباب: ' + SHOP.addr.da + '، كيفتح ' + SHOP.hours.da +
        '. في التطبيق تلقاي المنتوجات والأثمنة والتوصيل للمغرب كامل، وتقدري تطلبي وتتبعي طلبك.',
      'فراح شوب محل فاطمة في القباب: ' + SHOP.addr.ar + '، يفتح ' + SHOP.hours.ar +
        '. في التطبيق تجدين المنتجات والأثمنة والتوصيل لكل المغرب، ويمكنك الطلب وتتبع طلبك.',
      'Farah Shop est la boutique de Fatima à El Kbabe : ' + SHOP.addr.fr + ', ouverte ' + SHOP.hours.fr +
        ". Dans l'application : produits, prix, livraison partout au Maroc, commande et suivi.",
      'Farah Shop is Fatima\'s shop in El Kbabe: ' + SHOP.addr.en + ', open ' + SHOP.hours.en +
        '. In the app: products, prices, delivery all over Morocco, ordering and tracking.'));
  }

  // تتبع الطلب
  const codeM = String(text).toUpperCase().match(/FS[-\s]?(\d{4,8})/);
  if (codeM || has('تتبع', 'فين وصل', 'حاله الطلب', 'suivi', 'ma commande', 'وصلات الكوموند', 'الكوموند ديالي', 'track', 'my order', 'وين وصل')) {
    if (!codeM) return ok(L('باش نتتبع ليك الطلب، كتبي رقم الطلب ديالك (كيبدا بـ FS-).',
      'لتتبع طلبك، اكتبي رقم الطلب (يبدأ بـ FS-).',
      'Pour suivre votre commande, écrivez son numéro (il commence par FS-).',
      'To track your order, write its number (it starts with FS-).'));
    const code = 'FS-' + codeM[1];
    const o = (orders || []).find(x => String(x.code || '').toUpperCase() === code);
    if (!o) return ok(L('ما لقيت حتى طلب برقم ' + code + ' في التطبيق. تأكدي من الرقم، ولا خلي رسالة لفاطمة هنا.',
      'لم أجد طلبًا برقم ' + code + ' في التطبيق. تأكدي من الرقم أو اتركي رسالة لفاطمة هنا.',
      'Aucune commande ' + code + " dans l'application. Vérifiez le numéro ou laissez un message à Fatima ici.",
      'No order ' + code + ' in the app. Check the number or leave a message for Fatima here.'));
    return ok(L('الطلب ', 'الطلب ', 'Commande ', 'Order ') + code + ' : ' +
      L('الحالة دابا «', 'الحالة الآن «', 'statut «', 'status "') +
      STATUS[lang][Math.min(4, Math.max(0, o.status || 0))] + L('».', '».', '».', '".'));
  }

  // أوقات المحل / واش حالين دابا
  if (has('اوقات', 'وقت العمل', 'ساعات العمل', 'ساعه الفتح', 'كيحل', 'كتحلو', 'تحلو', 'يفتح', 'الفتح', 'كيسد', 'يسد', 'يغلق', 'الاغلاق',
          'حالين', 'محلول', 'مسدود', 'horaires', 'horaire', 'ouverture', 'fermeture', 'ouvre', 'ouvert', 'ferme', 'heures',
          'opening hours', 'what time', 'open now', 'close', 'امتى كتحل', 'وقتاش كتحل', 'متى يفتح', 'متى تفتح')) {
    let t = L('المحل كيفتح ', 'المحل يفتح ', 'La boutique est ouverte ', 'The shop is open ') + SHOP.hours[lang] + '.';
    if (has('دابا', 'الان', 'maintenant', 'حالين', 'محلول', 'مسدود', 'open now', 'ouverte maintenant')) {
      try {
        const h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Africa/Casablanca' }).format(new Date()));
        const open = (h >= 10 && h < 12) || (h >= 14 && h < 22);
        t = (open
          ? L('إيه، المحل محلول دابا. ', 'نعم، المحل مفتوح الآن. ', 'Oui, la boutique est ouverte maintenant. ', 'Yes, the shop is open now. ')
          : L('لا، المحل مسدود دابا. ', 'لا، المحل مغلق الآن. ', 'Non, la boutique est fermée maintenant. ', 'No, the shop is closed now. ')) + t;
      } catch (e) {}
    }
    return ok(t);
  }

  // التوصيل
  if (has('توصيل', 'livraison', 'livrer', 'delivery', 'يوصل', 'توصل ل', 'المدن', 'مدينه', 'شحال كياخد', 'مده التوصيل', 'امتى يوصل', 'delai', 'مجاني', 'gratuite', 'free delivery')) {
    const d = Array.isArray(settings.delivery) && settings.delivery.length ? settings.delivery : [30, 50, 70, 100];
    let t = L('التوصيل للمغرب كامل، والثمن على حساب البعد على القباب: ' + d.join(' / ') + ' درهم، ومجاني فوق 500 درهم مع 3 منتوجات أو أكثر. الثمن بالضبط كيبان ليك عند الطلب على حساب مدينتك.',
      'التوصيل لكل المغرب، والثمن حسب البعد عن القباب: ' + d.join(' / ') + ' درهم، ومجاني فوق 500 درهم مع 3 منتجات أو أكثر. الثمن بالضبط يظهر عند الطلب حسب مدينتك.',
      'Livraison partout au Maroc, selon la distance depuis El Kbabe : ' + d.join(' / ') + ' DH. Gratuite au-delà de 500 DH avec 3 articles ou plus. Le prix exact s\'affiche à la commande selon votre ville.',
      'Delivery all over Morocco, priced by distance from El Kbabe: ' + d.join(' / ') + ' MAD. Free over 500 MAD with 3+ items. The exact price shows at checkout for your city.');
    t += settings.deliveryDays
      ? L(' المدة التقديرية: ' + settings.deliveryDays + ' أيام على حساب المدينة وشركة التوصيل.',
          ' المدة التقديرية: ' + settings.deliveryDays + ' أيام حسب المدينة وشركة التوصيل.',
          ' Délai estimé : ' + settings.deliveryDays + ' jours selon la ville et le transporteur.',
          ' Estimated time: ' + settings.deliveryDays + ' days depending on city and carrier.')
      : L(' المدة على حساب المدينة وشركة التوصيل.', ' المدة حسب المدينة وشركة التوصيل.',
          ' Le délai dépend de la ville et du transporteur.', ' Timing depends on the city and carrier.');
    return ok(t);
  }

  // الدفع
  if (has('دفع', 'نخلص', 'خلاص', 'paiement', 'payer', 'payment', 'pay', 'كاش', 'cash', 'بنكي', 'بنك', 'تحويل', 'virement', 'especes', 'عند الاستلام', 'عند التوصيل')) {
    let t = L('الدفع كاش عند التوصيل، ولا قبل التوصيل، ولا بتحويل بنكي.',
      'الدفع نقدًا عند التوصيل، أو قبل التوصيل، أو بتحويل بنكي.',
      'Paiement en espèces à la livraison, avant la livraison, ou par virement bancaire.',
      'Pay cash on delivery, before delivery, or by bank transfer.');
    t += L(' معلومات التحويل كتوصل للزبونة في الواتساب بعد تأكيد طلبها.',
          ' معلومات التحويل تصل للزبونة في الواتساب بعد تأكيد طلبها.',
          ' Les coordonnées de virement sont envoyées à la cliente sur WhatsApp après confirmation de sa commande.',
          ' Transfer details are sent to the customer on WhatsApp after her order is confirmed.');
    return ok(t);
  }

  // التبديل / الإرجاع
  if (has('تبديل', 'نبدل', 'ارجاع', 'نرجع', 'رجعو', 'echange', 'retour', 'rembours', 'exchange', 'return', 'refund')) {
    return ok(L('التبديل ممكن في حدود 3 أيام. إلا بغيتي ترجعي ولا يتعوض ليك، خلي رسالة لفاطمة هنا وغادي تجاوبك.',
      'التبديل ممكن خلال 3 أيام. للإرجاع أو التعويض، اتركي رسالة لفاطمة هنا وسترد عليك.',
      "L'échange est possible sous 3 jours. Pour un retour ou un remboursement, laissez un message à Fatima ici.",
      'Exchange is possible within 3 days. For a return or refund, leave a message for Fatima here.'));
  }

  // العنوان / التواصل
  if (has('عنوان', 'فين كاين', 'فين جات', 'فين المحل', 'adresse', 'address', 'where', 'localisation', 'الموقع ديال المحل', 'القباب فين')) {
    return ok(L('المحل في ', 'المحل في ', 'La boutique est à ', 'The shop is at ') + SHOP.addr[lang] +
      L('، وكيفتح ', '، ويفتح ', ', ouverte ', ', open ') + SHOP.hours[lang] + '.');
  }
  if (has('هاتف', 'تيليفون', 'واتساب', 'whatsapp', 'telephone', 'phone', 'انستغرام', 'instagram', 'فيسبوك', 'facebook', 'جيمايل', 'email', 'mail', 'تواصل', 'contact', 'نعيط', 'اتصل')) {
    return ok(L('الهاتف والواتساب: ', 'الهاتف والواتساب: ', 'Téléphone et WhatsApp : ', 'Phone and WhatsApp: ') + SHOP.phone +
      L('، إنستغرام: ', '، إنستغرام: ', ', Instagram : ', ', Instagram: ') + SHOP.ig +
      L('، الجيمايل: ', '، البريد: ', ', e-mail : ', ', email: ') + SHOP.email + '.');
  }
  if (has('تيك توك', 'tiktok')) {
    return ok(L('رابط تيك توك باقي ما تحطش في التطبيق. تلقاينا في إنستغرام ' + SHOP.ig + ' ولا واتساب ' + SHOP.phone + '.',
      'رابط تيك توك لم يُوضع بعد في التطبيق. تجديننا في إنستغرام ' + SHOP.ig + ' أو واتساب ' + SHOP.phone + '.',
      "Le lien TikTok n'est pas encore dans l'application. Retrouvez-nous sur Instagram " + SHOP.ig + ' ou WhatsApp ' + SHOP.phone + '.',
      'The TikTok link is not in the app yet. Find us on Instagram ' + SHOP.ig + ' or WhatsApp ' + SHOP.phone + '.'));
  }

  // العروض والكوبونات
  if (has('عرض', 'عروض', 'كوبون', 'تخفيض', 'صولد', 'promo', 'coupon', 'solde', 'reduction', 'discount', 'offer')) {
    const pr = settings.promo || {};
    const sale = products.filter(p => p.badge === 'sale' || (p.oldPrice && p.price != null && p.oldPrice > p.price)).slice(0, 4);
    let t = '';
    if (pr.on && pr.code) t = L('كاين عرض: ', 'يوجد عرض: ', 'Offre en cours : ', 'Current offer: ') +
      (pr.text ? pr.text + ' — ' : '') + L('كود «', 'كود «', 'code «', 'code "') + pr.code +
      L('» كينقص ', '» ينقص ', '» -', '" -') + pr.percent + '%' +
      (pr.minTotal ? L(' على طلب فوق ', ' على طلب فوق ', ' dès ', ' on orders over ') + pr.minTotal + cur : '') + '.';
    else t = L('ما كاين حتى كوبون خدام دابا في التطبيق.', 'لا يوجد كوبون فعال حاليًا في التطبيق.',
      "Aucun coupon actif pour le moment dans l'application.", 'No active coupon in the app right now.');
    if (sale.length) t += L('\nوهادو منتوجات في التخفيض:\n', '\nوهذه منتجات في التخفيض:\n',
      '\nArticles en promotion :\n', '\nItems on sale:\n') + sale.map(p => '• ' + line(p)).join('\n');
    return ok(t, sale.map(p => p.id));
  }

  // الحساب والنقاط
  if (has('حساب', 'نقاط', 'تسجيل', 'نسجل', 'compte', 'points', 'inscription', 'fidelite', 'account', 'register', 'loyalty')) {
    return ok(L('التسجيل اختياري، وتقدري تشري بلا حساب. إلا سجلتي، كتربحي نقطة ولاء على كل 10 دراهم من طلباتك الحقيقية، وطلباتك ونقاطك كيبقاو مجموعين في «حسابي».',
      'التسجيل اختياري، ويمكنك الشراء بلا حساب. بالتسجيل تربحين نقطة ولاء عن كل 10 دراهم من طلباتك الحقيقية، وتبقى طلباتك ونقاطك في «حسابي».',
      "L'inscription est facultative, vous pouvez acheter sans compte. Avec un compte, vous gagnez 1 point de fidélité par 10 DH d'achats réels, et vos commandes restent dans « Mon compte ».",
      'Registration is optional; you can buy without an account. With an account you earn 1 loyalty point per 10 MAD of real orders, kept in "My account".'));
  }

  // كيفاش نطلب / السلة / الفاتورة / المفضلة
  if (has('كيفاش نطلب', 'كيفاش نشري', 'نكوموندي', 'commander', 'acheter', 'طريقه الطلب', 'how to order', 'how do i buy')) {
    return ok(L('اختاري المنتوج والمقاس واللون، زيديه للسلة وعمّري معلوماتك في الطلب. غادي يوصلك رقم الطلب باش تتبعيه، والدفع كاش عند التوصيل ممكن.',
      'اختاري المنتج والمقاس واللون، أضيفيه للسلة واملئي معلوماتك. سيصلك رقم الطلب للتتبع، والدفع نقدًا عند التوصيل ممكن.',
      'Choisissez un produit, la taille et la couleur, ajoutez au panier puis remplissez vos informations. Vous recevrez un numéro de commande pour le suivi.',
      'Choose a product, size and color, add to cart and fill in your details. You will get an order number for tracking; cash on delivery is available.'));
  }
  if (has('فاتوره', 'facture', 'invoice', 'code bar', 'qr', 'كود بار')) {
    return ok(L('الفاتورة كتكون مع الطلب، وفيها كود QR: سكانيه بالهاتف تفتح ليك الفاتورة نيشان. وفاتورة الزبونة كتبان في حسابك بعد ما يوصل الطلب.',
      'الفاتورة تكون مع الطلب وفيها كود QR: امسحيه بالهاتف لتفتح الفاتورة مباشرة. وفاتورة الزبونة تظهر في حسابك بعد وصول الطلب.',
      'La facture accompagne la commande avec un code QR : scannez-le avec le téléphone pour ouvrir la facture. Elle apparaît aussi dans votre compte après la livraison.',
      'The invoice comes with the order and has a QR code: scan it with your phone to open it. It also appears in your account after delivery.'));
  }
  if (has('مفضله', 'favoris', 'favorites', 'سله', 'panier', 'cart')) {
    return ok(L('السلة والمفضلة كاينين لتحت في التطبيق: زيدي المنتوج للسلة باش تطلبيه، ولا للمفضلة بالقلب باش يبقى محفوظ عندك.',
      'السلة والمفضلة موجودتان أسفل التطبيق: أضيفي المنتج للسلة للطلب، أو للمفضلة بالقلب لحفظه.',
      'Le panier et les favoris sont en bas de l\'application : ajoutez au panier pour commander, ou aux favoris avec le cœur pour garder un article.',
      'Cart and favorites are at the bottom of the app: add to cart to order, or tap the heart to save an item.'));
  }
  if (has('دليل المقاسات', 'guide des tailles', 'size guide', 'قياسات', 'mesures', 'measurements')) {
    return ok(L('دليل المقاسات كاين في صفحة كل منتوج حدا اختيار المقاس: قياسات تقريبية بالسنتيمتر، وإلا ترددتي بين جوج مقاسات خودي الكبير. مقاس الأحذية هو مقاس رجلك العادي، ومقاس الدراري هو عمر الطفل تقريبًا.',
      'دليل المقاسات موجود في صفحة كل منتج بجانب اختيار المقاس: قياسات تقريبية بالسنتيمتر، وإذا ترددت بين مقاسين خذي الأكبر. مقاس الأحذية هو مقاس قدمك العادي، ومقاس الأطفال هو عمر الطفل تقريبًا.',
      'Le guide des tailles est sur chaque fiche produit, à côté du choix de taille : mesures approximatives en cm, entre deux tailles prenez la plus grande. Pour les chaussures, votre pointure habituelle ; pour les enfants, l\'âge approximatif.',
      'The size guide is on each product page next to size choice: approximate cm measurements, between two sizes take the larger. Shoes use your usual size; kids sizes are approximate age.'));
  }
  if (has('اراء', 'تقييم', 'avis', 'reviews', 'نجوم', 'etoiles', 'stars')) {
    if (!reviews.length) return ok(L('باقي ما كاين حتى رأي في التطبيق دابا. الآراء كتبان في صفحة المنتوج، والرأي الموثق كيكون برقم طلب حقيقي.',
      'لا توجد آراء بعد في التطبيق. الآراء تظهر في صفحة المنتج، والرأي الموثق يكون برقم طلب حقيقي.',
      "Il n'y a pas encore d'avis dans l'application. Les avis s'affichent sur la fiche produit, et un avis vérifié demande un vrai numéro de commande.",
      'There are no reviews in the app yet. Reviews show on the product page, and a verified review needs a real order number.'));
    const avg = (reviews.reduce((a, r) => a + (r.stars || 0), 0) / reviews.length).toFixed(1);
    return ok(L('كاين ' + reviews.length + ' رأي في التطبيق، والمعدل ' + avg + ' من 5 نجوم. الآراء كتبان في صفحة كل منتوج.',
      'يوجد ' + reviews.length + ' رأي في التطبيق، والمعدل ' + avg + ' من 5 نجوم. الآراء تظهر في صفحة كل منتج.',
      reviews.length + " avis dans l'application, moyenne " + avg + ' sur 5 étoiles. Les avis sont sur chaque fiche produit.',
      reviews.length + ' reviews in the app, average ' + avg + ' out of 5 stars. Reviews are on each product page.'));
  }

  // الأقسام / شنو عندكم / شحال من منتوج
  const expandedStems = expand(toks.map(stem)).map(stem);
  const catHit = Object.keys(CATNAMES.da).find(id => expandedStems.includes(stem(norm(CATNAMES.da[id]))) || toks.includes(id) ||
    Object.values(CATNAMES).some(m => expandedStems.includes(stem(norm(m[id])))));
  if (has('شنو عندكم', 'شنو المنتوجات', 'الاقسام', 'categories', 'produits', 'products', 'تشكيله', 'شحال من منتوج', 'combien de produits', 'how many products') ||
      (catHit && has('عندكم', 'كاين', 'شنو', 'وريني', 'بغيت', 'avez', 'montrez', 'show'))) {
    if (catHit && !has('الاقسام', 'categories')) {
      const all = products.filter(p => p.cat === catHit);
      if (!all.length) return ok(L('قسم «' + catName(catHit) + '» خاوي دابا في التطبيق، ما فيه حتى منتوج.',
        'قسم «' + catName(catHit) + '» فارغ حاليًا في التطبيق.',
        'La catégorie « ' + catName(catHit) + " » est vide pour le moment.",
        'The "' + catName(catHit) + '" category is empty right now.'));
      const list = all.slice(0, 5);
      return ok(L('في قسم «' + catName(catHit) + '» كاين ' + all.length + ' منتوج، منهم:\n',
          'في قسم «' + catName(catHit) + '» يوجد ' + all.length + ' منتج، منها:\n',
          'Dans « ' + catName(catHit) + ' » il y a ' + all.length + ' articles, dont :\n',
          'In "' + catName(catHit) + '" there are ' + all.length + ' items, including:\n') +
        list.map(p => '• ' + line(p)).join('\n') +
        L('\nبركي على منتوج باش تشوفيه وتطلبيه.', '\nاضغطي على منتج لرؤيته وطلبه.',
          '\nTouchez un article pour le voir et commander.', '\nTap an item to view and order it.'),
        list.map(p => p.id));
    }
    const counts = cats.map(c => catName(c.id) + ' (' + products.filter(p => p.cat === c.id).length + ')').join('، ');
    const best = [...products].sort((a, b) => (b.ordered || 0) - (a.ordered || 0)).slice(0, 4);
    return ok(L('عندنا ' + products.length + ' منتوج في الأقسام: ' + counts + '. من الأكثر طلبًا:\n',
        'عندنا ' + products.length + ' منتج في الأقسام: ' + counts + '. من الأكثر طلبًا:\n',
        'Nous avons ' + products.length + ' articles : ' + counts + '. Les plus demandés :\n',
        'We have ' + products.length + ' items: ' + counts + '. Most ordered:\n') +
      best.map(p => '• ' + line(p, true)).join('\n') +
      L('\nقولي ليا شنو كتقلبي عليه بالضبط.', '\nقولي لي ما تبحثين عنه بالضبط.',
        '\nDites-moi ce que vous cherchez exactement.', '\nTell me exactly what you are looking for.'),
      best.map(p => p.id));
  }

  // الثمن: أرخص / أغلى / تحت مبلغ
  const nums = (String(text).match(/\d+/g) || []).map(Number).filter(n => n > 0);
  if (has('ارخص', 'اقل ثمن', 'moins cher', 'pas cher', 'cheapest') ||
      (nums.length && has('تحت', 'اقل من', 'moins de', 'under', 'بحدود', 'max'))) {
    let priced = products.filter(p => p.price != null).sort((a, b) => a.price - b.price);
    if (nums.length && has('تحت', 'اقل من', 'moins de', 'under', 'بحدود', 'max'))
      priced = priced.filter(p => p.price <= nums[0]);
    priced = priced.slice(0, 4);
    if (!priced.length) return ok(L('ما لقيت حتى منتوج بهاد الثمن في التطبيق دابا.',
      'لم أجد منتجًا بهذا الثمن في التطبيق حاليًا.',
      "Aucun article à ce prix dans l'application pour le moment.",
      'No item at that price in the app right now.'));
    return ok(L('أرخص المنتوجات اللي عندهم ثمن في التطبيق:\n', 'أرخص المنتجات ذات ثمن في التطبيق:\n',
        'Les articles les moins chers avec prix :\n', 'Cheapest priced items:\n') +
      priced.map(p => '• ' + line(p, true)).join('\n'), priced.map(p => p.id));
  }
  if (has('اغلى', 'plus cher', 'most expensive')) {
    const priced = products.filter(p => p.price != null).sort((a, b) => b.price - a.price).slice(0, 4);
    if (!priced.length) return ok(L('الأثمنة باقي ما تحطاتش في التطبيق.', 'الأثمنة لم تُوضع بعد في التطبيق.',
      "Les prix ne sont pas encore dans l'application.", 'Prices are not in the app yet.'));
    return ok(L('أغلى المنتوجات اللي عندهم ثمن:\n', 'أغلى المنتجات ذات ثمن:\n',
        'Les articles les plus chers :\n', 'Most expensive items:\n') +
      priced.map(p => '• ' + line(p, true)).join('\n'), priced.map(p => p.id));
  }
  if (has('جديد', 'جديده', 'nouveau', 'nouveaute', 'اخر ما', 'new arrivals', 'latest')) {
    const list = products.filter(p => p.badge === 'new').slice(0, 5);
    const show = list.length ? list : products.slice(0, 4);
    return ok((list.length
      ? L('المنتوجات الجداد:\n', 'المنتجات الجديدة:\n', 'Nouveautés :\n', 'New arrivals:\n')
      : L('من المنتوجات اللي في التطبيق:\n', 'من المنتجات في التطبيق:\n', "Parmi les articles de l'application :\n", 'From the app:\n')) +
      show.map(p => '• ' + line(p, true)).join('\n'), show.map(p => p.id));
  }

  // سؤال متابعة على آخر منتوج
  const follow = has('مقاس', 'taille', 'size') ? 'sizes' : has('لون', 'الوان', 'couleur', 'color', 'colour') ? 'colors'
    : has('ثمن', 'بشحال', 'prix', 'combien', 'price') ? 'price'
    : has('متوفر', 'باقي', 'مخزون', 'disponible', 'stock', 'available') ? 'stock' : null;

  // البحث على منتوج بالاسم/الكلمات في الكتالوج كامل
  const meaningful = toks.filter(t => !STOP.has(t) && !STOP.has(stem(t)) && !GENERIC.has(stem(t)) && t.length > 1);
  const keys = [...new Set(expand(meaningful).map(stem))].filter(k => !GENERIC.has(k));
  let scored = [], weakMatch = false;
  if (keys.length) {
    const words = s => new Set(norm(s).split(' ').filter(Boolean).map(stem).filter(w => !GENERIC.has(w)));
    const all = products.map(p => {
      const hay = words([catName(p.cat), CATNAMES.da[p.cat] || '', p.desc || '',
        (p.colors || []).join(' '), (p.sizes || []).join(' ')].join(' '));
      const nameW = words(p.name);
      let nameHits = 0, hayHits = 0;
      for (const k of keys) { if (nameW.has(k)) nameHits++; else if (hay.has(k)) hayHits++; }
      return { p, s: nameHits * 3 + hayHits, nameHits, hayHits };
    });
    // صلة بصح: كلمة من سمية المنتوج، ولا جوج كلمات من الوصف/القسم.
    // كلمة عامة وحدة ولا تشابه خفيف ما يكفيش باش نعرضو لائحة.
    scored = all.filter(x => x.nameHits >= 1 || x.hayHits >= 2).sort((a, b) => b.s - a.s);
    weakMatch = !scored.length && all.some(x => x.hayHits === 1);
  }
  if (scored.length) {
    const top = scored.slice(0, 4).map(x => x.p);
    const similar = products.filter(p => p.cat === top[0].cat && !top.includes(p)).slice(0, 2);
    let t = (scored.length === 1
      ? L('إيه، كاين:\n', 'نعم، موجود:\n', 'Oui, il y a :\n', 'Yes, we have:\n')
      : L('لقيت ليك هادو في التطبيق:\n', 'وجدت لك هذه في التطبيق:\n', "J'ai trouvé dans l'application :\n", 'Found in the app:\n')) +
      top.map(p => '• ' + line(p, true)).join('\n');
    if (similar.length) t += L('\nومنتوجات مشابهة:\n', '\nومنتجات مشابهة:\n', '\nArticles similaires :\n', '\nSimilar items:\n') +
      similar.map(p => '• ' + line(p)).join('\n');
    t += L('\nبركي على المنتوج باش تشوفيه وتزيديه للسلة.', '\nاضغطي على المنتج لرؤيته وإضافته للسلة.',
      '\nTouchez un article pour le voir et l\'ajouter au panier.', '\nTap an item to view it and add to cart.');
    return ok(t, [...top, ...similar].map(p => p.id));
  }

  if (follow && lastProd) {
    if (follow === 'sizes') return ok(lastProd.sizes && lastProd.sizes.length
      ? L('مقاسات «' + lastProd.name + '»: ', 'مقاسات «' + lastProd.name + '»: ',
          'Tailles de « ' + lastProd.name + ' » : ', 'Sizes of "' + lastProd.name + '": ') + lastProd.sizes.join('، ') + '.'
      : L('مقاسات «' + lastProd.name + '» باقي ما تحطاتش في التطبيق. خلي رسالة لفاطمة هنا وغادي تأكد ليك.',
          'مقاسات «' + lastProd.name + '» لم تُوضع بعد في التطبيق. اتركي رسالة لفاطمة هنا وستؤكد لك.',
          'Les tailles de « ' + lastProd.name + " » ne sont pas encore dans l'application. Laissez un message à Fatima ici.",
          'Sizes of "' + lastProd.name + '" are not in the app yet. Leave a message for Fatima here.'), [lastProd.id]);
    if (follow === 'colors') return ok(lastProd.colors && lastProd.colors.length
      ? L('ألوان «' + lastProd.name + '»: ', 'ألوان «' + lastProd.name + '»: ',
          'Couleurs de « ' + lastProd.name + ' » : ', 'Colors of "' + lastProd.name + '": ') + lastProd.colors.join('، ') + '.'
      : L('ألوان «' + lastProd.name + '» باقي ما تحطاتش في التطبيق. خلي رسالة لفاطمة هنا وغادي تأكد ليك.',
          'ألوان «' + lastProd.name + '» لم تُوضع بعد في التطبيق. اتركي رسالة لفاطمة هنا وستؤكد لك.',
          'Les couleurs de « ' + lastProd.name + " » ne sont pas encore dans l'application. Laissez un message à Fatima ici.",
          'Colors of "' + lastProd.name + '" are not in the app yet. Leave a message for Fatima here.'), [lastProd.id]);
    if (follow === 'price') return ok(lastProd.price != null
      ? L('ثمن «' + lastProd.name + '» هو ', 'ثمن «' + lastProd.name + '» هو ',
          'Le prix de « ' + lastProd.name + ' » est ', 'The price of "' + lastProd.name + '" is ') + lastProd.price + cur + '.'
      : L('ثمن «' + lastProd.name + '» باقي ما تحطش في التطبيق، غادي نأكدوه معاك قبل التوصيل.',
          'ثمن «' + lastProd.name + '» لم يُوضع بعد في التطبيق، سنؤكده معك قبل التوصيل.',
          'Le prix de « ' + lastProd.name + " » n'est pas encore dans l'application, nous le confirmerons avant la livraison.",
          'The price of "' + lastProd.name + '" is not in the app yet; we will confirm before delivery.'), [lastProd.id]);
    return ok(lastProd.stock != null
      ? (lastProd.stock > 0
        ? L('«' + lastProd.name + '» باقي متوفر دابا.',
            '«' + lastProd.name + '» ما زال متوفرًا حاليًا.',
            '« ' + lastProd.name + ' » est disponible.',
            '"' + lastProd.name + '" is available.')
        : L('«' + lastProd.name + '» سالي من المخزون دابا.', '«' + lastProd.name + '» نفد من المخزون حاليًا.',
            '« ' + lastProd.name + ' » est en rupture de stock.', '"' + lastProd.name + '" is out of stock.'))
      : L('«' + lastProd.name + '» كاين في التطبيق، والمخزون بالضبط غادي تأكدو فاطمة عند الطلب.',
          '«' + lastProd.name + '» موجود في التطبيق، والمخزون بالضبط تؤكده فاطمة عند الطلب.',
          '« ' + lastProd.name + " » est dans l'application, le stock exact sera confirmé par Fatima à la commande.",
          '"' + lastProd.name + '" is in the app; Fatima will confirm exact stock at order time.'), [lastProd.id]);
  }

  // سلام
  if (has('سلام', 'مرحبا', 'اهلا', 'bonjour', 'salut', 'hello', 'صباح', 'مساء') && toks.length <= 4) {
    return ok(L('مرحبا بيك في فراح شوب! سوليني على أي حاجة في التطبيق وغادي نجاوبك من المعلومات اللي فيه.',
      'مرحبًا بك في فراح شوب! اسأليني عن أي شيء في التطبيق وسأجيبك من معلوماته.',
      "Bienvenue chez Farah Shop ! Posez-moi une question sur l'application, je réponds à partir de ses informations.",
      'Welcome to Farah Shop! Ask me anything about the app and I will answer from its information.'));
  }

  // قلب في باقي معلومات التطبيق: البانر، الإعدادات، نصوص الصفحات
  const bn = settings.banner || {};
  const kb = [
    { k: 'بانر اعلان شريط', a: bn.on && (bn.title || bn.text) ? [bn.title, bn.text].filter(Boolean).join(' — ') : '' },
    { k: 'لغه لغات فرنسيه انجليزيه عربيه دارجه langue language', a: L(
      'التطبيق فيه الدارجة والعربية والفرنسية والإنجليزية، كتبدلي اللغة من الفوق وكلشي كيتبدل معاها حتى المحادثة.',
      'التطبيق فيه الدارجة والعربية والفرنسية والإنجليزية، تبدلين اللغة من الأعلى وكل شيء يتبدل معها حتى المحادثة.',
      "L'application est en darija, arabe, français et anglais. Changez la langue en haut, tout suit, même cette conversation.",
      'The app is in Darija, Arabic, French and English. Change the language at the top and everything follows, including this chat.') },
    { k: 'ليلي نهاري ظلام mode sombre dark nuit', a: L(
      'الوضع الليلي كيتبدل من أيقونة القمر الفوق في التطبيق.',
      'الوضع الليلي يتبدل من أيقونة القمر أعلى التطبيق.',
      "Le mode nuit se change avec l'icône lune en haut de l'application.",
      'Dark mode toggles with the moon icon at the top of the app.') },
    { k: 'تثبيت تطبيق تحميل installer application install download', a: L(
      'التطبيق كيتثبت في الهاتف من رابط المتجر، ومن بعد أي تبديل في الموقع كيوصل نيشان بلا ما تعاودي تثبتي.',
      'التطبيق يثبت في الهاتف من رابط المتجر، وبعدها أي تبديل في الموقع يصل مباشرة بلا إعادة تثبيت.',
      "L'application s'installe sur le téléphone depuis le lien de la boutique, ensuite les changements du site arrivent directement sans réinstaller.",
      'The app installs on the phone from the shop link; after that, site changes arrive directly with no reinstall.') },
    { k: 'اشعارات تنبيهات notifications alerts', a: L(
      'الإشعارات كتبان في التطبيق ملي يكون منتوج جديد ولا تخفيض ولا تبدلات حالة الطلب.',
      'الإشعارات تظهر في التطبيق عند منتج جديد أو تخفيض أو تبدل حالة الطلب.',
      "Les notifications apparaissent dans l'application pour les nouveautés, les promotions et les changements de statut de commande.",
      'Notifications appear in the app for new items, sales and order status changes.') },
    { k: 'بحث فلتر ترتيب recherche filtre tri search filter sort', a: L(
      'البحث كاين الفوق، وتقدري تفلتري بالمقاس واللون والثمن وترتبي المنتوجات من صفحة القسم.',
      'البحث موجود في الأعلى، ويمكنك الفلترة بالمقاس واللون والثمن والترتيب من صفحة القسم.',
      "La recherche est en haut, et vous pouvez filtrer par taille, couleur et prix et trier depuis la page catégorie.",
      'Search is at the top; you can filter by size, color and price and sort from the category page.') },
    { k: 'جوده قماش خامه qualite tissu quality fabric', a: L(
      'وصف كل منتوج وقماشو كاينين في صفحة المنتوج. إلا ما بانش ليك، خلي رسالة لفاطمة هنا وغادي تأكد ليك.',
      'وصف كل منتج وقماشه موجودان في صفحة المنتج. إن لم يظهر لك، اتركي رسالة لفاطمة هنا وستؤكد لك.',
      'La description et le tissu de chaque article sont sur sa fiche. Sinon, laissez un message à Fatima ici.',
      'Each item description and fabric are on its product page. Otherwise leave a message for Fatima here.') }
  ].filter(e => e.a);
  const qset = new Set(toks.map(stem));
  let bestKb = null, bestScore = 0;
  for (const e of kb) {
    const ks = norm(e.k).split(' ').map(stem);
    const s = ks.filter(k => qset.has(k)).length;
    if (s > bestScore) { bestScore = s; bestKb = e; }
  }
  if (bestKb && bestScore >= 1) return ok(bestKb.a);

  // سؤال غامض ولا صلة ضعيفة: سؤال توضيحي قصير بلاصة جواب غلط
  const clarify = () => ok(L('باش نجاوبك مزيان، شنو بغيتي تعرفي بالضبط: منتوج معين بسميتو، ولا التوصيل، ولا أوقات المحل؟',
    'لأجيبك بدقة، ماذا تريدين بالضبط: منتجًا معينًا باسمه، أم التوصيل، أم أوقات المحل؟',
    'Pour bien vous répondre, que cherchez-vous exactement : un article précis par son nom, la livraison, ou les horaires de la boutique ?',
    'To answer well, what exactly do you mean: a specific item by name, delivery, or shop hours?'));
  if (weakMatch) return clarify();
  if (!meaningful.length && toks.length) return clarify();
  if (meaningful.every(t => ['هادشي', 'هذا', 'هادي', 'شي', 'حاجه', 'حاجة', 'quoi', 'what'].includes(t))) return clarify();
  if (follow && !lastProd && meaningful.length <= 2) return ok(L(
    'على أي منتوج كتسولي؟ قولي ليا سميتو وغادي نجاوبك من التطبيق.',
    'عن أي منتج تسألين؟ قولي لي اسمه وسأجيبك من التطبيق.',
    'De quel article parlez-vous ? Dites-moi son nom et je répondrai depuis l\'application.',
    'Which item do you mean? Tell me its name and I will answer from the app.'));

  // سؤال على منتوج ما كاينش
  if (has('عندكم', 'كاين', 'بغيت', 'كنقلب', 'avez', 'cherche', 'looking for') && keys.length) {
    const best = [...products].sort((a, b) => (b.ordered || 0) - (a.ordered || 0)).slice(0, 3);
    return { ...ok(L('قلبت في التطبيق وما لقيتش هاد المنتوج دابا. هادو من الأكثر طلبًا عندنا:\n',
        'بحثت في التطبيق ولم أجد هذا المنتج حاليًا. هذه من الأكثر طلبًا:\n',
        "J'ai cherché dans l'application, cet article n'y est pas pour le moment. Les plus demandés :\n",
        'I searched the app and this item is not there right now. Most ordered:\n') +
      best.map(p => '• ' + line(p, true)).join('\n') +
      L('\nوإلا بغيتي، خلي رسالة لفاطمة هنا وغادي تجاوبك.', '\nوإن أردت، اتركي رسالة لفاطمة هنا وسترد عليك.',
        '\nSinon, laissez un message à Fatima ici.', '\nOtherwise, leave a message for Fatima here.'),
      best.map(p => p.id)), known: false };
  }

  return unknown();
}

module.exports = { answer, norm, expand };
