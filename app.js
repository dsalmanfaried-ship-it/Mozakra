(() => {
'use strict';

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const h = (tag, props, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k === 'dataset') Object.assign(e.dataset, v);
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else e.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) e.append(kid.nodeType ? kid : String(kid));
  return e;
};
const ls = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } }
};
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const fmtSize = b => b < 1048576 ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / 1048576).toFixed(b < 10485760 ? 1 : 0) + ' MB';
const fmtTime = s => { s = Math.floor(s || 0); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const stripExt = n => n.replace(/\.[^.]{1,5}$/, '');
const cleanName = n => stripExt(n).replace(/_+/g, ' ').replace(/\s{2,}/g, ' ').trim();
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

let toastT;
function toast(msg, win) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false; t.classList.toggle('win', !!win);
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.hidden = true; }, win ? 4200 : 3200);
}

/* ---------- storage (IndexedDB, with in-memory fallback) ---------- */
const mem = { files: new Map(), blobs: new Map(), meta: new Map() };
let idb = null;
const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const DB = {
  async open() {
    try {
      idb = await new Promise((res, rej) => {
        const r = indexedDB.open('mozakra-library', 1);
        r.onupgradeneeded = () => {
          const d = r.result;
          d.createObjectStore('files', { keyPath: 'id' });
          d.createObjectStore('blobs', { keyPath: 'id' });
          d.createObjectStore('meta', { keyPath: 'k' });
        };
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
        r.onblocked = () => rej(new Error('blocked'));
      });
      return true;
    } catch { idb = null; return false; }
  },
  async all(store) { return idb ? req(idb.transaction(store).objectStore(store).getAll()) : [...mem[store].values()]; },
  async get(store, key) { return idb ? req(idb.transaction(store).objectStore(store).get(key)) : mem[store].get(key); },
  put(store, val) {
    if (!idb) { mem[store].set(val.id ?? val.k, val); return Promise.resolve(); }
    return new Promise((res, rej) => {
      const t = idb.transaction(store, 'readwrite');
      t.objectStore(store).put(val);
      t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    });
  },
  del(store, key) {
    if (!idb) { mem[store].delete(key); return Promise.resolve(); }
    return new Promise((res, rej) => {
      const t = idb.transaction(store, 'readwrite');
      t.objectStore(store).delete(key);
      t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    });
  }
};

/* ---------- subjects ---------- */
const DEFAULT_SUBJECTS = [
  { id: 'ar', name: 'اللغة العربية', hue: 28 },
  { id: 'en', name: 'اللغة الإنجليزية', hue: 335 },
  { id: 'l2', name: 'اللغة الأجنبية الثانية', hue: 275 },
  { id: 'bio', name: 'الأحياء', hue: 140 },
  { id: 'chem', name: 'الكيمياء', hue: 175 },
  { id: 'phy', name: 'الفيزياء', hue: 215 },
  { id: 'geo', name: 'الجيولوجيا', hue: 45 },
  { id: 'rel', name: 'التربية الدينية', hue: 95 },
  { id: 'other', name: 'أخرى', hue: 210, sat: 8 }
];
const CUSTOM_HUES = [8, 60, 110, 160, 200, 300, 350];
const GUESS = [
  ['chem', /كيمي|chem/i], ['phy', /فيزي|physic/i], ['bio', /احياء|أحياء|bio/i], ['geo', /جيولوج|geo/i],
  ['l2', /فرنس|الماني|ألماني|ايطال|إيطال|اسبان|إسبان|french|german|italian|spanish/i],
  ['en', /انجليز|إنجليز|english/i], ['ar', /عربي|عربية|نحو|بلاغ|أدب|ادب|arab/i], ['rel', /دين|اسلام|إسلام|قرآن|قران|مسيح/i]
];
const S = { files: [], custom: [], hw: [], view: 'all', q: '', sort: ls.get('mz-sort', 'recent'), layout: ls.get('mz-layout', 'shelves') };
const allSubjects = () => DEFAULT_SUBJECTS.concat(S.custom);
const subj = id => allSubjects().find(s => s.id === id) || DEFAULT_SUBJECTS[DEFAULT_SUBJECTS.length - 1];
const isSubject = id => allSubjects().some(s => s.id === id);
const guessSubject = name => (GUESS.find(([, re]) => re.test(name)) || [])[0] || 'other';
const hueStyle = s => `--h:${s.hue};--cs:${s.sat ?? 62}%`;

function kindOf(f) {
  const n = f.name.toLowerCase(), t = f.type || '';
  if (t === 'application/pdf' || n.endsWith('.pdf')) return 'pdf';
  if (t.startsWith('image/')) return 'image';
  if (t.startsWith('audio/')) return 'audio';
  if (t.startsWith('video/')) return 'video';
  if (n.endsWith('.docx')) return 'docx';
  if (/\.(txt|md|csv)$/.test(n) || t.startsWith('text/')) return 'text';
  return null;
}
const KIND_ICON = { pdf: '📕', image: '🖼️', audio: '🎧', video: '🎬', docx: '📘', text: '📄' };
const KIND_LABEL = { pdf: 'PDF', image: 'صورة', audio: 'صوت', video: 'فيديو', docx: 'Word', text: 'نص' };

/* ---------- thumbnails ---------- */
const PDF_OPTS = { cMapUrl: 'vendor/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: 'vendor/pdfjs/standard_fonts/' };
const thumbUrls = new Map();
function thumbOf(f) {
  if (!f.thumb) return null;
  if (!thumbUrls.has(f.id)) thumbUrls.set(f.id, URL.createObjectURL(f.thumb));
  return thumbUrls.get(f.id);
}
async function makeThumb(rec, blob) {
  try {
    if (rec.kind === 'pdf') {
      if (typeof pdfjsLib === 'undefined') return;
      pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdfjs/pdf.worker.min.js';
      const doc = await pdfjsLib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), ...PDF_OPTS }).promise;
      rec.total = doc.numPages;
      const page = await doc.getPage(1);
      const v0 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: 340 / v0.width });
      const c = document.createElement('canvas');
      c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      rec.thumb = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.78));
      doc.destroy();
    } else if (rec.kind === 'image') {
      const bmp = await createImageBitmap(blob);
      const sc = Math.min(1, 340 / bmp.width);
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.floor(bmp.width * sc)); c.height = Math.max(1, Math.floor(bmp.height * sc));
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      rec.thumb = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.8));
    }
  } catch { /* the card falls back to an icon */ }
}

/* ---------- modal ---------- */
function modal({ title, body, actions }) {
  const d = $('#dlg');
  d.replaceChildren(h('form', { class: 'mbox', onsubmit: e => e.preventDefault() },
    h('h2', {}, title), body,
    h('div', { class: 'mact' }, actions.map(a => h('button', {
      type: 'button', class: 'btn ' + (a.cls || ''),
      onclick: async ev => { const r = await a.run?.(ev.currentTarget); if (r !== false) d.close(); }
    }, a.label)))));
  if (!d.open) d.showModal();
  return d;
}
const subjectSelect = val => h('select', { class: 'inp' },
  allSubjects().map(s => h('option', { value: s.id, selected: s.id === val }, s.name)));

/* ---------- home rendering ---------- */
function sortedFiltered() {
  let list = S.files.slice();
  if (S.view === 'fav') list = list.filter(f => f.fav);
  else if (S.view !== 'all') list = list.filter(f => f.subject === S.view);
  const q = S.q.trim().toLowerCase();
  if (q) list = list.filter(f => (f.name + ' ' + subj(f.subject).name).toLowerCase().includes(q));
  const order = allSubjects().map(s => s.id);
  const by = {
    recent: (a, b) => (b.opened || 0) - (a.opened || 0) || b.added - a.added,
    added: (a, b) => b.added - a.added,
    name: (a, b) => a.name.localeCompare(b.name, 'ar', { numeric: true }),
    subject: (a, b) => order.indexOf(a.subject) - order.indexOf(b.subject) || a.name.localeCompare(b.name, 'ar', { numeric: true })
  };
  return list.sort(by[S.sort] || by.recent);
}

function progressText(f) {
  if (!f.prog || f.kind === 'image') return '';
  if (f.kind === 'pdf' && f.total) return `صفحة ${f.pos} من ${f.total}`;
  if (f.kind === 'audio' || f.kind === 'video') return 'وصلت إلى ' + fmtTime(f.pos);
  return Math.round(f.prog * 100) + '% مقروء';
}

