'use strict';
/* خدمة الحصاد الدولي — تطبيق ويب مستقل قابل للتثبيت، البيانات محفوظة على الجهاز */
const LS_KEY = 'harvest-ministry-v1';
const LS_CLEARED = 'harvest-ministry-offline-cleared';
const CACHE_NAME = 'harvest-ministry-v2';
const OFFLINE_FILES = ['./', 'index.html', 'styles.css?v=2', 'app.js?v=2', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'cover.jpg'];
const FB_URL = 'https://www.facebook.com/p/%D8%AE%D8%AF%D9%85%D8%A9-%D8%A7%D9%84%D8%AD%D8%B5%D8%A7%D8%AF-Pastor-Merzek-Botros-100063564699608/';
const SHARE_TEXT = 'خدمة الحصاد الدولي — مسؤول الخدمة: القس مرزق بطرس. فكرة التطبيق: Samuel Rafik Samaan. البلدان والكنائس والأشخاص والنشاطات السنوية والكتب وأساسيات الحياة المسيحية. نحو خدمة أفضل. صفحة خدمة الحصاد على فيسبوك: ' + FB_URL;

const emptyState = () => ({ countries: [], regions: [], churches: [], activities: [], books: [], seriesBooks: [] });
let state = loadState();
let ui = { countryId: '', regionId: '', churchSearch: '', peopleSearch: '', peopleFilter: 'all',
  activityYear: 'all', activitySearch: '', booksSearch: '', basicsSearch: '' };
let formDraft = null;      // {kind, id, data}
let deferredInstall = null;
let offlineBusy = false;

function loadState() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return emptyState();
    const parsed = JSON.parse(raw);
    const s = emptyState();
    for (const k of Object.keys(s)) if (Array.isArray(parsed[k])) s[k] = parsed[k];
    return s;
  } catch (e) { return emptyState(); }
}
function saveState() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(state)); }
  catch (e) { toast('تعذّر حفظ البيانات على الجهاز: ' + e.message, true); }
}
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 9); }
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function norm(s) {
  return String(s || '').toLowerCase()
    .replace(/[ً-ٰٟ]/g, '').replace(/[إأآا]/g, 'ا').replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/\s+/g, ' ').trim();
}
function num(v) { const n = parseInt(v, 10); return Number.isFinite(n) && n > 0 ? n : 0; }
function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso + 'T00:00:00');
  if (isNaN(d)) return iso;
  const months = ['كانون الثاني','شباط','آذار','نيسان','أيار','حزيران','تموز','آب','أيلول','تشرين الأول','تشرين الثاني','كانون الأول'];
  return d.getDate() + ' ' + months[d.getMonth()] + ' ' + d.getFullYear();
}
let toastTimer = null;
function toast(msg, isError) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'toast' + (isError ? ' error' : '');
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 4200);
}
function emptyPerson() { return { name: '', service: '', email: '', mobile: '', extra: [] }; }
function cleanPerson(p) {
  p = p || {};
  return { name: (p.name || '').trim(), service: (p.service || '').trim(),
    email: (p.email || '').trim(), mobile: (p.mobile || '').trim(),
    extra: cleanExtra(p.extra) };
}
function cleanExtra(extra) {
  return (Array.isArray(extra) ? extra : [])
    .map((e) => ({ label: (e.label || '').trim(), value: (e.value || '').trim() }))
    .filter((e) => e.label || e.value);
}
function personHasData(p) { return !!(p && (p.name || p.service || p.email || p.mobile || (p.extra || []).length)); }
function validEmail(e) { return !e || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e); }

const byId = (list, id) => list.find((x) => x.id === id) || null;
const countryOf = (region) => region ? byId(state.countries, region.countryId) : null;
const regionOf = (church) => church ? byId(state.regions, church.regionId) : null;
function churchPlace(church) {
  const r = regionOf(church), c = countryOf(r);
  return [c && c.name, r && r.name].filter(Boolean).join(' — ');
}
function groupsTotal(church) { return (church.groups || []).reduce((s, g) => s + num(g.count), 0); }
function churchMembers(church) { return num(church.totalMembers) || groupsTotal(church); }

function allPeople() {
  const out = [];
  const push = (person, role, context) => {
    if (personHasData(person)) out.push({ person: cleanPerson(person), role, context });
  };
  for (const c of state.countries) push(c.coordinator, 'منسّق بلد', c.name);
  for (const r of state.regions) {
    const c = countryOf(r);
    push(r.coordinator, 'منسّق منطقة', [c && c.name, r.name].filter(Boolean).join(' — '));
  }
  for (const ch of state.churches) {
    const ctx = ch.name + (churchPlace(ch) ? ' (' + churchPlace(ch) + ')' : '');
    push(ch.pastor, 'راعٍ', ctx);
    (ch.leaders || []).forEach((p) => push(p, 'مسؤول', ctx));
    (ch.participants || []).forEach((p) => push(p, 'مشارك', ctx));
  }
  for (const a of state.activities) push(a.speaker, 'متكلم', a.title || 'نشاط');
  return out;
}
function workingBooks() {
  const map = new Map();
  const add = (title, source, manualId, author) => {
    const t = (title || '').trim(); if (!t) return;
    const key = norm(t);
    if (!map.has(key)) map.set(key, { title: t, sources: [], manualId: null, author: '' });
    const e = map.get(key);
    if (source && !e.sources.includes(source)) e.sources.push(source);
    if (manualId) e.manualId = manualId;
    if (author) e.author = author;
  };
  for (const ch of state.churches)
    (ch.workingBooks || []).forEach((t) => add(t, 'كنيسة ' + ch.name));
  for (const a of state.activities)
    (a.sharedBooks || []).forEach((t) => add(t, 'نشاط: ' + (a.title || '')));
  for (const b of state.books) add(b.title, 'أُضيف يدويًا', b.id, b.author);
  return [...map.values()].sort((a, b) => a.title.localeCompare(b.title, 'ar'));
}

/* ---------- عناصر عرض مشتركة ---------- */
function backBtn(hash, label) {
  return '<a class="btn btn-light btn-sm back-btn" href="' + hash + '">→ رجوع إلى ' + esc(label) + '</a>';
}
function extraHtml(extra) {
  const list = cleanExtra(extra);
  if (!list.length) return '';
  return '<dl class="kv">' + list.map((e) =>
    '<dt>' + esc(e.label || 'تفصيل') + '</dt><dd>' + esc(e.value) + '</dd>').join('') + '</dl>';
}
function personContactBtns(p) {
  const btns = [];
  const digits = (p.mobile || '').replace(/[^\d+]/g, '');
  if (digits) btns.push('<a class="btn btn-light btn-sm" href="tel:' + esc(digits) + '">📞 اتصال</a>');
  const wa = digits.replace(/^\+/, '').replace(/^00/, '');
  if (/^\d{9,15}$/.test(wa) && (digits.startsWith('+') || digits.startsWith('00')))
    btns.push('<a class="btn btn-light btn-sm" href="https://wa.me/' + esc(wa) + '" target="_blank" rel="noopener">💬 واتساب</a>');
  if (p.email) btns.push('<a class="btn btn-light btn-sm" href="mailto:' + esc(p.email) + '">✉️ بريد</a>');
  return btns.join(' ');
}
function personCard(p, role, context) {
  p = cleanPerson(p);
  return '<div class="card"><h3>' + esc(p.name || 'بلا اسم') +
    (role ? ' <span class="badge">' + esc(role) + '</span>' : '') + '</h3>' +
    (context ? '<p class="muted small">' + esc(context) + '</p>' : '') +
    '<dl class="kv">' +
    (p.service ? '<dt>الخدمة</dt><dd>' + esc(p.service) + '</dd>' : '') +
    (p.email ? '<dt>البريد الإلكتروني</dt><dd dir="ltr" style="text-align:right">' + esc(p.email) + '</dd>' : '') +
    (p.mobile ? '<dt>الموبايل</dt><dd dir="ltr" style="text-align:right">' + esc(p.mobile) + '</dd>' : '') +
    '</dl>' + extraHtml(p.extra) +
    '<div class="btn-row">' + personContactBtns(p) +
    '<button type="button" class="btn btn-light btn-sm" data-action="copy-person" data-person=\'' +
    esc(JSON.stringify(p)) + '\'>📋 نسخ البيانات</button></div></div>';
}
function emptyBox(icon, text, btnHtml) {
  return '<div class="card empty"><span class="ico">' + icon + '</span><p>' + esc(text) + '</p>' +
    (btnHtml || '') + '</div>';
}

