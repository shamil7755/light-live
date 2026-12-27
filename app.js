'use strict';
const VERSION = 12; // менять вместе с CACHE в sw.js
/* ===== утилиты ===== */
const $ = s => document.querySelector(s);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const S = {
  get(k, d) { try { const v = localStorage.getItem('ll_' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('ll_' + k, JSON.stringify(v)); } catch {} }
};
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
/* значок из набора в index.html */
const icon = n => `<svg class="i"><use href="#i-${n}"/></svg>`;
const cfg = {
  screenLvl: S.get('screenLvl', 1), sound: S.get('sound', true), master: S.get('master', 1),
  screenColor: S.get('screenColor', '#ffffff'), target: S.get('target', isIOS ? 'screen' : 'both'),
  timer: S.get('timer', 0), vibrate: S.get('vibrate', true), favs: S.get('favs', []),
  last: S.get('last', null), params: S.get('params', {}), speeds: S.get('speeds', {}), uses: S.get('uses', {})
};
const save = k => S.set(k, cfg[k]);
let toastT;
function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms); }
function noise(x) { const i = Math.floor(x), f = x - i, h = n => { n = Math.sin(n * 127.1 + 311.7) * 43758.5453; return n - Math.floor(n); }, u = f * f * (3 - 2 * f); return h(i) * (1 - u) + h(i + 1) * u; }

/* ===== вспышка камеры ===== */
const Torch = {
  track: null, stream: null, supported: null, on: false, busy: false, want: false, level: 0, bad: 0, err: null, gen: 0, pending: null,
  hasTorch(t) { try { return !!(t && t.getCapabilities && t.getCapabilities().torch); } catch { return false; } },
  /* камера открывается не сразу. Все, кто ждёт, получают один и тот же запрос; если за это время нажали «выключить»
     (release увеличил gen), открывшуюся камеру сразу закрываем — иначе она осталась бы гореть без хозяина */
  init() {
    if (this.track) return Promise.resolve(true);
    if (!this.pending) { const p = this.pending = this.open(this.gen).finally(() => { if (this.pending === p) this.pending = null; }); }
    return this.pending;
  },
  async open(gen) {
    const late = s => { if (gen === this.gen) return false; s?.getTracks().forEach(x => x.stop()); return true; };
    if (!navigator.mediaDevices?.getUserMedia) return this.fail('none');
    try {
      let s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } } });
      if (late(s)) return false;
      let t = s.getVideoTracks()[0];
      if (!this.hasTorch(t)) {
        // иногда вспышка привязана к другой задней камере — перебираем
        s.getTracks().forEach(x => x.stop()); t = null;
        const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
        for (const d of devs.reverse()) {
          try {
            s = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: d.deviceId } } });
            if (late(s)) return false;
            const tt = s.getVideoTracks()[0];
            if (this.hasTorch(tt)) { t = tt; break; }
            s.getTracks().forEach(x => x.stop());
          } catch {}
        }
      }
      if (late(t && s)) return false;
      if (!t) return this.fail('none');
      this.stream = s; this.track = t; this.supported = true; this.on = false; this.bad = 0; this.err = null;
      if (isIOS) S.set('torchOk', true);
      return true;
    } catch (e) { return gen === this.gen && this.fail(e.name); }
  },
  fail(why) { this.supported = false; this.err = why; if (isIOS) S.set('torchOk', false); return false; },
  /* на iPhone вспышка сайтам доступна только с iOS 17.5: пока она хоть раз не включилась, в режимах её не предлагаем */
  unusable() { return this.supported === false || (this.supported == null && isIOS && S.get('torchOk', null) !== true); },
  /* камера есть, а вспышку включить не даёт */
  refuse() {
    this.fail('refused'); this.release();
    if (active === 'torch') stopAll(); else if (active === 'mode' && Engine.useTorch) { Engine.useTorch = false; Engine.useScreen = true; }
    torchFail();
  },
  async apply(v) {
    this.want = v;
    if (!this.track || this.busy || v === this.on) return;
    this.busy = true;
    let ok = true; const tr = this.track;
    try { await tr.applyConstraints({ advanced: [{ torch: v }] }); if (tr === this.track) { this.on = v; this.bad = 0; } } catch { ok = false; }
    this.busy = false;
    if (tr === this.track && !ok && ++this.bad >= 3) { this.refuse(); return; }
    if (this.track && this.want !== this.on) this.apply(this.want);
  },
  /* браузер умеет только вкл/выкл вспышки, яркость не задаётся: горит, если уровень выше порога режима (см. probe) */
  setLevel(l, thr = .03) {
    this.level = clamp(l);
    if (this.track) this.apply(this.level > thr);
  },
  /* вернулись в приложение: система могла погасить вспышку или отобрать камеру */
  async revive() {
    if (!this.track) return;
    const want = this.want;
    if (this.track.readyState === 'ended') { this.release(); if (!(await this.init())) return; }
    this.on = null; this.apply(want);
  },
  release() {
    this.gen++; this.pending = null; this.level = 0; this.want = false;
    if (this.track) { try { this.track.applyConstraints({ advanced: [{ torch: false }] }).catch(() => {}); } catch {} }
    this.stream?.getTracks().forEach(t => t.stop());
    this.track = null; this.stream = null; this.on = false;
  }
};

/* ===== не гасить экран ===== */
/* нужно ли держать экран, решаем каждый раз заново: горит свет, работает камера или ждёт будильник.
   Запросы идут строго по одному, поэтому блокировка не теряется и не остаётся лишней */
let wl = null, wlBusy = false, wlAgain = false;
const needWake = () => !!(active || Rx.stream || !$('#waitBox').hidden);
async function wake() {
  if (!('wakeLock' in navigator)) return;
  if (wlBusy) { wlAgain = true; return; }
  wlBusy = true;
  do {
    wlAgain = false;
    try {
      if (needWake()) { if (!wl && document.visibilityState === 'visible') { const s = await navigator.wakeLock.request('screen'); wl = s; s.addEventListener('release', () => { if (wl === s) wl = null; }); } }
      else if (wl) { const s = wl; wl = null; await s.release(); }
    } catch {}
  } while (wlAgain);
  wlBusy = false;
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  wake(); Torch.revive();
  if (Rx.stream) $('#rxVideo').play?.()?.catch(() => {});
});

/* ===== звук: писк Морзе вместе со светом и сигнал будильника ===== */
const Tone = {
  ctx: null, osc: null, g: null, on: false, idle: 0,
  /* браузер разрешает звук только по касанию, поэтому вызывается сразу из обработчика нажатия */
  unlock() {
    clearTimeout(this.idle);
    try {
      if (navigator.audioSession) navigator.audioSession.type = 'playback'; // iPhone: звучать и при выключенном звонке
      if (!this.ctx) {
        const c = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
        this.osc = c.createOscillator(); this.g = c.createGain(); this.g.gain.value = 0;
        this.osc.connect(this.g).connect(c.destination); this.osc.start();
      }
      if (this.ctx.state !== 'running') this.ctx.resume()?.catch?.(() => {});
    } catch {}
  },
  /* фронты сглажены за несколько миллисекунд, иначе динамик щёлкает */
  set(on, vol = .35, hz = 650) {
    if (!this.g || on === this.on) return;
    this.on = on; const t = this.ctx.currentTime;
    if (on) this.osc.frequency.setValueAtTime(hz, t);
    this.g.gain.setTargetAtTime(on ? vol : 0, t, .004);
  },
  off() {
    if (!this.ctx) return;
    this.set(false); clearTimeout(this.idle);
    this.idle = setTimeout(() => { this.ctx.suspend?.()?.catch?.(() => {}); if (navigator.audioSession) navigator.audioSession.type = 'auto'; }, 300);
  }
};

/* ===== азбука Морзе ===== */
const M_LAT = { A:'.-',B:'-...',C:'-.-.',D:'-..',E:'.',F:'..-.',G:'--.',H:'....',I:'..',J:'.---',K:'-.-',L:'.-..',M:'--',N:'-.',O:'---',P:'.--.',Q:'--.-',R:'.-.',S:'...',T:'-',U:'..-',V:'...-',W:'.--',X:'-..-',Y:'-.--',Z:'--..' };
const M_CYR = { 'А':'.-','Б':'-...','В':'.--','Г':'--.','Д':'-..','Е':'.','Ж':'...-','З':'--..','И':'..','Й':'.---','К':'-.-','Л':'.-..','М':'--','Н':'-.','О':'---','П':'.--.','Р':'.-.','С':'...','Т':'-','У':'..-','Ф':'..-.','Х':'....','Ц':'-.-.','Ч':'---.','Ш':'----','Щ':'--.-','Ъ':'--.--','Ы':'-.--','Ь':'-..-','Э':'..-..','Ю':'..--','Я':'.-.-' };
const M_NUM = { '0':'-----','1':'.----','2':'..---','3':'...--','4':'....-','5':'.....','6':'-....','7':'--...','8':'---..','9':'----.',
  '.':'.-.-.-',',':'--..--','?':'..--..','!':'-.-.--','/':'-..-.','@':'.--.-.','-':'-....-',
  ':':'---...',';':'-.-.-.','=':'-...-','+':'.-.-.','"':'.-..-.',"'":'.----.','(':'-.--.',')':'-.--.-','&':'.-...' };
/* в русской азбуке Морзе часть знаков препинания своя */
const M_NUM_RU = { ...M_NUM, '.': '......', ',': '.-.-.-', '!': '--..--', '(': '-.--.-' };
const MORSE = { ...M_LAT, ...M_CYR, 'Ё': '.', ...M_NUM };
/* буквы, которых в азбуке нет, заменяем похожими: ə → E, ş → S, é → E… Остальное (эмодзи) передать нельзя */
const LETTER_LIKE = { 'Ə': 'E', 'İ': 'I', 'Ø': 'O', 'Ł': 'L', 'Đ': 'D', 'Æ': 'AE', 'Œ': 'OE', 'І': 'I', 'Ї': 'I', 'Є': 'Е', 'Ґ': 'Г', 'Ў': 'У', '«': '"', '»': '"', '“': '"', '”': '"', '„': '"', '’': "'", '‘': "'", '—': '-', '–': '-', '…': '...' };
function sendable(text, has = c => c in MORSE) {
  let out = ''; const lost = [];
  for (const ch of String(text).toUpperCase().normalize('NFC')) {
    if (/\s/.test(ch)) { out += ' '; continue; }
    if (has(ch)) { out += ch; continue; }
    const like = LETTER_LIKE[ch] || ch.normalize('NFD').replace(/[\u0300-\u036f]/g, ''), ok = [...like].filter(has).join('');
    if (ok) out += ok; else if (!/[\uFE0F\u200D]/.test(ch)) lost.push(ch);
  }
  return { out: out.replace(/ +/g, ' ').trim(), lost };
}
const invert = (...ms) => { const r = {}; for (const m of ms) for (const [k, v] of Object.entries(m)) if (!(v in r)) r[v] = k; return r; };
const DEC = { ru: invert(M_CYR, M_NUM_RU, M_NUM), en: invert(M_LAT, M_NUM) };
DEC.ru['...---...'] = DEC.en['...---...'] = 'SOS'; // SOS передаётся слитно, без пауз между буквами
const decodeCode = (c, lang) => DEC[lang][c] || (c ? '?' : '');
const pretty = c => c.replace(/\./g, '·').replace(/-/g, '–');
/* элементы последовательности: [яркость, длительность в единицах, подпись] */
function codeItems(code, label = '') {
  const out = [];
  for (const ch of code) {
    if (ch === '.') out.push([1, 1, label], [0, 1, label]);
    else if (ch === '-') out.push([1, 3, label], [0, 1, label]);
    else out.push([0, 3, label]);
  }
  out.push([0, 6, label]);
  return out;
}
function morseItems(text) {
  const out = [];
  const txt = sendable(text).out, cyr = /[А-ЯЁ]/.test(txt);
  for (const ch of txt) {
    if (ch === ' ') { out.push([0, 4, ' ']); continue; }
    const c = cyr && M_NUM_RU[ch] || MORSE[ch]; if (!c) continue;
    const lab = ch + '\n' + pretty(c);
    for (const s of c) out.push([1, s === '.' ? 1 : 3, lab], [0, 1, lab]);
    out.push([0, 2, lab]);
  }
  out.push([0, 4, '']); // итого 7 единиц после последней буквы — стандартная пауза между словами
  return out;
}
function seq(items, unit) {
  const total = items.reduce((a, b) => a + b[1], 0) || 1;
  return t => {
    let x = (t * 1000 / unit) % total;
    for (const it of items) { if (x < it[1]) return { l: it[0], label: it[2] }; x -= it[1]; }
    return { l: 0 };
  };
}
const U = 200; // единица Морзе, мс
const seqMode = (items, unit) => ({ init: st => st.f = seq(items, unit), f: (t, st) => st.f(t) });

