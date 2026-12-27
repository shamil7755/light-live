'use strict';
/* Light Live — «Концерт»: много телефонов светят как один.
   Между собой телефоны не связаны. Рисунок света — функция точного времени, а время все сверяют с сервером сайта,
   поэтому достаточно, чтобы у всех был один и тот же код из шести знаков. Подключиться можно в любой момент. */

/* ===== точные часы =====
   Сервер в каждом ответе пишет время с точностью до секунды. Один ответ даёт границы, внутри которых лежит поправка наших часов;
   следующий запрос шлём так, чтобы он пришёлся на смену секунды посередине этих границ, — и границы сужаются вдвое. */
const Clock = {
  off: S.get('clkOff', 0), err: null, busy: null, saved: S.get('clkAt', 0),
  now() { return Date.now() + this.off; },
  sync(force) {
    if (this.busy) return this.busy;
    if (!force && this.err != null && Date.now() - this.saved < 600000) return Promise.resolve(true);
    return this.busy = this.run().finally(() => { this.busy = null; });
  },
  async run() {
    let lo = -Infinity, hi = Infinity, good = 0, rtt = 1e9;
    for (let i = 0; i < 11; i++) {
      if (good) {
        const wait = 1000 - ((Date.now() + (lo + hi) / 2 + rtt / 2) % 1000 + 1000) % 1000;
        await new Promise(r => setTimeout(r, wait));
      }
      try {
        const ctl = new AbortController(), kill = setTimeout(() => ctl.abort(), 3000), a = Date.now();
        const r = await fetch('manifest.webmanifest?t=' + a, { method: 'HEAD', cache: 'no-store', signal: ctl.signal }), b = Date.now(); clearTimeout(kill);
        const d = Date.parse(r.headers.get('date')); if (!d) throw 0;
        const l = d - b, h = d + 1000 - a;
        if (l > hi || h < lo) { lo = l; hi = h; } else { lo = Math.max(lo, l); hi = Math.min(hi, h); } // ответы спорят (часы телефона подвели сами себя) — верим последнему
        rtt = Math.min(rtt, b - a); good++;
        this.off = Math.round((lo + hi) / 2); this.err = Math.ceil((hi - lo) / 2); Conc.status();
        if (hi - lo < Math.max(30, rtt * 1.2)) break;
      } catch { if (++i > 3 && !good) break; }
    }
    if (good) { this.saved = Date.now(); S.set('clkOff', this.off); S.set('clkAt', this.saved); }
    return !!good;
  }
};

/* ===== что показываем ===== */
const CC_PAL = [['Белый', ['#ffffff']], ['Тёплый', ['#ffb35c']], ['Золото', ['#ffc42a', '#ffffff']], ['Красный', ['#ff1a1a']], ['Синий', ['#1a4dff']], ['Зелёный', ['#00ff4c']],
  ['Розовый', ['#ff2fa0']], ['Неон', ['#ff00ff', '#00ffff']], ['Огонь', ['#ff1a00', '#ff8a00', '#ffcc00']], ['Океан', ['#0033ff', '#00c8ff', '#00ffb3']],
  ['Радуга', ['#ff0000', '#ff8a00', '#ffe600', '#00ff4c', '#00c8ff', '#1a4dff', '#c02bff']], ['Красный и белый', ['#ff1a1a', '#ffffff']], ['Синий и жёлтый', ['#1a4dff', '#ffe600']],
  ['Синий, красный, зелёный', ['#00a3dd', '#ff1a1a', '#00c853']], ['Белый, синий, красный', ['#ffffff', '#1a4dff', '#ff1a1a']], ['Закат', ['#ff5e00', '#ff007b', '#7b2bff']]];