function renderChips() {
  const nav = $('#subjects');
  const counts = {};
  S.files.forEach(f => { counts[f.subject] = (counts[f.subject] || 0) + 1; });
  const chip = (id, label, n, s) => h('button', {
    type: 'button', class: 'chip' + (s ? ' sj' : ''), style: s ? hueStyle(s) : null,
    'aria-pressed': String(S.view === id),
    onclick: () => { S.view = id; renderAll(true); }
  }, s ? h('i') : null, label, h('b', {}, n));
  nav.replaceChildren(
    chip('all', 'الكل', S.files.length),
    chip('fav', 'المفضلة', S.files.filter(f => f.fav).length),
    ...allSubjects().map(s => chip(s.id, s.name, counts[s.id] || 0, s)),
    h('button', { type: 'button', class: 'chip add', onclick: addSubject }, '+ مادة'));
  [...nav.children].forEach((c, i) => c.style.setProperty('--n', i));
}

let popId = null;
const finished = f => f.kind !== 'image' && f.prog >= 0.98;
function card(f, i = 0, showSubj = true) {
  const s = subj(f.subject), url = thumbOf(f), fin = finished(f), prog = f.prog && f.kind !== 'image';
  const badge = fin ? ['ok', '✓ خلصته'] : !f.opened ? ['new', 'جديد'] : null;
  return h('article', { class: 'card sj' + (fin ? ' fin' : ''), style: hueStyle(s) + ';--i:' + Math.min(i, 10) },
    h('button', { class: 'cover', type: 'button', 'aria-label': 'فتح ' + f.name, onclick: () => openFile(f.id) },
      url ? h('img', { src: url, alt: '', loading: 'lazy' }) : h('span', { class: 'gen' }, h('b', {}, f.name), h('span', {}, KIND_LABEL[f.kind]))),
    badge ? h('span', { class: 'badge ' + badge[0] }, badge[1]) : null,
    h('div', { class: 'cbody' },
      h('h3', { title: f.name }, f.name),
      h('div', { class: 'meta' }, showSubj ? h('span', { class: 'tag' }, s.name) : null,
        h('span', {}, f.kind === 'pdf' && f.total ? f.total + ' صفحة' : KIND_LABEL[f.kind]), h('span', {}, fmtSize(f.size))),
      prog ? h('div', { class: 'meta' }, progressText(f)) : null,
      prog ? h('div', { class: 'prog' }, h('i', { style: `width:${Math.round(f.prog * 100)}%` })) : null),
    h('div', { class: 'cact' },
      h('button', { class: 'ib' + (f.fav ? ' on' : '') + (popId === f.id ? ' pop' : ''), type: 'button', 'aria-label': f.fav ? 'إزالة من المفضلة' : 'إضافة للمفضلة', 'aria-pressed': String(!!f.fav), onclick: () => toggleFav(f) }, starSvg()),
      h('button', { class: 'ib', type: 'button', 'aria-label': 'تعديل الملف', onclick: () => editFile(f) }, dotsSvg())));
}
function svgEl(inner) { const w = document.createElement('span'); w.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${inner}</svg>`; return w.firstChild; }
const starSvg = () => svgEl('<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9 6.8 19.7l1-5.9L3.5 9.7l5.9-.8z"/>');
const dotsSvg = () => svgEl('<circle cx="5" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="19" cy="12" r="1.4" fill="currentColor"/>');

const fileCount = n => n === 1 ? 'ملف' : n === 2 ? 'ملفين' : n <= 10 ? n + ' ملفات' : n + ' ملف';
function renderGrid(anim) {
  const list = sortedFiltered();
  const grid = $('#grid'), head = $('#gridHead'), empty = $('#empty');
  const libraryEmpty = S.files.length === 0;
  empty.hidden = !libraryEmpty;
  head.hidden = libraryEmpty; grid.hidden = libraryEmpty;
  if (libraryEmpty) { renderEmpty(); return; }
  const home = S.view === 'all' && !S.q.trim(), shelves = home && S.layout === 'shelves';
  grid.className = (shelves ? 'shelves' : 'grid') + (anim ? ' enter' : '');
  const title = S.view === 'all' ? 'كل الملفات' : S.view === 'fav' ? 'المفضلة' : subj(S.view).name;
  const custom = S.custom.some(c => c.id === S.view);
  head.replaceChildren(...[h('h2', {}, `${title} (${list.length})`),
    home ? h('div', { class: 'seg', role: 'group', 'aria-label': 'طريقة العرض' }, [['shelves', 'رفوف'], ['grid', 'شبكة']].map(([id, l]) =>
      h('button', { type: 'button', 'aria-pressed': String(S.layout === id), onclick: () => { S.layout = id; ls.set('mz-layout', id); renderGrid(true); } }, l))) : null,
    custom ? h('button', { class: 'btn', type: 'button', onclick: deleteSubject }, 'حذف هذه المادة') : null].filter(Boolean));
  if (!list.length) { grid.replaceChildren(h('p', { class: 'muted' }, S.q ? 'مفيش ملفات بالاسم ده.' : 'لا توجد ملفات هنا بعد. اضغط «إضافة ملفات».')); return; }
  if (shelves) {
    grid.replaceChildren(...allSubjects().map(sj => {
      const fs = list.filter(f => f.subject === sj.id); if (!fs.length) return null;
      return h('section', { class: 'shelf sj', style: hueStyle(sj) },
        h('div', { class: 'shelf-h' }, h('i'), h('h3', {}, sj.name), h('small', {}, fileCount(fs.length)),
          h('button', { class: 'btn', type: 'button', onclick: () => { S.view = sj.id; renderAll(true); } }, 'عرض الكل')),
        h('div', { class: 'rail' }, fs.map((f, i) => card(f, i, false))));
    }).filter(Boolean));
  } else grid.replaceChildren(...list.map((f, i) => card(f, i, S.view === 'all' || S.view === 'fav')));
}

function renderEmpty() {
  const e = $('#empty');
  e.replaceChildren(
    h('span', { class: 'loader big', 'aria-hidden': 'true' }),
    h('h2', {}, 'مكتبتك فاضية، ابدأ بأول كتاب'),
    h('p', {}, 'اسحب الكتب والملازم هنا أو اختار المادة وارفع ملفاتها. بعد كده كل ملف يفتح في عارض مناسب له، وبيفتكر آخر صفحة وصلت لها.'),
    h('div', { class: 'tiles' }, allSubjects().filter(s => s.id !== 'other').map(s =>
      h('button', { class: 'tile sj', type: 'button', style: hueStyle(s), onclick: () => pickFiles(s.id) }, s.name)).map((t, i) => { t.style.setProperty('--n', i); return t; })),
    h('button', { class: 'btn primary', type: 'button', onclick: () => pickFiles() }, '+ إضافة ملفات'));
}

function renderResume() {
  const r = $('#resume');
  const last = S.files.filter(f => f.opened).sort((a, b) => b.opened - a.opened)[0];
  r.hidden = !last;
  if (!last) return;
  r.className = 'resume sj'; r.style.cssText = hueStyle(subj(last.subject));
  r.replaceChildren(
    h('div', { class: 'rt' }, h('small', {}, 'كمّل من حيث وقفت'), h('strong', {}, last.name), h('small', {}, [subj(last.subject).name, progressText(last)].filter(Boolean).join(' · '))),
    h('button', { class: 'btn primary', type: 'button', onclick: () => openFile(last.id) }, 'متابعة'));
}

function renderAll(anim) { renderChips(); renderResume(); renderHomework(); renderGrid(anim); }

async function toggleFav(f) { f.fav = !f.fav; await DB.put('files', f); popId = f.fav ? f.id : null; renderAll(); popId = null; }

/* ---------- homework: postponing is normal ---------- */
const pad = n => String(n).padStart(2, '0');
const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dayPlus = n => { const d = new Date(); d.setDate(d.getDate() + n); return dayKey(d); };
function dayLabel(k) {
  if (!k) return 'لما أفضى';
  if (k <= dayKey(new Date())) return 'النهارده';
  if (k === dayPlus(1)) return 'بكرة';
  return new Date(k + 'T12:00:00').toLocaleDateString('ar-EG-u-nu-latn', k <= dayPlus(6) ? { weekday: 'long' } : { day: 'numeric', month: 'long' });
}
const saveHw = () => DB.put('meta', { k: 'homework', list: S.hw });
const checkSvg = () => svgEl('<path d="M5 12.5l4.5 4.5L19 7.5"/>');
const CHEERS = ['أحسنت!', 'تسلم إيدك، كمّل كده.', 'ما شاء الله، واجب وخلص.', 'شغل جميل.'];
let hwPop = null; const hwOpen = { later: false, done: false };

function hwItem(x, mode) {
  const s = subj(x.subject);
  return h('li', { class: 'hw-item sj' + (x.optional ? ' opt' : '') + (x.done ? ' done' : '') + (hwPop === x.id ? ' just' : ''), style: hueStyle(s) },
    h('button', { class: 'chk', type: 'button', 'aria-pressed': String(!!x.done), 'aria-label': x.done ? 'رجّعه غير مكتمل' : 'تم', onclick: () => toggleHw(x) }, h('span', {}, checkSvg())),
    h('button', { class: 'hw-t', type: 'button', onclick: () => editHw(x) }, h('strong', {}, x.title),
      h('span', { class: 'meta' }, h('span', { class: 'tag' }, s.name), x.optional ? h('span', { class: 'opt-tag' }, 'اختياري') : null,
        !x.done && mode === 'later' ? h('span', {}, dayLabel(x.due)) : null)),
    x.done ? null : mode === 'now'
      ? h('button', { class: 'later', type: 'button', onclick: () => postpone(x) }, x.optional ? 'لبعدين' : 'أجّل لبكرة')
      : h('button', { class: 'later', type: 'button', onclick: () => { x.due = dayKey(new Date()); saveHw(); renderHomework(); } }, 'النهارده'));
}
function renderHomework() {
  const box = $('#homework'), t = dayKey(new Date());
  box.hidden = !S.hw.length && !S.files.length; if (box.hidden) return;
  const open = S.hw.filter(x => !x.done), done = S.hw.filter(x => x.done);
  const now = open.filter(x => x.due && x.due <= t).sort((a, b) => a.optional - b.optional);
  const later = open.filter(x => !x.due || x.due > t).sort((a, b) => (a.due || '9').localeCompare(b.due || '9'));
  const today0 = new Date().setHours(0, 0, 0, 0), win = !now.length && done.some(x => x.doneAt >= today0);
  const note = !S.hw.length ? 'ضيف أي واجب عندك. وتقدر تأجله في أي وقت، عادي.' : win ? 'خلّصت واجبات النهارده. تستاهل راحة.'
    : !now.length ? 'مفيش واجبات النهارده.' : now.every(x => x.optional) ? 'الباقي اختياري، وقت ما تحب.' : 'واحدة واحدة، ومفيش مشكلة لو أجّلت حاجة.';
  const more = (key, label, items, mode) => h('details', { class: 'hw-more', open: hwOpen[key], ontoggle: e => { hwOpen[key] = e.target.open; } },
    h('summary', {}, label), h('ul', { class: 'hw-list' }, items.map(x => hwItem(x, mode))));
  box.replaceChildren(
    h('div', { class: 'hw-h' }, h('h2', {}, 'الواجبات'), h('button', { class: 'btn', type: 'button', onclick: () => editHw() }, '+ واجب')),
    h('p', { class: 'hw-note' + (win ? ' win' : '') }, note),
    now.length ? h('ul', { class: 'hw-list' }, now.map(x => hwItem(x, 'now'))) : null,
    later.length ? more('later', `بعدين (${later.length})`, later, 'later') : null,
    done.length ? more('done', `خلّصت (${done.length}) ✓`, done.slice().reverse(), 'done') : null);
}
async function toggleHw(x) {
  x.done = !x.done; x.doneAt = x.done ? Date.now() : 0; hwPop = x.done ? x.id : null;
  await saveHw(); renderHomework(); hwPop = null;
  if (x.done) toast(CHEERS[Math.floor(Math.random() * CHEERS.length)], true);
}
async function postpone(x) {
  x.due = x.optional ? null : dayPlus(1); await saveHw(); renderHomework();
  toast(x.optional ? 'تمام، هيستناك لما تفضى.' : 'اتأجّل لبكرة، عادي.');
}
function editHw(x) {
  const title = h('input', { class: 'inp', value: x?.title || '', placeholder: 'مثال: مسائل الفصل الثالث', 'aria-label': 'الواجب' });
  const sel = subjectSelect(x?.subject || (isSubject(S.view) ? S.view : 'other'));
  const opt = h('input', { type: 'checkbox', checked: !!x?.optional });
  const date = h('input', { class: 'inp', type: 'date', value: x?.due || '', 'aria-label': 'يوم محدد' });
  const when = h('select', { class: 'inp', onchange: () => { date.value = ''; } },
    [['0', 'النهارده'], ['1', 'بكرة'], ['2', 'بعد يومين'], ['7', 'بعد أسبوع'], ['-', 'لما أفضى (من غير ميعاد)']].map(([v, l]) => h('option', { value: v, selected: x && !x.due ? v === '-' : v === '0' }, l)));
  let armed = false;
  modal({
    title: x ? 'تعديل الواجب' : 'واجب جديد',
    body: h('div', { class: 'flist' }, h('div', {}, h('div', { class: 'lbl' }, 'الواجب'), title), h('div', {}, h('div', { class: 'lbl' }, 'المادة'), sel),
      h('label', { class: 'optrow' }, opt, 'اختياري (عادي لو اتأجّل)'),
      h('div', {}, h('div', { class: 'lbl' }, 'هتعمله إمتى؟'), when, h('div', { class: 'lbl' }, 'أو اختار يوم'), date)),
    actions: [
      { label: 'حفظ', cls: 'primary', run: async () => {
        const t = title.value.trim(); if (!t) { title.focus(); return false; }
        const rec = x || { id: uid(), done: false, doneAt: 0 };
        Object.assign(rec, { title: t, subject: sel.value, optional: opt.checked, due: date.value || (when.value === '-' ? null : dayPlus(+when.value)) });
        if (!x) S.hw.push(rec);
        await saveHw(); renderHomework();
      } },
      { label: 'إلغاء' },
      ...(x ? [{ label: 'حذف', cls: 'danger', run: async btn => {
        if (!armed) { armed = true; btn.textContent = 'اضغط تاني للتأكيد'; return false; }
        S.hw = S.hw.filter(y => y.id !== x.id); await saveHw(); renderHomework();
      } }] : [])
    ]
  });
  if (!x) setTimeout(() => title.focus(), 50);
}

/* ---------- adding files ---------- */
function pickFiles(subjectId) {
  S.pending = subjectId || null;
  const inp = $('#fileInput'); inp.value = ''; inp.click();
}

async function addFiles(list) {
  const ok = [], bad = [];
  for (const f of list) { const k = kindOf(f); (k ? ok : bad).push({ f, k }); }
  if (bad.length) toast(`تم تجاهل ${bad.length} ملف نوعه غير مدعوم (المدعوم: PDF وWord وصور وصوت وفيديو ونصوص)`);
  if (!ok.length) return;
  const preset = S.pending || (isSubject(S.view) ? S.view : null);
  S.pending = null;
  const rows = ok.map(o => ({ ...o, nameIn: h('input', { class: 'inp', value: cleanName(o.f.name), 'aria-label': 'اسم الملف' }), subIn: subjectSelect(preset || guessSubject(o.f.name)) }));
  const all = subjectSelect('');
  all.prepend(h('option', { value: '' }, 'اختيار المادة لكل الملفات'));
  all.value = '';
  all.addEventListener('change', () => { if (all.value) rows.forEach(r => { r.subIn.value = all.value; }); });
  const body = h('div', { class: 'upl' }, h('p', { class: 'lbl' }, 'راجع الاسم والمادة لكل ملف، وبعدها احفظ.'), h('div', { class: 'flist' },
    rows.length > 1 ? h('div', {}, h('div', { class: 'lbl' }, 'تطبيق مادة واحدة على الكل'), all) : null,
    rows.map(r => h('div', { class: 'frow' },
      h('span', { class: 'fic', 'aria-hidden': 'true' }, KIND_ICON[r.k]),
      h('div', { class: 'fmain' }, r.nameIn,
        h('div', { class: 'fsub' }, h('span', { class: 'ftype' }, `${KIND_LABEL[r.k]} · ${fmtSize(r.f.size)}`), r.subIn))))));
  modal({
    title: ok.length === 1 ? 'إضافة ملف' : ok.length === 2 ? 'إضافة ملفين' : `إضافة ${ok.length} ${ok.length > 10 ? 'ملف' : 'ملفات'}`, body,
    actions: [
      { label: 'حفظ في المكتبة', cls: 'primary', run: () => saveRows(rows, true) },
      { label: 'إلغاء' }
    ]
  });
}

async function saveRows(rows, inDialog) {
  try { navigator.storage?.persist?.(); } catch { /* ignore */ }
  let done = 0, ui = null;
  if (inDialog) {
    const box = $('#dlg .upl'), acts = $('#dlg .mact');
    ui = { name: h('b', {}, ''), bar: h('i'), txt: h('span', { class: 'lbl' }, '') };
    box?.replaceChildren(h('div', { class: 'saving' }, h('span', { class: 'loader', 'aria-hidden': 'true' }), ui.name, h('div', { class: 'bar' }, ui.bar), ui.txt));
    acts?.querySelectorAll('button').forEach(b => { b.disabled = true; });
  }
  for (const r of rows) {
    if (ui) { ui.name.textContent = r.nameIn.value.trim() || cleanName(r.f.name); ui.bar.style.width = Math.round(done / rows.length * 100) + '%'; ui.txt.textContent = `الملف ${done + 1} من ${rows.length}`; }
    else toast(`جاري الحفظ ${done + 1} من ${rows.length}…`);
    const rec = {
      id: uid(), name: r.nameIn.value.trim() || cleanName(r.f.name), kind: r.k, subject: r.subIn.value || 'other',
      size: r.f.size, added: Date.now(), opened: 0, pos: 1, prog: 0, total: 0, fav: false, marks: []
    };
    try {
      await DB.put('blobs', { id: rec.id, blob: r.f });
      await makeThumb(rec, r.f);
      await DB.put('files', rec);
      S.files.push(rec); done++;
      renderAll();
    } catch (e) {
      await DB.del('blobs', rec.id).catch(() => {});
      toast('المساحة غير كافية لحفظ «' + rec.name + '». احذف بعض الملفات وجرّب تاني.');
      break;
    }
  }
  if (ui) ui.bar.style.width = '100%';
  if (done) toast(done === 1 ? 'تم حفظ الملف' : `تم حفظ ${done} ملفات`);
  showStorage();
}

function editFile(f) {
  const name = h('input', { class: 'inp', value: f.name, 'aria-label': 'اسم الملف' });
  const sel = subjectSelect(f.subject);
  let armed = false;
  modal({
    title: 'تعديل الملف',
    body: h('div', { class: 'flist' }, h('div', {}, h('div', { class: 'lbl' }, 'الاسم'), name), h('div', {}, h('div', { class: 'lbl' }, 'المادة'), sel)),
    actions: [
      { label: 'حفظ', cls: 'primary', run: async () => { f.name = name.value.trim() || f.name; f.subject = sel.value; await DB.put('files', f); renderAll(); } },
      { label: 'إلغاء' },
      {
        label: 'حذف الملف', cls: 'danger', run: async btn => {
          if (!armed) { armed = true; btn.textContent = 'اضغط تاني للتأكيد'; return false; }
          await DB.del('files', f.id); await DB.del('blobs', f.id);
          S.files = S.files.filter(x => x.id !== f.id);
          if (thumbUrls.has(f.id)) { URL.revokeObjectURL(thumbUrls.get(f.id)); thumbUrls.delete(f.id); }
          renderAll(); showStorage(); toast('تم حذف الملف');
        }
      }
    ]
  });
}

function addSubject() {
  const name = h('input', { class: 'inp', placeholder: 'مثال: التاريخ أو الرياضيات', 'aria-label': 'اسم المادة' });
  modal({
    title: 'مادة جديدة', body: h('div', {}, h('div', { class: 'lbl' }, 'اسم المادة'), name),
    actions: [
      {
        label: 'إضافة', cls: 'primary', run: async () => {
          const n = name.value.trim(); if (!n) { name.focus(); return false; }
          const s = { id: 's' + Date.now().toString(36), name: n, hue: CUSTOM_HUES[S.custom.length % CUSTOM_HUES.length] };
          S.custom.push(s); await DB.put('meta', { k: 'subjects', list: S.custom });
          S.view = s.id; renderAll();
        }
      },
      { label: 'إلغاء' }
    ]
  });
  setTimeout(() => name.focus(), 50);
}

function deleteSubject() {
  const s = S.custom.find(c => c.id === S.view); if (!s) return;
  const n = S.files.filter(f => f.subject === s.id).length;
  modal({
    title: 'حذف المادة «' + s.name + '»',
    body: h('p', {}, n ? `الـ ${n} ملف اللي فيها هتتنقل لمادة «أخرى» ومش هتتحذف.` : 'المادة فاضية.'),
    actions: [
      {
        label: 'حذف المادة', cls: 'danger', run: async () => {
          for (const f of S.files.filter(f => f.subject === s.id)) { f.subject = 'other'; await DB.put('files', f); }
          S.custom = S.custom.filter(c => c.id !== s.id);
          await DB.put('meta', { k: 'subjects', list: S.custom });
          S.view = 'all'; renderAll();
        }
      },
      { label: 'إلغاء' }
    ]
  });
}

/* ---------- viewer shell ---------- */
const vw = $('#viewer'), stage = $('#vStage'), tools = $('#vTools'), foot = $('#vFoot'), side = $('#vSide');
const V = { cur: null, saveT: null, rec: null };
const tb = (label, onclick, extra = {}) => h('button', { type: 'button', class: 'tbtn', onclick, ...extra }, label);

function saveProg(rec, pos, prog) {
  rec.pos = pos; rec.prog = clamp(prog, 0, 1);
  clearTimeout(V.saveT);
  V.saveT = setTimeout(() => DB.put('files', rec).catch(() => {}), 700);
}

async function openFile(id) {
  const rec = S.files.find(f => f.id === id); if (!rec) return;
  const row = await DB.get('blobs', id);
  if (!row) { toast('الملف غير موجود في التخزين'); return; }
  rec.opened = Date.now();
  DB.put('files', rec).catch(() => {});
  V.rec = rec; V.start = { pos: rec.pos, prog: rec.prog };
  stage.replaceChildren(); tools.replaceChildren(); foot.replaceChildren(); side.replaceChildren(); side.hidden = true;
  stage.className = 'stage'; stage.scrollTop = 0;
  $('#vTitle').textContent = rec.name;
  setRead(ls.get('mz-read', 'normal')); setBri(ls.get('mz-bri', 100));
  keepAwake();
  vw.hidden = false; document.body.classList.add('noscroll');
  const sj = subj(rec.subject), tu = thumbOf(rec);
  vw.classList.add('sj'); vw.style.setProperty('--h', sj.hue); vw.style.setProperty('--cs', (sj.sat ?? 62) + '%');
  stage.append(h('div', { class: 'opening' },
    tu ? h('img', { class: 'ocover', src: tu, alt: '' }) : h('span', { class: 'loader big', 'aria-hidden': 'true' }),
    h('b', {}, rec.name),
    h('span', { class: 'lbl' }, `${sj.name} · ${KIND_LABEL[rec.kind]}` + (rec.kind === 'pdf' && rec.pos > 1 ? ` · هنكمّل من صفحة ${rec.pos}` : '')),
    h('div', { class: 'bar ind' }, h('i'))));
  const ctx = { rec, blob: row.blob, stage, tools, foot, side, save: (p, g) => saveProg(rec, p, g) };
  try {
    stage.replaceChildren();
    V.cur = await VIEWERS[rec.kind](ctx);
  } catch (e) {
    stage.className = 'stage';
    stage.replaceChildren(h('div', { class: 'verr' }, h('h2', {}, 'تعذر فتح الملف'), h('p', {}, e?.message || 'حدث خطأ غير متوقع.')));
  }
  const rm = h('select', { class: 'tsel', 'aria-label': 'وضع القراءة', onchange: ev => setRead(ev.target.value) },
    [['normal', 'عادي'], ['night', 'ليلي'], ['sepia', 'ورقي'], ['warm', 'مريح للعين']].map(([v, l]) => h('option', { value: v, selected: vw.dataset.read === v }, l)));
  const bri = h('input', { class: 'bri', type: 'range', min: 40, max: 100, step: 5, value: ls.get('mz-bri', 100), 'aria-label': 'السطوع', title: 'السطوع', oninput: ev => setBri(+ev.target.value) });
  tools.append(rm, bri, tb('ملء الشاشة', async () => {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await vw.requestFullscreen(); } catch { toast('المتصفح منع ملء الشاشة هنا'); }
  }));
}

function setRead(m) { vw.dataset.read = m; ls.set('mz-read', m); }
function setBri(v) { v = clamp(+v || 100, 40, 100); vw.style.setProperty('--dim', ((100 - v) / 100).toFixed(2)); ls.set('mz-bri', v); }
/* keep the screen on while reading */
async function keepAwake() {
  try { V.wake = await navigator.wakeLock?.request('screen'); } catch { /* not supported or denied */ }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && !vw.hidden) keepAwake(); });

function closeViewer() {
  if (vw.hidden) return;
  clearTimeout(V.saveT);
  if (V.rec) DB.put('files', V.rec).catch(() => {});
  try { V.cur?.destroy?.(); } catch { /* ignore */ }
  V.cur = null;
  try { V.wake?.release?.(); } catch { /* ignore */ } V.wake = null;
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  stage.replaceChildren(); foot.replaceChildren(); tools.replaceChildren(); side.replaceChildren();
  vw.hidden = true; document.body.classList.remove('noscroll');
  renderAll();
  if (V.rec && V.start) cheer(V.rec, V.start);
}
function cheer(r, st) {
  if (r.kind === 'image') return;
  if (finished(r) && !r.finished) {
    r.finished = true; DB.put('files', r).catch(() => {});
    if (st.prog < 0.98) { toast(`ما شاء الله! خلّصت «${r.name}»`, true); return; }
  }
  if (r.kind === 'pdf' && r.pos > st.pos) toast(`أحسنت! وصلت لصفحة ${r.pos}`, true);
  else if (r.kind !== 'pdf' && r.prog - st.prog >= 0.05) toast(`أحسنت! وصلت لـ ${Math.round(r.prog * 100)}%`, true);
}

/* pinch to zoom on touch screens; calls onScale(ratio) when the gesture ends */
function pinchZoom(el, onScale) {
  let d0 = 0, ratio = 1, target = null;
  const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  el.addEventListener('touchstart', e => { if (e.touches.length === 2) { d0 = dist(e.touches); ratio = 1; target = el.firstElementChild; } }, { passive: true });
  el.addEventListener('touchmove', e => {
    if (e.touches.length === 2 && d0 && target) {
      e.preventDefault();
      ratio = clamp(dist(e.touches) / d0, 0.4, 4);
      target.style.transformOrigin = `50% ${el.scrollTop + el.clientHeight / 2}px`;
      target.style.transform = `scale(${ratio})`;
    }
  }, { passive: false });
  el.addEventListener('touchend', e => {
    if (d0 && e.touches.length < 2) {
      const r = ratio; d0 = 0;
      if (target) target.style.transform = '';
      if (Math.abs(r - 1) > 0.04) onScale(r);
    }
  });
}

/* ---------- PDF viewer ---------- */
async function pdfViewer(ctx) {
  const { rec, blob, stage, tools, foot, side } = ctx;
  if (typeof pdfjsLib === 'undefined') throw new Error('مكتبة عرض الـ PDF ما اتحمّلتش. اقفل التطبيق وافتحه تاني، ولو فضل كده افتحه مرة وانت متصل بالإنترنت.');
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdfjs/pdf.worker.min.js';
  const doc = await pdfjsLib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), ...PDF_OPTS }).promise;
  const N = doc.numPages;
  if (rec.total !== N) rec.total = N;
  rec.marks = rec.marks || [];
  rec.dots = rec.dots || {};
  stage.classList.add('pdfstage');
  const wrap = h('div', { class: 'pdfwrap' });
  stage.append(wrap);

  const sizes = [];
  const first = await doc.getPage(1); const v1 = first.getViewport({ scale: 1 });
  sizes[1] = [v1.width, v1.height];
  let mode = rec.fit?.mode || 'width', f = rec.fit?.f || 1;

  const effScale = n => {
    const [w, hh] = sizes[n] || sizes[1];
    const aw = Math.max(120, stage.clientWidth - 24), ah = Math.max(120, stage.clientHeight - 24);
    return mode === 'page' ? Math.min(aw / w, ah / hh) : (aw / w) * f;
  };
  const curF = () => { const [w] = sizes[1]; return effScale(1) / (Math.max(120, stage.clientWidth - 24) / w); };

  const pgs = [];
  for (let n = 1; n <= N; n++) { const p = h('div', { class: 'pg', dataset: { n } }); pgs[n] = p; wrap.append(p); }
  function layout() {
    for (let n = 1; n <= N; n++) {
      const [w, hh] = sizes[n] || sizes[1], s = effScale(n);
      pgs[n].style.width = Math.floor(w * s) + 'px'; pgs[n].style.height = Math.floor(hh * s) + 'px';
    }
  }

  const rendered = new Map(), vis = new Set();
  async function render(n) {
    const p = pgs[n], want = clamp(window.devicePixelRatio || 1, 1.5, 3);
    const key = Math.round(effScale(n) * 1000) + '@' + want;
    const old = rendered.get(n);
    if (old && old.key === key) return;
    try { old?.task?.cancel(); } catch { /* ignore */ }
    const mine = { key, task: null };
    rendered.set(n, mine);
    try {
      const page = await doc.getPage(n);
      if (rendered.get(n) !== mine) return;
      const v0 = page.getViewport({ scale: 1 });
      if (!sizes[n] || sizes[n][0] !== v0.width || sizes[n][1] !== v0.height) sizes[n] = [v0.width, v0.height];
      const vp = page.getViewport({ scale: effScale(n) });
      p.style.width = Math.floor(vp.width) + 'px'; p.style.height = Math.floor(vp.height) + 'px';
      let dpr = want;
      while (dpr > 1 && vp.width * vp.height * dpr * dpr > 16e6) dpr -= 0.25;
      const c = document.createElement('canvas');
      c.width = Math.floor(vp.width * dpr); c.height = Math.floor(vp.height * dpr);
      mine.task = page.render({ canvasContext: c.getContext('2d'), viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined });
      await mine.task.promise;
      if (rendered.get(n) !== mine) return;
      const tl = h('div', { class: 'textLayer' });
      tl.style.setProperty('--scale-factor', vp.scale);
      const ans = h('div', { class: 'ans' });
      p.replaceChildren(c, tl, ans); drawDots(n);
      const tc = await page.getTextContent();
      if (rendered.get(n) !== mine) return;
      pdfjsLib.renderTextLayer({ textContentSource: tc, container: tl, viewport: vp, textDivs: [] });
    } catch (e) {
      if (e?.name !== 'RenderingCancelledException' && rendered.get(n) === mine) rendered.delete(n);
    }
  }
  /* render the pages closest to the reader first, two at a time */
  const todo = new Set(); let running = 0;
  function queue(n) { todo.add(n); pump(); }
  function pump() {
    while (running < 2 && todo.size) {
      const c = curPage(); let best = 0, bd = 1e9;
      todo.forEach(n => { const d = Math.abs(n - c); if (d < bd) { bd = d; best = n; } });
      todo.delete(best);
      if (!vis.has(best)) continue;
      running++; render(best).finally(() => { running--; pump(); });
    }
  }
  function release(n) {
    const st = rendered.get(n);
    try { st?.task?.cancel(); } catch { /* ignore */ }
    rendered.delete(n); pgs[n].replaceChildren();
  }
  const io = new IntersectionObserver(es => {
    for (const e of es) {
      const n = +e.target.dataset.n;
      if (e.isIntersecting) { vis.add(n); queue(n); } else { vis.delete(n); todo.delete(n); release(n); }
    }
  }, { root: stage, rootMargin: '120% 0px' });

  const curPage = () => {
    const top = stage.scrollTop + stage.clientHeight * 0.25;
    let lo = 1, hi = N;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (pgs[m].offsetTop <= top) lo = m; else hi = m - 1; }
    return lo;
  };
  const gotoPage = n => { n = clamp(Math.round(n) || 1, 1, N); stage.scrollTop = Math.max(0, pgs[n].offsetTop - 8); };

  /* footer */
  const pn = h('input', { class: 'pn', type: 'number', min: 1, max: N, value: rec.pos || 1, 'aria-label': 'رقم الصفحة' });
  const range = h('input', { type: 'range', min: 1, max: N, value: rec.pos || 1, 'aria-label': 'التنقل بين الصفحات' });
  pn.addEventListener('change', () => gotoPage(+pn.value));
  range.addEventListener('input', () => { pn.value = range.value; });
  range.addEventListener('change', () => gotoPage(+range.value));
  foot.append(tb('السابق', () => gotoPage(curPage() - 1)), pn, h('span', { class: 'tot' }, '/ ' + N), range, tb('التالي', () => gotoPage(curPage() + 1)));


  /* ---- حل الواجب: نقطة على الاختيار ---- */
  const LET = { 'أ': 'أ', 'ا': 'أ', 'إ': 'أ', 'ب': 'ب', 'ج': 'ج', 'د': 'د', a: 'A', b: 'B', c: 'C', d: 'D' };
  const CH_ONLY = /^[\(\[\{]?\s*([أاإبجدabcd])\s*[\)\]\}\.\-–:]?$/i;
  const CH_HEAD = /^[\(\[\{]?\s*([أاإبجدabcd])\s*[\)\]\}\.\-–:](?=\S)/i;
  const clean = s => s.replace(/[\u064B-\u065F\u200E\u200F\u202A-\u202E]/g, '').trim();
  const r4 = v => Math.round(v * 10000) / 10000;
  const textCache = new Map();
  async function snapChoice(n, x, y) {
    try {
      const page = await doc.getPage(n), v = page.getViewport({ scale: 1 });
      if (v.rotation % 180) return null;
      let tc = textCache.get(n); if (!tc) { tc = await page.getTextContent(); textCache.set(n, tc); }
      const px = x * v.width, py = y * v.height;
      const marks = [], texts = [];
      for (const it of tc.items) {
        if (!it.str || !it.transform) continue;
        const s = clean(it.str); if (!s) continue;
        const t = pdfjsLib.Util.transform(v.transform, it.transform);
        const hh = it.height || Math.hypot(t[2], t[3]) || 10, w = it.width || 0;
        const top = t[5] - hh * 0.85, bot = t[5] + hh * 0.15;
        let x0 = t[4], x1 = t[4] + w, letter = null;
        let m = CH_ONLY.exec(s);
        if (m) letter = m[1];
        else if ((m = CH_HEAD.exec(s))) {
          letter = m[1];
          const frac = m[0].length / Math.max(1, s.length), rtl = it.dir === 'rtl' || /[\u0600-\u06FF]/.test(s);
          if (rtl) x0 = x1 - w * frac; else x1 = x0 + w * frac;
        }
        const box = { x0, x1, top, bot, hh, cx: (x0 + x1) / 2, cy: (top + bot) / 2 };
        if (letter) marks.push({ ...box, letter: LET[letter.toLowerCase()] || LET[letter] });
        else texts.push(box);
      }
      const gap = (b, qx, qy) => Math.hypot(Math.max(b.x0 - qx, 0, qx - b.x1), Math.max(b.top - qy, 0, qy - b.bot));
      let best = null, bd = 1e9;
      for (const b of marks) { const d = gap(b, px, py); if (d < bd && d <= Math.max(16, b.hh * 1.4)) { bd = d; best = b; } }
      if (!best) { /* tapped the choice text: use the letter on the same line */
        const under = texts.find(b => gap(b, px, py) <= 2);
        if (under) {
          bd = 1e9;
          for (const b of marks) {
            if (Math.abs(b.cy - under.cy) > Math.max(under.hh, b.hh) * 0.9) continue;
            const d = Math.max(under.x0 - b.x1, b.x0 - under.x1, 0);
            if (d < bd && d <= Math.max(40, b.hh * 3.5)) { bd = d; best = b; }
          }
        }
      }
      if (!best) return null;
      return { x: best.cx / v.width, y: best.cy / v.height, s: clamp(best.hh * 1.2 / v.width, 0.016, 0.05), l: best.letter };
    } catch { return null; }
  }
  const saveDots = debounce(() => DB.put('files', rec).catch(() => {}), 400);
  const hist = [];
  function drawDots(n) {
    const lay = pgs[n]?.querySelector('.ans'); if (!lay) return;
    lay.replaceChildren(...(rec.dots[n] || []).map(d => h('i', { class: 'dot', style: `--x:${d[0]};--y:${d[1]};--s:${d[2]}` })));
  }
  function updAns() {
    const total = Object.values(rec.dots).reduce((t, l) => t + l.length, 0);
    solveBtn.textContent = solve ? '✏️ إنهاء الحل' : '✏️ حل';
    solveBtn.classList.toggle('on', solve);
    undoBtn.hidden = clearBtn.hidden = !solve;
    ansTab.textContent = total ? `حلولي (${total})` : 'حلولي';
    drawAns();
  }
  function drawAns() {
    const pages = Object.keys(rec.dots).map(Number).sort((p, q) => p - q);
    ansPanel.replaceChildren(...(pages.length ? pages.map(n => {
      const ls_ = rec.dots[n].slice().sort((p, q) => p[1] - q[1] || p[0] - q[0]);
      const letters = ls_.map(d => d[3] || '•').join('  ');
      return h('div', { class: 'row' },
        h('button', { type: 'button', class: 'lnk', onclick: () => { gotoPage(n); closeSideIfNarrow(); } }, `صفحة ${n}: ${letters}`));
    }) : [h('p', { class: 'muted' }, 'لسه ما حليتش حاجة. اضغط «✏️ حل» وبعدين اضغط على الاختيار في الصفحة.')]));
  }
  function change(n, op, d) {
    const list = rec.dots[n] || (rec.dots[n] = []);
    if (op === 'add') list.push(d); else { const i = list.findIndex(q => q[0] === d[0] && q[1] === d[1]); if (i >= 0) list.splice(i, 1); }
    if (!list.length) delete rec.dots[n];
    drawDots(n); updAns(); saveDots();
  }
  async function tapAt(n, cx, cy, pg) {
    const r = pg.getBoundingClientRect();
    let x = (cx - r.left) / r.width, y = (cy - r.top) / r.height, s = 0.026, l = null;
    if (x < 0 || x > 1 || y < 0 || y > 1) return;
    const tapX = x, tapY = y;
    const sn = await snapChoice(n, x, y);
    if (sn) { x = sn.x; y = sn.y; s = sn.s; l = sn.l; }
    const list = rec.dots[n] || [];
    const hit = list.find(d => Math.hypot((d[0] - x) * r.width, (d[1] - y) * r.height) < Math.max(d[2], s) * r.width * 0.6
      || Math.hypot((d[0] - tapX) * r.width, (d[1] - tapY) * r.height) <= Math.max(d[2] * r.width / 2, 14));
    if (hit) { hist.push(['del', n, hit]); change(n, 'del', hit); navigator.vibrate?.(8); return; }
    const d = [r4(x), r4(y), r4(s), l];
    hist.push(['add', n, d]); change(n, 'add', d); navigator.vibrate?.(12);
  }
  let solve = false, down = null, clearArm = 0;
  const solveBtn = tb('✏️ حل', () => {
    solve = !solve; stage.classList.toggle('solving', solve); updAns();
    if (solve) toast('وضع الحل: اضغط على الاختيار (أ / ب / ج / د) وهتتحط نقطة عليه. اضغط على النقطة تاني تشيلها.');
  });
  const undoBtn = tb('↩︎ تراجع', () => {
    const last = hist.pop(); if (!last) { toast('مفيش حاجة تتراجع عنها'); return; }
    const [op, n, d] = last; change(n, op === 'add' ? 'del' : 'add', d); gotoPage(n);
  });
  const clearBtn = tb('مسح الصفحة', () => {
    const n = curPage();
    if (!(rec.dots[n] || []).length) { toast('مفيش نقط في الصفحة دي'); return; }
    if (Date.now() - clearArm > 3000) { clearArm = Date.now(); clearBtn.textContent = 'اضغط تاني للتأكيد'; setTimeout(() => { clearBtn.textContent = 'مسح الصفحة'; }, 3000); return; }
    clearArm = 0; clearBtn.textContent = 'مسح الصفحة';
    for (const d of (rec.dots[n] || []).slice()) hist.push(['del', n, d]);
    delete rec.dots[n]; drawDots(n); updAns(); saveDots();
  });
  undoBtn.hidden = clearBtn.hidden = true;
  const ansPanel = h('div', { class: 'vpanel mk' }); ansPanel.hidden = true;
  const ansTab = h('button', { type: 'button', role: 'tab', 'aria-selected': 'false' }, 'حلولي');
  ansTab.onclick = () => showTab('ans');
  wrap.addEventListener('pointerdown', e => {
    if (!solve || e.button > 0 || !e.isPrimary || !e.target.closest('.pg')) { down = null; return; }
    down = { x: e.clientX, y: e.clientY, t: Date.now() };
  });
  wrap.addEventListener('pointercancel', () => { down = null; });
  wrap.addEventListener('pointerup', e => {
    if (!solve || !down) return;
    const d = down; down = null;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10 || Date.now() - d.t > 700) return;
    const pg = e.target.closest('.pg'); if (pg) tapAt(+pg.dataset.n, e.clientX, e.clientY, pg);
  });

  /* bookmarks + outline */
  const markBtn = tb('علّم الصفحة', () => toggleMark());
  function toggleMark() {
    const n = curPage(), i = rec.marks.indexOf(n);
    if (i >= 0) rec.marks.splice(i, 1); else rec.marks.push(n);
    rec.marks.sort((a, b) => a - b);
    DB.put('files', rec).catch(() => {}); drawMarks(); syncMark();
  }
  const syncMark = () => { const on = rec.marks.includes(curPage()); markBtn.classList.toggle('on', on); markBtn.textContent = on ? 'شيل العلامة' : 'علّم الصفحة'; };
  const tocPanel = h('div', { class: 'vpanel toc' }), markPanel = h('div', { class: 'vpanel mk' });
  const tabToc = h('button', { type: 'button', role: 'tab', 'aria-selected': 'true' }, 'الفهرس');
  const tabMk = h('button', { type: 'button', role: 'tab', 'aria-selected': 'false' }, 'العلامات');
  const showTab = k => {
    tabToc.setAttribute('aria-selected', String(k === 'toc')); tabMk.setAttribute('aria-selected', String(k === 'mk')); ansTab.setAttribute('aria-selected', String(k === 'ans'));
    tocPanel.hidden = k !== 'toc'; markPanel.hidden = k !== 'mk'; ansPanel.hidden = k !== 'ans';
  };
  tabToc.onclick = () => showTab('toc'); tabMk.onclick = () => showTab('mk');
  side.append(h('div', { class: 'vtabs', role: 'tablist' }, tabToc, tabMk, ansTab), tocPanel, markPanel, ansPanel);
  function drawMarks() {
    markPanel.replaceChildren(...(rec.marks.length ? rec.marks.map(n => h('div', { class: 'row' },
      h('button', { type: 'button', class: 'lnk', onclick: () => { gotoPage(n); closeSideIfNarrow(); } }, 'صفحة ' + n),
      h('button', { type: 'button', class: 'tbtn', 'aria-label': 'حذف العلامة', onclick: () => { rec.marks = rec.marks.filter(x => x !== n); DB.put('files', rec).catch(() => {}); drawMarks(); syncMark(); } }, '×')))
      : [h('p', { class: 'muted' }, 'لسه مفيش علامات. اضغط «علّم الصفحة» وانت بتقرأ.')]));
  }
  const closeSideIfNarrow = () => { if (window.innerWidth < 980) side.hidden = true; };
  drawMarks();
  const goDest = async dest => {
    try {
      if (typeof dest === 'string') dest = await doc.getDestination(dest);
      if (!dest) return;
      const idx = typeof dest[0] === 'object' ? await doc.getPageIndex(dest[0]) : dest[0];
      gotoPage(idx + 1); closeSideIfNarrow();
    } catch { /* ignore */ }
  };
  doc.getOutline().then(out => {
    const items = [];
    const walk = (list, d) => list.forEach(it => {
      items.push(h('button', { type: 'button', class: 'lnk', style: `padding-inline-start:${8 + d * 16}px`, onclick: () => goDest(it.dest) }, it.title));
      if (it.items?.length && d < 3) walk(it.items, d + 1);
    });
    if (out?.length) walk(out, 0);
    tocPanel.replaceChildren(...(items.length ? items : [h('p', { class: 'muted' }, 'الملف ده ملوش فهرس. استخدم العلامات أو شريط الصفحات تحت.')]));
  }).catch(() => tocPanel.replaceChildren(h('p', { class: 'muted' }, 'تعذر قراءة الفهرس.')));
  showTab('toc');

  /* zoom */
  const zlabel = h('span', { class: 'tval' }, '100%');
  const updZ = () => { zlabel.textContent = Math.round(curF() * 100) + '%'; };
  function setZoom(newMode, newF) {
    const n = curPage(), pg = pgs[n], frac = (stage.scrollTop - pg.offsetTop) / Math.max(1, pg.offsetHeight);
    mode = newMode; f = clamp(newF, 0.4, 5);
    rec.fit = { mode, f }; layout();
    stage.scrollTop = pgs[n].offsetTop + frac * pgs[n].offsetHeight;
    vis.forEach(queue); updZ();
    DB.put('files', rec).catch(() => {});
  }
  const zoomBy = r => setZoom('custom', curF() * r);
  tools.append(
    tb('الفهرس', () => { side.hidden = !side.hidden; if (!side.hidden) { layoutSoon(); } }),
    tb('−', () => zoomBy(1 / 1.25), { 'aria-label': 'تصغير' }), zlabel, tb('+', () => zoomBy(1.25), { 'aria-label': 'تكبير' }),
    tb('عرض الصفحة', () => setZoom('width', 1)), tb('صفحة كاملة', () => setZoom('page', 1)), markBtn, solveBtn, undoBtn, clearBtn);
  const layoutSoon = debounce(() => { layout(); vis.forEach(queue); }, 60);

  pinchZoom(stage, r => zoomBy(r));
  let wheelAcc = 1;
  const wheelApply = debounce(() => { const r = wheelAcc; wheelAcc = 1; zoomBy(r); }, 140);
  const onWheel = e => { if (e.ctrlKey) { e.preventDefault(); wheelAcc *= Math.exp(-e.deltaY * 0.01); wheelApply(); } };
  stage.addEventListener('wheel', onWheel, { passive: false });

  let raf = 0;
  const onScroll = () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const n = curPage();
      if (document.activeElement !== pn) pn.value = n;
      range.value = n; syncMark();
      ctx.save(n, n / N);
    });
  };
  stage.addEventListener('scroll', onScroll, { passive: true });
  const ro = new ResizeObserver(debounce(() => { if (!vw.hidden) { setZoom(mode, f); } }, 150));
  ro.observe(stage);

  layout(); updZ(); syncMark(); updAns();
  pgs.slice(1).forEach(p => io.observe(p));
  requestAnimationFrame(() => { gotoPage(rec.pos || 1); onScroll(); });

  return {
    destroy() {
      io.disconnect(); ro.disconnect(); stage.removeEventListener('wheel', onWheel); stage.removeEventListener('scroll', onScroll);
      rendered.forEach(st => { try { st.task?.cancel(); } catch { /* ignore */ } }); rendered.clear();
      try { doc.destroy(); } catch { /* ignore */ }
    }
  };
}

/* ---------- image viewer ---------- */
async function imageViewer(ctx) {
  const { blob, stage, tools, rec } = ctx;
  const url = URL.createObjectURL(blob);
  const img = h('img', { src: url, alt: rec.name, draggable: 'false' });
  await img.decode().catch(() => {});
  let f = 1, rot = 0;
  const box = h('div', { class: 'imgbox' }, img);
  stage.classList.add('imgstage'); stage.append(box);
  const zl = h('span', { class: 'tval' }, '100%');
  function update() {
    const w = img.naturalWidth || 800, hh = img.naturalHeight || 600;
    const rw = rot % 180 ? hh : w, rh = rot % 180 ? w : hh;
    const base = Math.min((stage.clientWidth - 16) / rw, (stage.clientHeight - 16) / rh);
    const s = base * f;
    box.style.width = Math.floor(rw * s) + 'px'; box.style.height = Math.floor(rh * s) + 'px';
    img.style.width = Math.floor(w * s) + 'px'; img.style.height = Math.floor(hh * s) + 'px';
    img.style.transform = `translate(-50%,-50%) rotate(${rot}deg)`;
    zl.textContent = Math.round(f * 100) + '%';
  }
  const zoom = r => { f = clamp(f * r, 0.3, 8); update(); };
  tools.append(tb('−', () => zoom(1 / 1.25), { 'aria-label': 'تصغير' }), zl, tb('+', () => zoom(1.25), { 'aria-label': 'تكبير' }),
    tb('ملاءمة', () => { f = 1; update(); }), tb('تدوير', () => { rot = (rot + 90) % 360; update(); }));
  pinchZoom(stage, zoom);
  const onWheel = e => { if (e.ctrlKey) { e.preventDefault(); zoom(Math.exp(-e.deltaY * 0.01)); } };
  stage.addEventListener('wheel', onWheel, { passive: false });
  const ro = new ResizeObserver(update); ro.observe(stage);
  update();
  ctx.save(1, 1);
  return { destroy() { ro.disconnect(); stage.removeEventListener('wheel', onWheel); URL.revokeObjectURL(url); } };
}

/* ---------- audio and video ---------- */
async function mediaViewer(ctx) {
  const { rec, blob, stage, tools } = ctx;
  const url = URL.createObjectURL(blob);
  const isVideo = rec.kind === 'video';
  const m = h(isVideo ? 'video' : 'audio', { src: url, controls: true, preload: 'metadata', playsinline: true });
  if (isVideo) { stage.classList.add('mediastage'); stage.append(m); }
  else {
    const s = subj(rec.subject);
    stage.append(h('div', { class: 'audiocard sj', style: hueStyle(s) }, h('div', { class: 'big' }, 'صوت'), h('h2', {}, rec.name), m));
  }
  m.addEventListener('loadedmetadata', () => { if (rec.pos > 3 && rec.pos < m.duration - 3) m.currentTime = rec.pos; });
  m.addEventListener('timeupdate', () => { if (m.duration) ctx.save(m.currentTime, m.currentTime / m.duration); });
  const sp = h('select', { class: 'tsel', 'aria-label': 'السرعة', onchange: e => { m.playbackRate = +e.target.value; } },
    [0.75, 1, 1.25, 1.5, 2].map(v => h('option', { value: v, selected: v === 1 }, v + '×')));
  tools.append(tb('−10 ث', () => { m.currentTime = Math.max(0, m.currentTime - 10); }), tb('+10 ث', () => { m.currentTime += 10; }), sp);
  return { destroy() { m.pause(); m.removeAttribute('src'); m.load(); URL.revokeObjectURL(url); } };
}

/* ---------- text and Word ---------- */
function docControls(ctx) {
  const st = ctx.stage; st.classList.add('docstage');
  let fs = ls.get('mz-fs', 19);
  const lab = h('span', { class: 'tval' }, '');
  const apply = () => { st.style.setProperty('--fs', fs + 'px'); lab.textContent = fs + 'px'; ls.set('mz-fs', fs); };
  ctx.tools.append(tb('أ−', () => { fs = clamp(fs - 2, 12, 40); apply(); }, { 'aria-label': 'تصغير الخط' }), lab,
    tb('أ+', () => { fs = clamp(fs + 2, 12, 40); apply(); }, { 'aria-label': 'تكبير الخط' }));
  apply();
}
function docScroll(ctx) {
  const st = ctx.stage;
  const range = () => Math.max(1, st.scrollHeight - st.clientHeight);
  requestAnimationFrame(() => { st.scrollTop = (ctx.rec.prog || 0) * range(); });
  const onScroll = debounce(() => { const p = st.scrollTop / range(); ctx.save(p, p); }, 200);
  st.addEventListener('scroll', onScroll, { passive: true });
  return () => st.removeEventListener('scroll', onScroll);
}
async function textViewer(ctx) {
  const txt = await ctx.blob.text();
  docControls(ctx);
  const art = h('article', { class: 'doc plain' }, txt.split(/\r?\n/).map(l => h('p', { dir: 'auto' }, l)));
  ctx.stage.append(art);
  const off = docScroll(ctx);
  return { destroy: off };
}
async function docxViewer(ctx) {
  if (typeof mammoth === 'undefined') throw new Error('مكتبة قراءة Word ما اتحمّلتش. اتأكد إن الإنترنت شغال وجرّب تاني.');
  const res = await mammoth.convertToHtml({ arrayBuffer: await ctx.blob.arrayBuffer() });
  docControls(ctx);
  const art = h('article', { class: 'doc' });
  art.innerHTML = res.value;
  art.querySelectorAll('p,li,h1,h2,h3,h4,h5,h6,td,th').forEach(e => e.setAttribute('dir', 'auto'));
  art.querySelectorAll('a').forEach(a => {
    if (/^\s*javascript:/i.test(a.getAttribute('href') || '')) a.removeAttribute('href');
    a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener');
  });
  ctx.stage.append(art);
  const off = docScroll(ctx);
  return { destroy: off };
}

const VIEWERS = { pdf: pdfViewer, image: imageViewer, audio: mediaViewer, video: mediaViewer, text: textViewer, docx: docxViewer };

/* ---------- storage meter ---------- */
async function showStorage() {
  const el = $('#store');
  try {
    const e = await navigator.storage.estimate();
    el.textContent = `المساحة المستخدمة: ${fmtSize(e.usage || 0)}`;
  } catch { el.textContent = ''; }
}

/* ---------- wiring ---------- */
$('#addBtn').addEventListener('click', () => pickFiles());
$('#fileInput').addEventListener('change', e => { const l = [...e.target.files]; if (l.length) addFiles(l); });
$('#vClose').addEventListener('click', closeViewer);
$('#q').addEventListener('input', debounce(e => { S.q = e.target.value; renderGrid(); }, 120));
$('#sort').value = S.sort;
$('#sort').addEventListener('change', e => { S.sort = e.target.value; ls.set('mz-sort', S.sort); renderGrid(true); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !vw.hidden && !$('#dlg').open && !document.fullscreenElement) closeViewer();
});
let dragDepth = 0;
const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
window.addEventListener('dragenter', e => { if (hasFiles(e)) { dragDepth++; $('#dropOverlay').hidden = false; } });
window.addEventListener('dragleave', e => { if (hasFiles(e) && --dragDepth <= 0) { dragDepth = 0; $('#dropOverlay').hidden = true; } });
window.addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
window.addEventListener('drop', e => {
  if (!hasFiles(e)) return;
  e.preventDefault(); dragDepth = 0; $('#dropOverlay').hidden = true;
  if (!vw.hidden) return;
  addFiles([...e.dataTransfer.files]);
});

const ready = (async function init() {
  const ok = await DB.open();
  if (!ok) {
    const b = $('#banner');
    b.hidden = false;
    b.textContent = 'التخزين الدائم غير متاح في هذا المتصفح. الملفات هتفضل موجودة طول ما الصفحة مفتوحة بس، وهتضيع لما تقفلها.';
  }
  const [files, meta, hwRow] = await Promise.all([DB.all('files'), DB.get('meta', 'subjects'), DB.get('meta', 'homework')]);
  S.files = files; S.custom = meta?.list || [];
  S.hw = (hwRow?.list || []).filter(x => !x.done || Date.now() - x.doneAt < 7 * 864e5);
  document.body.classList.add('boot');
  renderAll(true); showStorage();
  setTimeout(() => document.body.classList.remove('boot'), 800);
})();

/* welcome splash: short, warm, skippable; skipped if you were here a moment ago */
(function splash() {
  const s = $('#splash'); if (!s) return;
  const last = ls.get('mz-seen', 0), stamp = () => ls.set('mz-seen', Date.now());
  stamp(); window.addEventListener('pagehide', stamp);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stamp(); else renderHomework(); });
  if (Date.now() - last < 30 * 60 * 1000) { s.remove(); return; }
  const hr = new Date().getHours();
  $('.sgreet', s).textContent = hr < 5 ? 'ربنا يوفقك' : hr < 12 ? 'صباح الخير' : hr < 18 ? 'نهارك سعيد' : 'مساء الخير';
  const TIPS = ['خطوة صغيرة النهارده تكفي.', 'ابدأ بأسهل حاجة وهتكمّل.', 'كل صفحة بتقرّبك لهدفك.', 'مش لازم تخلّص كل حاجة، المهم تبدأ.', 'عشر دقايق مذاكرة بتفرق.'];
  const msg = $('.smsg', s); msg.textContent = TIPS[Math.floor(Math.random() * TIPS.length)];
  ready.then(() => {
    const l = S.files.filter(f => f.opened).sort((a, b) => b.opened - a.opened)[0];
    if (l && !finished(l)) msg.textContent = `كمّل «${l.name}»` + (l.kind === 'pdf' && l.total ? ` من صفحة ${l.pos}` : '');
  });
  let gone = false;
  const out = () => { if (gone) return; gone = true; s.classList.add('out'); setTimeout(() => s.remove(), 600); };
  s.addEventListener('click', out);
  document.addEventListener('keydown', out, { once: true });
  setTimeout(out, matchMedia('(prefers-reduced-motion: reduce)').matches ? 900 : 3000);
})();
/* ---------- PWA: install button, offline status, service worker ---------- */
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; $('#installBtn').hidden = false; });
window.addEventListener('appinstalled', () => { $('#installBtn').hidden = true; });
$('#installBtn').addEventListener('click', async () => {
  if (!deferredInstall) return;
  deferredInstall.prompt();
  await deferredInstall.userChoice.catch(() => {});
  deferredInstall = null; $('#installBtn').hidden = true;
});
const showNet = () => { $('#net').textContent = navigator.onLine ? '' : 'أنت تعمل بدون إنترنت، وكل شيء يعمل عادي.'; };
window.addEventListener('online', showNet); window.addEventListener('offline', showNet); showNet();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