/* ---------- الرئيسية ---------- */
function viewHome() {
  const people = allPeople();
  const members = state.churches.reduce((s, c) => s + churchMembers(c), 0);
  const groups = state.churches.reduce((s, c) => s + (c.groups || []).length, 0);
  const basicsStock = state.seriesBooks.reduce((s, b) => s + num(b.stock), 0);
  const books = workingBooks();
  const stats = [
    [state.countries.length, 'بلد'], [state.regions.length, 'محافظة / منطقة'],
    [state.churches.length, 'كنيسة'], [people.length, 'شخص'],
    [groups, 'مجموعة تلمذة'], [members, 'فرد في المجموعات'],
    [state.activities.length, 'نشاط سنوي'], [basicsStock, 'نسخة أساسيات بالرصيد']
  ];
  const menu = [
    ['#/countries', '🌍', 'البلدان والكنائس', 'اختر البلد ثم المحافظة أو المنطقة ثم الكنائس'],
    ['#/people', '👥', 'الأشخاص', 'كل الأسماء مع الخدمة والبريد والموبايل'],
    ['#/activities', '📅', 'النشاطات السنوية', 'التدريبات الكرازية وغيرها بمكانها وتاريخها'],
    ['#/books', '📚', 'الكتب الجاري العمل عليها', 'من الكنائس والنشاطات وما تضيفه يدويًا'],
    ['#/basics', '🌱', 'أساسيات الحياة المسيحية', 'عناوين الكتب ورصيدها ومكان وجودها'],
    ['#/offline', '📥', 'تحميل البيانات', 'للعمل دون إنترنت ومشاركة التطبيق'],
    ['#/backup', '💾', 'النسخ الاحتياطي', 'تصدير واستيراد بدمج دون حذف']
  ];
  return '<section class="card hero"><div class="cover-wrap"><img class="cover-img" src="cover.jpg" alt="خدمة الحصاد — Harvest Ministry — القس مرزق بطرس" width="2048" height="1154"></div><h1>خدمة الحصاد الدولي</h1>' +
    '<p class="muted">«الْحَصَادُ كَثِيرٌ وَلَكِنَّ الْفَعَلَةَ قَلِيلُونَ» (متى 9: 37)</p>' +
    '<p>نظّم البلدان والمحافظات والكنائس والأشخاص والنشاطات والكتب في مكان واحد.</p>' +
    '<p><span class="badge badge-gold">مسؤول الخدمة</span> <b>القس مرزق بطرس</b></p>' +
    '<p class="muted small">فكرة التطبيق: Samuel Rafik Samaan</p>' +
    '<p><a class="fb-link" href="' + FB_URL + '" target="_blank" rel="noopener noreferrer">📘 صفحة خدمة الحصاد على فيسبوك — Pastor Merzek Botros</a></p></section>' +
    '<section class="card"><h2>🌾 عن الخدمة</h2>' +
    '<dl class="kv"><dt>مسؤول الخدمة</dt><dd><b>القس مرزق بطرس</b></dd>' +
    '<dt>فكرة التطبيق</dt><dd>Samuel Rafik Samaan</dd>' +
    '<dt>صفحة فيسبوك</dt><dd><a class="fb-link" href="' + FB_URL + '" target="_blank" rel="noopener noreferrer">خدمة الحصاد - Pastor Merzek Botros</a></dd></dl>' +
    '<p class="muted">خدمة الحصاد الدولي بقيادة مسؤولها القس مرزق بطرس، لتنظيم الكنائس ' +
    'ومجموعات التلمذة والتدريبات الكرازية والكتب في البلدان والمحافظات والمناطق.</p></section>' +
    '<div class="grid">' + stats.map((s) =>
      '<div class="stat"><b>' + s[0] + '</b><span>' + s[1] + '</span></div>').join('') + '</div>' +
    '<div class="menu-grid">' + menu.map((m) =>
      '<a class="menu-card" href="' + m[0] + '"><span class="ico">' + m[1] + '</span><strong>' +
      m[2] + '</strong><br><span class="muted small">' + m[3] + '</span></a>').join('') + '</div>' +
    '<section class="card"><h2>📚 الكتب التي يتم العمل عليها</h2>' +
    (books.length
      ? '<div class="chips">' + books.slice(0, 30).map((b) =>
          '<span class="chip">' + esc(b.title) + '</span>').join('') + '</div>' +
        (books.length > 30 ? '<p class="muted small">و' + (books.length - 30) + ' كتابًا آخر…</p>' : '')
      : '<p class="muted">لا كتب بعد. تظهر هنا تلقائيًا كتب الكنائس والنشاطات، أو أضف كتابًا يدويًا.</p>') +
    '<div class="btn-row"><a class="btn" href="#/books">فتح قسم الكتب</a>' +
    '<a class="btn btn-light" href="#/book/new">➕ إضافة كتاب</a></div></section>';
}