const fr = x => x - Math.floor(x), pick = (a, i) => a[((i % a.length) + a.length) % a.length];
/* b — номер доли с дробью, s — сектор, n — секторов, id — случайный номер телефона. Ни один рисунок не мигает чаще трёх раз в секунду */
const CC_FX = [
  ['Удар', 'Вспышка на каждую долю', (b, s, n, p) => ({ l: Math.exp(-3.2 * fr(b)), c: pick(p, Math.floor(b)) })],
  ['Волна', 'Свет катится по секторам', (b, s, n, p) => { const x = b / 4 - s / n; return { l: .04 + .96 * Math.max(0, Math.cos(2 * Math.PI * x)) ** 3, c: pick(p, Math.round(x)) }; }],
  ['Цвета', 'Новый цвет на каждую долю', (b, s, n, p) => ({ l: 1, c: pick(p, Math.floor(b) + s) })],
  ['Перелив', 'Цвета плавно перетекают', (b, s, n, p) => { const x = b / 4 + s / n, i = Math.floor(x); return { l: 1, c: mix(pick(p, i), pick(p, i + 1), smooth(x - i)) }; }],
  ['Шахматы', 'Чётные и нечётные секторы по очереди', (b, s, n, p) => ({ l: (Math.floor(b) + s) % 2 ? 0 : 1, c: pick(p, s) })],
  ['Бегущий', 'Секторы загораются по одному', (b, s, n, p) => ({ l: n < 2 ? Math.exp(-3.2 * fr(b)) : Math.floor(b) % n === s ? 1 : 0, c: pick(p, Math.floor(b / n)) })],
  ['Звёзды', 'Телефоны вспыхивают вразнобой', (b, s, n, p, id) => { const i = Math.floor(b), h = fr(Math.sin((i % 9973) * 12.9898 + id * 78.233) * 43758.5453); return { l: h < .3 ? Math.exp(-2.5 * fr(b)) : 0, c: pick(p, Math.floor(h * 97)) }; }],
  ['Дыхание', 'Все вместе медленно разгораются и гаснут', (b, s, n, p) => ({ l: (1 - Math.cos(b * Math.PI / 2)) / 2, c: pick(p, Math.floor(b / 4)) })],
];

/* ===== код: рисунок, цвета, темп, секторы, сдвиг доли и проверка от опечаток — 30 бит в шести знаках ===== */
const CC_ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ', BPM0 = 40, BPM1 = 180;
const ccSum = v => Math.imul(v ^ 0x155555, 2654435761) >>> 24;
function concCode(c) {
  const v = c.fx << 18 | c.pal << 14 | (c.bpm - BPM0) << 6 | (c.n - 1) << 4 | c.ph; let x = v * 256 + ccSum(v), s = '';
  for (let i = 0; i < 6; i++) { s = CC_ABC[x % 32] + s; x = Math.floor(x / 32); }
  return s;
}
function concParse(s) {
  s = String(s).toUpperCase().replace(/[\s-]/g, '').replace(/[OО]/g, '0').replace(/[IL]/g, '1').replace(/[АВЕКМНРСТХ]/g, q => 'ABEKMHPCTX'['АВЕКМНРСТХ'.indexOf(q)]);
  if (s.length !== 6 || [...s].some(q => !CC_ABC.includes(q))) return null;
  let x = 0; for (const q of s) x = x * 32 + CC_ABC.indexOf(q);
  const v = Math.floor(x / 256), c = { fx: v >> 18, pal: v >> 14 & 15, bpm: (v >> 6 & 255) + BPM0, n: (v >> 4 & 3) + 1, ph: v & 15 };
  return ccSum(v) === x % 256 && CC_FX[c.fx] && c.bpm <= BPM1 ? c : null;
}