/* ===== режимы ===== */
const MODES = [
  // Сигналы
  { id: 'sos', cat: 'Сигналы', ic: '🆘', name: 'SOS', desc: '··· ––– ··· — международный сигнал бедствия',
    init: st => st.f = seq(codeItems('...---...', 'SOS'), U), f: (t, st) => st.f(t) },
  { id: 'morse', cat: 'Сигналы', ic: '📡', name: 'Морзе: свой текст', desc: 'Напишите текст — он передастся азбукой Морзе',
    param: { key: 'text', type: 'text', label: 'Текст (рус/англ/цифры)', def: 'ПРИВЕТ' },
    init: (st, p) => st.f = seq(morseItems(p.text), U), f: (t, st) => st.f(t) },
  { id: 'help', cat: 'Сигналы', ic: '🙏', name: 'ПОМОГИТЕ', desc: 'Слово «помогите» азбукой Морзе, по-русски', ...seqMode(morseItems('ПОМОГИТЕ'), U) },
  { id: 'ok', cat: 'Сигналы', ic: '👌', name: 'OK', desc: '«Всё в порядке» азбукой Морзе', ...seqMode(morseItems('OK'), U) },
  { id: 'here', cat: 'Сигналы', ic: '📍', name: 'Я здесь', desc: 'Две короткие вспышки каждые 3 сек — чтобы вас заметили и нашли',
    ...seqMode([[1, 1], [0, 1.5], [1, 1], [0, 26.5]], 100) },
  { id: 'three', cat: 'Сигналы', ic: '⛰️', name: 'Три сигнала', desc: 'Три вспышки и пауза — сигнал «нужна помощь» в горах и походах',
    ...seqMode([[1, 5, '1'], [0, 5, '1'], [1, 5, '2'], [0, 5, '2'], [1, 5, '3'], [0, 30, '']], 100) },
  { id: 'beacon', cat: 'Сигналы', ic: '🗼', name: 'Маяк', desc: 'Одна вспышка раз в 5 сек — экономно и видно издалека', ...seqMode([[1, 2], [0, 48]], 100) },
  { id: 'strobe', cat: 'Сигналы', ic: '⚡', name: 'Стробоскоп', desc: 'Частые вспышки, частота настраивается',
    param: { key: 'hz', type: 'range', label: 'Частота', min: 1, max: 15, step: 1, def: 3, unit: ' Гц' },
    f: (t, st, p) => ({ l: (t * p.hz % 1) < .5 ? 1 : 0 }) },
  { id: 'bike', cat: 'Сигналы', ic: '🚲', name: 'Велофонарь', desc: 'Двойные вспышки, как у велофары — вас видно на дороге', ...seqMode([[1, .7], [0, .8], [1, .7], [0, 7.8]], 100) },
  { id: 'custom', cat: 'Сигналы', ic: '✍️', name: 'Свой ритм', desc: 'Свой рисунок: точка — короткая вспышка, тире — длинная',
    param: { key: 'pat', type: 'text', label: 'Ритм: «.» коротко, «-» длинно, пробел — пауза', def: '.-.- --  ...' },
    init: (st, p) => st.f = seq(codeItems(p.pat || '.', pretty(p.pat || '.')), U), f: (t, st) => st.f(t) },

  // Эффекты
  { id: 'breath', cat: 'Эффекты', ic: '🌬️', name: 'Дыхание', desc: 'Плавный подъём яркости и затухание',
    param: { key: 'per', type: 'range', label: 'Длина вдоха-выдоха', min: 2, max: 12, step: 1, def: 4, unit: ' сек' },
    f: (t, st, p) => ({ l: (1 - Math.cos(t * 2 * Math.PI / p.per)) / 2 }) },
  { id: 'heart', cat: 'Эффекты', ic: '❤️', name: 'Пульс', desc: 'Свет бьётся как сердце: тук-тук… пауза',
    param: { key: 'bpm', type: 'range', label: 'Пульс', min: 40, max: 180, step: 5, def: 70, unit: ' уд/мин' },
    f: (t, st, p) => { const x = (t * p.bpm / 60) % 1; return { l: Math.max(Math.exp(-(((x - .06) / .04) ** 2)), .75 * Math.exp(-(((x - .28) / .05) ** 2))), c: '#ff2d55' }; } },
  { id: 'candle', cat: 'Эффекты', ic: '🕯️', name: 'Свеча', desc: 'Живое тёплое мерцание',
    f: t => ({ l: .45 + .55 * noise(t * 5) * (.6 + .4 * noise(t * 13 + 7)), c: '#ffb35c' }) },
  { id: 'fire', cat: 'Эффекты', ic: '🔥', name: 'Костёр', desc: 'Пляшущий огонь',
    f: t => { const n = noise(t * 8) * .6 + noise(t * 3.1 + 5) * .4; return { l: .3 + .7 * n, c: `hsl(${12 + n * 28},100%,${42 + n * 14}%)` }; } },
  { id: 'storm', cat: 'Эффекты', ic: '🌩️', name: 'Гроза', desc: 'Молнии в случайные моменты',
    f: (t, st) => {
      if (st.next == null) { st.next = t + .8; st.fl = []; }
      if (t >= st.next) {
        st.fl = []; let x = t; const n = 1 + Math.floor(Math.random() * 3);
        for (let i = 0; i < n; i++) { const d = .05 + Math.random() * .12; st.fl.push([x, x + d]); x += d + .06 + Math.random() * .15; }
        st.next = x + 1.5 + Math.random() * 5;
      }
      return { l: st.fl.some(([a, b]) => t >= a && t < b) ? 1 : 0, c: '#dfe7ff' };
    } },
  { id: 'police', cat: 'Эффекты', ic: '🚓', name: 'Полиция', desc: 'Красный и синий по очереди',
    f: t => { const x = t % 1, y = x % .5; return { l: (y < .08 || (y > .14 && y < .22)) ? 1 : 0, c: x < .5 ? '#ff1a1a' : '#1a4dff' }; } },
  { id: 'amb', cat: 'Эффекты', ic: '🚨', name: 'Аварийка', desc: 'Оранжевое мигание, как аварийка у машины',
    f: t => ({ l: (t % 1) < .45 ? 1 : 0, c: '#ff9500' }) },
  { id: 'disco', cat: 'Эффекты', ic: '🪩', name: 'Дискотека', desc: 'Случайные цвета вспыхивают в ритм музыки',
    param: { key: 'bpm', type: 'range', label: 'Темп', min: 60, max: 180, step: 5, def: 120, unit: ' BPM' },
    f: (t, st, p) => { const b = t * p.bpm / 60, i = Math.floor(b); if (st.i !== i) { st.i = i; st.h = Math.random() * 360; } return { l: (b % 1) < .6 ? 1 : 0, c: `hsl(${st.h},100%,55%)` }; } },
  { id: 'rainbow', cat: 'Эффекты', ic: '🌈', name: 'Радуга', desc: 'Цвета радуги плавно сменяют друг друга',
    f: t => ({ l: 1, c: `hsl(${(t * 40) % 360},100%,55%)` }) },
  { id: 'mic', cat: 'Эффекты', ic: '🎵', name: 'Цветомузыка', desc: 'Мигает в такт музыке рядом (нужен микрофон)', noSpeed: true,
    param: { key: 'sens', type: 'range', label: 'Чувствительность', min: 1, max: 10, step: 1, def: 5, unit: '' },
    async init(st) {
      st.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      st.ctx = new (window.AudioContext || window.webkitAudioContext)();
      const src = st.ctx.createMediaStreamSource(st.stream);
      st.an = st.ctx.createAnalyser(); st.an.fftSize = 512; src.connect(st.an);
      st.buf = new Float32Array(st.an.fftSize); st.v = 0; st.peak = .05;
    },
    f: (t, st, p) => {
      st.an.getFloatTimeDomainData(st.buf);
      let s = 0; for (const x of st.buf) s += x * x;
      const rms = Math.sqrt(s / st.buf.length);
      st.peak = Math.max(rms, st.peak * .995, .01);
      const v = clamp((rms / st.peak) ** (11 - p.sens) * 1.1);
      st.v = v > st.v ? v : st.v * .85;
      return { l: st.v, c: `hsl(${(t * 30 + st.v * 120) % 360},100%,55%)` };
    },
    stop: st => { st.stream?.getTracks().forEach(t => t.stop()); st.ctx?.close(); } },

  // Полезное
  { id: 'sunrise', cat: 'Полезное', ic: '🌅', name: 'Рассвет', desc: 'Свет медленно разгорается — мягко будит утром', screenOnly: true, noSpeed: true, long: true,
    param: { key: 'min', type: 'range', label: 'Длительность', min: 1, max: 30, step: 1, def: 10, unit: ' мин' },
    f: (t, st, p, rt) => { const k = clamp(rt / (p.min * 60)); return { l: .02 + .98 * k * k, c: `hsl(${10 + k * 35},100%,${45 + k * 55}%)`, label: Math.round(k * 100) + '%' }; } },
  { id: 'sunset', cat: 'Полезное', ic: '🌇', name: 'Закат', desc: 'Свет медленно гаснет и выключается — помогает уснуть', screenOnly: true, noSpeed: true, long: true,
    param: { key: 'min', type: 'range', label: 'Длительность', min: 1, max: 30, step: 1, def: 10, unit: ' мин' },
    f: (t, st, p, rt) => { const k = 1 - rt / (p.min * 60); if (k <= 0) return { l: 0, done: true }; return { l: k * k, c: `hsl(${15 + k * 25},100%,${40 + k * 25}%)` }; } },
  { id: 'night', cat: 'Полезное', ic: '🔴', name: 'Ночной красный', desc: 'Тусклый красный: глаза не отвыкают от темноты', screenOnly: true, noSpeed: true,
    f: () => ({ l: .3, c: '#ff0000' }) },
  { id: 'ticker', cat: 'Полезное', ic: '🪧', name: 'Бегущая строка', desc: 'Ваш текст огромными буквами через весь экран', screenOnly: true, ticker: true,
    param: { key: 'text', type: 'text', label: 'Текст', def: 'ПРИВЕТ!' }, f: () => ({ l: 0 }) },
  { id: 'metro', cat: 'Полезное', ic: '🎼', name: 'Метроном', desc: 'Вспышка на каждый удар, первый удар — красный', noSpeed: true,
    param: { key: 'bpm', type: 'range', label: 'Темп', min: 30, max: 240, step: 2, def: 100, unit: ' BPM' },
    f: (t, st, p) => { const b = t * p.bpm / 60, beat = Math.floor(b) % 4; return { l: (b % 1) < .12 ? 1 : 0, c: beat === 0 ? '#ff2d55' : '#ffffff', label: String(beat + 1) }; } },
];
/* ===== генератор дополнительных режимов ===== */
const hex2rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const rgb2hex = a => '#' + a.map(v => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('');
const mix = (a, b, k) => { const x = hex2rgb(a), y = hex2rgb(b); return rgb2hex(x.map((v, i) => v + (y[i] - v) * k)); };
const smooth = x => (1 - Math.cos(x * Math.PI)) / 2;
/* плавно по кругу через список цветов */
const cycleColors = (cols, per) => t => { const x = (t / per) % cols.length, i = Math.floor(x); return mix(cols[i], cols[(i + 1) % cols.length], smooth(x - i)); };
const PALETTE = [['Белый', '#ffffff'], ['Тёплый белый', '#ffd9a0'], ['Холодный белый', '#dcecff'], ['Красный', '#ff1a1a'], ['Оранжевый', '#ff8a00'],
  ['Жёлтый', '#ffe600'], ['Лайм', '#a8ff00'], ['Зелёный', '#00ff4c'], ['Бирюзовый', '#00ffd0'], ['Голубой', '#00c8ff'], ['Синий', '#1a4dff'],
  ['Фиолетовый', '#8a2bff'], ['Пурпурный', '#ff00ff'], ['Розовый', '#ff5fa8'], ['Коралловый', '#ff6f50'], ['Мятный', '#7dffc0'],
  ['Лавандовый', '#b9a2ff'], ['Персиковый', '#ffb38a'], ['Золотой', '#ffc42a'], ['Небесный', '#87cfff']];
const COLOR_NAMES = Object.fromEntries([["#ff5e00","оранжевый"],["#ff007b","малиновый"],["#7b2bff","фиолетовый"],["#0033ff","синий"],["#00c8ff","голубой"],["#00ffb3","бирюзовый"],["#0b6b1f","тёмно-зелёный"],["#5cff3a","зелёный"],["#c8ff70","салатовый"],["#ff1a00","красный"],["#ff8a00","оранжевый"],["#ffcc00","жёлтый"],["#00ff9d","изумрудный"],["#8a2bff","фиолетовый"],["#ff00ff","пурпурный"],["#00ffff","бирюзовый"],["#ffb7d5","нежно-розовый"],["#ffffff","белый"],["#ff6fa8","розовый"],["#dcecff","холодный белый"],["#87cfff","небесный"],["#a8ff00","лайм"],["#00ff4c","зелёный"],["#e6ff00","лимонный"],["#ff6a00","оранжевый"],["#7b00ff","фиолетовый"],["#ff1a1a","красный"],["#00c853","зелёный"],["#ffd700","золотой"],["#1a0066","тёмно-синий"],["#ff00aa","малиновый"],["#ffcc80","песочный"],["#ff8a50","терракотовый"],["#ffe0a0","кремовый"],["#000a40","глубокий синий"],["#0044aa","синий"],["#ff5fa8","розовый"],["#7dffc0","мятный"],["#b9a2ff","лавандовый"],["#ff3300","огненный"],["#ffb38a","персиковый"],["#ff6f50","коралловый"],["#e8dcff","светлая лаванда"],["#ffe600","жёлтый"],["#1a4dff","синий"],["#8b0020","бордовый"],["#ff1a4a","вишнёвый"],["#2b0066","тёмно-фиолетовый"]]);
const colorList = cols => { const n = [...new Set(cols.map(c => COLOR_NAMES[c]).filter(Boolean))]; return n.length ? 'Плавно: ' + n.join(' → ') : 'Плавный перелив цветов'; };
const dot = c => `<i class="cdot" style="background:${c}"></i>`;

// RGB и свой цвет
MODES.push(
  { id: 'rgb', cat: 'Цвета', ic: '🎨', name: 'RGB-перелив', desc: 'Красный, зелёный, синий плавно перетекают друг в друга',
    param: { key: 'per', type: 'range', label: 'Время на цвет', min: 1, max: 10, step: 1, def: 3, unit: ' сек' },
    f: (t, st, p) => ({ l: 1, c: cycleColors(['#ff0000', '#00ff00', '#0000ff'], p.per)(t) }) },
  { id: 'rgbstep', cat: 'Цвета', ic: '🟥', name: 'RGB по очереди', desc: 'Красный, зелёный, синий — резко сменяются',
    param: { key: 'per', type: 'range', label: 'Смена каждые', min: .2, max: 3, step: .1, def: 1, unit: ' сек' },
    f: (t, st, p) => ({ l: 1, c: ['#ff0000', '#00ff00', '#0000ff'][Math.floor(t / p.per) % 3] }) },
  { id: 'mycolor', cat: 'Цвета', ic: '🖌️', name: 'Свой цвет', desc: 'Ровный свет любого цвета из палитры', screenOnly: true, noSpeed: true,
    param: { key: 'c', type: 'color', label: 'Цвет', def: '#00e5ff' }, f: (t, st, p) => ({ l: 1, c: p.c }) },
  { id: 'mybreath', cat: 'Цвета', ic: '🫧', name: 'Свой цвет: дыхание', desc: 'Ваш цвет плавно разгорается и гаснет',
    param: { key: 'c', type: 'color', label: 'Цвет', def: '#ff00aa' }, f: (t, st, p) => ({ l: smooth((t / 3) % 2 > 1 ? 2 - (t / 3) % 2 : (t / 3) % 2), c: p.c }) },
  { id: 'mystrobe', cat: 'Цвета', ic: '💥', name: 'Свой цвет: стробоскоп', desc: 'Частые вспышки вашим цветом',
    param: { key: 'c', type: 'color', label: 'Цвет', def: '#00ff66' }, f: (t, st, p) => ({ l: (t * 6 % 1) < .5 ? 1 : 0, c: p.c }) },
);
// Цвета: постоянный свет
PALETTE.forEach(([n, c], i) => MODES.push({ id: 'sol' + i, cat: 'Цвета', ic: dot(c), name: n, desc: 'Ровный свет этого цвета', screenOnly: true, noSpeed: true, f: () => ({ l: 1, c }) }));
// Дыхание цветом
PALETTE.forEach(([n, c], i) => MODES.push({ id: 'br' + i, cat: 'Дыхание', ic: dot(c), name: 'Дыхание: ' + n.toLowerCase(), desc: 'Плавный подъём и затухание',
  f: t => ({ l: (1 - Math.cos(t * Math.PI / 2)) / 2, c }) }));
// Цветной стробоскоп
[['Белый', '#ffffff'], ['Красный', '#ff1a1a'], ['Синий', '#1a4dff'], ['Зелёный', '#00ff4c'], ['Жёлтый', '#ffe600'], ['Фиолетовый', '#8a2bff'],
 ['Голубой', '#00c8ff'], ['Розовый', '#ff5fa8'], ['Оранжевый', '#ff8a00'], ['Случайный', null]].forEach(([n, c], i) => MODES.push({
  id: 'stc' + i, cat: 'Стробоскопы', ic: c ? dot(c) : '🎲', name: 'Строб: ' + n.toLowerCase(), desc: 'Частые вспышки этим цветом',
  param: { key: 'hz', type: 'range', label: 'Частота', min: 1, max: 15, step: 1, def: 3, unit: ' Гц' },
  f: (t, st, p) => { const k = t * p.hz, j = Math.floor(k); if (!c && st.j !== j) { st.j = j; st.h = Math.random() * 360; } return { l: (k % 1) < .5 ? 1 : 0, c: c || `hsl(${st.h},100%,55%)` }; } }));
// Переливы двух-трёх цветов
[['Закат', ['#ff5e00', '#ff007b', '#7b2bff']], ['Океан', ['#0033ff', '#00c8ff', '#00ffb3']], ['Лес', ['#0b6b1f', '#5cff3a', '#c8ff70']],
 ['Лава', ['#ff1a00', '#ff8a00', '#ffcc00']], ['Северное сияние', ['#00ff9d', '#00b3ff', '#8a2bff', '#00ff9d']], ['Неон', ['#ff00ff', '#00ffff']],
 ['Сакура', ['#ffb7d5', '#ffffff', '#ff6fa8']], ['Лёд', ['#dcecff', '#87cfff', '#ffffff']], ['Токсик', ['#a8ff00', '#00ff4c', '#e6ff00']],
 ['Хэллоуин', ['#ff6a00', '#7b00ff']], ['Новый год', ['#ff1a1a', '#00c853', '#ffd700']], ['Космос', ['#1a0066', '#8a2bff', '#ff00aa', '#00c8ff']],
 ['Пустыня', ['#ffcc80', '#ff8a50', '#ffe0a0']], ['Глубина', ['#000a40', '#0044aa', '#00c8ff']], ['Конфета', ['#ff5fa8', '#7dffc0', '#b9a2ff']],
 ['Огонь и лёд', ['#ff3300', '#00c8ff']], ['Персик', ['#ffb38a', '#ff6f50']], ['Лаванда', ['#b9a2ff', '#e8dcff']], ['Солнце', ['#ffe600', '#ffffff', '#ff8a00']],
 ['Ночной город', ['#ff00aa', '#1a4dff', '#ff8a00']], ['Мята', ['#7dffc0', '#ffffff']], ['Флаг РФ', ['#ffffff', '#1a4dff', '#ff1a1a']],
 ['Вишня', ['#8b0020', '#ff1a4a']], ['Тропики', ['#00ffd0', '#ffe600', '#ff5fa8']], ['Галактика', ['#2b0066', '#ff00ff', '#00ffff', '#ffffff']]]
  .forEach(([n, cols], i) => MODES.push({ id: 'gr' + i, cat: 'Переливы', ic: dot(cols[0]), name: n, desc: colorList(cols),
    f: t => ({ l: 1, c: cycleColors(cols, 2.5)(t) }) }));
// Мигалки
[['Полиция: красный-белый', '#ff1a1a', '#ffffff'], ['Полиция: синий-белый', '#1a4dff', '#ffffff'], ['Пожарная', '#ff1a1a', '#ff1a1a'],
 ['Скорая: синяя', '#1a4dff', '#1a4dff'], ['Спецтехника: жёлтая', '#ffb300', '#ffb300'], ['Зелёный маячок', '#00ff4c', '#00ff4c'],
 ['США: красно-синяя', '#ff1a1a', '#1a4dff'], ['Фиолетовая мигалка', '#8a2bff', '#ff00ff']].forEach(([n, a, b], i) => MODES.push({
  id: 'sir' + i, cat: 'Мигалки', ic: '🚨', name: n, desc: 'Двойные вспышки двух цветов по очереди',
  f: t => { const x = t % 1, y = x % .5; return { l: (y < .08 || (y > .14 && y < .22)) ? 1 : 0, c: x < .5 ? a : b }; } }));
MODES.push({ id: 'traffic', cat: 'Мигалки', ic: '🚦', name: 'Светофор', desc: 'Зелёный, жёлтый, красный — как настоящий', screenOnly: true,
  f: t => { const x = t % 12; return x < 5 ? { l: 1, c: '#00e04c', label: 'ИДИ' } : x < 6.5 ? { l: (x * 2 % 1) < .5 ? 1 : 0, c: '#00e04c' } : x < 8 ? { l: 1, c: '#ffcc00' } : { l: 1, c: '#ff1a1a', label: 'СТОЙ' }; } });
// Ритмы
const rhythm = (id, ic, name, desc, f) => MODES.push({ id, cat: 'Ритмы', ic, name, desc, f });
rhythm('dbl', '✌️', 'Двойная вспышка', 'Две вспышки, затем пауза', seq([[1, 1], [0, 1], [1, 1], [0, 7]], 100));
rhythm('tri', '🔱', 'Тройная вспышка', 'Три вспышки, затем пауза', seq([[1, 1], [0, 1], [1, 1], [0, 1], [1, 1], [0, 7]], 100));
rhythm('quad', '🍀', 'Четыре вспышки', 'Четыре вспышки, затем пауза', seq([[1, 1], [0, 1], [1, 1], [0, 1], [1, 1], [0, 1], [1, 1], [0, 8]], 100));
rhythm('slowblink', '🐢', 'Медленное мигание', 'Секунда свет, секунда темно', t => ({ l: (t % 2) < 1 ? 1 : 0 }));
rhythm('fastblink', '🐇', 'Быстрое мигание', '4 раза в секунду', t => ({ l: (t * 4 % 1) < .5 ? 1 : 0 }));
rhythm('saw', '📈', 'Разгорание', 'Свет плавно разгорается и резко гаснет', t => ({ l: t % 2 / 2 }));
rhythm('rsaw', '📉', 'Угасание', 'Свет резко вспыхивает и плавно гаснет', t => ({ l: 1 - t % 2 / 2 }));
rhythm('stairs', '🪜', 'Лесенка', 'Яркость растёт ступеньками', t => ({ l: (Math.floor(t * 2) % 5 + 1) / 5 }));
rhythm('wave', '🌊', 'Волна', 'Яркость мягко колышется, как волны', t => ({ l: .5 + .25 * Math.sin(t * 2) + .25 * Math.sin(t * 3.3) }));
rhythm('fireflies', '✨', 'Светлячки', 'Редкие мягкие зеленоватые огоньки', (t, st) => { if (st.n == null || t > st.n + 1.2) { st.n = t + .5 + Math.random() * 2.5; } const d = t - st.n; return { l: d > 0 && d < 1.2 ? Math.sin(d / 1.2 * Math.PI) : 0, c: '#d6ff5c' }; });
rhythm('flicker', '💡', 'Сломанная лампа', 'Лампа то и дело неровно мигает', (t, st) => ({ l: noise(t * 20) > .25 || noise(t * 3) > .6 ? 1 : .05, c: '#fff4d6' }));
rhythm('glitch', '👾', 'Помехи', 'Резкие сбои, как у сломанного экрана', (t, st) => { const k = Math.floor(t * 12); if (st.k !== k) { st.k = k; st.l = Math.random() < .3 ? 0 : 1; st.c = Math.random() < .2 ? `hsl(${Math.random() * 360},100%,55%)` : '#ffffff'; } return { l: st.l, c: st.c }; });
rhythm('heartfast', '💓', 'Быстрый пульс', 'Сердце бьётся часто, как после бега', t => { const x = (t * 2.2) % 1; return { l: Math.max(Math.exp(-(((x - .06) / .05) ** 2)), .7 * Math.exp(-(((x - .3) / .06) ** 2))), c: '#ff2d55' }; });
rhythm('pingpong', '🏓', 'Пинг-понг', 'Вспышки всё чаще, как скачущий мячик', (() => {
  // каждый следующий отскок на 15% короче, но не чаще 10 в секунду; потом пауза и сначала
  const hits = [0]; for (let d = .8; d >= .1; d *= .85) hits.push(hits[hits.length - 1] + d);
  const T = hits[hits.length - 1] + 1.2; return t => { const x = t % T; return { l: hits.some(h => x >= h && x < h + .05) ? 1 : 0 }; };
})());
rhythm('lighthouse', '🗼', 'Маяк: луч', 'Мягкая вспышка, как от вращающегося маяка', t => ({ l: Math.max(0, Math.cos(t * Math.PI / 2)) ** 8 }));
rhythm('lh2', '⚓', 'Маяк: две вспышки', 'Две вспышки каждые 10 сек', seq([[1, 5], [0, 10], [1, 5], [0, 80]], 100));
rhythm('bounce', '🏀', 'Мячик', 'Вспышки затухают, как прыгающий мяч', t => { const x = t % 4; let y = 0, s = 0; for (let i = 0, d = 1; i < 5; i++, d *= .6) { if (x >= s && x < s + d) { y = Math.sin((x - s) / d * Math.PI) * d; break; } s += d; } return { l: y }; });
rhythm('morsebeat', '🥁', 'Барабан', 'Ритм «бум-бум-ча»', seq([[1, 1], [0, 1], [1, 1], [0, 1], [.5, 2], [0, 2]], 120));
rhythm('dimbright', '🌗', 'Тень и свет', 'Яркость прыгает: 30% → 100% → 30%', t => ({ l: (t % 2) < 1 ? 1 : .3 }));
rhythm('sparkle', '🎇', 'Искры', 'Случайные короткие яркие искры', (t, st) => { const k = Math.floor(t * 15); if (st.k !== k) { st.k = k; st.on = Math.random() < .25; } return { l: st.on ? 1 : 0, c: '#fff1b0' }; });
// Радуга-варианты
[['Радуга: быстрая', 1, 'f'], ['Радуга: медленная', 6, 'f'], ['Радуга: строб', 1.5, 's'], ['Радуга: дыхание', 3, 'b'], ['Радуга: пульс', 2, 'p']]
  .forEach(([n, per, kind], i) => MODES.push({ id: 'rb' + i, cat: 'Переливы', ic: '🌈', name: n, desc: 'Цвета радуги по кругу',
    f: t => { const c = `hsl(${(t / per * 60) % 360},100%,55%)`; const l = kind === 's' ? ((t * 8 % 1) < .5 ? 1 : 0) : kind === 'b' ? (1 - Math.cos(t * Math.PI / 2)) / 2 : kind === 'p' ? Math.exp(-((((t % 1) - .1) / .08) ** 2)) : 1; return { l, c }; } }));
// Полезное свет
[['Свет для чтения', '#ffd9a0', .55, '📖'], ['Селфи-свет', '#fff3e6', 1, '🤳'], ['Мягкий свет для фото', '#ffe8cc', .8, '📸'],
 ['Свет для макияжа', '#fffaf2', 1, '💄'], ['Ночник', '#ff8a3a', .15, '🧸'], ['Кинотеатр (тусклый)', '#ff3a1a', .08, '🎬']]
  .forEach(([n, c, l, ic], i) => MODES.push({ id: 'use' + i, cat: 'Полезное', ic, name: n, desc: `Ровный свет ${Math.round(l * 100)}%`, screenOnly: true, noSpeed: true, f: () => ({ l, c }) }));
MODES.push({ id: 'countdown', cat: 'Полезное', ic: '⏳', name: 'Обратный отсчёт', desc: 'Большие цифры 10…1, в конце — яркая вспышка', screenOnly: true, noSpeed: true,
  f: (t, st, p, rt) => { const r = 10 - Math.floor(rt); if (rt > 11) return { l: 0, done: true }; return r > 0 ? { l: (rt % 1) < .15 ? .4 : 0, c: '#ffffff', label: String(r) } : { l: 1, c: '#ffffff', label: '★' }; } });
// Морзе-фразы
const PHRASE_DESC = { 'SOS SOS': 'Сигнал бедствия дважды подряд', HELP: '«Помогите» по-английски', MAYDAY: '«Терплю бедствие» — международный голосовой сигнал',
  HI: '«Привет» по-английски', HELLO: '«Здравствуйте» по-английски', YES: '«Да» по-английски', NO: '«Нет» по-английски', LOVE: '«Любовь» по-английски',
  'I LOVE YOU': '«Я тебя люблю» по-английски', THANKS: '«Спасибо» по-английски', 'GOOD NIGHT': '«Спокойной ночи» по-английски',
  'CQ CQ': '«Всем, кто слышит» — вызов на связь у радистов', 73: '«Всего наилучшего» — прощание радистов', 88: '«Обнимаю и целую» на языке радистов',
  PARIS: 'Слово, по которому измеряют скорость Морзе', QRZ: '«Кто меня вызывает?» у радистов', ABC: 'Первые буквы английского алфавита',
  'АБВ': 'Первые буквы русского алфавита', 123: 'Цифры 1, 2, 3', '0 1 2 3 4 5 6 7 8 9': 'Все цифры по порядку — для тренировки',
  'АЛФАВИТ А Б В Г Д': 'Первые буквы алфавита — для тренировки', 'ХА ХА': 'Смех', 'ОТБОЙ': 'Конец связи' };
['SOS SOS', 'HELP', 'MAYDAY', 'ПОМОЩЬ', 'СПАСИТЕ', 'ОПАСНО', 'СТОП', 'ДА', 'НЕТ', 'ПРИВЕТ', 'ПОКА', 'СПАСИБО', 'ЛЮБЛЮ', 'ЛЮБЛЮ ТЕБЯ',
 'Я ЗДЕСЬ', 'ИДИ СЮДА', 'ЖДИ', 'ВСЁ ХОРОШО', 'НУЖЕН ВРАЧ', 'ВОДА', 'ЕДА', 'ОГОНЬ', 'БЕГИ', 'ТИХО', 'ДОМОЙ', 'СПОКОЙНОЙ НОЧИ',
 'С ДНЁМ РОЖДЕНИЯ', 'С НОВЫМ ГОДОМ', 'ХА ХА', 'HI', 'HELLO', 'YES', 'NO', 'LOVE', 'I LOVE YOU', 'THANKS', 'CQ CQ', '73', '88',
 'PARIS', 'QRZ', 'ABC', 'АБВ', '123', '0 1 2 3 4 5 6 7 8 9', 'АЛФАВИТ А Б В Г Д', 'ДРУГ', 'ВРАГ БЛИЗКО',
 'ДОБРОЕ УТРО', 'КАК ДЕЛА', 'Я ИДУ', 'ПОЗВОНИ', 'ОТБОЙ', 'GOOD NIGHT']
  .forEach((w, i) => MODES.push({ id: 'mp' + i, cat: 'Морзе-фразы', ic: '📡', name: w, desc: PHRASE_DESC[w] || 'Передаёт эти слова азбукой Морзе',
    ...seqMode(morseItems(w), U) }));

// режимы, которые передают азбуку Морзе (их можно читать приёмником)
for (const m of MODES) if (['sos', 'morse', 'help', 'ok', 'custom'].includes(m.id) || m.id.startsWith('mp')) m.morse = true;
// частота, темп и длительность уже задаются своим ползунком — второй («Скорость») делал бы его числа неправдой
for (const m of MODES) if (m.param?.type === 'range') m.noSpeed = true;
const modeById = id => MODES.find(m => m.id === id);
const CATS = ['Сигналы', 'Морзе-фразы', 'Эффекты', 'Цвета', 'Переливы', 'Дыхание', 'Стробоскопы', 'Мигалки', 'Ритмы', 'Полезное'];
const POPULAR = ['sos', 'morse', 'strobe', 'rgb', 'breath', 'police', 'candle', 'disco', 'here', 'mycolor', 'ticker', 'sunset'];
function paramsOf(m) {
  const p = {}; if (m.param) p[m.param.key] = cfg.params[m.id]?.[m.param.key] ?? m.param.def;
  return p;
}

/* как ведёт себя режим: размах яркости, порог для вспышки (она умеет только вкл/выкл) и сколько вспышек бывает за секунду */
function probe(m, p = paramsOf(m), speed = 1) {
  if (m.stop) return { thr: .5, rate: 9 }; // цветомузыка: заранее не узнать, считаем частой
  if (m.live) return { thr: .5, rate: 0 };
  const st = {}, ls = [], dt = 1 / 60; let lo = 1, hi = 0;
  try { m.init?.(st, p); for (let t = 0; t < 40; t += dt) { const l = clamp((m.f(t, st, p, t) || {}).l ?? 0); ls.push(l); if (l < lo) lo = l; if (l > hi) hi = l; } } catch {}
  if (hi - lo < .3) return { thr: .03, rate: m.id === 'rgbstep' && p.per < .34 ? 1 / p.per : 0 }; // почти ровный свет — вспышка просто горит
  const mid = (lo + hi) / 2, up = [], q = (hi - lo) / 4; let rate = 0, dark = true;
  // вспышка — полный подъём из темноты к свету; дрожание пламени посередине не в счёт
  if (hi - lo > .45) ls.forEach((l, i) => { if (l < lo + q) dark = true; else if (dark && l > hi - q) { dark = false; up.push(i * dt / speed); while (up[0] <= up[up.length - 1] - .95) up.shift(); rate = Math.max(rate, up.length); } });
  return { thr: mid, rate };
}
/* частые вспышки опасны при светочувствительной эпилепсии: безопасным считается не больше трёх в секунду */
const SAFE_RATE = 3;
function guardFlash(rate, go) {
  if (rate <= SAFE_RATE || S.get('flashOk', false)) { go(); return; }
  const b = $('#dlgBody');
  b.innerHTML = `<h2>Осторожно: частые вспышки</h2><p>Мигание чаще трёх раз в секунду может вызвать приступ у людей со светочувствительной эпилепсией. Не направляйте свет в глаза, не включайте рядом с детьми и за рулём.</p><p class="dim">Стало нехорошо — сразу отвернитесь от света.</p>
    <div class="row gap"><button class="btn ghost" data-a="x">Отмена</button><button class="btn" data-a="ok">Понятно, включить</button></div>`;
  b.onclick = e => { const a = e.target.dataset.a; if (!a) return; hideDlg(null); if (a === 'ok') { S.set('flashOk', true); go(); } };
  showDlg();
}
const startMode = m => guardFlash(probe(m, paramsOf(m), m.noSpeed ? 1 : cfg.speeds[m.id] || 1).rate, () => Engine.start(m));

/* ===== общее состояние ===== */
let active = null;  // null | 'torch' | 'screen' | 'mode'
let locked = false, offAt = 0, cdTimer = 0;
const stage = $('#stage'), glow = $('#glow');

function startTimer(min) {
  clearInterval(cdTimer); offAt = min > 0 ? Date.now() + min * 60000 : 0;
  updateCountdown();
  if (offAt) cdTimer = setInterval(() => { if (Date.now() >= offAt) { stopAll(); toast('Выключено по таймеру'); } else updateCountdown(); }, 1000);
}
function updateCountdown() {
  let s = '';
  if (offAt) { const r = Math.max(0, Math.ceil((offAt - Date.now()) / 1000)); s = `Выключится через ${Math.floor(r / 60)}:${String(r % 60).padStart(2, '0')}`; }
  $('#stageCountdown').textContent = s; $('#torchCountdown').textContent = active === 'torch' ? s : '';
}

function stopAll() {
  Engine.stop();
  Torch.release();
  clearInterval(cdTimer); offAt = 0;
  stage.hidden = true; stage.classList.remove('locked', 'idle'); locked = false; $('#lockBtn').innerHTML = icon('unlock');
  glow.style.opacity = 0; Tone.off();
  active = null; wake(); navigator.vibrate?.(0);
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  renderTorch(); updateCountdown();
}

/* ===== жесты: двойной тап, свайп для яркости ===== */
function gestures(el, o) {
  let y0 = null, v0 = 0, moved = false, lastUp = 0, tapT = 0, id = null; const fingers = new Set();
  el.addEventListener('pointerdown', e => {
    if (e.isPrimary) fingers.clear();
    if (e.target.closest('button') || locked && el === stage) return;
    fingers.add(e.pointerId);
    if (fingers.size > 1) { if (y0 != null && moved) o.end?.(); y0 = null; clearTimeout(tapT); lastUp = 0; return; } // два пальца — не тап и не свайп
    id = e.pointerId; y0 = e.clientY; moved = false; v0 = o.get?.() ?? 0;
  });
  el.addEventListener('pointermove', e => {
    if (y0 == null || e.pointerId !== id || !o.set) return;
    const dy = y0 - e.clientY;
    if (!moved && Math.abs(dy) > 12) { moved = true; clearTimeout(tapT); }
    if (moved) o.set(clamp(v0 + dy / (window.innerHeight * .55), .01, 1));
  });
  const up = e => {
    fingers.delete(e.pointerId);
    if (y0 == null || e.pointerId !== id) return;
    y0 = null;
    if (moved) { o.end?.(); return; }
    const now = Date.now();
    if (now - lastUp < 320) { clearTimeout(tapT); lastUp = 0; o.double?.(); }
    else { lastUp = now; tapT = setTimeout(() => o.tap?.(), 320); }
  };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', e => { fingers.delete(e.pointerId); y0 = null; });
}

/* ===== вкладка «Вспышка» ===== */
function renderTorch() {
  const on = active === 'torch';
  $('#torchBtn').classList.toggle('on', on); $('#tab-torch').classList.toggle('lit', on);
  $('#torchBtn').setAttribute('aria-pressed', on);
}
async function toggleTorch() {
  if (active === 'torch') { stopAll(); return; }
  if (Torch.pending) return; // камера уже включается
  stopAll();
  const run = Engine.run, ok = await Torch.init();
  if (run !== Engine.run) return; // пока камера включалась, запустили другое или выключили
  if (!ok) { torchFail(); return; }
  $('#torchHint').innerHTML = TORCH_HINT;
  active = 'torch'; Torch.setLevel(1); wake(); startTimer(cfg.timer); renderTorch();
}
function torchFail() {
  updateTorchInfo();
  const denied = Torch.err === 'NotAllowedError' || Torch.err === 'SecurityError';
  toast(denied ? 'Вспышка недоступна: разрешите сайту доступ к камере' : isIOS ? 'Вспышка не включилась: на iPhone нужен iOS 17.5 или новее. Используйте вкладку «Экран»' : 'Вспышка недоступна: разрешите доступ к камере (нужен Chrome на Android)', 4000);
}
gestures($('#torchArea'), { double: toggleTorch });
$('#torchBtn').addEventListener('click', e => { if (e.detail > 1) return; toggleTorch(); }); // второй тап двойного касания не гасит только что включённое
$('#qSos').onclick = () => startMode(modeById('sos'));
$('#qStrobe').onclick = () => openSheet(modeById('strobe'));
$('#qTimer').onclick = () => pickTimer();
const renderQuick = () => { $('#qTimerV').textContent = cfg.timer ? fmtMin(cfg.timer) : 'Таймер'; $('#qTimer').classList.toggle('on', !!cfg.timer); };

/* ===== вкладка «Экран» ===== */
const COLORS = ['#ffffff', '#ffd9a0', '#dcecff', '#ff2a2a', '#2aff6a', '#3a6bff', '#ff4fd8'];
function renderScreen() {
  $('#orb').style.background = cfg.screenColor;
  $('#orb').style.opacity = .15 + .85 * cfg.screenLvl;
  $('#orb').style.boxShadow = `0 0 ${40 + 80 * cfg.screenLvl}px 10px ${cfg.screenColor}55`;
  $('#screenPct').textContent = Math.round(cfg.screenLvl * 100) + '%';
  document.querySelectorAll('#colors button').forEach(b => b.classList.toggle('sel', b.dataset.c === cfg.screenColor));
  const custom = !COLORS.includes(cfg.screenColor);
  $('#pick').classList.toggle('sel', custom); $('#pickIn').value = cfg.screenColor;
  $('#pick').style.background = custom ? cfg.screenColor : ''; $('#colSw').style.background = cfg.screenColor;
  hex2rgb(cfg.screenColor).forEach((v, i) => { const k = 'RGB'[i]; $('#r' + k).value = v; $('#v' + k).textContent = v; });
}
$('#colors').innerHTML = COLORS.map((c, i) => `<button data-c="${c}" style="background:${c}" aria-label="${['Белый', 'Тёплый', 'Холодный', 'Красный', 'Зелёный', 'Синий', 'Розовый'][i]}"></button>`).join('')
  + `<button id="pick" class="pick" aria-label="Свой цвет"></button>`;
$('#pick').onclick = () => { $('#colSheet').hidden = false; };
$('#colSheet').addEventListener('click', e => { if (e.target.id === 'colSheet' || e.target.id === 'colOk') $('#colSheet').hidden = true; });
$('#colors').addEventListener('click', e => { const c = e.target.dataset.c; if (c) { cfg.screenColor = c; save('screenColor'); renderScreen(); } });
const setColor = c => { cfg.screenColor = c; save('screenColor'); renderScreen(); if (active === 'screen') glow.style.background = c; };
$('#pickIn').addEventListener('input', e => setColor(e.target.value));
['R', 'G', 'B'].forEach(k => $('#r' + k).addEventListener('input', () => setColor(rgb2hex(['R', 'G', 'B'].map(x => +$('#r' + x).value)))));
$('#colors').addEventListener('pointerdown', e => e.stopPropagation());
function startScreen() {
  stopAll(); active = 'screen';
  showStage('Свет экрана');
  glow.classList.add('fade'); glow.style.background = cfg.screenColor;
  requestAnimationFrame(() => glow.style.opacity = cfg.screenLvl);
  setTimeout(() => glow.classList.remove('fade'), 500);
  wake(); startTimer(cfg.timer);
  document.documentElement.requestFullscreen?.().catch(() => {});
}
gestures($('#screenArea'), {
  get: () => cfg.screenLvl,
  set: v => { cfg.screenLvl = v; renderScreen(); },
  end: () => save('screenLvl'),
  double: startScreen
});

/* ===== сцена (полный экран) ===== */
let idleT;
function showStage(title) {
  $('#stageTitle').textContent = title; $('#stageLabel').textContent = ''; renderSound();
  stage.hidden = false; poke();
}
function poke() { stage.classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(() => stage.classList.add('idle'), 3000); }
let bubT;
function bubble(v) {
  $('#bubbleTxt').textContent = Math.round(v * 100) + '%'; $('#bubbleFill').style.height = v * 100 + '%';
  $('#bubble').classList.add('show'); clearTimeout(bubT); bubT = setTimeout(() => $('#bubble').classList.remove('show'), 900);
}
gestures(stage, {
  get: () => Engine.mode?.ticker ? cfg.ticker.size / TK_MAX : active === 'screen' ? cfg.screenLvl : cfg.master,
  set: v => {
    if (locked || Engine.mode?.full) return;
    if (Engine.mode?.ticker) { Ticker.setSize(v * TK_MAX); return; } // у бегущей строки свайп меняет размер букв
    if (active === 'screen') { cfg.screenLvl = v; glow.style.opacity = v; }
    else if (active === 'mode' && Engine.useScreen) cfg.master = v;
    else return;
    bubble(v);
  },
  end: () => { save('screenLvl'); save('master'); renderScreen(); },
  double: () => { if (!locked) stopAll(); },
  tap: poke
});
$('#stopBtn').addEventListener('click', () => stopAll());
/* звук Морзе: одна настройка на всё приложение */
function renderSound() {
  document.querySelectorAll('[data-sound]').forEach(b => { if (b.type === 'checkbox') b.checked = cfg.sound; else b.innerHTML = icon(cfg.sound ? 'sound' : 'mute'); });
  $('#soundBtn').hidden = !Engine.mode?.morse;
}
function setSound(v) { cfg.sound = v; save('sound'); if (v && Engine.mode?.morse) Tone.unlock(); renderSound(); }
document.querySelectorAll('[data-sound]').forEach(b => b.type === 'checkbox' ? b.addEventListener('change', () => setSound(b.checked)) : b.addEventListener('click', () => { setSound(!cfg.sound); poke(); }));
let holdT;
$('#lockBtn').addEventListener('pointerdown', () => {
  if (!locked) { locked = true; stage.classList.add('locked'); $('#lockBtn').innerHTML = icon('lock'); toast('Блокировка. Удерживайте замок 2 сек, чтобы снять'); return; }
  holdT = setTimeout(() => { locked = false; stage.classList.remove('locked'); $('#lockBtn').innerHTML = icon('unlock'); navigator.vibrate?.(60); toast('Разблокировано'); poke(); }, 2000);
});
['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => $('#lockBtn').addEventListener(ev, () => clearTimeout(holdT)));
stage.addEventListener('pointerdown', () => { if (locked) { stage.classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(() => stage.classList.add('idle'), 2000); } });

/* ===== движок режимов ===== */
const Engine = {
  mode: null, run: 0, st: {}, raf: 0, t0: 0, prev: 0, useScreen: true, useTorch: false, p: {},
  async start(m, opt = {}) {
    stopAll();
    if (m.alarm || m.morse && cfg.sound) Tone.unlock(); // здесь, пока действует касание: дальше — ожидание камеры
    const run = this.run; // любой «стоп» или другой запуск увеличит номер — тогда этот запуск отменяется
    this.onDone = opt.onDone || null;
    this.p = opt.params || paramsOf(m); this.st = {}; this.mode = m;
    this.useScreen = m.screenOnly || cfg.target !== 'torch';
    this.useTorch = !m.screenOnly && cfg.target !== 'screen';
    if (opt.target) { this.useScreen = opt.target !== 'torch'; this.useTorch = opt.target !== 'screen'; }
    const lit = !this.useTorch || await Torch.init();
    if (run !== this.run) return; // камеру, если она успела открыться, закрыл тот, кто нас остановил
    if (!lit) { this.useTorch = false; this.useScreen = true; torchFail(); }
    const thr = this.useTorch ? probe(m, this.p).thr : 0;
    const st = this.st;
    try { await m.init?.(st, this.p); }
    catch (e) { if (run !== this.run) return; stopAll(); toast('Нет доступа: ' + (e.name === 'NotAllowedError' ? 'разрешите микрофон' : e.message)); return; }
    if (run !== this.run) { try { m.stop?.(st); } catch {} return; }
    active = 'mode';
    if (!opt.temp) { cfg.last = m.id; save('last'); cfg.uses[m.id] = (cfg.uses[m.id] || 0) + 1; save('uses'); renderLast(); renderModes(); }
    showStage(m.name);
    $('#stageHint').textContent = m.full ? (this.useScreen ? 'Идёт передача · двойной тап — остановить' : 'Передаёт вспышка · двойной тап — остановить') : this.useScreen ? 'Двойной тап — выключить · свайп — яркость' : 'Светит вспышка · двойной тап — выключить';
    if (m.ticker) Ticker.start((this.p.text || ' ').trim() || ' ', cfg.speeds[m.id] || 1);
    glow.style.opacity = 0;
    this.speed = opt.speed || (m.noSpeed ? 1 : (cfg.speeds[m.id] || 1));
    // вспышка переключается с задержкой — Морзе через неё передаём не быстрее 0.75×, чтобы приёмник читал без ошибок
    if (m.morse && this.useTorch) this.speed = Math.min(this.speed, .75);
    this.t0 = performance.now(); this.prev = 0;
    wake(); startTimer(opt.temp ? 0 : cfg.timer);
    if (m.full) window.applyArea?.(glow, { shape: 'full' }); // передача светит всем экраном, какой бы ни была выбранная «область света»
    const loop = () => {
      if (!this.mode) return;
      const rt = (performance.now() - this.t0) / 1000;
      const r = this.mode.f(rt * this.speed, this.st, this.p, rt) || {};
      const l = clamp(r.l ?? 0);
      if (this.useScreen && !m.ticker) { glow.style.background = r.c || cfg.screenColor; glow.style.opacity = l * (m.full ? 1 : cfg.master); }
      if (this.useTorch) Torch.setLevel(l, thr);
      if (m.alarm) Tone.set(l > .5, Math.min(1, .1 + rt / 30), 880); // будильник звучит всё громче
      else if (m.morse) Tone.set(l > .5 && cfg.sound);
      if (cfg.vibrate && !m.full && !m.live && l > .5 && this.prev <= .5) navigator.vibrate?.(35);
      this.prev = l;
      const lab = r.label ?? ''; if ($('#stageLabel').textContent !== lab) $('#stageLabel').textContent = lab;
      if (r.done) { const cb = this.onDone; this.onDone = null; stopAll(); if (cb) cb(); else toast('Готово'); return; }
      this.raf = requestAnimationFrame(loop);
    };
    loop();
  },
  stop() {
    this.run++;
    cancelAnimationFrame(this.raf);
    if (this.mode) { try { this.mode.stop?.(this.st); } catch {} }
    this.mode = null;
  }
};

/* ===== список режимов ===== */
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const openCats = new Set();
/* живой огонёк режима: мигает в своём ритме и цвете (preview.js) */
const lamp = m => `<span class="lamp" data-m="${m.id}"></span>`;
const starIcon = on => icon(on ? 'starf' : 'star');
function renderModes() {
  const pinned = id => cfg.favs.includes(id);
  const card = m => `<button class="mode" data-id="${m.id}"><span class="st ${pinned(m.id) ? 'on' : ''}" data-fav="${m.id}" aria-label="Закрепить">${starIcon(pinned(m.id))}</span>${lamp(m)}<b>${esc(m.name)}</b><small>${esc(m.desc)}</small></button>`;
  const q = ($('#modeSearch').value || '').trim().toLowerCase();
  let h = '';
  if (q) {
    const r = MODES.filter(m => (m.name + ' ' + m.desc + ' ' + m.cat).toLowerCase().includes(q));
    h = r.length ? `<div class="cat">Найдено: ${r.length}</div><div class="grid">${r.map(card).join('')}</div>` : `<p class="dim center">Ничего не найдено</p>`;
  } else {
    const pins = cfg.favs.map(modeById).filter(Boolean);
    const used = Object.entries(cfg.uses).sort((a, b) => b[1] - a[1]).map(([id]) => modeById(id)).filter(m => m && !pinned(m.id)).slice(0, 8);
    const main = [...pins, ...used];
    for (const id of POPULAR) { if (main.length >= 12) break; const m = modeById(id); if (m && !main.includes(m)) main.push(m); }
    if (pins.length) h += `<div class="cat">Закреплённые</div><div class="grid">${pins.map(card).join('')}</div>`;
    const rest = main.slice(pins.length);
    h += `<div class="cat">Основные${used.length ? ' · часто используемые' : ''}</div><div class="grid">${rest.map(card).join('')}</div>`;
    h += `<div class="cat">Все режимы · ${MODES.length}</div>`;
    for (const c of CATS) {
      const ms = MODES.filter(m => m.cat === c);
      h += `<details class="fold" data-cat="${c}" ${openCats.has(c) ? 'open' : ''}><summary>${c}<span>${ms.length}</span></summary><div class="grid">${ms.map(card).join('')}</div></details>`;
    }
  }
  $('#modeList').innerHTML = h; window.lampScan?.();
  $('#modeList').querySelectorAll('details').forEach(d => d.addEventListener('toggle', () => d.open ? openCats.add(d.dataset.cat) : openCats.delete(d.dataset.cat)));
}
$('#modeSearch').addEventListener('input', renderModes);
function toggleFav(id) {
  const i = cfg.favs.indexOf(id); i < 0 ? cfg.favs.push(id) : cfg.favs.splice(i, 1);
  save('favs'); renderModes();
}
$('#modeList').addEventListener('click', e => {
  const f = e.target.closest('[data-fav]'); if (f) { e.stopPropagation(); toggleFav(f.dataset.fav); return; }
  const b = e.target.closest('.mode'); if (b) openSheet(modeById(b.dataset.id));
});
function renderLast() {
  const m = modeById(cfg.last), b = $('#lastBtn');
  b.hidden = !m; if (m) b.innerHTML = `${icon('rotate')}<span>Повторить: ${esc(m.name)}</span>${lamp(m)}`; window.lampScan?.();
}
$('#lastBtn').addEventListener('click', () => { const m = modeById(cfg.last); if (m) startMode(m); });

/* ===== шторка режима ===== */
let sheetMode = null;
function seg(el, items, cur, onPick) {
  el.innerHTML = items.map(([v, t, dis]) => `<button data-v="${v}" class="${String(v) === String(cur) ? 'sel' : ''}" ${dis ? 'disabled' : ''}>${t}</button>`).join('');
  el.onclick = e => { const b = e.target.closest('button'); if (!b || b.disabled) return; el.querySelectorAll('button').forEach(x => x.classList.toggle('sel', x === b)); onPick(b.dataset.v); };
}
const TIMERS = [[0, 'Нет'], [1, '1 мин'], [5, '5'], [15, '15'], [30, '30'], [60, '60']];
const fmtMin = m => { const s = Math.round(m * 60); return s >= 3600 ? Math.floor(s / 3600) + ':' + String(Math.floor(s / 60) % 60).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0') : Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
function pickTimer() {
  const s = Math.round((cfg.timer || 5) * 60);
  openWheel('Выключить через', [{ vals: range(0, 23), init: Math.floor(s / 3600), unit: 'ч' }, { vals: range(0, 59), init: Math.floor(s / 60) % 60, unit: 'мин' }, { vals: range(0, 59), init: s % 60, unit: 'сек' }], '<p class="dlg-sub">Ноль — не выключать</p>')
    .then(r => { if (r) { cfg.timer = (r[0] * 3600 + r[1] * 60 + r[2]) / 60; save('timer'); if (active === 'torch') startTimer(cfg.timer); } renderTimers(); });
}
function timerSeg(el) {
  const preset = TIMERS.some(([v]) => v === cfg.timer);
  const items = [[0, 'Нет'], ['c', preset ? 'Своё' : fmtMin(cfg.timer)], ...TIMERS.slice(1)];
  seg(el, items, preset ? cfg.timer : 'c', v => {
    if (v !== 'c') { cfg.timer = +v; save('timer'); renderTimers(); return; }
    pickTimer();
  });
}
function renderTimers() { timerSeg($('#timerSeg')); renderQuick(); if (!$('#sheet').hidden) timerSeg($('#shTimer')); }
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
function openSheet(m) {
  sheetMode = m;
  $('#shIc').innerHTML = lamp(m); window.lampScan?.(); $('#shName').textContent = m.name; $('#shDesc').textContent = m.desc;
  $('#shFav').innerHTML = starIcon(cfg.favs.includes(m.id));
  const pw = $('#shParam'); pw.innerHTML = '';
  if (m.param) {
    const P = m.param, v = paramsOf(m)[P.key];
    if (P.type === 'color') {
      pw.innerHTML = `<label>${P.label}</label><div class="colorrow"><input type="color" id="pIn" value="${v}"><span>Нажмите на квадрат — откроется палитра</span></div>`;
    } else if (P.type === 'text') {
      pw.innerHTML = `<label>${P.label}</label><input type="text" id="pIn" maxlength="80" value="${esc(v)}">`;
    } else {
      pw.innerHTML = `<label>${P.label} <b id="pV">${v}${P.unit}</b></label><input type="range" id="pIn" min="${P.min}" max="${P.max}" step="${P.step}" value="${v}">`;
      $('#pIn').oninput = e => $('#pV').textContent = e.target.value + P.unit;
    }
  }
  $('#shSpeedWrap').hidden = !!m.noSpeed;
  const sp = cfg.speeds[m.id] || 1; $('#shSpeed').value = sp; $('#shSpeedV').textContent = sp + '×';
  $('#shTargetWrap').hidden = !!m.screenOnly;
  const noT = Torch.unusable();
  if (noT && cfg.target !== 'screen') cfg.target = 'screen';
  seg($('#shTarget'), [['torch', '<svg class="i"><use href="#i-torch"/></svg> Вспышка', noT], ['screen', '<svg class="i"><use href="#i-screen"/></svg> Экран'], ['both', '<svg class="i"><use href="#i-both"/></svg> Оба', noT]], cfg.target, v => { cfg.target = v; save('target'); });
  $('#sheet').hidden = false;
  timerSeg($('#shTimer'));
}
$('#shSpeed').oninput = e => $('#shSpeedV').textContent = e.target.value + '×';
$('#shFav').onclick = () => { toggleFav(sheetMode.id); $('#shFav').innerHTML = starIcon(cfg.favs.includes(sheetMode.id)); toast(cfg.favs.includes(sheetMode.id) ? 'Закреплено сверху' : 'Откреплено'); };
$('#shCancel').onclick = () => $('#sheet').hidden = true;
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') $('#sheet').hidden = true; });
$('#shStart').onclick = () => {
  const m = sheetMode;
  if (m.param) {
    let v = $('#pIn').value; if (m.param.type === 'range') v = +v;
    cfg.params[m.id] = { [m.param.key]: v }; save('params');
  }
  if (!m.noSpeed) { cfg.speeds[m.id] = +$('#shSpeed').value; save('speeds'); }
  $('#sheet').hidden = true;
  startMode(m);
};

/* ===== настройки ===== */
function renderTimerSeg() { timerSeg($('#timerSeg')); }
if ('vibrate' in navigator) { $('#vibChk').checked = cfg.vibrate; $('#vibChk').onchange = e => { cfg.vibrate = e.target.checked; save('vibrate'); }; }
else { $('#vibCard').hidden = true; cfg.vibrate = false; }
function updateTorchInfo() {
  $('#torchInfo').textContent = Torch.supported === false ? (isIOS ? 'Вспышка не включилась. На iPhone сайты управляют вспышкой только с iOS 17.5; проверьте и доступ к камере. Все режимы работают через свет экрана.' : 'Вспышка недоступна. Проверьте разрешение камеры для сайта и используйте Chrome.') : Torch.supported ? 'Вспышка работает.' : 'Нажмите кнопку на вкладке «Вспышка», чтобы проверить (браузер спросит доступ к камере — это нужно для вспышки, снимков не делается).';
}
navigator.getBattery?.().then(b => {
  const upd = () => {
    const p = Math.round(b.level * 100);
    $('#batInfo').textContent = `${p}%${b.charging ? ' · заряжается' : ''}`;
    const low = p <= 20 && !b.charging;
    $('#batChip').hidden = !low; $('#batChip').textContent = `${p}% — вспышка быстро разряжает`;
  };
  upd(); b.addEventListener('levelchange', upd); b.addEventListener('chargingchange', upd);
}).catch(() => {});
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
$('#installState').textContent = standalone ? 'Приложение установлено.' : 'Сейчас открыто в браузере.';

/* ===== Морзе: язык, подвкладки ===== */
let mLang = S.get('mLang', 'ru');
seg($('#mLang'), [['ru', 'RU'], ['en', 'EN']], mLang, v => { mLang = v; S.set('mLang', v); renderDec(); renderAbc(); Rx.render(true); padRender(); });
/* четыре раздела; у «Принять» и «Справки» внутри — свои страницы, запоминается последняя */
const SUBS = { chat: [['chat']], tx: [['tx']], rx: [['rx', 'Сообщение'], ['id', 'Что мигает?']], help: [['ref', 'Справочник'], ['dec', 'Расшифровать'], ['abc', 'Азбука']] };
const subLast = { chat: 'chat', tx: 'tx', rx: 'rx', help: 'ref' };
function showSub(v) {
  const g = Object.keys(SUBS).find(k => SUBS[k].some(x => x[0] === v)); subLast[g] = v;
  $('#mSub').querySelectorAll('button').forEach(b => b.classList.toggle('sel', b.dataset.v === g));
  $('#mSub2').hidden = SUBS[g].length < 2; seg($('#mSub2'), SUBS[g], v, showSub);
  ['chat', 'tx', 'rx', 'id', 'ref', 'dec', 'abc'].forEach(k => $('#m-' + k).hidden = k !== v);
  window.onMorseSub?.(v);
  if (v !== 'rx' && v !== 'chat' && v !== 'id') Rx.stop();
}
seg($('#mSub'), [['chat', '<svg class="i"><use href="#i-chat"/></svg><span>Чат</span>'], ['tx', '<svg class="i"><use href="#i-tx"/></svg><span>Передать</span>'], ['rx', '<svg class="i"><use href="#i-camera"/></svg><span>Принять</span>'], ['help', '<svg class="i"><use href="#i-book"/></svg><span>Справка</span>']], 'chat', g => showSub(subLast[g]));

/* --- декодер: я пишу, что увидел --- */
/* клавиатура iPhone сама меняет «...» на «…» и «--» на «—» — возвращаем обратно */
const normCode = s => s.replace(/[·•∙⋅*●]/g, '.').replace(/…/g, '...').replace(/—/g, '--').replace(/[–−‒‑_]/g, '-').replace(/\\/g, '/');
const splitWords = src => normCode(src).trim().split(/\s*[\/|]\s*|\s{3,}/).filter(Boolean).map(w => w.split(/\s+/).filter(Boolean));
const decodeText = (src, lang) => splitWords(src).map(w => w.map(c => decodeCode(c, lang)).join('')).join(' ');
function renderDec() {
  const inp = $('#decIn'), n = normCode(inp.value);
  if (n !== inp.value) inp.value = n;
  const v = n.trim(), words = splitWords(n);
  $('#decOut').textContent = v ? decodeText(n, mLang) : 'Здесь появится текст';
  $('#decAlt').textContent = v ? (mLang === 'ru' ? 'Если передавали латиницей: ' : 'Если передавали кириллицей: ') + decodeText(n, mLang === 'ru' ? 'en' : 'ru') : '';
  $('#decChips').innerHTML = words.map(w => w.map(c => {
    const ch = DEC[mLang][c], bad = !ch;
    return `<span class="mchip${bad ? ' bad' : ''}"><b>${bad ? '?' : esc(ch)}</b><i>${esc(pretty(c))}</i></span>`;
  }).join('')).join('<span class="mgap">/</span>');
  $('#decWarn').hidden = !words.some(w => w.some(c => !DEC[mLang][c]));
}
$('#decIn').addEventListener('input', renderDec);
$('.keys').addEventListener('click', e => {
  const k = e.target.closest('button')?.dataset.k; if (k == null) return;
  const inp = $('#decIn');
  if (k === 'back') inp.value = inp.value.replace(/( \/ |.)$/, '');
  else if (k === 'clr') inp.value = '';
  else if (k === ' ') { if (!/(^|\s)$/.test(inp.value)) inp.value += ' '; }
  else if (k === ' / ') { inp.value = inp.value.replace(/\s+$/, '') + (inp.value.trim() ? ' / ' : ''); }
  else inp.value += k;
  navigator.vibrate?.(k === '.' ? 20 : k === '-' ? 60 : 10);
  renderDec();
});
seg($('#decMode'), [['keys', 'Точки и тире'], ['tap', 'Отстучать ритм']], 'keys', v => {
  $('#decKeys').hidden = v !== 'keys'; $('#decTap').hidden = v !== 'tap';
});

/* --- азбука --- */
function renderAbc() {
  const tab = mLang === 'ru' ? M_CYR : M_LAT;
  const cell = ([ch, c]) => `<button class="abcell" data-c="${c}"><b>${ch}</b><span>${pretty(c)}</span></button>`;
  $('#abcGrid').innerHTML = Object.entries(tab).map(cell).join('') + Object.entries(mLang === 'ru' ? M_NUM_RU : M_NUM).map(cell).join('');
}
$('#abcGrid').addEventListener('click', e => {
  const b = e.target.closest('.abcell'); if (!b || b.dataset.busy) return;
  const code = b.dataset.c, u = 150, vib = []; let t = 0; b.dataset.busy = 1; if (cfg.sound) Tone.unlock();
  for (const s of code) {
    const d = s === '.' ? u : 3 * u; vib.push(d, u);
    setTimeout(() => { b.classList.add('lit'); if (cfg.sound) Tone.set(true); }, t); setTimeout(() => { b.classList.remove('lit'); Tone.set(false); }, t + d); t += d + u;
  }
  setTimeout(() => { delete b.dataset.busy; Tone.off(); }, t);
  navigator.vibrate?.(vib);
});

/* ===== распознавание Морзе по длительностям (общее для камеры и отстукивания) =====
   Сигнал — чередование отрезков {s:1 свет | 0 темно, d: мс}. Скорость заранее неизвестна,
   поэтому длительности раскладываются на группы: вспышки — точка/тире (1:3),
   паузы — внутри буквы / между буквами / между словами (1:3:7). Текст пересчитывается целиком
   при каждом новом отрезке, поэтому первые буквы уточняются, когда накопится статистика. */
const median = xs => { const s = [...xs].sort((a, b) => a - b), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
function kmeansLog(vals, inits) {
  const xs = vals.map(Math.log); let c = inits.map(Math.log), groups = [];
  for (let it = 0; it < 25; it++) {
    groups = c.map(() => []);
    for (const x of xs) { let b = 0; for (let j = 1; j < c.length; j++) if (Math.abs(x - c[j]) < Math.abs(x - c[b])) b = j; groups[b].push(x); }
    const nc = c.map((v, j) => groups[j].length ? groups[j].reduce((a, x) => a + x, 0) / groups[j].length : v);
    const same = nc.every((v, j) => Math.abs(v - c[j]) < 1e-9); c = nc; if (same) break;
  }
  return groups.map((g, j) => ({ c: g.length ? Math.exp(median(g)) : Math.exp(c[j]), n: g.length }));
}
function estimateTiming(segs, prior, human) {
  let marks = segs.filter(x => x.s && !x.live && x.d <= 3000).map(x => x.d);
  let gaps = segs.filter(x => !x.s && !x.live && x.d <= 6000).map(x => x.d);
  // редкие короткие помехи не должны сбивать оценку скорости
  if (marks.length >= 4) { const md = median(marks); marks = marks.filter(d => d >= md * .2); }
  if (gaps.length >= 4) { const mg = median(gaps); gaps = gaps.filter(d => d >= mg * .2); }
  if (!marks.length) return timingModel(prior, 0, human);
  marks = marks.slice(-80); gaps = gaps.slice(-80);
  // гипотезы для старта: разные трактовки «что тут точка» + запомненная скорость
  const mm = median(marks), cands = [[prior, 0], [mm, 0], [mm / 3, 0]];
  const [k1, k2] = kmeansLog(marks, [Math.min(...marks), Math.max(...marks)]);
  if (k1.n && k2.n && k2.c / k1.c >= 1.9) {
    const ud = (k2.c - k1.c) / 2; // точка = u+b, тире = 3u+b → разность не зависит от смещения b
    cands.push([k1.c, 0], [k2.c / 3, 0], [ud, k1.c - ud]);
  }
  if (gaps.length) cands.push([kmeansLog(gaps, [Math.min(...gaps), Math.max(...gaps)])[0].c, 0]);
  let best = null;
  for (const [u0, b0] of cands) {
    if (!(u0 > 15)) continue;
    const f = fitTiming(marks, gaps, u0, clamp(b0, -.35 * u0, .35 * u0));
    // штрафы: большое смещение маловероятно; при равенстве — ближе к знакомой скорости
    const score = f.cost + .06 * (f.b / f.u) ** 2 + .004 * Math.log(f.u / prior) ** 2;
    if (!best || score < best.score) best = { ...f, score };
  }
  return timingModel(best.u, best.b, human);
}
/* модель: точка u+b, тире 3u+b; паузы u−b, 3u−b, 7u−b (b — смещение из-за задержек и экспозиции) */
const MARK_K = [1, 3], GAP_K = [1, 3, 7];
function nearestK(y, ks, f) { let bk = ks[0], br = Infinity; for (const k of ks) { const r = Math.abs(Math.log(y / f(k))); if (r < br) { br = r; bk = k; } } return [bk, br]; }
function fitTiming(marks, gaps, u, b) {
  const pass = (u, b, solve) => {
    let A11 = 0, A12 = 0, A22 = 0, r1 = 0, r2 = 0, cost = 0, n = 0;
    const add = (y, k, s) => { const w = 1 / k; A11 += w * k * k; A12 += w * k * s; A22 += w; r1 += w * k * y; r2 += w * s * y; };
    for (const y of marks) { const [k, r] = nearestK(y, MARK_K, k => k * u + b); cost += r * r; n++; add(y, k, 1); }
    for (const y of gaps) {
      if (y > 10 * u - b) { n++; continue; } // длинная пауза — точно между словами, на скорость не влияет
      const [k, r] = nearestK(y, GAP_K, k => k * u - b); cost += r * r; n++; add(y, k, -1);
    }
    if (!solve) return { cost: cost / Math.max(1, n) };
    const det = A11 * A22 - A12 * A12;
    let nu, nb;
    if (det > 1e-9 * A11 * A22) { nu = (r1 * A22 - r2 * A12) / det; nb = (A11 * r2 - A12 * r1) / det; }
    else { nu = r1 / A11; nb = 0; }
    return { u: nu, b: clamp(nb, -.35 * nu, .35 * nu) };
  };
  for (let it = 0; it < 12; it++) {
    const s = pass(u, b, true);
    if (!(s.u > 15)) break;
    const done = Math.abs(s.u - u) < .05 && Math.abs(s.b - b) < .05;
    u = s.u; b = s.b; if (done) break;
  }
  return { u, b, cost: pass(u, b, false).cost };
}
function timingModel(u, b, human) {
  // у камеры дрожь фронтов постоянна в мс → середина арифметическая; у человека дрожь пропорциональна длительности → геометрическая
  const mid = human ? (x, y) => Math.sqrt(x * y) : (x, y) => (x + y) / 2;
  const D = u + b, dash = 3 * u + b, G = u - b, L = 3 * u - b, W = 7 * u - b;
  return { u, b, D, dash, markThr: mid(D, dash), letterThr: mid(G, L), wordThr: mid(L, W) };
}
/* убираем помехи: слишком короткие вспышки/провалы склеиваются с соседями */
function cleanSegs(segs, minOn, minOff) {
  const a = segs.map(x => ({ ...x }));
  while (a.length > 1 && a[0].s && a[0].d < minOn) a.splice(0, 2);
  for (let i = 1; i < a.length - 1; i++) {
    const x = a[i];
    if (x.d < (x.s ? minOn : minOff)) {
      a[i - 1].d += x.d + a[i + 1].d; a[i - 1].live = a[i + 1].live; a.splice(i, 2); i = Math.max(0, i - 2);
    }
  }
  return a;
}
function decodeSegs(segs, lang, prior, final, human) {
  let a = cleanSegs(segs, 30, 30), e = estimateTiming(a, prior, human);
  a = cleanSegs(a, e.D * .35, e.D * .3); e = estimateTiming(a, prior, human);
  let text = '', marks = [], gaps = [];
  const flush = () => { if (marks.length) text += readLetter(marks, gaps, e, lang); marks = []; gaps = []; };
  for (const x of a) {
    if (x.s) marks.push(x.d);
    else if (x.d >= e.letterThr) { flush(); if (x.d >= e.wordThr && text && !text.endsWith(' ')) text += ' '; }
    else if (marks.length) gaps.push(x.d);
  }
  let pending = '';
  if (marks.length) { if (final) flush(); else pending = marks.map(d => d < e.markThr ? '.' : '-').join(''); }
  return { text, pending, e, n: a.reduce((k, x) => k + (x.s && !x.live ? 1 : 0), 0) };
}
/* буква по длительностям; если такого кода нет — чиним самое сомнительное место */
function readLetter(marks, gaps, e, lang) {
  const dict = DEC[lang], code = marks.map(d => d < e.markThr ? '.' : '-').join('');
  const isLetter = ch => /^[\p{L}\p{N}]+$/u.test(ch);
  let best = null;
  if (dict[code]) {
    if (isLetter(dict[code])) return dict[code];
    best = { cost: .45, out: dict[code] }; // знак препинания: если правдоподобно делится на две буквы — делим
  }
  const consider = (cost, out) => { if (!best || cost < best.cost) best = { cost, out }; };
  // точку приняли за тире или наоборот (только если код вообще не существует)
  if (!dict[code]) marks.forEach((d, i) => {
    const c = code.slice(0, i) + (code[i] === '.' ? '-' : '.') + code.slice(i + 1);
    if (dict[c] && isLetter(dict[c])) consider(Math.abs(Math.log(d / e.markThr)), dict[c]);
  });
  // две буквы слились — пауза между ними вышла короче обычного
  gaps.forEach((g, j) => {
    if (j >= marks.length - 1) return;
    const c1 = code.slice(0, j + 1), c2 = code.slice(j + 1);
    if (dict[c1] && dict[c2] && isLetter(dict[c1] + dict[c2])) consider(Math.abs(Math.log(g / e.letterThr)), dict[c1] + dict[c2]);
  });
  return best ? best.out : '?';
}
class MorseListener {
  constructor(human) { this.human = !!human; this.clear(); }
  clear() { this.done = ''; this.segs = []; this.state = 0; this.t = 0; this.D = 0; this.mute = false; this.late = 0; }
  get prior() { return S.get('mUnit', 200); }
  breakMs() { return Math.max(3500, 12 * (this.D || this.prior)); }
  edge(s, t) {
    if (s === this.state) return;
    if (s && !this.segs.length && this.late && t - this.late > 1500) this.late = 0;
    const d = t - this.t;
    if (s) { if (this.segs.length) { if (d > this.breakMs()) this.close(); else this.segs.push({ s: 0, d }); } }
    else if (d > 4000) this.close(); // долгий ровный свет — это не сигнал
    else this.segs.push({ s: 1, d });
    this.state = s; this.t = t;
  }
  close() {
    if (this.segs.length) {
      const r = decodeSegs(this.segs, mLang, this.prior, true, this.human);
      // камера: одна-единственная вспышка — это не сообщение, а случайный блик или включили свет
      let tx = !this.human && r.n < 2 ? '' : r.text.trim();
      if (tx && this.late) tx = '…' + tx.slice(1); // огонёк нашёлся, когда передача уже шла: первый знак принят не целиком
      if (tx) { this.done += tx + ' '; this.onText?.(tx); }
      this.late = 0;
      if (this.segs.length >= 7 && !this.human) S.set('mUnit', Math.round(clamp(r.e.u, 40, 1500)));
    }
    this.segs = [];
  }
  /* идущая вспышка оказалась не Морзе (это цветной код) — как будто её не было */
  cancel() {
    if (!this.state) return;
    this.state = 0; this.mute = false;
    const a = this.segs; if (a.length && !a[a.length - 1].s) this.t -= a.pop().d;
  }
  view(now) {
    if (!this.state && this.segs.length && now - this.t > this.breakMs()) this.close();
    const segs = this.segs.slice();
    if ((this.segs.length || this.state) && !(this.mute && this.state)) segs.push({ s: this.state, d: Math.max(0, now - this.t), live: true });
    if (!segs.length) return { text: this.done, pending: '', D: this.D };
    const r = decodeSegs(segs, mLang, this.prior, false, this.human); this.D = r.e.u;
    const tx = this.late && r.text.trim() ? '…' + r.text.trimStart().slice(1) : r.text;
    return { text: this.done + tx, session: tx, pending: r.pending, D: r.e.u };
  }
  stop(t) { if (this.state) this.edge(0, t); this.close(); this.state = 0; }
}
const showListen = (r, curEl, textEl, ph) => {
  curEl.textContent = r.pending ? pretty(r.pending) + '  → ' + decodeCode(r.pending, mLang) : (r.D ? `точка ≈ ${Math.round(r.D)} мс` : ' ');
  textEl.textContent = r.text.trim() ? r.text : ph;
};

/* --- приёмник: камера смотрит на свет в рамке --- */
const Rx = {
  L: new MorseListener(), stream: null, cv: document.createElement('canvas'), win: [], state: 0, cand: null, candN: 0,
  lastVal: -1, now: 0, lastRender: 0, reg: null, regT: 0, run: 0, far: false, holdUntil: 0, sn: null, fv: null, rgb: [0, 0, 0], colorSeen: false,
  zoom: 1, hwZoom: 1, caps: {}, zBase: 1, hwBusy: false, hwWant: null,
  /* --- камера: экспозиция, фокус и зум задаются вместе, иначе одна настройка сбрасывает другую --- */
  setupCamera() {
    const tr = this.stream.getVideoTracks()[0];
    try { this.caps = tr.getCapabilities?.() || {}; } catch { this.caps = {}; }
    const z = this.caps.zoom; this.zBase = z && z.min >= 50 ? 100 : 1; // некоторые Android считают зум в процентах
    this.hwZoom = 1; this.hwWant = null; this.setZoom(this.zoom, true);
  },
  hwRange() { const z = this.caps.zoom; return z && z.max > z.min ? [Math.max(1, z.min / this.zBase), z.max / this.zBase] : [1, 1]; },
  maxZoom() { return Math.max(8, Math.min(30, this.hwRange()[1] * 3)); },
  setZoom(z, force) {
    this.zoom = clamp(z, 1, this.maxZoom());
    const [a, b] = this.hwRange(), hw = clamp(this.zoom, a, b);
    if (force || Math.abs(hw - this.hwZoom) > .02) { this.hwWant = hw; this.pushCamera(); }
    this.applyView(); this.hold(350);
  },
  async pushCamera() {
    if (this.hwBusy || !this.stream || this.hwWant == null) return;
    const hw = this.hwWant, tr = this.stream.getVideoTracks()[0], c = this.caps, adv = {}; this.hwWant = null; this.hwBusy = true;
    if (c.zoom && c.zoom.max > c.zoom.min) adv.zoom = clamp(hw * this.zBase, c.zoom.min, c.zoom.max);
    // вблизи кадр чуть темнее (вспышка контрастнее); вдали свет слабый, темнить нельзя
    if (c.exposureCompensation) adv.exposureCompensation = this.far ? clamp(0, c.exposureCompensation.min, c.exposureCompensation.max) : Math.max(c.exposureCompensation.min, -1.5);
    // вдали фокус на бесконечность: в темноте автофокус «ищет» и размывает огонёк
    if (this.far && c.focusDistance && (c.focusMode || []).includes('manual')) { adv.focusMode = 'manual'; adv.focusDistance = c.focusDistance.max; }
    // для распознавания цвета баланс белого фиксируем, иначе камера сама «подкрашивает» огонь
    if (this.ident && c.colorTemperature && (c.whiteBalanceMode || []).includes('manual')) { adv.whiteBalanceMode = 'manual'; adv.colorTemperature = clamp(5000, c.colorTemperature.min, c.colorTemperature.max); }
    try {
      // Chrome не разрешает смешивать эти настройки с размером кадра, Safari без них может сбросить размер
      if (Object.keys(adv).length) { await tr.applyConstraints(isIOS ? { ...this.base, advanced: [adv] } : { advanced: [adv] }); if (adv.zoom) this.hwZoom = hw; }
    } catch { this.caps = { ...c, zoom: undefined }; this.hwZoom = 1; } // камера отказалась — дальше увеличиваем сами
    this.hwBusy = false; this.applyView(); this.hold(350);
    if (this.hwWant != null) this.pushCamera();
  },
  /* то, чего не хватает оптике камеры, доувеличиваем сами */
  applyView() {
    const k = Math.max(1, this.zoom / this.hwZoom);
    $('#rxVideo').style.transform = `scale(${this.facing === 'user' ? -k : k}, ${k})`;
    this.reg = null; this.onView?.();
  },
  /* двигают рамку или зум: яркость скачет не из-за сигнала — на это время замер не ведём */
  hold(ms) { this.holdUntil = performance.now() + ms; this.reg = null; },
  interrupt(t) {
    this.resetSense(); this.cand = null; this.candN = 0; this.state = 0; this.colorSeen = false;
    if (this.L.state) { this.L.state = 0; const a = this.L.segs; if (a.length && !a[a.length - 1].s) a.pop(); this.L.t = t; }
    this.L.mute = false;
    if (window.ColorRx) ColorRx.reset(t);
    $('#rxLamp').classList.remove('on');
  },
  async start() {
    if (this.stream) return;
    if (active === 'torch' || (active === 'mode' && Engine.useTorch)) stopAll(); // камеру занимает вспышка
    const run = ++this.run; // номер запуска: если за время ожидания нажали «Стоп», камеру не оставляем включённой
    this.base = this.far
      ? { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } }  // далёкий огонёк — нужны все пиксели
      : { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 } };
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: this.facing || 'environment' }, ...this.base } });
    } catch (e) { if (run === this.run) toast('Нет доступа к камере — разрешите его в настройках браузера'); return; }
    if (run !== this.run) { stream.getTracks().forEach(t => t.stop()); return; }
    this.stream = stream;
    const v = $('#rxVideo'); v.srcObject = stream; await v.play().catch(() => {});
    if (run !== this.run) return;
    this.ident?.reset();
    this.setupCamera();
    $('#rxStart').hidden = true; wake();
    this.cv.width = this.cv.height = 64;
    this.ctx = this.cv.getContext('2d', { willReadFrequently: true }); this.ctx.imageSmoothingQuality = 'high';
    this.resetSense(); this.state = 0; this.cand = null; this.candN = 0; this.reg = null; this.colorSeen = false;
    this.L.state = 0; this.L.mute = false; this.L.t = performance.now();
    if (window.ColorRx) ColorRx.reset(this.L.t);
    this.next(run);
  },
  stop() {
    this.run++;
    if (!this.stream) return;
    this.stream.getTracks().forEach(t => t.stop()); this.stream = null;
    this.L.stop(this.now || performance.now()); this.state = 0; this.render(true);
    $('#rxVideo').srcObject = null; $('#rxStart').hidden = false; $('#rxLamp').classList.remove('on');
    wake();
  },
  next(run) {
    const v = $('#rxVideo');
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback((now, md) => {
      const ct = md.captureTime, t = ct && Math.abs(ct - performance.now()) < 1000 ? ct : (md.expectedDisplayTime || now);
      this.frame(t, false, run);
    });
    else requestAnimationFrame(now => this.frame(now, true, run));
  },
  /* какая часть кадра видна внутри жёлтой рамки (видео обрезано object-fit: cover) */
  region(v) {
    const now = performance.now();
    if (this.reg && now - this.regT < 500) return this.reg;
    const vw = v.videoWidth, vh = v.videoHeight, box = v.getBoundingClientRect(), aim = $('#rxAim').getBoundingClientRect();
    const sc = Math.max(box.width / vw, box.height / vh), ox = (box.width - vw * sc) / 2, oy = (box.height - vh * sc) / 2;
    let r = { x: (aim.left - box.left - ox) / sc, y: (aim.top - box.top - oy) / sc, w: aim.width / sc, h: aim.height / sc };
    if (!(r.w > 2 && r.h > 2)) r = { x: vw * .33, y: vh * .33, w: vw * .34, h: vh * .34 };
    if (this.facing === 'user') r.x = vw - r.x - r.w; // фронтальная камера показана зеркально
    r.x = clamp(r.x, 0, vw - 2); r.y = clamp(r.y, 0, vh - 2); r.w = Math.min(r.w, vw - r.x); r.h = Math.min(r.h, vh - r.y);
    this.regT = now; return this.reg = r;
  },
  /* ===== как приёмник видит свет =====
     Вблизи рамка делится на 16×16 клеток. У каждой клетки своя «темнота» (lo) и свой «свет» (hi);
     сигнал — насколько клетки, которые мигают сильнее всех, сейчас ближе к своему свету, чем к темноте.
     Что это даёт:
     · лампа, окно или блик в рамке не мешают — они не мигают;
     · камера сама темнит кадр, когда свет горит, и светлит в паузах: фон «мигает наоборот» и в расчёт не идёт;
     · медленное изменение яркости сигналом не считается — только резкое. */
  resetSense() { this.sn = null; this.fv = null; this.win = []; },
  senseNear(d, t) {
    let s = this.sn;
    if (!s) s = this.sn = { v: new Float32Array(256), p: new Float32Array(256), lo: new Float32Array(256), hi: new Float32Array(256), cov: new Float32Array(256), n: new Float32Array(256), pp: new Float32Array(256), jm: new Float32Array(256), ld: new Float32Array(256), M: new Uint8Array(4096), Q: new Uint16Array(4096), u: new Float32Array(256), ulo: new Float32Array(256), uhi: new Float32Array(256), h: new Uint16Array(64), top: [], w: 0, t, tLow: t, noise: 1.5, first: true };
    const { v, p, pp, jm, ld, lo, hi, cov, n, h, top, u, ulo, uhi } = s, dt = clamp(t - s.t, 0, 250); s.t = t;
    pp.set(p); p.set(v);
    // яркость клетки 4×4 точки = самый светлый из четырёх её квадратиков 2×2 (сдвиг огонька на точку-другую ничего не меняет);
    // яркость точки = самый яркий канал, иначе синий и зелёный свет выглядели бы тёмными
    let sig = 0;
    const M = s.M, Q = s.Q;
    for (let i = 0, o = 0; i < 4096; i++, o += 4) { const r = d[o], g = d[o + 1], b = d[o + 2]; M[i] = r > g ? (r > b ? r : b) : (g > b ? g : b); }
    for (let y = 0, i = 0; y < 63; y++, i++) for (let x = 0; x < 63; x++, i++) Q[i] = M[i] + M[i + 1] + M[i + 64] + M[i + 65];
    for (let cy = 0, c = 0; cy < 16; cy++) for (let cx = 0; cx < 16; cx++, c++) {
      let best = 0;
      const y0 = Math.max(0, cy * 4 - 2), y1 = Math.min(62, cy * 4 + 4), x0 = Math.max(0, cx * 4 - 2), x1 = Math.min(62, cx * 4 + 4);
      for (let y = y0; y <= y1; y++) for (let i = y * 64 + x0, e = y * 64 + x1; i <= e; i++) if (Q[i] > best) best = Q[i];
      v[c] = best / 4; sig += best * (c % 7 + 1);
      const o = cy * 256 + cx * 4; u[c] = Math.max(Q[o], Q[o + 2], Q[o + 128], Q[o + 130]) / 4; // а для цвета — клетка строго в своих границах
    }
    if (s.first) { s.first = false; lo.set(v); hi.set(v); p.set(v); pp.set(v); ulo.set(u); uhi.set(u); }
    // шум камеры: типичный скачок яркости клетки от кадра к кадру
    h.fill(0); for (let c = 0; c < 256; c++) h[Math.min(63, Math.abs(v[c] - p[c]) * 4 | 0)]++;
    let acc = 0, mi = 0; while (mi < 63 && (acc += h[mi]) < 128) mi++;
    s.noise += clamp(1.05 * (mi + .5) / 4 - s.noise, -.15 * s.noise, .04 * s.noise + .02);
    // настоящая вспышка меняет яркость клетки рывком, за один-два кадра; дрожание рук двигает картинку плавно.
    // Клетка идёт в расчёт, только если в ней был такой рывок (jm) — иначе края предметов «мигали» бы сами
    const ref = dt < 25 ? pp : p, keep = this.state ? 1 : Math.exp(-dt / 4000); // пока свет горит, рывок не забываем: цветной код светит без пауз
    for (let c = 0; c < 256; c++) { const x = v[c]; if (x < lo[c]) lo[c] = x; if (x > hi[c]) hi[c] = x; const j = Math.abs(x - ref[c]); jm[c] = j > jm[c] ? j : jm[c] * keep; }
    // «темнотой» клетки считаем самую светлую темноту среди соседей: если рядом всегда светло, то светлеет клетка
    // не от вспышки, а оттого что светлый сосед на неё наехал
    let mMax = 0;
    for (let cy = 0, c = 0; cy < 16; cy++) for (let cx = 0; cx < 16; cx++, c++) {
      let b = lo[c];
      for (let y = Math.max(-2, -cy); y <= Math.min(2, 15 - cy); y++) for (let x = Math.max(-2, -cx); x <= Math.min(2, 15 - cx); x++) { const q = lo[c + y * 16 + x]; if (q > b) b = q; }
      ld[c] = b;
      const m = hi[c] - b; n[c] = m > 0 ? clamp((v[c] - b) / m) : 0;
      if (m > mMax && jm[c] >= .4 * m) mMax = m;
    }
    const need = Math.max(18, 9 * s.noise), cut = Math.max(need, .5 * mMax);
    top.length = 0;
    for (let c = 0; c < 256; c++) { const m = hi[c] - ld[c]; if (m >= cut && jm[c] >= .4 * m && cov[c] > -.3 * s.w) top.push(n[c]); }
    // одна-две клетки с перепадом на грани шума — это дрожит край предмета, а не сигнал
    const ok = mMax >= need && (top.length >= 3 || mMax >= 2 * need);
    let S = 0;
    if (ok && top.length) { top.sort((a, b) => b - a); const K = Math.ceil(top.length / 4); for (let i = 0; i < K; i++) S += top[i]; S /= K; }
    // память: «свет» клетки забывается за несколько секунд; «темнота» в паузах подтягивается за медленными изменениями,
    // а пока свет горит — не трогается (цветной код светит без пауз хоть минуту)
    const lam = Math.exp(-dt / 3000), kHi = 1 - Math.exp(-dt / 4000), slew = .1 * dt, on = this.state;
    // настоящий свет загорается рывком; если сигнал подползает к порогу медленно — это камера высветляет кадр в паузе, «темноту» подтягиваем дальше
    if (S < .2 || on) s.tLow = t;
    const creep = !on && (S < .3 || t - s.tLow > 150);
    s.w = s.w * lam + .25;
    for (let c = 0; c < 256; c++) {
      const x = v[c], m = hi[c] - ld[c];
      cov[c] = cov[c] * lam + (ok && m >= need ? (n[c] - .5) * (S - .5) : 0); // мигает вместе с сигналом (+) или наоборот (−)
      if (creep && x > lo[c]) lo[c] = Math.min(x, lo[c] + slew);
      if (x < hi[c]) hi[c] = on ? Math.max(x, hi[c] - 3 * slew) : hi[c] - (hi[c] - x) * kHi;
      const y = u[c]; if (y < ulo[c]) ulo[c] = y; else if (creep) ulo[c] = Math.min(y, ulo[c] + slew);
      if (y > uhi[c]) uhi[c] = y; else uhi[c] = on ? Math.max(y, uhi[c] - 3 * slew) : uhi[c] - (uhi[c] - y) * kHi;
    }
    // цвет света — для быстрого цветного кода: точки, которые сейчас светятся; по возможности не выбитые в белое
    let R = 0, G = 0, B = 0, k = 0, R2 = 0, G2 = 0, B2 = 0, k2 = 0;
    if (ok && S > .2) for (let c = 0; c < 256; c++) {
      const up = u[c] - ulo[c]; if (up < 12 || up < .35 * (uhi[c] - ulo[c])) continue;
      const o0 = ((c >> 4) * 256 + (c & 15) * 4) * 4, base = .8 * ulo[c], thr = ulo[c] + .5 * up;
      for (let j = 0; j < 16; j++) {
        const o = o0 + ((j >> 2) * 64 + (j & 3)) * 4, r = d[o], g = d[o + 1], b = d[o + 2], mx = Math.max(r, g, b);
        if (mx < thr) continue;
        const a = Math.max(0, r - base), e = Math.max(0, g - base), f = Math.max(0, b - base);
        R2 += a; G2 += e; B2 += f; k2++;
        if (mx < 250) { R += a; G += e; B += f; k++; }
      }
    }
    this.rgb = k >= Math.max(6, .04 * k2) ? [R / k, G / k, B / k] : k2 ? [R2 / k2, G2 / k2, B2 / k2] : [0, 0, 0];
    return { val: S, on: .5, off: .35, ok, q: !ok ? 0 : mMax < need * 1.8 ? 1 : 2, bar: S, thr: .5, sig };
  },
  /* Вдали огонёк занимает 1–3 точки кадра. Пока не знаем, где он, берём самое яркое пятнышко 3×3 во всей рамке.
     Одновременно у каждой точки копится разброс яркости: где он заметно больше шума — там и мигает.
     Найдя это место, меряем только его: шум остальной рамки и ровные огни рядом больше не мешают. */
  pushWin(win, t, raw) {
    let s = raw, n = 1, i = win.length - 1;
    while (i >= 0 && win[i][0] > t - 150) { s += win[i][2]; n++; i--; } // передача медленная — усредняем ~150 мс
    win.push([t, s / n, raw]); while (win[0][0] < t - 8000) win.shift();
    return n;
  },
  senseFar(v, t) {
    const r = this.region(v), k = Math.min(1, 400 / Math.max(r.w, r.h)), W = Math.max(8, Math.round(r.w * k)), H = Math.max(8, Math.round(r.h * k)), n = W * H;
    if (this.cv.width !== W || this.cv.height !== H) { this.cv.width = W; this.cv.height = H; this.ctx.imageSmoothingQuality = 'high'; }
    if (!this.lum || this.lum.length !== n) this.lum = new Uint8Array(n);
    this.ctx.drawImage(v, r.x, r.y, r.w, r.h, 0, 0, W, H);
    const d = this.ctx.getImageData(0, 0, W, H).data, L = this.lum; let sum = 0;
    for (let i = 0, j = 0; j < n; i += 4, j++) { const x = (d[i] + 2 * d[i + 1] + d[i + 2]) >> 2; L[j] = x; sum += x; }
    const mean = sum / n; this.rgb = [0, 0, 0];
    let f = this.fv;
    if (!f || f.W !== W || f.H !== H) { f = this.fv = { W, H, mu: Float32Array.from(L), va: new Float32Array(n), t, t0: t, k: 0, m: 0, cand: -1, lock: -1, lockT: 0, wC: [], nC: 1, skip: [] }; this.win = []; }
    // первые кадры усредняем поровну: иначе шум самого первого кадра надолго выглядит как «мигание»
    const dt = clamp(t - f.t, 0, 250), q = Math.max(1 - Math.exp(-dt / 2500), 1 / ++f.m), mu = f.mu, va = f.va; f.t = t;
    let vs = 0;
    for (let j = 0; j < n; j++) { const e = L[j] - mu[j]; mu[j] += q * e; const x = va[j] + q * (e * e - va[j]); va[j] = x; vs += x; }
    const near = (a, b) => a >= 0 && b >= 0 && Math.abs(a % W - b % W) <= 1 && Math.abs((a / W | 0) - (b / W | 0)) <= 1;
    const wv = o => 4 * va[o] + 2 * (va[o - 1] + va[o + 1] + va[o - W] + va[o + W]) + va[o - W - 1] + va[o - W + 1] + va[o + W - 1] + va[o + W + 1];
    if (++f.k % 6 === 0 && t - f.t0 > 1500 && W > 8 && H > 8) {
      // край яркого неподвижного огня тоже «мигает» — от дрожания рук; его выдаёт сосед: ярче и спокойнее
      const edge = o => { for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) { const j = o + y * W + x; if (j >= 0 && j < n && mu[j] > mu[o] + 25 && va[j] < .3 * va[o]) return true; } return false; };
      const skipped = o => f.skip.some(s => s[1] > t && Math.abs(s[0] % W - o % W) <= 4 && Math.abs((s[0] / W | 0) - (o / W | 0)) <= 4);
      let bw = 0, bi = -1;
      for (let y = 2; y < H - 2; y++) for (let x = 2, o = y * W + 2; x < W - 2; x++, o++) { const w = wv(o); if (w > bw && !edge(o) && !skipped(o)) { bw = w; bi = o; } }
      const noise = 16 * vs / n, good = bi >= 0 && bw > 1.9 * noise;
      if (!good) { f.cand = -1; f.wC = []; } else if (!near(bi, f.cand)) { f.cand = bi; f.wC = []; }
      if (f.lock >= 0) { if (wv(f.lock) > 1.3 * noise) f.lockT = t; else if (t - f.lockT > 30000) { f.lock = -1; this.win = []; } }
      if (good && !near(f.cand, f.lock) && f.wC.length && t - f.wC[0][0] > 1000) {
        // мигает ли это место на самом деле: у ровного фонаря от дрожания рук скачут отдельные точки, а яркость пятна целиком не меняется
        const c = this.winStat(f.wC, f.nC);
        if (c.hi - c.lo < Math.max(c.need, .4 * c.hi)) {
          // 2 с без единой паузы — не сигнал; такое место пропускаем, с каждым разом дольше
          if (t - f.wC[0][0] > 2000) {
            const old = f.skip.find(s => near(s[0], f.cand)), dur = old ? Math.min(60000, old[2] * 2) : 15000;
            if (old) { old[1] = t + dur; old[2] = dur; } else { f.skip.push([f.cand, t + dur, dur]); if (f.skip.length > 30) f.skip.shift(); }
            f.cand = -1; f.wC = [];
          }
        // посреди знака не переключаемся: у нового места своя шкала яркости, и знак разорвался бы
        } else if ((f.lock < 0 || bw > 1.5 * wv(f.lock)) && !this.state && !this.L.segs.length) {
          const mid = (c.lo + c.hi) / 2; if (f.wC.some(w => w[0] > t - 3000 && w[1] > mid)) this.L.late = t;
          f.lock = f.cand; f.lockT = t; this.win = f.wC; f.wC = [];
        }
      }
    }
    const local = c => {
      const cx = c % W, cy = c / W | 0; let b = 0;
      for (let y = Math.max(1, cy - 1); y <= Math.min(H - 2, cy + 1); y++) for (let x = Math.max(1, cx - 1); x <= Math.min(W - 2, cx + 1); x++) {
        const o = y * W + x, q = L[o - W - 1] + L[o - W] + L[o - W + 1] + L[o - 1] + L[o] + L[o + 1] + L[o + W - 1] + L[o + W] + L[o + W + 1]; if (q > b) b = q;
      }
      return clamp(b / 9 - mean, 0, 255);
    };
    let raw;
    if (f.lock >= 0) raw = local(f.lock);
    else {
      let best = 0;
      for (let y = 1; y < H - 1; y++) {
        const o = y * W; let c0 = L[o - W] + L[o] + L[o + W], c1 = L[o - W + 1] + L[o + 1] + L[o + W + 1];
        for (let x = 1; x < W - 1; x++) { const c2 = L[o - W + x + 1] + L[o + x + 1] + L[o + W + x + 1], q = c0 + c1 + c2; if (q > best) best = q; c0 = c1; c1 = c2; }
      }
      raw = clamp(best / 9 - mean, 0, 255);
    }
    if (f.cand >= 0 && !near(f.cand, f.lock)) f.nC = this.pushWin(f.wC, t, local(f.cand));
    const avgN = this.pushWin(this.win, t, raw), win = this.win, val = win[win.length - 1][1];
    const { lo, hi, need } = this.winStat(win, avgN), range = hi - lo, ok = range >= need && win.length > 3, full = Math.max(12, hi * 1.25);
    return { val, on: lo + range * .58, off: lo + range * .42, ok, q: !ok ? 0 : range < need * 1.8 ? 1 : 2, bar: val / full, thr: (lo + range * .58) / full, sig: raw };
  },
  /* размах окна и какой перепад считать сигналом: заметно больше собственного шума камеры */
  winStat(win, avgN) {
    let lo = 255, hi = 0; for (const [, x] of win) { if (x < lo) lo = x; if (x > hi) hi = x; }
    const df = []; for (let i = 1; i < win.length; i++) df.push(Math.abs(win[i][2] - win[i - 1][2]));
    return { lo, hi, need: Math.max(2.5, 11 * (df.length ? median(df) : 1) / Math.sqrt(avgN)) };
  },
  measure(v, t) {
    if (this.far) return this.senseFar(v, t);
    const r = this.region(v);
    if (this.cv.width !== 64 || this.cv.height !== 64) { this.cv.width = this.cv.height = 64; this.ctx.imageSmoothingQuality = 'high'; }
    this.ctx.drawImage(v, r.x, r.y, r.w, r.h, 0, 0, 64, 64);
    return this.senseNear(this.ctx.getImageData(0, 0, 64, 64).data, t);
  },
  frame(t, viaRaf, run) {
    if (!this.stream || run !== this.run) return;
    const v = $('#rxVideo');
    if (this.ident) { if (v.readyState >= 2 && v.videoWidth) this.ident.frame(t, v); this.next(run); return; } // «Что мигает»: свой разбор кадра
    if (v.readyState >= 2 && v.videoWidth) {
      const m = this.measure(v, t);
      if (!(viaRaf && m.sig === this.lastVal)) { this.lastVal = m.sig; this.process(t, m); }
    }
    this.next(run);
  },
  process(t, m) {
    this.now = t;
    if (this.paused || performance.now() < this.holdUntil) { this.interrupt(t); return; }
    const want = m.ok && m.val > (this.state ? m.off : m.on) ? 1 : 0;
    // новое состояние принимаем, только если оно держится 2 кадра подряд (отсекаем мерцание)
    if (want !== this.state) {
      if (this.cand === null) this.cand = t;
      if (++this.candN >= 2) {
        this.state = want;
        if (want) { this.colorSeen = false; this.L.mute = false; this.L.edge(1, this.cand); }
        else if (this.colorSeen) this.L.cancel(); // это был цветной код, а не тире Морзе
        else this.L.edge(0, this.cand);
        this.cand = null; this.candN = 0;
      }
    } else { this.cand = null; this.candN = 0; }
    if (window.ColorRx && !this.far) { ColorRx.feed(t, m.ok && m.val > .2, this.rgb); if (ColorRx.sure) this.colorSeen = this.L.mute = true; }
    // свет горит ровно дольше 4 с — это не сигнал: принимаем его за новую «темноту»
    if (this.state && t - this.L.t > 4200 && !(window.ColorRx && ColorRx.syms)) this.resetSense();
    $('#rxLevel').style.width = clamp(m.bar) * 100 + '%';
    $('#rxThr').style.left = clamp(m.thr) * 100 + '%';
    this.onSignal?.(m.q);
    $('#rxLamp').classList.toggle('on', !!this.state);
    $('#rxAim').classList.toggle('weak', !m.ok);
    this.render();
  },
  render(force) {
    const now = performance.now();
    if (!force && now - this.lastRender < 90) return;
    this.lastRender = now;
    showListen(this.L.view(this.stream ? this.now : now), $('#rxCur'), $('#rxText'), 'Распознанный текст появится здесь');
  }
};
$('#rxStart').onclick = () => Rx.start();
$('#rxStop').onclick = () => Rx.stop();
$('#rxClear').onclick = () => { Rx.L.clear(); Rx.L.state = Rx.state; Rx.L.t = Rx.now; Rx.render(true); };