/* ---------- البلدان والكنائس ---------- */
function churchCard(ch) {
  const books = (ch.workingBooks || []).filter(Boolean);
  return '<div class="card"><h3>⛪ ' + esc(ch.name) + '</h3>' +
    '<p class="muted small">' + esc(churchPlace(ch)) + '</p>' +
    '<dl class="kv">' +
    (personHasData(ch.pastor) ? '<dt>الراعي</dt><dd>' + esc(ch.pastor.name) + '</dd>' : '') +
    '<dt>المسؤولون</dt><dd>' + (ch.leaders || []).length + '</dd>' +
    '<dt>المشاركون</dt><dd>' + (ch.participants || []).length + '</dd>' +
    '<dt>مجموعات التلمذة</dt><dd>' + (ch.groups || []).length + ' — الأفراد: ' + churchMembers(ch) + '</dd>' +
    '<dt>الكتب المأخوذة</dt><dd>' + num(ch.booksTakenCount) + '</dd></dl>' +
    (books.length ? '<div class="chips">' + books.map((t) =>
      '<span class="chip">📖 ' + esc(t) + '</span>').join('') + '</div>' : '') +
    '<div class="btn-row"><a class="btn btn-sm" href="#/church/' + ch.id + '">عرض التفاصيل</a>' +
    '<a class="btn btn-light btn-sm" href="#/church/' + ch.id + '/edit">✏️ تعديل</a>' +
    '<button type="button" class="btn btn-danger btn-sm" data-action="delete-church" data-id="' + ch.id + '">🗑️ حذف</button></div></div>';
}
function viewCountries() {
  if (ui.countryId && !byId(state.countries, ui.countryId)) { ui.countryId = ''; ui.regionId = ''; }
  if (ui.regionId) {
    const r = byId(state.regions, ui.regionId);
    if (!r || r.countryId !== ui.countryId) ui.regionId = '';
  }
  const country = byId(state.countries, ui.countryId);
  const region = byId(state.regions, ui.regionId);
  const regions = state.regions.filter((r) => r.countryId === ui.countryId);
  let html = backBtn('#/home', 'الرئيسية') + '<h1>🌍 البلدان والكنائس</h1>';

  html += '<section class="card"><label for="countrySelect">البلد</label>' +
    '<select id="countrySelect" data-action-change="select-country">' +
    '<option value="">— اختر البلد —</option>' +
    state.countries.map((c) => '<option value="' + c.id + '"' +
      (c.id === ui.countryId ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('') +
    '</select><div class="btn-row"><a class="btn" href="#/country/new">➕ إضافة بلد</a>' +
    (country ? '<a class="btn btn-light" href="#/country/' + country.id + '/edit">✏️ تعديل البلد</a>' +
      '<button type="button" class="btn btn-danger" data-action="delete-country" data-id="' + country.id + '">🗑️ حذف البلد</button>' : '') +
    '</div>' +
    (country && personHasData(country.coordinator)
      ? '<h3>منسّق البلد</h3>' + personCard(country.coordinator, 'منسّق بلد', country.name) : '') +
    (country ? extraHtml(country.extra) : '') + '</section>';

  if (!state.countries.length)
    return html + emptyBox('🌍', 'لا بلدان بعد. أضف أول بلد لتبدأ.',
      '<a class="btn" href="#/country/new">➕ إضافة بلد</a>');
  if (!country)
    return html + emptyBox('👆', 'اختر بلدًا من القائمة أعلاه لتظهر محافظاته ومناطقه.');

  html += '<section class="card"><label for="regionSelect">المحافظة أو المنطقة في ' + esc(country.name) + '</label>' +
    '<select id="regionSelect" data-action-change="select-region">' +
    '<option value="">— اختر المحافظة أو المنطقة —</option>' +
    regions.map((r) => '<option value="' + r.id + '"' +
      (r.id === ui.regionId ? ' selected' : '') + '>' + esc(r.name) + '</option>').join('') +
    '</select><div class="btn-row"><a class="btn" href="#/region/new">➕ إضافة محافظة / منطقة</a>' +
    (region ? '<a class="btn btn-light" href="#/region/' + region.id + '/edit">✏️ تعديل المنطقة</a>' +
      '<button type="button" class="btn btn-danger" data-action="delete-region" data-id="' + region.id + '">🗑️ حذف المنطقة</button>' : '') +
    '</div>' +
    (region && personHasData(region.coordinator)
      ? '<h3>منسّق المنطقة</h3>' + personCard(region.coordinator, 'منسّق منطقة', country.name + ' — ' + region.name) : '') +
    (region ? extraHtml(region.extra) : '') + '</section>';

  if (!regions.length)
    return html + emptyBox('🗺️', 'لا محافظات أو مناطق في ' + country.name + ' بعد.',
      '<a class="btn" href="#/region/new">➕ إضافة محافظة / منطقة</a>');
  if (!region)
    return html + emptyBox('👆', 'اختر محافظة أو منطقة لتظهر كنائسها.');

  const q = norm(ui.churchSearch);
  const churches = state.churches.filter((c) => c.regionId === region.id)
    .filter((c) => !q || norm(c.name + ' ' + (c.pastor && c.pastor.name)).includes(q));
  html += '<section class="card"><h2>⛪ كنائس ' + esc(region.name) + ' (' + churches.length + ')</h2>' +
    '<div class="searchbar"><input type="search" id="churchSearch" placeholder="ابحث عن كنيسة أو راعٍ…" value="' +
    esc(ui.churchSearch) + '" data-action-input="church-search" aria-label="بحث عن كنيسة"></div>' +
    '<div class="btn-row"><a class="btn" href="#/church/new">➕ إضافة كنيسة</a></div></section>';
  html += churches.length ? churches.map(churchCard).join('')
    : emptyBox('⛪', q ? 'لا نتائج مطابقة للبحث.' : 'لا كنائس في هذه المنطقة بعد.',
      '<a class="btn" href="#/church/new">➕ إضافة كنيسة</a>');
  return html;
}

function viewChurch(id) {
  const ch = byId(state.churches, id);
  if (!ch) return backBtn('#/countries', 'البلدان والكنائس') + emptyBox('⛪', 'هذه الكنيسة غير موجودة.');
  const books = (ch.workingBooks || []).filter(Boolean);
  let html = backBtn('#/countries', 'البلدان والكنائس') +
    '<h1>⛪ ' + esc(ch.name) + '</h1><p class="muted">' + esc(churchPlace(ch)) + '</p>' +
    '<div class="btn-row"><a class="btn" href="#/church/' + ch.id + '/edit">✏️ تعديل الكنيسة</a>' +
    '<button type="button" class="btn btn-danger" data-action="delete-church" data-id="' + ch.id + '">🗑️ حذف</button></div>';
  if (personHasData(ch.pastor)) html += '<h2>الراعي</h2>' + personCard(ch.pastor, 'راعٍ', ch.name);
  if ((ch.leaders || []).length)
    html += '<h2>الأشخاص المسؤولون (' + ch.leaders.length + ')</h2>' +
      ch.leaders.map((p) => personCard(p, 'مسؤول', ch.name)).join('');
  if ((ch.participants || []).length)
    html += '<h2>الأشخاص المشاركون (' + ch.participants.length + ')</h2>' +
      ch.participants.map((p) => personCard(p, 'مشارك', ch.name)).join('');
  html += '<section class="card"><h2>مجموعات التلمذة</h2>' +
    ((ch.groups || []).length
      ? '<dl class="kv">' + ch.groups.map((g, i) =>
          '<dt>' + esc(g.name || ('المجموعة ' + (i + 1))) + '</dt><dd>' + num(g.count) + ' فردًا</dd>').join('') +
        '<dt>عدد المجموعات</dt><dd>' + ch.groups.length + '</dd>' +
        '<dt>العدد الكلي للأفراد</dt><dd><b>' + churchMembers(ch) + '</b></dd></dl>'
      : '<p class="muted">لا مجموعات مسجّلة. العدد الكلي للأفراد: <b>' + churchMembers(ch) + '</b></p>') +
    '</section>';
  html += '<section class="card"><h2>الكتب</h2><dl class="kv">' +
    '<dt>عدد الكتب المأخوذة</dt><dd>' + num(ch.booksTakenCount) + '</dd></dl>' +
    '<h3>الكتب التي تم أخذها ويتم العمل عليها</h3>' +
    (books.length ? '<div class="chips">' + books.map((t) =>
      '<span class="chip">📖 ' + esc(t) + '</span>').join('') + '</div>'
      : '<p class="muted">لا كتب مسجّلة.</p>') + '</section>';
  if (cleanExtra(ch.extra).length)
    html += '<section class="card"><h2>تفاصيل إضافية</h2>' + extraHtml(ch.extra) + '</section>';
  return html;
}

/* ---------- الأشخاص ---------- */
function viewPeople() {
  const roles = ['all', 'راعٍ', 'مسؤول', 'مشارك', 'متكلم', 'منسّق بلد', 'منسّق منطقة'];
  const q = norm(ui.peopleSearch);
  const people = allPeople()
    .filter((e) => ui.peopleFilter === 'all' || e.role === ui.peopleFilter)
    .filter((e) => !q || norm([e.person.name, e.person.service, e.person.email,
      e.person.mobile, e.role, e.context].join(' ')).includes(q))
    .sort((a, b) => (a.person.name || '').localeCompare(b.person.name || '', 'ar'));
  let html = backBtn('#/home', 'الرئيسية') + '<h1>👥 الأشخاص (' + people.length + ')</h1>' +
    '<section class="card"><div class="searchbar"><input type="search" placeholder="ابحث بالاسم أو الخدمة أو البريد أو الموبايل…" value="' +
    esc(ui.peopleSearch) + '" data-action-input="people-search" aria-label="بحث عن شخص"></div>' +
    '<label for="peopleFilter">تصفية بحسب الدور</label>' +
    '<select id="peopleFilter" data-action-change="people-filter">' +
    roles.map((r) => '<option value="' + r + '"' + (ui.peopleFilter === r ? ' selected' : '') + '>' +
      (r === 'all' ? 'الكل' : r) + '</option>').join('') + '</select></section>';
  html += people.length
    ? people.map((e) => personCard(e.person, e.role, e.context)).join('')
    : emptyBox('👥', 'لا أشخاص مطابقين. يُجمع الأشخاص تلقائيًا من الكنائس والنشاطات والمنسّقين.');
  return html;
}

/* ---------- النشاطات السنوية ---------- */
function activityCard(a) {
  const dirChurches = (a.participatingChurchIds || [])
    .map((id) => byId(state.churches, id)).filter(Boolean).map((c) => c.name);
  const allChurches = dirChurches.concat((a.otherChurches || []).filter(Boolean));
  return '<div class="card"><h3>📅 ' + esc(a.title || 'نشاط') + '</h3>' +
    '<dl class="kv">' +
    (a.place ? '<dt>مكان التدريب / النشاط</dt><dd>' + esc(a.place) + '</dd>' : '') +
    (a.date ? '<dt>التاريخ</dt><dd>' + fmtDate(a.date) + '</dd>' : '') +
    (personHasData(a.speaker) ? '<dt>المتكلم</dt><dd>' + esc(a.speaker.name) +
      (a.speaker.service ? ' — ' + esc(a.speaker.service) : '') + '</dd>' : '') +
    '</dl>' +
    (allChurches.length ? '<h3>الكنائس المشاركة</h3><div class="chips">' +
      allChurches.map((n) => '<span class="chip">⛪ ' + esc(n) + '</span>').join('') + '</div>' : '') +
    ((a.sharedBooks || []).filter(Boolean).length ? '<h3>الكتب التي تمت مشاركتها معهم</h3><div class="chips">' +
      a.sharedBooks.filter(Boolean).map((t) => '<span class="chip">📖 ' + esc(t) + '</span>').join('') + '</div>' : '') +
    extraHtml(a.extra) +
    (personHasData(a.speaker) ? '<div class="btn-row">' + personContactBtns(cleanPerson(a.speaker)) + '</div>' : '') +
    '<div class="btn-row"><a class="btn btn-light btn-sm" href="#/activity/' + a.id + '/edit">✏️ تعديل</a>' +
    '<button type="button" class="btn btn-danger btn-sm" data-action="delete-activity" data-id="' + a.id + '">🗑️ حذف</button></div></div>';
}
function viewActivities() {
  const years = [...new Set(state.activities.map((a) => (a.date || '').slice(0, 4)).filter(Boolean))]
    .sort().reverse();
  const q = norm(ui.activitySearch);
  const list = state.activities.slice()
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
    .filter((a) => ui.activityYear === 'all' || (a.date || '').startsWith(ui.activityYear))
    .filter((a) => !q || norm([a.title, a.place, a.speaker && a.speaker.name].join(' ')).includes(q));
  let html = backBtn('#/home', 'الرئيسية') + '<h1>📅 النشاطات السنوية (' + list.length + ')</h1>' +
    '<section class="card"><div class="searchbar"><input type="search" placeholder="ابحث عن نشاط أو مكان أو متكلم…" value="' +
    esc(ui.activitySearch) + '" data-action-input="activity-search" aria-label="بحث عن نشاط"></div>' +
    '<label for="activityYear">السنة</label><select id="activityYear" data-action-change="activity-year">' +
    '<option value="all"' + (ui.activityYear === 'all' ? ' selected' : '') + '>كل السنوات</option>' +
    years.map((y) => '<option value="' + y + '"' + (ui.activityYear === y ? ' selected' : '') + '>' + y + '</option>').join('') +
    '</select><div class="btn-row"><a class="btn" href="#/activity/new">➕ إضافة نشاط / تدريب كرازي</a></div></section>';
  if (!list.length) return html + emptyBox('📅', 'لا نشاطات مطابقة بعد.',
    '<a class="btn" href="#/activity/new">➕ إضافة نشاط</a>');
  let lastYear = '';
  for (const a of list) {
    const y = (a.date || '').slice(0, 4) || 'بلا تاريخ';
    if (y !== lastYear) { html += '<h2>سنة ' + esc(y) + '</h2>'; lastYear = y; }
    html += activityCard(a);
  }
  return html;
}

/* ---------- الكتب الجاري العمل عليها ---------- */
function viewBooks() {
  const q = norm(ui.booksSearch);
  const books = workingBooks().filter((b) => !q || norm(b.title + ' ' + b.author).includes(q));
  let html = backBtn('#/home', 'الرئيسية') + '<h1>📚 الكتب التي يتم العمل عليها (' + books.length + ')</h1>' +
    '<p class="muted">تُجمع تلقائيًا من كتب الكنائس والنشاطات، ويمكنك إضافة كتب يدويًا.</p>' +
    '<section class="card"><div class="searchbar"><input type="search" placeholder="ابحث عن كتاب…" value="' +
    esc(ui.booksSearch) + '" data-action-input="books-search" aria-label="بحث عن كتاب"></div>' +
    '<div class="btn-row"><a class="btn" href="#/book/new">➕ إضافة كتاب يدويًا</a></div></section>';
  html += books.length ? books.map((b) =>
    '<div class="card"><h3>📖 ' + esc(b.title) + '</h3>' +
    (b.author ? '<p class="muted small">المؤلف: ' + esc(b.author) + '</p>' : '') +
    '<div class="chips">' + b.sources.map((s) => '<span class="chip">' + esc(s) + '</span>').join('') + '</div>' +
    (b.manualId ? '<div class="btn-row"><a class="btn btn-light btn-sm" href="#/book/' + b.manualId + '/edit">✏️ تعديل</a>' +
      '<button type="button" class="btn btn-danger btn-sm" data-action="delete-book" data-id="' + b.manualId + '">🗑️ حذف</button></div>' : '') +
    '</div>').join('')
    : emptyBox('📚', 'لا كتب مطابقة بعد.', '<a class="btn" href="#/book/new">➕ إضافة كتاب</a>');
  return html;
}

/* ---------- أساسيات الحياة المسيحية ---------- */
function viewBasics() {
  const q = norm(ui.basicsSearch);
  const list = state.seriesBooks.slice()
    .sort((a, b) => a.title.localeCompare(b.title, 'ar'))
    .filter((b) => !q || norm(b.title + ' ' + (b.location || '')).includes(q));
  const totalStock = state.seriesBooks.reduce((s, b) => s + num(b.stock), 0);
  let html = backBtn('#/home', 'الرئيسية') + '<h1>🌱 أساسيات الحياة المسيحية</h1>' +
    '<div class="grid"><div class="stat"><b>' + state.seriesBooks.length + '</b><span>عنوان كتاب</span></div>' +
    '<div class="stat"><b>' + totalStock + '</b><span>مجموع النسخ بالرصيد</span></div></div>' +
    '<section class="card"><div class="searchbar"><input type="search" placeholder="ابحث عن عنوان أو مكان وجود الكتب…" value="' +
    esc(ui.basicsSearch) + '" data-action-input="basics-search" aria-label="بحث في الأساسيات"></div>' +
    '<div class="btn-row"><a class="btn" href="#/basics/new">➕ إضافة كتاب جديد</a></div></section>';
  html += list.length ? list.map((b) =>
    '<div class="card"><h3>📗 ' + esc(b.title) + ' ' +
    (num(b.stock) === 0 ? '<span class="badge badge-warn">نفد الرصيد</span>'
      : '<span class="badge badge-gold">الرصيد: ' + num(b.stock) + ' نسخة</span>') + '</h3>' +
    '<dl class="kv"><dt>رصيد الكتب (العدد)</dt><dd>' + num(b.stock) + '</dd>' +
    (b.location ? '<dt>مكان وجود الكتب</dt><dd>' + esc(b.location) + '</dd>' : '') + '</dl>' +
    extraHtml(b.extra) +
    '<div class="stock-controls"><input type="number" min="1" value="1" id="stock-' + b.id +
    '" aria-label="عدد النسخ">' +
    '<button type="button" class="btn btn-sm" data-action="stock-receive" data-id="' + b.id + '">⬇️ استلام</button>' +
    '<button type="button" class="btn btn-light btn-sm" data-action="stock-dispense" data-id="' + b.id + '">⬆️ صرف</button></div>' +
    '<div class="btn-row"><a class="btn btn-light btn-sm" href="#/basics/' + b.id + '/edit">✏️ تعديل</a>' +
    '<button type="button" class="btn btn-danger btn-sm" data-action="delete-basics" data-id="' + b.id + '">🗑️ حذف</button></div></div>').join('')
    : emptyBox('🌱', 'لا عناوين مطابقة بعد. أضف عناوين كتب الأساسيات الموجودة ورصيدها ومكانها.',
      '<a class="btn" href="#/basics/new">➕ إضافة كتاب</a>');
  return html;
}

/* ---------- تحميل البيانات والمشاركة ---------- */
function viewOffline() {
  return backBtn('#/home', 'الرئيسية') + '<h1>📥 تحميل البيانات والعمل دون إنترنت</h1>' +
    '<section class="card"><h2>حالة البيانات</h2>' +
    '<dl class="kv"><dt>الحالة</dt><dd id="offlineStatus">جارٍ الفحص…</dd>' +
    '<dt>الاتصال</dt><dd>' + (navigator.onLine ? 'متصل بالإنترنت' : 'غير متصل') + '</dd>' +
    '<dt>المحفوظ على الجهاز</dt><dd id="offlineSize">—</dd></dl>' +
    '<div class="progress" hidden id="offlineProgressWrap"><div id="offlineProgress"></div></div>' +
    '<p class="muted small" id="offlineMsg"></p>' +
    '<div class="btn-row">' +
    '<button type="button" class="btn" data-action="offline-download">⬇️ حمّل البيانات للعمل دون إنترنت</button>' +
    '<button type="button" class="btn btn-light" data-action="offline-download">🔄 حدّث البيانات</button>' +
    '<button type="button" class="btn btn-danger" data-action="offline-clear">🗑️ امسح البيانات المحملة</button></div>' +
    '<p class="muted small">بعد التحميل تعمل البلدان والكنائس والأشخاص والنشاطات والكتب دون اتصال، ' +
    'وبياناتك المدخلة تبقى محفوظة على جهازك حتى لو مسحت البيانات المحملة.</p></section>' +
    '<section class="card"><h2>🔗 مشاركة التطبيق</h2>' +
    '<p>شارك التطبيق مع فريق الخدمة ليصلهم رابطه مباشرة.</p>' +
    '<div class="btn-row"><button type="button" class="btn btn-gold" data-action="share-app">🔗 شارك التطبيق</button>' +
    '<button type="button" class="btn btn-light" data-action="copy-link">📋 نسخ الرابط</button></div></section>';
}
async function offlineStatus() {
  const statusEl = document.getElementById('offlineStatus');
  const sizeEl = document.getElementById('offlineSize');
  if (!statusEl) return;
  if (!('caches' in window)) { statusEl.textContent = 'المتصفح لا يدعم التخزين دون إنترنت'; return; }
  try {
    const cache = await caches.open(CACHE_NAME);
    const keys = await cache.keys();
    const have = OFFLINE_FILES.filter((f) =>
      keys.some((r) => new URL(r.url).pathname.endsWith(f.replace('./', '/').split('?')[0]) ||
        (f === './' && new URL(r.url).pathname.endsWith('/')))).length;
    statusEl.textContent = have >= OFFLINE_FILES.length - 1
      ? 'محملة كاملة ✓ — يعمل التطبيق دون إنترنت'
      : have > 0 ? 'محملة جزئيًا (' + have + ' من ' + OFFLINE_FILES.length + ' ملفات)'
      : 'غير محملة بعد';
    if (navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      if (est && est.usage != null)
        sizeEl.textContent = (est.usage / 1048576).toFixed(2) + ' ميغابايت تقريبًا';
    }
  } catch (e) { statusEl.textContent = 'تعذّر فحص الحالة: ' + e.message; }
}
async function downloadOffline() {
  if (offlineBusy) return;
  const msg = document.getElementById('offlineMsg');
  const wrap = document.getElementById('offlineProgressWrap');
  const bar = document.getElementById('offlineProgress');
  if (!('caches' in window)) { toast('المتصفح لا يدعم التخزين دون إنترنت', true); return; }
  if (!navigator.onLine) { toast('لا اتصال بالإنترنت الآن، فلا يمكن تحميل البيانات', true); return; }
  offlineBusy = true;
  localStorage.removeItem(LS_CLEARED);
  registerSW();
  if (wrap) wrap.hidden = false;
  let done = 0, failed = 0;
  try {
    const cache = await caches.open(CACHE_NAME);
    for (const f of OFFLINE_FILES) {
      try {
        const res = await fetch(f, { cache: 'no-cache' });
        if (!res.ok) throw new Error(res.status);
        await cache.put(f, res.clone());
      } catch (e) { failed++; }
      done++;
      if (bar) bar.style.width = Math.round(done / OFFLINE_FILES.length * 100) + '%';
      if (msg) msg.textContent = 'جارٍ التحميل… ' + done + ' من ' + OFFLINE_FILES.length;
    }
    if (failed === 0) {
      if (msg) msg.textContent = 'اكتمل تحميل البيانات ✓ يعمل التطبيق الآن دون إنترنت.';
      toast('اكتمل تحميل البيانات ✓');
    } else {
      if (msg) msg.textContent = 'حُفظ ' + (done - failed) + ' من ' + OFFLINE_FILES.length +
        ' ملفات، وفشل ' + failed + '. أعد المحاولة عند اتصال أفضل.';
      toast('التحميل لم يكتمل كليًا', true);
    }
  } catch (e) {
    if (msg) msg.textContent = 'فشل التحميل: ' + e.message;
    toast('فشل تحميل البيانات', true);
  } finally {
    offlineBusy = false;
    offlineStatus();
  }
}
async function clearOffline() {
  if (!confirm('مسح البيانات المحملة للعمل دون إنترنت؟ بياناتك المدخلة (البلدان والكنائس…) لن تُحذف.')) return;
  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
    localStorage.setItem(LS_CLEARED, '1');
    toast('مُسحت البيانات المحملة، وبياناتك المدخلة باقية');
    offlineStatus();
  } catch (e) { toast('تعذّر المسح: ' + e.message, true); }
}
async function shareApp() {
  const url = location.href.split('#')[0];
  const payload = { title: 'خدمة الحصاد الدولي', text: SHARE_TEXT, url };
  if (navigator.share) {
    try { await navigator.share(payload); return; }
    catch (e) { if (e && e.name === 'AbortError') return; }
  }
  copyText(SHARE_TEXT + '\n' + url, 'نُسخ نص المشاركة والرابط ✓');
}
function copyText(text, okMsg) {
  const done = () => toast(okMsg || 'نُسخ ✓');
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
  } else fallbackCopy(text, done);
}
function fallbackCopy(text, done) {
  const ta = document.createElement('textarea');
  ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); done(); }
  catch (e) { toast('تعذّر النسخ، انسخ يدويًا: ' + text, true); }
  ta.remove();
}