/* ===== QR-код: одна версия (4-L, 33×33), до 78 знаков — под нашу короткую ссылку ===== */
function qrMatrix(text) {
  const data = [...new TextEncoder().encode(text)]; if (data.length > 78) return null;
  const bits = [], put = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push(v >> i & 1); };
  put(4, 4); put(data.length, 8); data.forEach(b => put(b, 8)); put(0, Math.min(4, 640 - bits.length)); while (bits.length % 8) bits.push(0);
  const cw = []; for (let i = 0; i < bits.length; i += 8) cw.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let p = 0; cw.length < 80; p ^= 1) cw.push(p ? 17 : 236);
  // коды Рида — Соломона: 20 проверочных байт
  const E = [], L = []; for (let i = 0, x = 1; i < 255; i++) { E[i] = x; L[x] = i; x <<= 1; if (x > 255) x ^= 285; }
  const mul = (a, b) => a && b ? E[(L[a] + L[b]) % 255] : 0; let g = [1];
  for (let i = 0; i < 20; i++) { const q = Array(g.length + 1).fill(0); g.forEach((a, j) => { q[j] ^= a; q[j + 1] ^= mul(a, E[i]); }); g = q; }
  const rem = [...cw, ...Array(20).fill(0)]; for (let i = 0; i < 80; i++) { const f = rem[i]; if (f) g.forEach((a, j) => { rem[i + j] ^= mul(a, f); }); }
  const all = [...cw, ...rem.slice(80)], N = 33, M = Array.from({ length: N }, () => Array(N).fill(null));
  const sq = (y, x, r, f) => { for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) if (M[y + i]?.[x + j] !== undefined) M[y + i][x + j] = f(Math.max(Math.abs(i), Math.abs(j))); };
  for (const [y, x] of [[3, 3], [3, N - 4], [N - 4, 3]]) sq(y, x, 4, d => +(d !== 2 && d !== 4));
  sq(26, 26, 2, d => +(d !== 1));
  for (let i = 8; i < N - 8; i++) M[6][i] = M[i][6] = +(i % 2 === 0);
  let f = 1 << 3, r = f << 10; for (let i = 14; i >= 10; i--) if (r >> i & 1) r ^= 0x537 << (i - 10); // уровень L, маска 0
  f = ((f << 10) | r) ^ 0x5412;
  for (let i = 0; i < 15; i++) { // младший бит — у верхнего левого угла по вертикали
    const b = f >> i & 1; M[i < 6 ? i : i < 8 ? i + 1 : N - 15 + i][8] = b; M[8][i < 8 ? N - 1 - i : i < 9 ? 7 : 14 - i] = b;
  }
  M[N - 8][8] = 1;
  let k = 0; for (let x = N - 1, up = true; x > 0; x -= 2, up = !up) { if (x === 6) x--; for (let i = 0; i < N; i++) { const y = up ? N - 1 - i : i; for (const c of [x, x - 1]) if (M[y][c] === null) { const b = k < 800 ? all[k >> 3] >> (7 - (k & 7)) & 1 : 0; k++; M[y][c] = b ^ +((y + c) % 2 === 0); } } }
  return M;
}
function qrDraw(cv, text) {
  const M = qrMatrix(text); if (!M) return false;
  const z = 8, n = M.length + 8, x = cv.getContext('2d'); cv.width = cv.height = n * z; x.fillStyle = '#fff'; x.fillRect(0, 0, n * z, n * z); x.fillStyle = '#000';
  M.forEach((row, i) => row.forEach((v, j) => { if (v) x.fillRect((j + 4) * z, (i + 4) * z, z, z); })); return true;
}