/* --- отстукивание: нажимаю в ритм того, что вижу --- */
const Pad = { L: new MorseListener(true), iv: 0 };
const padEl = $('#tapPad');
const padRender = () => showListen(Pad.L.view(performance.now()), $('#tapCur'), $('#tapText'), 'Нажимайте на кнопку в ритм вспышек');
const padEdge = s => {
  if (s === Pad.L.state) return;
  Pad.L.edge(s, performance.now()); padEl.classList.toggle('on', !!s);
  if (s) navigator.vibrate?.(8);
  clearInterval(Pad.iv); Pad.iv = setInterval(() => { padRender(); if (!Pad.L.state && !Pad.L.segs.length) clearInterval(Pad.iv); }, 100);
  padRender();
};
padEl.addEventListener('pointerdown', e => { e.preventDefault(); padEl.setPointerCapture?.(e.pointerId); padEdge(1); });
['pointerup', 'pointercancel', 'lostpointercapture'].forEach(ev => padEl.addEventListener(ev, () => padEdge(0)));
padEl.addEventListener('contextmenu', e => e.preventDefault());
$('#tapClear').onclick = () => { Pad.L.clear(); padRender(); };
const copyText = t => { const s = t.trim(); if (!s) return; navigator.clipboard?.writeText(s).then(() => toast('Скопировано'), () => toast(s)); };
$('#tapCopy').onclick = () => copyText(Pad.L.view(performance.now()).text);
$('#rxCopy').onclick = () => copyText(Rx.L.view(Rx.now || performance.now()).text);

