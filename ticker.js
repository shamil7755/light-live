'use strict';
/* Light Live — бегущая строка.
   Строка разрезана на узкие плитки (256 точек). Каждая рисуется один раз, заранее, ещё за краем экрана, и становится
   отдельным слоем; полосу из плиток двигает системная анимация, то есть видеочип, а не страница: сколько кадров умеет
   экран, столько и будет. В работе только плитки рядом с экраном, поэтому ни память, ни длина текста не мешают. */

/* ===== шрифты (лежат в папке fonts, работают без интернета) ===== */
const TK_FONTS = [
  ['Для дали', [['sys', 'Обычный'], ['russo', 'Плакат'], ['rubik', 'Жирный мягкий'], ['monts', 'Жирный ровный'], ['oswald', 'Узкий'], ['sofiaxc', 'Очень узкий'], ['rubmono', 'Кирпич'], ['tektur', 'Техно']]],
  ['С характером', [['dela', 'Тяжёлый'], ['unbound', 'Космос'], ['seymour', 'Афиша'], ['stalin', 'Конструктор'], ['slab', 'С засечками'], ['playfair', 'Газета'], ['yeseva', 'Элегантный'], ['comfort', 'Круглый'], ['kelly', 'Квадратный'], ['balsam', 'Маркер'], ['jbmono', 'Машинка'], ['press', 'Пиксели'], ['handjet', 'Табло']]],
  ['От руки', [['lobster', 'Вывеска'], ['pacifico', 'Кисть'], ['caveat', 'Почерк'], ['marck', 'Перо'], ['vibes', 'Каллиграфия'], ['neucha', 'Комикс'], ['amatic', 'Тонкий']]],
  ['Необычные', [['ruslan', 'Старинный'], ['wet', 'Краска течёт'], ['bubbles', 'Пузыри'], ['glitch', 'Помехи']]],
];
const TK_FONT_IDS = TK_FONTS.flatMap(g => g[1].map(f => f[0]));
(() => {
  const s = document.createElement('style');
  s.textContent = TK_FONT_IDS.filter(f => f !== 'sys').map(f => `@font-face{font-family:"LL ${f}";src:url(fonts/${f}.woff2) format("woff2");font-weight:100 900;font-display:swap}`).join('\n');
  document.head.appendChild(s);
})();
const TK_REF = 200; // эталонный кегль: вся разметка в нём, на экран — масштабом
const TK_TW = 256;  // ширина плитки в точках экрана
const TK_BL = 2;    // нахлёст на соседей: слои стоят на дробных точках, без нахлёста на стыке была бы видна линия
const tkFamily = id => (id === 'sys' ? '' : `"LL ${id}", `) + 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const tkFontCss = id => `900 ${TK_REF}px ${tkFamily(id)}`;
const tkLoad = (id, text) => id === 'sys' ? Promise.resolve() : document.fonts.load(tkFontCss(id), text || 'Аб').catch(() => {});

/* ===== обводки: o — насколько выступает наружу, доля кегля ===== */
const TK_OUT = [
  ['none', 'Нет', 0], ['thin', 'Тонкая', .018], ['mid', 'Средняя', .04], ['thick', 'Толстая', .075], ['fat', 'Очень толстая', .12],
  ['double', 'Двойная', .11], ['triple', 'Тройная', .13], ['inner', 'Внутренняя', 0], ['dash', 'Пунктир', .012], ['dots', 'Точки', .02],
  ['hollow', 'Только контур', .028], ['hollow2', 'Толстый контур', .07], ['hollow3', 'Двойной контур', .085], ['tube', 'Неоновая трубка', .06],
];
const tkOut = id => TK_OUT.find(x => x[0] === id) || TK_OUT[0];
/* ===== тени ===== */
const TK_SH = [['none', 'Нет'], ['soft', 'Мягкая'], ['hard', 'Чёткая'], ['far', 'Парящая'], ['d3', 'Объём вправо'], ['d3l', 'Объём влево'], ['long', 'Длинная'],
  ['glow', 'Свечение'], ['neon', 'Неон'], ['fire', 'Огонь'], ['ana', '3D-очки'], ['layers', 'Слои'], ['echo', 'Эхо'], ['inset', 'Вдавленные'], ['bevel', 'Рельеф']];