/* ---------- النسخ الاحتياطي ---------- */
function viewBackup() {
  const counts = [['البلدان', state.countries.length], ['المحافظات / المناطق', state.regions.length],
    ['الكنائس', state.churches.length], ['النشاطات', state.activities.length],
    ['الكتب اليدوية', state.books.length], ['كتب الأساسيات', state.seriesBooks.length]];
  return backBtn('#/home', 'الرئيسية') + '<h1>💾 النسخ الاحتياطي</h1>' +
    '<section class="card"><h2>بياناتك الحالية</h2><dl class="kv">' +
    counts.map((c) => '<dt>' + c[0] + '</dt><dd>' + c[1] + '</dd>').join('') + '</dl>' +
    '<div class="btn-row">' +
    '<button type="button" class="btn" data-action="backup-export">⬇️ تنزيل نسخة احتياطية</button>' +
    '<button type="button" class="btn btn-light" data-action="backup-copy">📋 نسخ النسخة الاحتياطية</button></div></section>' +
    '<section class="card"><h2>استيراد بدمج</h2>' +
    '<p class="muted">الاستيراد يدمج البيانات الواردة مع بياناتك دون حذف أي شيء موجود؛ ' +
    'وعند تكرار العنصر نفسه يبقى الأحدث تعديلًا.</p>' +
    '<label for="backupFile">اختر ملف النسخة الاحتياطية</label>' +
    '<input type="file" id="backupFile" accept=".json,application/json">' +
    '<label for="backupText">أو الصق نص النسخة الاحتياطية</label>' +
    '<textarea id="backupText" placeholder="الصق هنا…"></textarea>' +
    '<div class="btn-row"><button type="button" class="btn" data-action="backup-import">⬆️ استيراد ودمج</button></div></section>';
}
function backupJson() {
  return JSON.stringify({ app: 'harvest-ministry', version: 1,
    exportedAt: new Date().toISOString(), data: state }, null, 2);
}
function mergeState(incoming) {
  const data = incoming && incoming.data ? incoming.data : incoming;
  if (!data || typeof data !== 'object') throw new Error('صيغة غير صحيحة');
  let added = 0, updated = 0, skipped = 0;
  for (const key of Object.keys(emptyState())) {
    if (!Array.isArray(data[key])) continue;
    for (const item of data[key]) {
      if (!item || typeof item !== 'object' || !item.id) { skipped++; continue; }
      const idx = state[key].findIndex((x) => x.id === item.id);
      if (idx === -1) { state[key].push(item); added++; }
      else if ((item.updatedAt || 0) > (state[key][idx].updatedAt || 0)) {
        state[key][idx] = item; updated++;
      } else skipped++;
    }
  }
  saveState();
  return { added, updated, skipped };
}