/* ===== экран «Концерт» ===== */
const Conc = {
  c: { fx: 0, pal: 10, bpm: 120, n: 1, ph: 0, ...S.get('conc', {}) }, sec: S.get('concSec', 0), how: S.get('concHow', 'screen'), nudge: S.get('concNudge', 0), id: Math.random() * 1000, taps: [], raf: 0,
  beat() { return (Clock.now() + this.nudge) * this.c.bpm / 60000 + this.c.ph / 16; },
  at(s, n = this.c.n) { return CC_FX[this.c.fx][2](this.beat(), s % n, n, CC_PAL[this.c.pal][1], this.id + s * 7); },
  link() { return new URL('./', location.href).href.split(/[?#]/)[0] + '#c=' + concCode(this.c); },
  set(o) { Object.assign(this.c, o); if (this.sec >= this.c.n) this.sec = 0; S.set('conc', this.c); this.render(); },
  open(joined) {
    $('#conc').hidden = false; $('#concJoined').hidden = !joined; $('#concSet').open = !joined; this.render(); Clock.sync(); this.loop();
  },
  close() { $('#conc').hidden = true; cancelAnimationFrame(this.raf); },
  status() {
    const e = Clock.err, old = Date.now() - Clock.saved < 43200000;
    $('#concClock').innerHTML = e != null ? `<b>Часы сверены</b>, точность ±${e} мс` : Clock.busy ? 'Сверяю часы…' : old ? '<b>Часы сверены раньше</b>, интернета сейчас нет' : 'Нет интернета: свет пойдёт по часам телефона, возможен сдвиг';
    $('#concClock').dataset.q = e != null ? (e < 80 ? 2 : 1) : old && !Clock.busy ? 1 : 0;
  },
  render() {
    const { c } = this, sw = p => p.length > 1 ? `linear-gradient(90deg,${p.join(',')})` : p[0];
    $('#concCode').textContent = concCode(c); qrDraw($('#concQr'), this.link());
    $('#concWhat').textContent = `${CC_FX[c.fx][0]} · ${CC_PAL[c.pal][0].toLowerCase()} · ${c.bpm} ударов в минуту`;
    $('#concFx').innerHTML = CC_FX.map(([n, d], i) => `<button data-i="${i}" class="${i === c.fx ? 'sel' : ''}"><b>${n}</b><small>${d}</small></button>`).join('');
    $('#concPal').innerHTML = CC_PAL.map(([n, p], i) => `<button data-i="${i}" class="${i === c.pal ? 'sel' : ''}" style="background:${sw(p)}" aria-label="${n}"></button>`).join('');
    $('#concBpm').value = c.bpm; $('#concBpmV').textContent = c.bpm;
    seg($('#concN'), [1, 2, 3, 4].map(n => [n, n === 1 ? 'Все вместе' : n]), c.n, v => this.set({ n: +v }));
    $('#concSecBox').hidden = c.n < 2; seg($('#concSec'), Array.from({ length: c.n }, (_, i) => [i, i + 1]), this.sec, v => { this.sec = +v; S.set('concSec', this.sec); });
    const noT = Torch.unusable(); if (noT) this.how = 'screen';
    seg($('#concHow'), [['screen', icon('screen') + ' Экран'], ['torch', icon('torch') + ' Вспышка', noT], ['both', icon('both') + ' Оба', noT]], this.how, v => { this.how = v; S.set('concHow', v); });
    $('#concNudge').value = this.nudge; $('#concNudgeV').textContent = (this.nudge > 0 ? '+' : '') + this.nudge + ' мс';
    $('#concView').innerHTML = '<i></i>'.repeat(Math.max(1, c.n)); this.status();
  },
  /* стучат в такт музыке: по нажатиям находим темп и место доли */
  tap() {
    const now = Clock.now() + this.nudge, t = this.taps; if (t.length && now - t[t.length - 1] > 2000) t.length = 0;
    t.push(now); if (t.length > 12) t.shift(); $('#concTap').classList.add('on'); setTimeout(() => $('#concTap').classList.remove('on'), 90);
    if (t.length < 4) { $('#concTapV').textContent = `ещё ${4 - t.length}`; return; }
    let n = t.length, mi = (n - 1) / 2, mt = t.reduce((a, x) => a + x - t[0], 0) / n, a = 0, b = 0; t.forEach((x, i) => { a += (i - mi) * (x - t[0] - mt); b += (i - mi) ** 2; }); // прямая через все нажатия
    let bpm = 60000 / (a / b); while (bpm > BPM1) bpm /= 2; while (bpm < BPM0) bpm *= 2; bpm = Math.round(bpm);
    let sx = 0, sy = 0; for (const x of t) { const q = 2 * Math.PI * fr(x * bpm / 60000); sx += Math.cos(q); sy += Math.sin(q); }
    this.set({ bpm, ph: ((Math.round(-Math.atan2(sy, sx) / (2 * Math.PI) * 16) % 16) + 16) % 16 }); $('#concTapV').textContent = bpm + ' в минуту';
  },
  loop() {
    cancelAnimationFrame(this.raf); if ($('#conc').hidden) return;
    if (stage.hidden && !document.hidden) [...$('#concView').children].forEach((el, i) => { const r = this.at(i); el.style.background = r.c; el.style.opacity = .06 + .94 * r.l; });
    this.raf = requestAnimationFrame(() => this.loop());
  },
  mode() { return { id: '_conc', name: 'Концерт · ' + concCode(this.c), noSpeed: true, live: true, f: () => this.at(this.sec) }; },
  start() { Clock.sync(); Engine.start(this.mode(), { temp: true, target: this.how, params: {}, speed: 1 }); document.documentElement.requestFullscreen?.().catch(() => {}); },
  join(s) { const c = concParse(s); if (!c) return false; this.c = c; S.set('conc', c); this.sec = Math.floor(Math.random() * c.n); S.set('concSec', this.sec); this.open(true); return true; }
};
MODES.push({ id: 'concert', cat: 'Полезное', ic: '', name: 'Концерт: общий свет', desc: 'Много телефонов светят и мигают как один', noSpeed: true, live: true, f: () => Conc.at(Conc.sec), sector: (i, n) => Conc.at(i, n) });
POPULAR.splice(2, 0, 'concert');
{ const prev = openSheet; openSheet = m => m.id === 'concert' ? Conc.open() : prev(m); }
$('#qConc').onclick = () => Conc.open();
$('#concX').onclick = () => Conc.close();
$('#concGo').onclick = () => Conc.start();
$('#concFx').onclick = e => { const b = e.target.closest('button'); if (b) Conc.set({ fx: +b.dataset.i }); };
$('#concPal').onclick = e => { const b = e.target.closest('button'); if (b) Conc.set({ pal: +b.dataset.i }); };
$('#concBpm').oninput = e => Conc.set({ bpm: +e.target.value });
$('#concTap').addEventListener('pointerdown', e => { e.preventDefault(); Conc.tap(); });
$('#concNudge').oninput = e => { Conc.nudge = +e.target.value; S.set('concNudge', Conc.nudge); $('#concNudgeV').textContent = (Conc.nudge > 0 ? '+' : '') + Conc.nudge + ' мс'; };
$('#concShare').onclick = async () => {
  const url = Conc.link();
  if (navigator.share) { try { await navigator.share({ title: 'Light Live: общий свет', text: 'Открой и нажми «Светить вместе». Код: ' + concCode(Conc.c), url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  copyText(url);
};
$('#concIn').addEventListener('input', e => { const v = e.target.value; if (v.replace(/[\s-]/g, '').length < 6) return; if (Conc.join(v)) { e.target.value = ''; e.target.blur(); toast('Код принят'); } else toast('Такого кода нет — проверьте знаки'); });
$('#concClock').onclick = () => { Clock.err = null; Clock.sync(true).then(() => Conc.status()); Conc.status(); };
const concHash = () => {
  if (location.hash === '#sos' || location.hash === '#concert') { const s = location.hash === '#sos'; history.replaceState(null, '', location.pathname); if (s) startMode(modeById('sos')); else Conc.open(); return; } // ярлыки на иконке (Android)
  const m = location.hash.match(/^#c=([^&]+)/); if (!m) return; history.replaceState(null, '', location.pathname + location.search); let s = m[1]; try { s = decodeURIComponent(s); } catch {} if (!Conc.join(s)) toast('Ссылка на концерт повреждена'); };
addEventListener('hashchange', concHash); concHash();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && (!$('#conc').hidden || Engine.mode?.id === '_conc')) Clock.sync(true).then(() => Conc.status()); });
renderModes();