/* из чего складывается тень: F — высота кегля в точках, q — сила */
function tkShadow(o, F) {
  const q = o.shW, glowing = o.shadow === 'glow' || o.shadow === 'neon', lum = h => { const [r, g, b] = hex2rgb(h); return .3 * r + .59 * g + .11 * b; };
  // если цвет тени такой же, как у букв, она сольётся — берём тёмный (для тёмных букв — светлый) оттенок; свечение, наоборот, чёрным не бывает
  const c = glowing ? (lum(o.shColor) < 30 ? (lum(o.color) < 30 ? '#ffffff' : o.color) : o.shColor) : o.shColor === o.color ? (lum(o.color) > 60 ? mix(o.color, '#000000', .58) : mix(o.color, '#ffffff', .55)) : o.shColor;
  switch (o.shadow) {
    case 'soft': return [{ t: 'blur', c, s: .045 * F * q, dx: .02 * F * q, dy: .035 * F * q, a: .95 }];
    case 'hard': return [{ t: 'copy', c, dx: .05 * F * q, dy: .05 * F * q }];
    case 'far': return [{ t: 'blur', c, s: .022 * F, dx: .1 * F * q, dy: .12 * F * q, a: .85 }];
    case 'd3': return [{ t: 'ext', c, n: .085 * F * q, sx: 1, sy: 1 }];
    case 'd3l': return [{ t: 'ext', c, n: .085 * F * q, sx: -1, sy: 1 }];
    case 'long': return [{ t: 'ext', c, n: Math.min(.8 * F * q, 900), sx: 1, sy: 1 }];
    case 'glow': return [{ t: 'blur', c, s: .07 * F * q }, { t: 'blur', c, s: .025 * F * q }];
    case 'neon': return [{ t: 'blur', c, s: .13 * F * q, a: .9 }, { t: 'blur', c, s: .05 * F * q }, { t: 'blur', c, s: .016 * F * q }];
    case 'fire': return [{ t: 'blur', c: '#ff2a00', s: .06 * F * q, dy: -.1 * F * q }, { t: 'blur', c: '#ff8a00', s: .035 * F * q, dy: -.05 * F * q }, { t: 'blur', c: '#ffe600', s: .015 * F * q, dy: -.015 * F * q }];
    case 'ana': return [{ t: 'copy', c: '#00e5ff', dx: -.035 * F * q }, { t: 'copy', c: '#ff1a3c', dx: .035 * F * q }];
    case 'layers': return [{ t: 'copy', c: mix(c, '#000000', .6), dx: .09 * F * q, dy: .09 * F * q }, { t: 'copy', c: mix(c, '#000000', .3), dx: .06 * F * q, dy: .06 * F * q }, { t: 'copy', c, dx: .03 * F * q, dy: .03 * F * q }];
    case 'echo': return [{ t: 'copy', c, dx: .27 * F * q, a: .16 }, { t: 'copy', c, dx: .18 * F * q, a: .3 }, { t: 'copy', c, dx: .09 * F * q, a: .55 }];
    case 'inset': return [{ t: 'inset', c, dx: .035 * F * q, dy: .035 * F * q, a: .9 }];
    case 'bevel': return [{ t: 'inset', c: '#ffffff', dx: .028 * F * q, dy: .028 * F * q, a: .75 }, { t: 'inset', c: '#000000', dx: -.028 * F * q, dy: -.028 * F * q, a: .6 }];
    default: return [];
  }
}
const TK_DEF = { font: 'sys', size: 1, wide: 1, fit: true, upper: true, outline: 'none', olW: 1, olColor: '#ff1a1a', shadow: 'glow', shW: 1, shColor: '#ffd23f', color: '#ffd23f', bg: '#000000', dir: 'left', loop: 'out', pos: 'auto', hz: 'max', fps: false };
cfg.ticker = { ...TK_DEF, ...S.get('ticker', {}) };
if (!TK_FONT_IDS.includes(cfg.ticker.font)) cfg.ticker.font = 'sys';
const TK_STYLES = [
  ['Как раньше', { font: 'sys', color: '#ffd23f', bg: '#000000', outline: 'none', shadow: 'glow', shColor: '#ffd23f' }],
  ['Видно издалека', { font: 'rubik', color: '#000000', bg: '#ffe600', outline: 'none', shadow: 'none' }],
  ['Белым по чёрному', { font: 'oswald', color: '#ffffff', bg: '#000000', outline: 'none', shadow: 'none' }],
  ['Тревога', { font: 'russo', color: '#ffffff', bg: '#e00000', outline: 'mid', olColor: '#000000', shadow: 'none' }],
  ['Комикс', { font: 'dela', color: '#ffe600', bg: '#0090ff', outline: 'thick', olColor: '#000000', shadow: 'hard', shColor: '#ff1a3c' }],
  ['Неон', { font: 'comfort', color: '#ffffff', bg: '#0a0014', outline: 'tube', olColor: '#ff2fa0', shadow: 'neon', shColor: '#ff2fa0' }],
  ['Объём', { font: 'rubik', color: '#ff9a1a', bg: '#101018', outline: 'thin', olColor: '#ffffff', shadow: 'd3', shColor: '#8a2b00' }],
  ['Ретро', { font: 'lobster', color: '#ffe2b0', bg: '#3a1f4a', outline: 'none', shadow: 'layers', shColor: '#ff5e3a' }],
  ['Табло', { font: 'handjet', color: '#ff3b1a', bg: '#000000', outline: 'none', shadow: 'glow', shColor: '#ff3b1a' }],
  ['Огонь', { font: 'russo', color: '#fff2a0', bg: '#140000', outline: 'none', shadow: 'fire' }],
  ['3D-очки', { font: 'monts', color: '#ffffff', bg: '#000000', outline: 'none', shadow: 'ana' }],
  ['Контур', { font: 'unbound', color: '#ffffff', bg: '#000000', outline: 'hollow2', olColor: '#00e5ff', shadow: 'none' }],
  ['Золото', { font: 'playfair', color: '#e0ac2a', bg: '#140e02', outline: 'thin', olColor: '#6b4e0c', shadow: 'bevel' }],
  ['Карнавал', { font: 'pacifico', color: '#ffffff', bg: '#6a00c8', outline: 'triple', olColor: '#ff2fa0', shadow: 'soft', shColor: '#000000' }],
];