/* ---------- النماذج ---------- */
function extraRowsHtml(extra, scope) {
  const rows = (extra && extra.length ? extra : []);
  return '<div data-extra-scope="' + scope + '">' + rows.map((e, i) =>
    '<div class="extra-row" data-extra-row>' +
    '<div><label>اسم التفصيل</label><input data-extra-label value="' + esc(e.label) +
    '" placeholder="مثل: واتساب، عنوان، مهنة"></div>' +
    '<div class="extra-value"><label>القيمة</label><input data-extra-value value="' + esc(e.value) + '"></div>' +
    '<button type="button" class="btn btn-danger btn-sm" data-action="remove-extra" data-scope="' + scope +
    '" data-index="' + i + '" aria-label="حذف التفصيل">🗑️</button></div>').join('') + '</div>' +
    '<div class="btn-row"><button type="button" class="btn btn-light btn-sm" data-action="add-extra" data-scope="' +
    scope + '">➕ إضافة تفصيل آخر</button></div>';
}
function personFieldsHtml(p, scope) {
  p = { ...emptyPerson(), ...(p || {}), extra: (p && p.extra) || [] };
  return '<div data-person-scope="' + scope + '"><div class="form-grid">' +
    '<div><label>الاسم</label><input data-pfield="name" value="' + esc(p.name) + '"></div>' +
    '<div><label>الخدمة</label><input data-pfield="service" value="' + esc(p.service) +
    '" placeholder="مثل: راعٍ، مسؤول تلمذة…"></div>' +
    '<div><label>البريد الإلكتروني</label><input data-pfield="email" type="email" dir="ltr" style="text-align:right" value="' +
    esc(p.email) + '"></div>' +
    '<div><label>الموبايل</label><input data-pfield="mobile" type="tel" dir="ltr" style="text-align:right" value="' +
    esc(p.mobile) + '" placeholder="+963…"></div></div>' +
    extraRowsHtml(p.extra, scope) + '</div>';
}
function personListHtml(list, scope, addLabel) {
  const items = (list && list.length ? list : []);
  return '<div data-person-list="' + scope + '">' + items.map((p, i) =>
    '<div class="person-box" data-person-item="' + i + '">' +
    '<div class="btn-row" style="justify-content:space-between"><strong>شخص ' + (i + 1) + '</strong>' +
    '<button type="button" class="btn btn-danger btn-sm" data-action="remove-person" data-scope="' + scope +
    '" data-index="' + i + '">🗑️ حذف الشخص</button></div>' +
    personFieldsHtml(p, scope + ':' + i) + '</div>').join('') + '</div>' +
    '<div class="btn-row"><button type="button" class="btn btn-light" data-action="add-person" data-scope="' +
    scope + '">➕ ' + esc(addLabel) + '</button></div>';
}
function textListHtml(list, scope, label, placeholder) {
  const items = (list && list.length ? list : []);
  return '<div data-text-list="' + scope + '">' + items.map((t, i) =>
    '<div class="inline-row" data-text-row><div><label>' + esc(label) + ' ' + (i + 1) + '</label>' +
    '<input data-text-value value="' + esc(t) + '" placeholder="' + esc(placeholder || '') + '"></div>' +
    '<button type="button" class="btn btn-danger btn-sm" data-action="remove-text" data-scope="' + scope +
    '" data-index="' + i + '" aria-label="حذف">🗑️</button></div>').join('') + '</div>' +
    '<div class="btn-row"><button type="button" class="btn btn-light btn-sm" data-action="add-text" data-scope="' +
    scope + '">➕ إضافة ' + esc(label) + '</button></div>';
}
function formShell(title, backHash, backLabel, inner) {
  return backBtn(backHash, backLabel) + '<h1>' + esc(title) + '</h1>' +
    '<form id="entityForm" novalidate><section class="card">' + inner +
    '<div class="btn-row"><button type="submit" class="btn">💾 حفظ</button>' +
    '<a class="btn btn-light" href="' + backHash + '">إلغاء</a></div></section></form>';
}