renderDec(); renderAbc(); Rx.render(true); padRender();

/* ===== вкладки ===== */
document.querySelectorAll('nav button').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('nav button').forEach(x => x.classList.toggle('active', x === b));
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.id === 'tab-' + b.dataset.tab));
  if (b.dataset.tab === 'more') updateTorchInfo();
  if (b.dataset.tab !== 'morse') Rx.stop();
}));
const TORCH_HINT = $('#torchHint').innerHTML;
$('#ver').textContent = 'Light Live v' + VERSION + ' · работает офлайн';
if (isIOS && S.get('torchOk', null) !== true) {
  $('#torchHint').innerHTML = 'На iPhone вспышка работает с iOS 17.5 —<br>нажмите кнопку, чтобы проверить. Не включится — вкладка «Экран»';
  document.querySelector('nav button[data-tab="screen"]').click();
}

renderTorch(); renderScreen(); renderModes(); renderLast(); renderTimerSeg(); updateTorchInfo(); renderSound();
if ('serviceWorker' in navigator) {
  // новая версия скачивается целиком в фоне; как только готова — перезагружаемся, если это никому не помешает
  const had = !!navigator.serviceWorker.controller; let done = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!had || done) return; done = true;
    if (!active && !needWake() && $('#sheet').hidden && $('#dlg').hidden && !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)) location.reload();
    else toast('Обновление готово — появится при следующем открытии');
  });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
  navigator.serviceWorker.ready.then(r => r.active?.postMessage('assets')); // докачать шрифты и маяки для работы без сети
}