/* ===== текст ===== */
const tkSplit = (() => { try { const s = new Intl.Segmenter('ru', { granularity: 'grapheme' }); return t => [...s.segment(t)].map(x => x.segment); } catch { return t => Array.from(t); } })();
const tkText = (t, o) => {
  t = String(t).replace(/\s+/g, ' ').trim() || ' ';
  return o.upper ? t.toLocaleUpperCase(/[əğışƏĞİŞ]/.test(t) ? 'az' : 'ru') : t; // азербайджанское/турецкое i → İ
};
const tkProbe = document.createElement('canvas').getContext('2d');
/* настоящие границы букв по высоте: рисуем и смотрим на точки — measureText в Safari ошибается на несколько процентов */
const tkInk = (() => {
  const cache = new Map(), Z = 2, F = TK_REF * Z, cv = document.createElement('canvas'), W = F * 2, H = F * 3, base = F * 1.8;
  return (font, text) => {
    const set = [...new Set(tkSplit(text))].filter(g => g.trim()).sort(), css = tkFontCss(font);
    const key = font + (font === 'sys' || document.fonts.check(css, text) ? '+' : '-') + set.join('');
    let r = cache.get(key); if (r) return r;
    cv.width = W; cv.height = H; // заодно очищает
    const x = cv.getContext('2d', { willReadFrequently: true });
    x.font = css.replace(TK_REF + 'px', F + 'px'); x.textBaseline = 'alphabetic'; x.fillStyle = '#000';
    const main = set.filter(g => /[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(g)); // запятые и скобки свисают ниже строки — размер считаем без них
    for (const g of main.length ? main : set) x.fillText(g, F * .5, base);
    const d = x.getImageData(0, 0, W, H).data; let top = -1, bot = -1;
    for (let y = 0; y < H; y++) for (let i = y * W * 4 + 3, e = i + W * 4; i < e; i += 4) if (d[i] > 110) { if (top < 0) top = y; bot = y; break; }
    r = top < 0 ? { asc: .7 * TK_REF, desc: 0 } : { asc: (base - top) / Z, desc: (bot + 1 - base) / Z };
    // и самая широкая буква — каждая отдельно, помельче
    const f2 = 100, w2 = 360, h2 = 320; let widest = 1; cv.width = w2; cv.height = h2;
    x.font = css.replace(TK_REF + 'px', f2 + 'px'); x.textBaseline = 'alphabetic'; x.fillStyle = '#000';
    for (const g of set) {
      x.clearRect(0, 0, w2, h2); x.fillText(g, 120, 190);
      const a = new Uint32Array(x.getImageData(0, 0, w2, h2).data.buffer); let l = w2, q = -1;
      for (let i = 0; i < a.length; i++) if (a[i] >>> 24 > 110) { const c = i % w2; if (c < l) l = c; if (c > q) q = c; }
      if (q >= l) widest = Math.max(widest, (q - l + 1) * TK_REF / f2);
    }
    r.widest = widest;
    cv.width = cv.height = 1; if (cache.size > 60) cache.clear(); cache.set(key, r); return r;
  };
})();

/* ===== рисование плиток ===== */
class TickerView {
  constructor(cv) {
    this.cv = cv; this.x = cv ? cv.getContext('2d', { alpha: false }) : null;
    this.tiles = new Map(); this.pool = []; this.scr = new Map(); this.lay = new Map(); this.c = null; this.o = null;
  }
  /* разметка под размер экрана: wCss×hCss — размер в обычных пикселях */
  layout(o, raw, wCss, hCss) {
    const dpr = Math.min(window.devicePixelRatio || 1, 3), s = Math.min(dpr, Math.max(1.6, Math.sqrt(2.1e6 / Math.max(1, wCss * hCss)))); // огромным буквам тройная плотность не нужна, а память телефона бережём
    const PW = Math.max(2, Math.round(wCss * s)), PH = Math.max(2, Math.round(hCss * s));
    if (this.cv && (this.cv.width !== PW || this.cv.height !== PH)) { this.cv.width = PW; this.cv.height = PH; }
    const text = tkText(raw, o), p = tkProbe, parts = tkSplit(text);
    p.font = tkFontCss(o.font); p.textBaseline = 'alphabetic'; p.textAlign = 'left';
    const m = p.measureText(text), { asc, desc, widest } = tkInk(o.font, text), R = TK_REF;
    const ow = tkOut(o.outline)[2] * R * o.olW, inkH = asc + desc + 2 * ow, k = PH * o.size / inkH;
    let kx = k * o.wide;
    if (o.fit) kx = Math.min(kx, Math.max(.16 * k, (.95 * PW - 2 * ow * k) / widest)); // самая широкая буква целиком на экране
    Object.assign(this, { o: { ...o }, text, PW, PH, k, kx, ow, tw: m.width, base: (PH - inkH * k) / 2 + (asc + ow) * k });
    // тени: у каждой свой масштаб слоя (z) и запас по краям (mx)
    this.ops = tkShadow(o, R * k); this.SH = Math.ceil(PH / 256) * 256; this.lay = new Map();
    let ext = 0, smin = 1e9, bx = 0;
    for (const q of this.ops) {
      q.dx = Math.round(q.dx || 0); q.dy = Math.round(q.dy || 0);
      const e = q.t === 'blur' ? 3 * q.s + Math.max(Math.abs(q.dx), Math.abs(q.dy)) : q.t === 'ext' ? q.n : Math.abs(q.dx);
      if (q.t === 'blur') { smin = Math.min(smin, q.s); bx = Math.max(bx, e); } else q.mx = Math.ceil(e / 2 + 2) * 2;
      q.z = q.t === 'ext' && q.n > 200 ? 2 : 1;
      if (q.t !== 'inset') ext = Math.max(ext, e);
    }
    // размытие — в уменьшенном масштабе, на сетке, кратной 256 (иначе на стыках плиток были бы полосы), одним слоем на все размытия
    for (const q of this.ops) if (q.t === 'blur') { q.z = smin > 14 ? 4 : smin > 7 ? 2 : 1; q.mx = Math.ceil((bx + 8) / 256) * 256; }
    // слова рисуем по отдельности: на плитку попадает одно-два, а не весь текст
    const over = .6 * R * kx + ow * k; this.words = [];
    for (const w of text.matchAll(/\S+/g)) { const x = w.index ? p.measureText(text.slice(0, w.index)).width : 0, ww = p.measureText(w[0]).width; this.words.push({ t: w[0], x, a: x * kx - over, b: (x + ww) * kx + over }); }
    this.xL = -Math.max(0, m.actualBoundingBoxLeft || 0) * kx - ow * k - ext - 2;
    this.xR = Math.max(m.width, m.actualBoundingBoxRight || 0) * kx + ow * k + ext + 2;
    this.iMin = Math.floor(this.xL / TK_TW); this.iMax = Math.floor(this.xR / TK_TW);
    this.cont = o.loop === 'cont'; this.N = Math.ceil((m.width + Math.max(.45 * R, 1.2 * ow)) * kx / TK_TW); this.per = this.N * TK_TW; // «без пауз»: повтор через целое число плиток
    this.rsv = .15 * PW; // строка уходит целиком за край и ещё 15 % экрана про запас
    this.c0 = (this.xL - this.rsv - PW / 2) / kx; this.c1 = (this.xR + this.rsv + PW / 2) / kx;
    const cw = m.width / Math.max(1, parts.length) * kx;
    this.vRef = Math.min((PW + cw) / 1.9, cw * 4.5) / kx; // скорость 1×: буква видна около 2 секунд, но не быстрее 4–5 букв в секунду
    if (this.c === null) this.c = this.cont ? PW * .45 / kx : o.dir === 'right' ? this.c1 : this.c0;
    for (const t of this.tiles.values()) { t.remove(); this.pool.push(t); }
    this.tiles.clear(); this.pool = this.pool.filter(t => t.height === PH);
    this.maxTiles = Math.max(Math.ceil(PW / TK_TW) + 8, Math.min(400, Math.floor(40e6 / (TK_TW * PH * 4))));
  }
  scratch(name, w, h) {
    let q = this.scr.get(name);
    if (!q) { const cv = document.createElement('canvas'); q = { cv, x: cv.getContext('2d') }; this.scr.set(name, q); }
    if (q.cv.width !== w || q.cv.height !== h) { q.cv.width = w; q.cv.height = h; }
    else { q.x.setTransform(1, 0, 0, 1, 0, 0); q.x.globalAlpha = 1; q.x.globalCompositeOperation = 'source-over'; q.x.clearRect(0, 0, w, h); }
    return q;
  }
  /* обход слов, которые попадают на участок полосы [x0, x0+w) */
  each(c, x0, w, sc, fn) {
    const { kx, k, per } = this, n0 = this.cont ? Math.floor((x0 - this.xR) / per) : 0, n1 = this.cont ? Math.ceil((x0 + w - this.xL) / per) : 0;
    c.font = tkFontCss(this.o.font); c.textBaseline = 'alphabetic'; c.textAlign = 'left'; c.lineJoin = 'round';
    for (let n = n0; n <= n1; n++) for (const q of this.words) {
      const off = n * per; if (off + q.b < x0 || off + q.a > x0 + w) continue;
      c.setTransform(kx * sc, 0, 0, k * sc, (off - x0) * sc, this.base * sc); fn(q.t, q.x);
    }
    c.setTransform(1, 0, 0, 1, 0, 0);
  }
  fill(c, x0, w, sc, col) { c.fillStyle = col; this.each(c, x0, w, sc, (t, x) => c.fillText(t, x, 0)); }
  stroke(c, x0, w, sc, col, lw) { c.strokeStyle = col; c.lineWidth = lw; this.each(c, x0, w, sc, (t, x) => c.strokeText(t, x, 0)); }
  /* наружная обводка одной толщины со всех сторон. Если буквы сжаты по ширине, сбоку она вышла бы тоньше —
     рисуем один раз и «растягиваем» вбок сдвигами 1+1+2+4+8… (раньше это были десятки обводок на плитку) */
  ring(c, x0, w, sc, col, r) {
    const d = r * (this.k - this.kx) * sc; c.lineCap = 'round';
    if (d < .6) { this.stroke(c, x0, w, sc, col, 2 * r); return; }
    const half = Math.round(d), all = 2 * half, D = half + 2, W = Math.round(w * sc) + 2 * D, H = c.canvas.height, got = Math.max(1, Math.floor(.2 * r * this.kx * sc));
    let X = this.scratch('R' + W + '_' + H, W, H), Y = this.scratch('S' + W + '_' + H, W, H);
    X.x.lineCap = 'round'; this.stroke(X.x, x0 - D / sc, W / sc, sc, col, 2 * r);
    for (let span = 0; span < all;) { const st = Math.min(span + got, all - span); Y.x.clearRect(0, 0, W, H); Y.x.drawImage(X.cv, 0, 0); Y.x.drawImage(X.cv, st, 0); [X, Y] = [Y, X]; span += st; }
    c.drawImage(X.cv, -D - half, 0);
  }
  erase(c, f) { c.globalCompositeOperation = 'destination-out'; f(); c.globalCompositeOperation = 'source-over'; }
  /* буквы с обводкой на участке [x0, x0+w); sc — масштаб */
  body(c, x0, w, sc = 1) {
    const { o } = this, R = TK_REF, r = this.ow, F = col => this.fill(c, x0, w, sc, col), G = (col, q) => this.ring(c, x0, w, sc, col, q);
    switch (o.outline) {
      case 'none': F(o.color); break;
      case 'double': G(o.olColor, r); G(o.bg, r * .55); F(o.color); break;
      case 'triple': G(o.olColor, r); G(o.color, r * .68); G(o.olColor, r * .36); F(o.color); break;
      case 'inner': F(o.color); c.globalCompositeOperation = 'source-atop'; this.stroke(c, x0, w, sc, o.olColor, .07 * R * o.olW); c.globalCompositeOperation = 'source-over'; break;
      case 'dash': F(o.color); c.lineCap = 'butt'; c.setLineDash([.075 * R, .05 * R]); this.stroke(c, x0, w, sc, o.olColor, .024 * R * o.olW); c.setLineDash([]); break;
      case 'dots': F(o.color); c.lineCap = 'round'; c.setLineDash([0, .075 * R]); this.stroke(c, x0, w, sc, o.olColor, .04 * R * o.olW); c.setLineDash([]); break;
      case 'hollow': case 'hollow2': G(o.olColor, r); this.erase(c, () => F('#000')); break;
      case 'hollow3': G(o.olColor, r); this.erase(c, () => G('#000', r * .66)); G(o.olColor, r * .33); this.erase(c, () => F('#000')); break;
      case 'tube': G(o.olColor, r); G('#ffffff', r * .66); G(o.olColor, r * .34); this.erase(c, () => F('#000')); break;
      default: G(o.olColor, r); F(o.color);
    }
  }
  /* слой плитки i: силуэт букв цвета col (для теней) или сами буквы (col не задан); масштаб 1/z, запас mx с боков */
  layer(i, z, mx, col) {
    const key = 'L' + z + '_' + mx + '_' + (col || ''); if (this.lay.get(key) === i) return this.scr.get(key);
    const w = TK_TW + 2 * mx, x0 = i * TK_TW - mx, q = this.scratch(key, w / z, col || z > 1 ? this.SH / z : this.PH), sc = 1 / z, ot = this.o.outline;
    if (!col) this.body(q.x, x0, w, sc);
    else {
      if (ot === 'hollow3') this.body(q.x, x0, w, sc);
      else if (this.ow > 0) { this.ring(q.x, x0, w, sc, '#000', this.ow); if (/^(hollow|tube)/.test(ot)) this.erase(q.x, () => this.fill(q.x, x0, w, sc, '#000')); else this.fill(q.x, x0, w, sc, '#000'); }
      else this.fill(q.x, x0, w, sc, '#000');
      q.x.globalCompositeOperation = 'source-in'; q.x.fillStyle = col; q.x.fillRect(0, 0, q.cv.width, q.cv.height); q.x.globalCompositeOperation = 'source-over';
    }
    this.lay.set(key, i); return q;
  }
  /* размытие: несколько уменьшений вдвое и обратных увеличений — быстро на любом телефоне и одинаково везде.
     Холсты не мельче 260×260: меньшие браузер уводит с видеочипа в обычную память, и каждая пересылка туда-обратно тормозит */
  blur(src, sigma) {
    const w = src.cv.width, h = src.cv.height, lv = clamp(Math.log2(Math.max(.6, sigma) / .553), 1, 6), n0 = Math.min(5, Math.floor(lv)), f = clamp(lv - n0, 0, 1);
    const lay = (tag, j) => this.scratch(tag + j + '_' + w, Math.max(260, w >> j), Math.max(260, h >> j));
    const put = (to, j, from, i) => to.x.drawImage(from.cv, 0, 0, w >> i, h >> i, 0, 0, w >> j, h >> j);
    const D = [src], n1 = f > .02 ? n0 + 1 : n0;
    for (let j = 1; j <= n1; j++) { const q = lay('D', j); put(q, j, D[j - 1], j - 1); D.push(q); }
    const up = (n, tag) => { let X = D[n]; for (let j = n - 1; j >= 1; j--) { const q = lay(tag, j); put(q, j, X, j + 1); X = q; } return X; };
    const X0 = up(n0, 'P'); let out = X0;
    if (n1 > n0) { const X1 = up(n1, 'Q'), M = lay('M', 1); M.x.globalAlpha = 1 - f; put(M, 1, X0, 1); M.x.globalCompositeOperation = 'lighter'; M.x.globalAlpha = f; put(M, 1, X1, 1); out = M; }
    return out.cv;
  }
  /* плитка: участок полосы шириной 256 точек плюс нахлёст на соседей. Холст обычный, не «alpha: false»:
     у непрозрачного слоя Safari смешивает край с чёрным, и на стыках видны тонкие линии */
  render(i, t) {
    const T = t.getContext('2d'), W = TK_TW + 2 * TK_BL, x0 = i * TK_TW - TK_BL, { o } = this;
    T.setTransform(1, 0, 0, 1, 0, 0); T.globalAlpha = 1; T.globalCompositeOperation = 'source-over'; T.fillStyle = o.bg; T.fillRect(0, 0, W, this.PH);
    const apart = this.ops.some(q => q.t === 'inset') || /^(inner|hollow|tube)/.test(o.outline), A = apart ? this.layer(i, 1, TK_BL) : null;
    for (const q of this.ops) {
      const L = this.layer(i, q.z, q.mx, q.c), w = L.cv.width, h = L.cv.height, al = q.a ?? 1;
      if (q.t === 'inset') { // часть букв, которую не закрывает их же сдвинутая копия, — внутренняя тень
        const B = this.scratch('B' + w, w, h); B.x.drawImage(L.cv, 0, 0); B.x.globalCompositeOperation = 'destination-out'; B.x.drawImage(L.cv, q.dx, q.dy); B.x.globalCompositeOperation = 'source-over';
        A.x.globalCompositeOperation = 'source-atop'; A.x.globalAlpha = al; A.x.drawImage(B.cv, TK_BL - q.mx, 0); A.x.globalAlpha = 1; A.x.globalCompositeOperation = 'source-over'; this.lay.delete('L1_' + TK_BL + '_');
      } else if (q.t === 'copy') { T.globalAlpha = al; T.drawImage(L.cv, TK_BL - q.mx + q.dx, q.dy); T.globalAlpha = 1; }
      else if (q.t === 'blur') { const M = this.blur(L, q.s / q.z); T.globalAlpha = al; T.drawImage(M, 0, 0, w >> 1, h >> 1, TK_BL - q.mx + q.dx, q.dy, w * q.z, h * q.z); T.globalAlpha = 1; }
      else { // объём: сдвиги 1+1+2+4+8… — сплошной «хвост» за несколько шагов
        let X = this.scratch('B' + w, w, h), Y = this.scratch('C' + w, w, h), n = Math.max(1, Math.round(q.n / q.z)), d = 1; X.x.drawImage(L.cv, 0, 0);
        while (d < n) { const st = Math.min(d, n - d); Y.x.clearRect(0, 0, w, h); Y.x.drawImage(X.cv, 0, 0); Y.x.drawImage(X.cv, st * q.sx, st * q.sy); [X, Y] = [Y, X]; d += st; }
        T.drawImage(X.cv, TK_BL - q.mx, 0, w * q.z, h * q.z);
      }
    }
    if (A) T.drawImage(A.cv, 0, 0); else this.body(T, x0, W);
  }
  has(i) { return this.cont || (i >= this.iMin && i <= this.iMax); }
  /* готовая плитка; keep — номера, которые сейчас нельзя выбрасывать */
  tile(i, keep) {
    let t = this.tiles.get(i);
    if (t) { this.tiles.delete(i); this.tiles.set(i, t); return t; }
    for (const [j, v] of this.tiles) { if (this.tiles.size < this.maxTiles) break; if (keep?.has(j)) continue; this.tiles.delete(j); v.remove(); this.pool.push(v); }
    t = this.pool.pop() || document.createElement('canvas');
    if (t.width !== TK_TW + 2 * TK_BL || t.height !== this.PH) { t.width = TK_TW + 2 * TK_BL; t.height = this.PH; }
    const twin = this.cont && [...this.tiles.keys()].find(j => (j - i) % this.N === 0); // у повтора такая же плитка уже есть — копируем
    if (twin !== false && twin !== undefined) t.getContext('2d').drawImage(this.tiles.get(twin), 0, 0); else this.render(i, t);
    this.tiles.set(i, t); return t;
  }
  /* разовый рисунок на свой холст (образцы в настройках); c — какая точка строки в центре */
  draw() {
    const { x, PW, PH, o } = this, xs = Math.round(PW / 2 - this.c * this.kx);
    x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.fillStyle = o.bg; x.fillRect(0, 0, PW, PH);
    for (let i = Math.floor(-xs / TK_TW), e = Math.floor((PW - 1 - xs) / TK_TW); i <= e; i++) if (this.has(i)) x.drawImage(this.tile(i), TK_BL, 0, TK_TW, PH, xs + i * TK_TW, 0, TK_TW, PH);
  }
  destroy() {
    for (const t of [...this.tiles.values(), ...this.pool]) { t.remove(); t.width = t.height = 0; } // телефон сам холсты не освобождает
    for (const q of this.scr.values()) q.cv.width = q.cv.height = 0;
    this.tiles.clear(); this.pool = []; this.scr.clear(); this.lay.clear(); if (this.cv) this.cv.width = this.cv.height = 1;
  }
}

/* ===== полоса из плиток, которую двигает видеочип ===== */
const TK_AHEAD = 5; // столько плиток держим готовыми впереди экрана
class TickerStrip {
  constructor() {
    this.v = new TickerView(null); this.on = new Map(); this.p0 = 0; this.anim = null; this.raf = 0; this.iv = 0; this.n = 0; this.moves = 0;
    this.el = document.createElement('div'); this.el.className = 'tkstrip'; this.ping = document.createElement('i'); this.el.append(this.ping);
  }
  layout(o, text, W, H, speed) {
    const v = this.v; v.layout(o, text, W, H); this.s = v.PW / W; this.hcss = H;
    const s = this.s, a = v.cont ? 0 : (v.PW + v.rsv - v.xL) / s, b = v.cont ? -v.per / s : (-v.rsv - v.xR) / s; // сдвиг полосы в начале и в конце круга
    [this.tx0, this.tx1] = o.dir === 'right' ? [b, a] : [a, b];
    this.dur = Math.abs(b - a) * s / (v.vRef * v.kx * speed) * 1000;
  }
  get p() { const t = this.anim?.currentTime; return t == null ? this.p0 : (t % this.dur) / this.dur; } // какая доля круга пройдена
  x(p = this.p) { return this.tx0 + (this.tx1 - this.tx0) * p; }
  /* точка строки в центре экрана — чтобы новая полоса продолжила с того же места */
  center() { return (this.v.PW / 2 - this.x() * this.s) / this.v.kx; }
  setCenter(c) { const v = this.v; let x = (v.PW / 2 - c * v.kx) / this.s; if (v.cont) { const q = v.per / this.s; x = -(((-x % q) + q) % q); } this.p0 = clamp((x - this.tx0) / (this.tx1 - this.tx0), 0, .9999); }
  /* какие плитки нужны: видимые, впереди, одна позади; под конец круга — ещё и начало следующего */
  need() {
    const v = this.v, s = this.s, W = v.PW, left = this.tx1 < this.tx0, out = [], add = i => { if (v.has(i) && !out.includes(i)) out.push(i); };
    const span = x => [Math.floor(-x * s / TK_TW), Math.floor((W - 1 - x * s) / TK_TW)], [a, b] = span(this.x());
    for (let i = a; i <= b; i++) add(i);
    const vis = out.length;
    for (let n = 1; n <= TK_AHEAD; n++) add(left ? b + n : a - n);
    if (!v.cont) { if (left && b < v.iMin) for (let n = 0; n < TK_AHEAD; n++) add(v.iMin + n); if (!left && a > v.iMax) for (let n = 0; n < TK_AHEAD; n++) add(v.iMax - n); }
    add(left ? a - 1 : b + 1);
    if (Math.abs(this.tx1 - this.tx0) * (1 - this.p) * s < W * 1.5 + TK_AHEAD * TK_TW) {
      const [a0, b0] = span(this.tx0);
      if (v.cont) for (let i = left ? a0 : a0 - 2; i <= (left ? b0 + 2 : b0); i++) add(i); else for (let n = 0; n < TK_AHEAD; n++) add(left ? v.iMin + n : v.iMax - n);
    }
    return [out, vis];
  }
  /* подвесить нужные плитки, снять лишние; не больше budget новых рисунков за раз. Возвращает, скольких ещё не хватает */
  sync(budget) {
    const [need, vis] = this.need(), keep = new Set(need); let miss = 0;
    for (const [i, c] of this.on) if (!keep.has(i)) { c.remove(); this.on.delete(i); }
    need.forEach((i, n) => {
      if (this.on.has(i)) return;
      if (!this.v.tiles.has(i)) { if (budget <= 0 && n >= vis) { miss++; return; } budget--; } // видимую плитку рисуем сразу, чего бы это ни стоило
      const c = this.v.tile(i, keep), st = c.style; st.left = (i * TK_TW - TK_BL) / this.s + 'px'; st.width = (TK_TW + 2 * TK_BL) / this.s + 'px'; st.height = this.hcss + 'px';
      this.el.append(c); this.on.set(i, c);
    });
    return miss;
  }
  run(hz) {
    const at = x => 'translate3d(' + x + 'px,0,0)';
    if (hz === 'max' && this.el.animate) { // двигает видеочип, с частотой экрана
      this.anim = this.el.animate([{ transform: at(this.tx0) }, { transform: at(this.tx1) }], { duration: this.dur, iterations: Infinity });
      this.anim.currentTime = this.p0 * this.dur;
    } else { // выбранная частота: сдвигаем сами, нужное число раз в секунду
      const step = 1000 / (+hz || 60); let last = performance.now(), due = last; this.el.style.transform = at(this.x());
      const f = now => { this.raf = requestAnimationFrame(f); if (now < due - 3) return; due = Math.max(due + step, now); this.p0 = (this.p0 + clamp(now - last, 0, 200) / this.dur) % 1; last = now; this.moves++; this.el.style.transform = at(this.x()); };
      this.raf = requestAnimationFrame(f);
    }
    this.iv = setInterval(() => { this.sync(1); this.ping.style.transform = 'translateX(' + (this.n ^= 1) + 'px)'; }, 50); // «пинг» напоминает браузеру пересчитать, какие слои рядом с экраном
  }
  destroy() { clearInterval(this.iv); cancelAnimationFrame(this.raf); this.anim?.cancel(); this.el.remove(); this.on.clear(); this.v.destroy(); }
}
/* показывает полосу и без мигания меняет её на новую, когда изменились настройки или размер */
class TickerBox {
  constructor(host) { this.host = host; this.strip = null; this.job = 0; }
  async show(o, text, W, H, speed, early) {
    const job = ++this.job, n = new TickerStrip(), old = this.strip; n.layout(o, text, W, H, speed);
    const place = () => { if (old) n.setCenter(old.center() * (old.v.text === n.v.text && old.v.o.font === o.font ? 1 : n.v.tw / (old.v.tw || 1))); };
    if (!old && early) n.p0 = early; place();
    n.el.style.visibility = 'hidden'; n.el.style.transform = 'translate3d(' + n.x() + 'px,0,0)'; this.host.append(n.el);
    for (let k = 0; k < 60; k++) { place(); if (!n.sync(1)) break; await new Promise(r => requestAnimationFrame(r)); if (job !== this.job) { n.destroy(); return false; } }
    place(); n.run(o.hz); n.sync(0); n.el.style.visibility = ''; this.strip = n; old?.destroy(); return true;
  }
  destroy() { this.job++; this.strip?.destroy(); this.strip = null; for (const e of [...this.host.children]) if (e.className === 'tkstrip') e.remove(); }
}

/* ===== строка на весь экран ===== */
const TK_MAX = 1.5;
const Ticker = {
  box: null, run: 0, text: '', speed: 1, sizeT: 0, pinch: null, fpsRaf: 0,
  get strip() { return this.box?.strip || null; },
  async start(text, speed) {
    const run = ++this.run, o = cfg.ticker;
    this.text = text; this.speed = speed; $('#ticker').classList.add('on'); $('#ticker').style.background = o.bg;
    $('#stageHint').textContent = 'Двойной тап — выключить · свайп или щипок — размер';
    if (!isIOS) document.documentElement.requestFullscreen?.().catch(() => {}); // на Android убираем строку состояния и кнопки
    await Promise.race([tkLoad(o.font, tkText(text, o)), new Promise(r => setTimeout(r, 1500))]);
    if (run !== this.run) return;
    this.box = new TickerBox($('#tkZoom')); this.fit(); this.meter(run);
    if (!this.ro) { this.ro = new ResizeObserver(() => { clearTimeout(this.roT); this.roT = setTimeout(() => this.box && this.fit(), 80); }); this.ro.observe($('#ticker')); }
    tkLoad(o.font, tkText(text, o)).then(() => { if (run === this.run && this.box) this.fit(); }); // шрифт мог догрузиться позже
  },
  /* размеры; «боком» — строка вдоль длинной стороны */
  async fit() {
    const host = $('#ticker'), W = host.clientWidth, H = host.clientHeight, o = cfg.ticker, run = this.run;
    if (!W || !H || !this.box) return;
    const turn = o.pos === 'long' && H > W, w = turn ? H : W, h = turn ? W : H, key = [w, h, turn, JSON.stringify(o), this.text].join();
    if (key === this.key && this.strip) return; this.key = key;
    const r = $('#tkRot').style; r.width = w + 'px'; r.height = h + 'px'; r.transform = turn ? `translateX(${W}px) rotate(90deg)` : '';
    host.style.background = o.bg;
    if (await this.box.show(o, this.text, w, h, this.speed) && run === this.run) this.zoom();
  },
  zoom() { const k = this.strip ? cfg.ticker.size / this.strip.v.o.size : 1; $('#tkZoom').style.transform = Math.abs(k - 1) < .002 ? '' : `scale(${k})`; },
  setSize(v) {
    if (!this.strip) return;
    cfg.ticker.size = clamp(v, .1, TK_MAX); bubble(cfg.ticker.size); this.zoom(); // пока палец движется, масштабирует видеочип
    clearTimeout(this.sizeT); this.sizeT = setTimeout(() => { S.set('ticker', cfg.ticker); this.fit(); }, 160); // остановился — рисуем начисто
  },
  /* счётчик кадров (по желанию) */
  meter(run) {
    const el = $('#tkFps'); el.hidden = !cfg.ticker.fps; if (!cfg.ticker.fps) return;
    let n = 0, t0 = performance.now(), st = null, m0 = 0; el.textContent = '…';
    const f = now => {
      if (run !== this.run) return; n++;
      if (st !== this.strip) { st = this.strip; m0 = st?.moves || 0; n = 0; t0 = now; }
      else if (now - t0 > 500 && st) { const q = 1000 / (now - t0); el.textContent = st.anim ? 'строка: видеочип · страница: ' + Math.round(n * q) + ' к/с' : 'строка: ' + Math.round((st.moves - m0) * q) + ' к/с'; n = 0; m0 = st.moves; t0 = now; }
      this.fpsRaf = requestAnimationFrame(f);
    };
    this.fpsRaf = requestAnimationFrame(f);
  },
  stop() {
    this.run++; clearTimeout(this.sizeT); cancelAnimationFrame(this.fpsRaf); this.pinch = null; this.key = '';
    if (this.box) { S.set('ticker', cfg.ticker); this.box.destroy(); this.box = null; }
    $('#tkZoom').style.transform = ''; $('#tkFps').hidden = true; $('#ticker').classList.remove('on');
  }
};
{ const prev = stopAll; stopAll = function () { Ticker.stop(); prev(); }; }
/* щипок двумя пальцами — размер */
(() => {
  const pts = new Map(), dist = () => { const [a, b] = [...pts.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); };
  stage.addEventListener('pointerdown', e => {
    if (e.isPrimary) pts.clear();
    if (locked || !Engine.mode?.ticker || e.target.closest('button')) return;
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 2) Ticker.pinch = { d: Math.max(20, dist()), s: cfg.ticker.size };
  });
  stage.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (Ticker.pinch && pts.size === 2) Ticker.setSize(Ticker.pinch.s * dist() / Ticker.pinch.d);
  });
  const up = e => { pts.delete(e.pointerId); if (pts.size < 2) Ticker.pinch = null; };
  stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
})();