function blankDraft(kind) {
  switch (kind) {
    case 'country': return { name: '', coordinator: emptyPerson(), extra: [] };
    case 'region': return { countryId: ui.countryId || '', name: '', coordinator: emptyPerson(), extra: [] };
    case 'church': return { regionId: ui.regionId || '', name: '', pastor: emptyPerson(),
      leaders: [], participants: [], groups: [], totalMembers: '',
      booksTakenCount: '', workingBooks: [], extra: [] };
    case 'activity': return { title: '', place: '', date: '', speaker: emptyPerson(),
      participatingChurchIds: [], otherChurches: [], sharedBooks: [], extra: [] };
    case 'book': return { title: '', author: '', extra: [] };
    case 'basics': return { title: '', stock: '', location: '', extra: [] };
  }
  return {};
}
const KIND_LIST = { country: 'countries', region: 'regions', church: 'churches',
  activity: 'activities', book: 'books', basics: 'seriesBooks' };
const KIND_BACK = { country: ['#/countries', 'البلدان والكنائس'], region: ['#/countries', 'البلدان والكنائس'],
  church: ['#/countries', 'البلدان والكنائس'], activity: ['#/activities', 'النشاطات السنوية'],
  book: ['#/books', 'الكتب'], basics: ['#/basics', 'أساسيات الحياة المسيحية'] };

function openForm(kind, id) {
  let data;
  if (id) {
    const found = byId(state[KIND_LIST[kind]], id);
    if (!found) return null;
    data = JSON.parse(JSON.stringify(found));
  } else data = blankDraft(kind);
  formDraft = { kind, id: id || null, data };
  return renderForm();
}
function renderForm() {
  const { kind, id, data: d } = formDraft;
  const [backHash, backLabel] = KIND_BACK[kind];
  const isNew = !id;
  if (kind === 'country') {
    return formShell(isNew ? 'إضافة بلد' : 'تعديل البلد', backHash, backLabel,
      '<label>اسم البلد *</label><input data-field="name" value="' + esc(d.name) + '" required>' +
      '<fieldset><legend>منسّق البلد</legend>' + personFieldsHtml(d.coordinator, 'coordinator') + '</fieldset>' +
      '<fieldset><legend>تفاصيل إضافية عن البلد</legend>' + extraRowsHtml(d.extra, 'entity') + '</fieldset>');
  }
  if (kind === 'region') {
    return formShell(isNew ? 'إضافة محافظة / منطقة' : 'تعديل المحافظة / المنطقة', backHash, backLabel,
      '<label>البلد *</label><select data-field="countryId"><option value="">— اختر البلد —</option>' +
      state.countries.map((c) => '<option value="' + c.id + '"' +
        (c.id === d.countryId ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('') + '</select>' +
      '<label>اسم المحافظة أو المنطقة *</label><input data-field="name" value="' + esc(d.name) + '" required>' +
      '<fieldset><legend>منسّق المنطقة</legend>' + personFieldsHtml(d.coordinator, 'coordinator') + '</fieldset>' +
      '<fieldset><legend>تفاصيل إضافية عن المنطقة</legend>' + extraRowsHtml(d.extra, 'entity') + '</fieldset>');
  }
  if (kind === 'church') {
    const regionOptions = state.regions.map((r) => {
      const c = countryOf(r);
      return '<option value="' + r.id + '"' + (r.id === d.regionId ? ' selected' : '') + '>' +
        esc((c ? c.name + ' — ' : '') + r.name) + '</option>';
    }).join('');
    const groups = (d.groups || []).map((g, i) =>
      '<div class="group-row" data-group-row><div><label>اسم المجموعة ' + (i + 1) + '</label>' +
      '<input data-group-name value="' + esc(g.name) + '" placeholder="اختياري"></div>' +
      '<div><label>عدد الأفراد</label><input data-group-count type="number" min="0" value="' +
      esc(g.count) + '"></div>' +
      '<button type="button" class="btn btn-danger btn-sm" data-action="remove-group" data-index="' + i +
      '" aria-label="حذف المجموعة">🗑️</button></div>').join('');
    const sum = (d.groups || []).reduce((s, g) => s + num(g.count), 0);
    return formShell(isNew ? 'إضافة كنيسة' : 'تعديل الكنيسة', backHash, backLabel,
      '<label>المحافظة أو المنطقة *</label><select data-field="regionId">' +
      '<option value="">— اختر المحافظة أو المنطقة —</option>' + regionOptions + '</select>' +
      '<label>اسم الكنيسة *</label><input data-field="name" value="' + esc(d.name) + '" required>' +
      '<fieldset><legend>الراعي</legend>' + personFieldsHtml(d.pastor, 'pastor') + '</fieldset>' +
      '<fieldset><legend>أسماء الأشخاص المسؤولين</legend>' +
      personListHtml(d.leaders, 'leaders', 'إضافة مسؤول') + '</fieldset>' +
      '<fieldset><legend>أسماء الأشخاص المشاركين</legend>' +
      personListHtml(d.participants, 'participants', 'إضافة مشارك') + '</fieldset>' +
      '<fieldset><legend>مجموعات التلمذة</legend><div data-group-list>' + groups + '</div>' +
      '<div class="btn-row"><button type="button" class="btn btn-light" data-action="add-group">➕ إضافة مجموعة تلمذة</button></div>' +
      '<p class="muted">عدد مجموعات التلمذة: <b>' + (d.groups || []).length +
      '</b> — مجموع أفراد المجموعات: <b>' + sum + '</b></p>' +
      '<label>العدد الكلي للأفراد</label><input data-field="totalMembers" type="number" min="0" value="' +
      esc(d.totalMembers) + '" placeholder="اتركه فارغًا ليُحسب من المجموعات"></fieldset>' +
      '<fieldset><legend>الكتب</legend>' +
      '<label>عدد الكتب المأخوذة</label><input data-field="booksTakenCount" type="number" min="0" value="' +
      esc(d.booksTakenCount) + '">' +
      '<h3>أسماء الكتب التي تم أخذها ويتم العمل عليها</h3>' +
      textListHtml(d.workingBooks, 'workingBooks', 'اسم الكتاب', 'عنوان الكتاب') + '</fieldset>' +
      '<fieldset><legend>تفاصيل إضافية عن الكنيسة</legend>' + extraRowsHtml(d.extra, 'entity') + '</fieldset>');
  }
  if (kind === 'activity') {
    const checks = state.churches.map((ch) =>
      '<label class="check-row"><input type="checkbox" data-church-check value="' + ch.id + '"' +
      ((d.participatingChurchIds || []).includes(ch.id) ? ' checked' : '') + '> ⛪ ' +
      esc(ch.name) + ' <span class="muted small">(' + esc(churchPlace(ch)) + ')</span></label>').join('');
    return formShell(isNew ? 'إضافة نشاط سنوي / تدريب كرازي' : 'تعديل النشاط', backHash, backLabel,
      '<label>اسم النشاط *</label><input data-field="title" value="' + esc(d.title) +
      '" placeholder="مثل: تدريب كرازي" required>' +
      '<div class="form-grid"><div><label>مكان التدريب / النشاط</label>' +
      '<input data-field="place" value="' + esc(d.place) + '"></div>' +
      '<div><label>تاريخ التدريب / النشاط</label>' +
      '<input data-field="date" type="date" value="' + esc(d.date) + '"></div></div>' +
      '<fieldset><legend>المتكلم</legend>' + personFieldsHtml(d.speaker, 'speaker') + '</fieldset>' +
      '<fieldset><legend>الكنائس المشاركة</legend>' +
      (checks || '<p class="muted">لا كنائس في الدليل بعد؛ أضفها بالاسم أدناه.</p>') +
      '<h3>كنائس مشاركة أخرى بالاسم</h3>' +
      textListHtml(d.otherChurches, 'otherChurches', 'اسم الكنيسة', '') + '</fieldset>' +
      '<fieldset><legend>أسماء الكتب التي تمت مشاركتها معهم</legend>' +
      textListHtml(d.sharedBooks, 'sharedBooks', 'اسم الكتاب', 'عنوان الكتاب') + '</fieldset>' +
      '<fieldset><legend>تفاصيل إضافية عن النشاط</legend>' + extraRowsHtml(d.extra, 'entity') + '</fieldset>');
  }
  if (kind === 'book') {
    return formShell(isNew ? 'إضافة كتاب' : 'تعديل الكتاب', backHash, backLabel,
      '<label>اسم الكتاب *</label><input data-field="title" value="' + esc(d.title) + '" required>' +
      '<label>المؤلف</label><input data-field="author" value="' + esc(d.author) + '">' +
      '<fieldset><legend>تفاصيل إضافية</legend>' + extraRowsHtml(d.extra, 'entity') + '</fieldset>');
  }
  if (kind === 'basics') {
    return formShell(isNew ? 'إضافة كتاب إلى أساسيات الحياة المسيحية' : 'تعديل كتاب الأساسيات',
      backHash, backLabel,
      '<label>عنوان الكتاب *</label><input data-field="title" value="' + esc(d.title) + '" required>' +
      '<div class="form-grid"><div><label>رصيد الكتب (العدد)</label>' +
      '<input data-field="stock" type="number" min="0" value="' + esc(d.stock) + '"></div>' +
      '<div><label>مكان وجود الكتب</label><input data-field="location" value="' +
      esc(d.location) + '" placeholder="مثل: مكتب الكنيسة، المخزن…"></div></div>' +
      '<fieldset><legend>تفاصيل إضافية</legend>' + extraRowsHtml(d.extra, 'entity') + '</fieldset>');
  }
  return '';
}

function collectExtra(scopeEl) {
  if (!scopeEl) return [];
  return [...scopeEl.querySelectorAll('[data-extra-row]')].map((row) => ({
    label: row.querySelector('[data-extra-label]').value,
    value: row.querySelector('[data-extra-value]').value
  }));
}
function collectPerson(scope) {
  const el = document.querySelector('[data-person-scope="' + scope + '"]');
  if (!el) return emptyPerson();
  const p = emptyPerson();
  el.querySelectorAll('[data-pfield]').forEach((input) => { p[input.dataset.pfield] = input.value; });
  p.extra = collectExtra(el.querySelector('[data-extra-scope="' + scope + '"]'));
  return p;
}
function collectForm() {
  const d = formDraft.data;
  document.querySelectorAll('#entityForm [data-field]').forEach((input) => {
    d[input.dataset.field] = input.value;
  });
  for (const scope of ['coordinator', 'pastor', 'speaker']) {
    if (document.querySelector('[data-person-scope="' + scope + '"]'))
      d[scope] = collectPerson(scope);
  }
  for (const scope of ['leaders', 'participants']) {
    const listEl = document.querySelector('[data-person-list="' + scope + '"]');
    if (listEl) d[scope] = [...listEl.querySelectorAll('[data-person-item]')]
      .map((item, i) => collectPerson(scope + ':' + i));
  }
  for (const scope of ['workingBooks', 'otherChurches', 'sharedBooks']) {
    const listEl = document.querySelector('[data-text-list="' + scope + '"]');
    if (listEl) d[scope] = [...listEl.querySelectorAll('[data-text-value]')].map((i) => i.value);
  }
  const groupList = document.querySelector('[data-group-list]');
  if (groupList) d.groups = [...groupList.querySelectorAll('[data-group-row]')].map((row) => ({
    name: row.querySelector('[data-group-name]').value,
    count: row.querySelector('[data-group-count]').value
  }));
  const checks = document.querySelectorAll('[data-church-check]');
  if (checks.length) d.participatingChurchIds = [...checks].filter((c) => c.checked).map((c) => c.value);
  const entityExtra = document.querySelector('[data-extra-scope="entity"]');
  if (entityExtra) d.extra = collectExtra(entityExtra);
  return d;
}
function validatePerson(p, label) {
  if (p && p.email && !validEmail(p.email.trim()))
    return 'البريد الإلكتروني غير صحيح عند ' + label;
  return '';
}
function saveForm() {
  const { kind, id } = formDraft;
  const d = collectForm();
  let err = '';
  if (kind === 'country' && !d.name.trim()) err = 'اسم البلد مطلوب';
  if (kind === 'region' && (!d.countryId || !d.name.trim())) err = 'اختر البلد واكتب اسم المحافظة أو المنطقة';
  if (kind === 'church' && (!d.regionId || !d.name.trim())) err = 'اختر المحافظة أو المنطقة واكتب اسم الكنيسة';
  if (kind === 'activity' && !d.title.trim()) err = 'اسم النشاط مطلوب';
  if (kind === 'book' && !d.title.trim()) err = 'اسم الكتاب مطلوب';
  if (kind === 'basics') {
    if (!d.title.trim()) err = 'عنوان الكتاب مطلوب';
    else if (state.seriesBooks.some((b) => b.id !== id && norm(b.title) === norm(d.title)))
      err = 'هذا العنوان موجود أصلًا في أساسيات الحياة المسيحية';
  }
  if (!err) {
    err = validatePerson(d.coordinator, 'المنسّق') || validatePerson(d.pastor, 'الراعي') ||
      validatePerson(d.speaker, 'المتكلم');
    for (const p of (d.leaders || []).concat(d.participants || [])) {
      err = err || validatePerson(p, p.name || 'أحد الأشخاص');
    }
  }
  if (err) { toast(err, true); return; }

  const entity = { ...d, id: id || uid(), updatedAt: Date.now() };
  if (entity.coordinator) entity.coordinator = cleanPerson(entity.coordinator);
  if (entity.pastor) entity.pastor = cleanPerson(entity.pastor);
  if (entity.speaker) entity.speaker = cleanPerson(entity.speaker);
  if (entity.leaders) entity.leaders = entity.leaders.map(cleanPerson).filter(personHasData);
  if (entity.participants) entity.participants = entity.participants.map(cleanPerson).filter(personHasData);
  if (entity.groups) entity.groups = entity.groups
    .map((g) => ({ name: (g.name || '').trim(), count: num(g.count) }))
    .filter((g) => g.name || g.count);
  if (kind === 'church') {
    entity.totalMembers = num(entity.totalMembers) || groupsTotal(entity);
    entity.booksTakenCount = num(entity.booksTakenCount);
    entity.workingBooks = (entity.workingBooks || []).map((t) => t.trim()).filter(Boolean);
  }
  if (kind === 'activity') {
    entity.otherChurches = (entity.otherChurches || []).map((t) => t.trim()).filter(Boolean);
    entity.sharedBooks = (entity.sharedBooks || []).map((t) => t.trim()).filter(Boolean);
  }
  if (kind === 'basics') entity.stock = num(entity.stock);
  entity.extra = cleanExtra(entity.extra);
  for (const k of ['name', 'title', 'place', 'author', 'location'])
    if (typeof entity[k] === 'string') entity[k] = entity[k].trim();

  const list = state[KIND_LIST[kind]];
  const idx = list.findIndex((x) => x.id === entity.id);
  if (idx === -1) list.push(entity); else list[idx] = entity;
  saveState();
  if (kind === 'country') { ui.countryId = entity.id; }
  if (kind === 'region') { ui.countryId = entity.countryId; ui.regionId = entity.id; }
  if (kind === 'church') {
    const r = regionOf(entity);
    if (r) { ui.countryId = r.countryId; ui.regionId = r.id; }
  }
  formDraft = null;
  toast('حُفظ بنجاح ✓');
  location.hash = kind === 'church' ? '#/church/' + entity.id : KIND_BACK[kind][0];
}

function deleteEntity(kind, id) {
  const list = state[KIND_LIST[kind]];
  const item = byId(list, id);
  if (!item) return;
  const label = item.name || item.title || 'هذا العنصر';
  let warn = 'حذف «' + label + '» نهائيًا؟';
  if (kind === 'country') {
    const regs = state.regions.filter((r) => r.countryId === id);
    const chs = state.churches.filter((c) => regs.some((r) => r.id === c.regionId));
    if (regs.length || chs.length)
      warn += '\nسيُحذف معه ' + regs.length + ' محافظة/منطقة و' + chs.length + ' كنيسة.';
  }
  if (kind === 'region') {
    const chs = state.churches.filter((c) => c.regionId === id);
    if (chs.length) warn += '\nستُحذف معه ' + chs.length + ' كنيسة.';
  }
  if (!confirm(warn)) return;
  if (kind === 'country') {
    const regIds = state.regions.filter((r) => r.countryId === id).map((r) => r.id);
    state.churches = state.churches.filter((c) => !regIds.includes(c.regionId));
    state.regions = state.regions.filter((r) => r.countryId !== id);
    if (ui.countryId === id) { ui.countryId = ''; ui.regionId = ''; }
  }
  if (kind === 'region') {
    state.churches = state.churches.filter((c) => c.regionId !== id);
    if (ui.regionId === id) ui.regionId = '';
  }
  state[KIND_LIST[kind]] = list.filter((x) => x.id !== id);
  saveState();
  toast('حُذف «' + label + '»');
  render();
}

/* ---------- التنقّل ---------- */
function parseRoute() {
  const hash = (location.hash || '#/home').replace(/^#\//, '');
  const parts = hash.split('/').filter(Boolean);
  return parts.length ? parts : ['home'];
}
function render() {
  const parts = parseRoute();
  const app = document.getElementById('app');
  let html = '', nav = parts[0];
  const formKinds = { country: 'country', region: 'region', church: 'church',
    activity: 'activity', book: 'book', basics: 'basics' };
  if (parts[0] === 'home') html = viewHome();
  else if (parts[0] === 'countries') html = viewCountries();
  else if (parts[0] === 'church' && parts[1] && parts[1] !== 'new' && !parts[2]) {
    html = viewChurch(parts[1]); nav = 'countries';
  }
  else if (parts[0] === 'people') html = viewPeople();
  else if (parts[0] === 'activities') html = viewActivities();
  else if (parts[0] === 'books') html = viewBooks();
  else if (parts[0] === 'basics' && !parts[1]) html = viewBasics();
  else if (parts[0] === 'offline') { html = viewOffline(); }
  else if (parts[0] === 'backup') html = viewBackup();
  else if (formKinds[parts[0]] && (parts[1] === 'new' || parts[2] === 'edit')) {
    const kind = formKinds[parts[0]];
    const id = parts[1] === 'new' ? null : parts[1];
    if (!formDraft || formDraft.kind !== kind || formDraft.id !== id) {
      html = openForm(kind, id);
      if (html == null) html = emptyBox('⚠️', 'العنصر المطلوب غير موجود.',
        '<a class="btn" href="#/home">رجوع إلى الرئيسية</a>');
    } else html = renderForm();
    nav = kind === 'activity' ? 'activities' : kind === 'book' ? 'books'
      : kind === 'basics' ? 'basics' : 'countries';
  } else {
    html = viewHome(); nav = 'home';
  }
  app.innerHTML = html;
  document.querySelectorAll('[data-nav]').forEach((a) =>
    a.classList.toggle('active', a.dataset.nav === nav));
  if (parts[0] === 'offline') offlineStatus();
  window.scrollTo(0, 0);
}
function rerenderForm() {
  collectForm();
  document.getElementById('app').innerHTML = renderForm();
}

/* ---------- الأحداث ---------- */
document.addEventListener('click', (ev) => {
  const btn = ev.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;
  const id = btn.dataset.id;
  if (action === 'share-app') shareApp();
  else if (action === 'copy-link') copyText(location.href.split('#')[0], 'نُسخ رابط التطبيق ✓');
  else if (action === 'copy-person') {
    try {
      const p = JSON.parse(btn.dataset.person);
      const lines = [p.name, p.service && 'الخدمة: ' + p.service,
        p.email && 'البريد: ' + p.email, p.mobile && 'الموبايل: ' + p.mobile]
        .concat((p.extra || []).map((e) => (e.label || 'تفصيل') + ': ' + e.value))
        .filter(Boolean);
      copyText(lines.join('\n'), 'نُسخت بيانات الشخص ✓');
    } catch (e) { toast('تعذّر النسخ', true); }
  }
  else if (action === 'delete-country') deleteEntity('country', id);
  else if (action === 'delete-region') deleteEntity('region', id);
  else if (action === 'delete-church') deleteEntity('church', id);
  else if (action === 'delete-activity') deleteEntity('activity', id);
  else if (action === 'delete-book') deleteEntity('book', id);
  else if (action === 'delete-basics') deleteEntity('basics', id);
  else if (action === 'offline-download') downloadOffline();
  else if (action === 'offline-clear') clearOffline();
  else if (action === 'stock-receive' || action === 'stock-dispense') {
    const book = byId(state.seriesBooks, id);
    const input = document.getElementById('stock-' + id);
    const amount = num(input && input.value);
    if (!book || !amount) { toast('اكتب عددًا صحيحًا للنسخ', true); return; }
    if (action === 'stock-dispense' && amount > num(book.stock)) {
      toast('الرصيد الحالي ' + num(book.stock) + ' فقط، لا يمكن صرف ' + amount, true); return;
    }
    book.stock = num(book.stock) + (action === 'stock-receive' ? amount : -amount);
    book.updatedAt = Date.now();
    saveState();
    toast(action === 'stock-receive'
      ? 'استُلمت ' + amount + ' نسخة، الرصيد الآن ' + book.stock
      : 'صُرفت ' + amount + ' نسخة، الرصيد الآن ' + book.stock);
    render();
  }
  else if (action === 'backup-export') {
    const blob = new Blob([backupJson()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'harvest-ministry-backup.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast('نُزّلت النسخة الاحتياطية ✓');
  }
  else if (action === 'backup-copy') copyText(backupJson(), 'نُسخت النسخة الاحتياطية ✓');
  else if (action === 'backup-import') {
    const fileInput = document.getElementById('backupFile');
    const text = document.getElementById('backupText').value.trim();
    const doImport = (raw) => {
      try {
        const result = mergeState(JSON.parse(raw));
        toast('تم الدمج: أُضيف ' + result.added + '، حُدّث ' + result.updated +
          '، تُخطّي ' + result.skipped);
        render();
      } catch (e) { toast('تعذّر الاستيراد: ' + e.message, true); }
    };
    if (fileInput && fileInput.files && fileInput.files[0]) {
      fileInput.files[0].text().then(doImport)
        .catch((e) => toast('تعذّرت قراءة الملف: ' + e.message, true));
    } else if (text) doImport(text);
    else toast('اختر ملفًا أو الصق نص النسخة الاحتياطية أولًا', true);
  }
  /* أزرار النماذج الديناميكية */
  else if (action === 'add-extra') {
    collectForm();
    const scope = btn.dataset.scope;
    const target = scope === 'entity' ? formDraft.data
      : scope.includes(':') ? formDraft.data[scope.split(':')[0]][+scope.split(':')[1]]
      : formDraft.data[scope];
    target.extra = target.extra || [];
    target.extra.push({ label: '', value: '' });
    document.getElementById('app').innerHTML = renderForm();
  }
  else if (action === 'remove-extra') {
    collectForm();
    const scope = btn.dataset.scope;
    const target = scope === 'entity' ? formDraft.data
      : scope.includes(':') ? formDraft.data[scope.split(':')[0]][+scope.split(':')[1]]
      : formDraft.data[scope];
    target.extra.splice(+btn.dataset.index, 1);
    document.getElementById('app').innerHTML = renderForm();
  }
  else if (action === 'add-person') {
    collectForm();
    formDraft.data[btn.dataset.scope].push(emptyPerson());
    document.getElementById('app').innerHTML = renderForm();
  }
  else if (action === 'remove-person') {
    collectForm();
    formDraft.data[btn.dataset.scope].splice(+btn.dataset.index, 1);
    document.getElementById('app').innerHTML = renderForm();
  }
  else if (action === 'add-text') {
    collectForm();
    formDraft.data[btn.dataset.scope].push('');
    document.getElementById('app').innerHTML = renderForm();
  }
  else if (action === 'remove-text') {
    collectForm();
    formDraft.data[btn.dataset.scope].splice(+btn.dataset.index, 1);
    document.getElementById('app').innerHTML = renderForm();
  }
  else if (action === 'add-group') {
    collectForm();
    formDraft.data.groups.push({ name: '', count: '' });
    document.getElementById('app').innerHTML = renderForm();
  }
  else if (action === 'remove-group') {
    collectForm();
    formDraft.data.groups.splice(+btn.dataset.index, 1);
    document.getElementById('app').innerHTML = renderForm();
  }
});
document.addEventListener('change', (ev) => {
  const el = ev.target.closest('[data-action-change]');
  if (!el) return;
  const action = el.dataset.actionChange;
  if (action === 'select-country') { ui.countryId = el.value; ui.regionId = ''; render(); }
  else if (action === 'select-region') { ui.regionId = el.value; render(); }
  else if (action === 'people-filter') { ui.peopleFilter = el.value; render(); }
  else if (action === 'activity-year') { ui.activityYear = el.value; render(); }
});
let searchTimer = null;
document.addEventListener('input', (ev) => {
  const el = ev.target.closest('[data-action-input]');
  if (!el) return;
  const action = el.dataset.actionInput;
  const value = el.value;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    if (action === 'church-search') ui.churchSearch = value;
    else if (action === 'people-search') ui.peopleSearch = value;
    else if (action === 'activity-search') ui.activitySearch = value;
    else if (action === 'books-search') ui.booksSearch = value;
    else if (action === 'basics-search') ui.basicsSearch = value;
    const pos = el.selectionStart;
    render();
    const again = document.querySelector('[data-action-input="' + action + '"]');
    if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (e) {} }
  }, 250);
});
document.addEventListener('submit', (ev) => {
  if (ev.target.id === 'entityForm') { ev.preventDefault(); saveForm(); }
});
window.addEventListener('hashchange', () => {
  const parts = parseRoute();
  const isForm = ['country', 'region', 'church', 'activity', 'book', 'basics'].includes(parts[0]) &&
    (parts[1] === 'new' || parts[2] === 'edit');
  if (!isForm) formDraft = null;
  render();
});

/* ---------- التثبيت والمشاركة وservice worker ---------- */
window.addEventListener('beforeinstallprompt', (ev) => {
  ev.preventDefault();
  deferredInstall = ev;
  document.getElementById('installBtn').hidden = false;
});
document.getElementById('installBtn').addEventListener('click', async () => {
  if (!deferredInstall) return;
  deferredInstall.prompt();
  await deferredInstall.userChoice;
  deferredInstall = null;
  document.getElementById('installBtn').hidden = true;
});
document.getElementById('shareBtn').addEventListener('click', shareApp);
function registerSW() {
  if ('serviceWorker' in navigator && !localStorage.getItem(LS_CLEARED)) {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
  }
}
registerSW();
render();