/* ===== настройки в карточке режима ===== */
const TK_COLS = ['#ffd23f', '#ffffff', '#000000', '#ff1a1a', '#ff8a00', '#00e04c', '#00c8ff', '#2a5bff', '#ff2fa0'];
const TkUI = {
  box: null, run: 0, tab: S.get('tkTab', 'style'), jobs: [], chip: null, onSpeed: null,
  open() {
    const pw = $('#shParam'), inp = $('#pIn'), run = ++this.run;
    inp.maxLength = 200; inp.placeholder = 'Текст строки';
    const top = document.createElement('div'); top.className = 'tkprev'; top.innerHTML = '<div class="tkframe"><div id="tkPrev"></div></div>';
    pw.prepend(top);
    const box = document.createElement('div'); box.className = 'tkbox';
    box.innerHTML = '<div class="seg" id="tkPos"></div><div class="seg tktabs" id="tkTabs"></div><div id="tkPane"></div>';
    pw.append(box);
    this.box = new TickerBox($('#tkPrev')); $('#shSpeed').addEventListener('change', this.onSpeed = () => this.relayout());
    seg($('#tkPos'), [['auto', '📱 Как экран'], ['long', '↔️ Боком, вдоль экрана']], cfg.ticker.pos, v => this.set({ pos: v }));
    seg($('#tkTabs'), [['style', '✨ Готовые'], ['size', '↕️ Размер'], ['font', '🔤 Шрифт'], ['out', '⭕ Обводка'], ['sh', '🌗 Тень'], ['color', '🎨 Цвет'], ['move', '🏃 Движение']], this.tab, v => { this.tab = v; S.set('tkTab', v); this.pane(); showTab(); });
    const showTab = () => { const b = $('#tkTabs button.sel'), q = $('#tkTabs'); if (b) q.scrollTo({ left: b.offsetLeft - (q.clientWidth - b.offsetWidth) / 2, behavior: 'smooth' }); };
    showTab();
    inp.addEventListener('input', () => this.relayout());
    const pane = $('#tkPane');
    pane.addEventListener('input', e => {
      const d = e.target.dataset;
      if (d.k) { this.set({ [d.k]: +e.target.value }); const b = pane.querySelector(`[data-v="${d.k}"]`); if (b) b.textContent = Math.round(e.target.value * 100) + '%'; pane.querySelectorAll('[data-size]').forEach(q => q.classList.toggle('sel', Math.abs(+q.dataset.size - cfg.ticker.size) < .005)); }
      else if (d.b) this.set({ [d.b]: e.target.checked });
      else if (d.col) { this.set({ [d.col]: e.target.value }); this.marks(); }
    });
    pane.addEventListener('click', e => {
      const b = e.target.closest('[data-set]'); if (!b) return;
      this.set(JSON.parse(b.dataset.set)); this.marks();
      if (b.dataset.size) { const r = pane.querySelector('[data-k="size"]'); r.value = cfg.ticker.size; pane.querySelector('[data-v="size"]').textContent = Math.round(cfg.ticker.size * 100) + '%'; }
    });
    this.pane(); this.relayout();
    const loop = () => {
      if (run !== this.run || $('#sheet').hidden) { this.close(run); return; }
      const j = this.jobs.shift(); if (j) { j(); requestAnimationFrame(loop); } else setTimeout(() => requestAnimationFrame(loop), 120); // образцы рисуем по одному за кадр, чтобы ничего не дёргалось
    };
    requestAnimationFrame(loop);
  },
  close(run) {
    if (run !== undefined && run !== this.run) return;
    this.run++; this.jobs = []; this.box?.destroy(); this.box = null; this.chip?.destroy(); this.chip = null; if (this.onSpeed) { $('#shSpeed').removeEventListener('change', this.onSpeed); this.onSpeed = null; }
  },
  set(o) { Object.assign(cfg.ticker, o); S.set('ticker', cfg.ticker); this.relayout(); },
  /* образец — уменьшенная копия настоящего экрана, с теми же пропорциями */
  relayout() {
    const o = cfg.ticker, run = this.run, text = $('#pIn').value;
    tkLoad(o.font, tkText(text, o)).then(() => {
      if (run !== this.run || !this.box) return;
      let W = innerWidth, H = innerHeight; if (o.pos === 'long' && H > W) [W, H] = [H, W];
      const mw = $('.tkprev').clientWidth - 8, mh = Math.min(170, innerHeight * .24), z = Math.min(mw / W, mh / H), w = Math.round(W * z), h = Math.round(H * z);
      const q = $('#tkPrev').style; q.width = w + 'px'; q.height = h + 'px'; q.background = o.bg;
      this.box.show(o, text, w, h, +$('#shSpeed').value || 1, o.loop === 'cont' ? 0 : .12); // в образце текст появляется почти сразу
    });
  },
  slider(label, k, min, max, step) { return `<label>${label} <b data-v="${k}">${Math.round(cfg.ticker[k] * 100)}%</b></label><input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${cfg.ticker[k]}">`; },
  colors(label, k) { return `<label>${label}</label><div class="tkcols">${TK_COLS.map(c => `<button data-set='{"${k}":"${c}"}' style="background:${c}"></button>`).join('')}<span class="pick">🎨<input type="color" data-col="${k}" value="${cfg.ticker[k]}"></span></div>`; },
  check(label, k) { return `<label class="row"><span>${label}</span><input type="checkbox" data-b="${k}" ${cfg.ticker[k] ? 'checked' : ''}></label>`; },
  pick(k, items) { return `<div class="seg">${items.map(([v, t]) => `<button data-set='{"${k}":"${v}"}'>${t}</button>`).join('')}</div>`; },
  chips(items) { return `<div class="tkgrid">${items.map(([set, name], i) => `<button class="tkchip" data-set='${JSON.stringify(set)}'><canvas data-i="${i}"></canvas><span>${name}</span></button>`).join('')}</div>`; },
  pane() {
    const p = $('#tkPane'); this.jobs = [];
    if (this.tab === 'style') { const it = TK_STYLES.map(([n, s]) => [s, n]); p.innerHTML = this.chips(it); this.paint(it.map(x => x[0]), 'Аб'); }
    else if (this.tab === 'size') p.innerHTML = this.slider('Размер', 'size', .1, TK_MAX, .01)
      + `<div class="seg">${[.5, .75, 1, 1.25].map(v => `<button data-set='{"size":${v}}' data-size="${v}">${v === 1 ? 'Весь экран' : Math.round(v * 100) + '%'}</button>`).join('')}</div>`
      + '<p class="dim">100% — буквы от края до края. Больше — края букв срезает экран, зато крупнее. На ходу размер меняется свайпом вверх/вниз или щипком.</p>'
      + this.slider('Ширина букв', 'wide', .4, 1.8, .02) + this.check('Буква целиком помещается на экране', 'fit') + this.check('ЗАГЛАВНЫЕ БУКВЫ', 'upper');
    else if (this.tab === 'font') p.innerHTML = TK_FONTS.map(([g, list]) => `<label>${g}</label><div class="tkgrid fonts">${list.map(([id, n]) => `<button class="tkchip" data-set='{"font":"${id}"}'><b style='font-family:${tkFamily(id).replace(/'/g, '')}'>${id === 'rubmono' || id === 'press' || id === 'stalin' ? 'Аб' : 'Привет'}</b><span>${n}</span></button>`).join('')}</div>`).join('');
    else if (this.tab === 'out') { const it = TK_OUT.map(([id, n]) => [{ outline: id }, n]); p.innerHTML = this.chips(it) + this.slider('Толщина обводки', 'olW', .4, 2, .05) + this.colors('Цвет обводки', 'olColor'); this.paint(it.map(x => x[0]), 'Аб'); }
    else if (this.tab === 'sh') { const it = TK_SH.map(([id, n]) => [{ shadow: id }, n]); p.innerHTML = this.chips(it) + this.slider('Сила тени', 'shW', .4, 2, .05) + this.colors('Цвет тени', 'shColor'); this.paint(it.map(x => x[0]), 'Аб'); }
    else if (this.tab === 'color') p.innerHTML = this.colors('Цвет букв', 'color') + this.colors('Цвет фона', 'bg') + this.colors('Цвет обводки', 'olColor') + this.colors('Цвет тени', 'shColor');
    else p.innerHTML = '<label>Куда бежит</label>' + this.pick('dir', [['left', '← Влево'], ['right', 'Вправо →']]) + '<label>Повтор</label>' + this.pick('loop', [['out', 'Когда вся уйдёт за край'], ['cont', 'Без пауз, по кругу']]) + '<p class="dim">Скорость — ползунком ниже.</p>'
      + '<label>Частота кадров</label>' + this.pick('hz', [['max', 'Максимум (до 120)'], ['60', '60'], ['30', '30']])
      + '<p class="dim" id="tkHz">«Максимум» — строку двигает видеочип, страница ему не мешает: столько кадров, сколько даёт экран. 60 и 30 — двигает страница, реже, зато бережёт заряд.</p>' + this.check('Счётчик кадров на экране', 'fps');
    this.marks();
    if (this.tab === 'move') { let n = 0, t0 = 0; const f = t => { if (!t0) t0 = t; else n++; if (t - t0 < 600) requestAnimationFrame(f); else { const e = $('#tkHz'); if (e) e.textContent += ' Самим страницам телефон сейчас даёт ' + Math.round(1000 * n / (t - t0)) + ' кадров/с' + (isIOS ? ' — на iPhone больше 60 приложениям с рабочего стола Apple не разрешает, поэтому лучше «Максимум».' : '.'); } }; requestAnimationFrame(f); }
  },
  marks() {
    document.querySelectorAll('#tkPane [data-set]').forEach(b => { const s = JSON.parse(b.dataset.set); b.classList.toggle('sel', Object.keys(s).every(k => cfg.ticker[k] === s[k])); });
    document.querySelectorAll('#tkPane [data-col]').forEach(i => { i.value = cfg.ticker[i.dataset.col]; i.parentElement.classList.toggle('sel', !TK_COLS.includes(cfg.ticker[i.dataset.col])); });
  },
  /* маленькие образцы обводок, теней и готовых стилей */
  paint(sets, text) {
    const run = this.run, tab = this.tab;
    if (!this.chip) this.chip = new TickerView(document.createElement('canvas'));
    sets.forEach((s, i) => this.jobs.push(() => {
      const o = { ...cfg.ticker, ...s, size: .62, wide: 1, fit: false, upper: false, loop: 'out', dir: 'left' };
      tkLoad(o.font, text).then(() => {
        const cv = document.querySelector(`#tkPane canvas[data-i="${i}"]`);
        if (run !== this.run || tab !== this.tab || !cv || !this.chip) return;
        const v = this.chip, w = 92, h = 58; v.c = 0; v.layout(o, text, w, h); v.c = v.tw / 2; v.draw();
        cv.width = v.PW; cv.height = v.PH; cv.getContext('2d').drawImage(v.cv, 0, 0);
      });
    }));
  }
};
{ const prev = openSheet; openSheet = function (m) { TkUI.close(); prev(m); if (m.ticker) TkUI.open(); }; }
