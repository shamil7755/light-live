'use strict';
/* Light Live — бегущая строка.
   На экране один холст размером с экран. Видимый кусок строки собирается из узких плиток (256 точек),
   которые готовятся заранее, ещё за краем экрана. Раньше по экрану двигался один слой шириной во весь текст
   (до 34 000 точек) — видеочип телефона такой не держит и выбрасывает буквы посреди экрана. */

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
const TK_DEF = { font: 'sys', size: 1, wide: 1, fit: true, upper: true, outline: 'none', olW: 1, olColor: '#ff1a1a', shadow: 'glow', shW: 1, shColor: '#ffd23f', color: '#ffd23f', bg: '#000000', dir: 'left', loop: 'out', pos: 'auto' };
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

/* ===== рисование ===== */
class TickerView {
  constructor(cv) {
    this.cv = cv; this.x = cv.getContext('2d', { alpha: false });
    this.tiles = new Map(); this.pool = []; this.scr = new Map(); this.c = null; this.live = 1; this.o = null; this.speed = 1;
  }
  /* разметка под размер экрана: wCss×hCss — размер в обычных пикселях */
  layout(o, raw, wCss, hCss) {
    const dpr = Math.min(window.devicePixelRatio || 1, 3), s = Math.min(dpr, Math.max(1.6, Math.sqrt(2.1e6 / Math.max(1, wCss * hCss)))); // огромным буквам тройная плотность не нужна, а память телефона бережём
    const PW = Math.max(2, Math.round(wCss * s)), PH = Math.max(2, Math.round(hCss * s));
    if (this.cv.width !== PW || this.cv.height !== PH) { this.cv.width = PW; this.cv.height = PH; }
    const text = tkText(raw, o), p = tkProbe, oldTw = this.tw, sameText = this.o && this.text === text && this.o.font === o.font;
    p.font = tkFontCss(o.font); p.textBaseline = 'alphabetic'; p.textAlign = 'left';
    const m = p.measureText(text), parts = tkSplit(text);
    const { asc, desc, widest } = tkInk(o.font, text);
    const ow = tkOut(o.outline)[2] * TK_REF * o.olW;
    const inkH = asc + desc + 2 * ow, k = PH * o.size / inkH;
    let kx = k * o.wide;
    if (o.fit) kx = Math.min(kx, Math.max(.16 * k, (.95 * PW - 2 * ow * k) / widest)); // самая широкая буква целиком на экране
    Object.assign(this, { o: { ...o }, text, PW, PH, k, kx, ow, tw: m.width, base: (PH - inkH * k) / 2 + (asc + ow) * k, live: 1 });
    // тени и запас вокруг текста
    this.ops = tkShadow(o, TK_REF * k); this.SH = Math.ceil(PH / 256) * 256; this.lay = new Map();
    let ext = 0;
    for (const q of this.ops) {
      q.dx = Math.round(q.dx || 0); q.dy = Math.round(q.dy || 0);
      const e = q.t === 'blur' ? 3 * q.s + Math.max(Math.abs(q.dx), Math.abs(q.dy)) : q.t === 'ext' ? q.n : Math.abs(q.dx);
      // размытие — на сетке, кратной 256 (иначе на стыках плиток были бы полосы), и в уменьшенном масштабе (в 4–16 раз меньше памяти)
      q.z = q.t === 'blur' ? (q.s > 14 ? 4 : q.s > 7 ? 2 : 1) : q.t === 'ext' && q.n > 200 ? 2 : 1;
      q.mx = q.t === 'blur' ? Math.ceil((e + 8) / 256) * 256 : Math.ceil(e / 2 + 2) * 2;
      if (q.t !== 'inset') ext = Math.max(ext, e);
    }
    this.xL = -Math.max(0, m.actualBoundingBoxLeft || 0) * kx - ow * k - ext - 2;
    this.xR = Math.max(m.width, m.actualBoundingBoxRight || 0) * kx + ow * k + ext + 2;
    this.iMin = Math.floor(this.xL / TK_TW); this.iMax = Math.floor(this.xR / TK_TW);
    // ход строки: целиком за край и ещё 15 % экрана про запас
    const rsv = .15 * PW;
    this.c0 = (this.xL - rsv - PW / 2) / kx; this.c1 = (this.xR + rsv + PW / 2) / kx;
    const cw = m.width / Math.max(1, parts.length) * kx;
    this.period = m.width + Math.max(.45 * TK_REF, 1.2 * ow); // «без пауз»: расстояние между повторами
    this.vRef = Math.min((PW + cw) / 1.9, cw * 4.5) / kx;      // скорость 1×: буква видна около 2 секунд, но не быстрее 4–5 букв в секунду
    if (this.c === null) this.reset(); else { if (!sameText && oldTw) this.c = this.c / oldTw * this.tw; this.wrap(true); }
    // плитки
    for (const t of this.tiles.values()) this.pool.push(t);
    this.tiles.clear(); this.pool = this.pool.filter(t => t.height === PH);
    const vis = Math.ceil(PW / TK_TW) + 2; this.maxTiles = Math.max(vis + 4, Math.min(600, Math.floor(40e6 / (TK_TW * PH * 4))));
  }
  reset() { this.c = this.o.loop === 'cont' ? this.PW * .45 / this.kx : this.o.dir === 'right' ? this.c1 : this.c0; }
  wrap(clampOnly) {
    if (this.o.loop === 'cont') { this.c = ((this.c % this.period) + this.period) % this.period; return; }
    if (clampOnly) { this.c = clamp(this.c, this.c0, this.c1); return; }
    if (this.c > this.c1) this.c = this.c0; else if (this.c < this.c0) this.c = this.c1;
  }
  step(dt) { this.c += (this.o.dir === 'right' ? -1 : 1) * this.vRef * this.speed * dt; this.wrap(); }
  scratch(name, w, h) {
    let q = this.scr.get(name);
    if (!q) { const cv = document.createElement('canvas'); q = { cv, x: cv.getContext('2d') }; this.scr.set(name, q); }
    if (q.cv.width !== w || q.cv.height !== h) { q.cv.width = w; q.cv.height = h; }
    else { q.x.setTransform(1, 0, 0, 1, 0, 0); q.x.globalAlpha = 1; q.x.globalCompositeOperation = 'source-over'; q.x.clearRect(0, 0, w, h); }
    return q;
  }
  /* сами буквы с обводкой; ox — сдвиг по горизонтали в точках */
  body(c, ox, sc = 1) {
    const { k, kx, o, text } = this, R = TK_REF, w = this.ow;
    c.setTransform(kx * sc, 0, 0, k * sc, ox * sc, this.base * sc); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    c.font = tkFontCss(o.font); c.textBaseline = 'alphabetic'; c.textAlign = 'left'; c.lineJoin = 'round'; c.lineCap = 'round'; c.setLineDash([]);
    const fill = col => { c.fillStyle = col; c.fillText(text, 0, 0); };
    // наружная обводка одной толщины со всех сторон, даже если буквы сжаты по ширине
    const ring = (col, r) => {
      c.strokeStyle = col; c.lineWidth = 2 * r; c.strokeText(text, 0, 0);
      const d = r * (k / kx - 1), n = d > r * .1 ? Math.min(16, Math.ceil(d / (r * .36))) : 0; // мелкий шаг — край обводки ровный, без волн
      for (let j = 1; j <= n; j++) { c.strokeText(text, d * j / n, 0); c.strokeText(text, -d * j / n, 0); }
    };
    const cut = f => { c.globalCompositeOperation = 'destination-out'; f(); c.globalCompositeOperation = 'source-over'; };
    switch (o.outline) {
      case 'none': fill(o.color); break;
      case 'double': ring(o.olColor, w); ring(o.bg, w * .55); fill(o.color); break;
      case 'triple': ring(o.olColor, w); ring(o.color, w * .68); ring(o.olColor, w * .36); fill(o.color); break;
      case 'inner': fill(o.color); c.globalCompositeOperation = 'source-atop'; c.strokeStyle = o.olColor; c.lineWidth = .07 * R * o.olW; c.strokeText(text, 0, 0); c.globalCompositeOperation = 'source-over'; break;
      case 'dash': fill(o.color); c.strokeStyle = o.olColor; c.lineWidth = .024 * R * o.olW; c.lineCap = 'butt'; c.setLineDash([.075 * R, .05 * R]); c.strokeText(text, 0, 0); break;
      case 'dots': fill(o.color); c.strokeStyle = o.olColor; c.lineWidth = .04 * R * o.olW; c.setLineDash([0, .075 * R]); c.strokeText(text, 0, 0); break;
      case 'hollow': case 'hollow2': ring(o.olColor, w); cut(() => fill('#000')); break;
      case 'hollow3': ring(o.olColor, w); cut(() => ring('#000', w * .66)); ring(o.olColor, w * .33); cut(() => fill('#000')); break;
      case 'tube': ring(o.olColor, w); ring('#ffffff', w * .66); ring(o.olColor, w * .34); cut(() => fill('#000')); break;
      default: ring(o.olColor, w); fill(o.color);
    }
    c.setTransform(1, 0, 0, 1, 0, 0); c.setLineDash([]);
  }
  /* слой с буквами для плитки i: масштаб 1/z, запас mx точек с боков */
  layer(i, z, mx) {
    const key = 'L' + z + '_' + mx;
    if (this.lay.get(key) === i) return this.scr.get(key);
    const q = this.scratch(key, (TK_TW + 2 * mx) / z, z === 1 && !mx ? this.PH : this.SH / z);
    this.body(q.x, mx - i * TK_TW, 1 / z); this.lay.set(key, i); return q;
  }
  tint(src, color) {
    const w = src.cv.width, h = src.cv.height, B = this.scratch('B' + w, w, h), b = B.x;
    b.drawImage(src.cv, 0, 0); b.globalCompositeOperation = 'source-in'; b.fillStyle = color; b.fillRect(0, 0, w, h); b.globalCompositeOperation = 'source-over';
    return B;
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
  render(i, t) {
    const T = t.getContext('2d'), { PH } = this, A = this.ops.length ? this.layer(i, 1, 0) : null;
    T.setTransform(1, 0, 0, 1, 0, 0); T.globalAlpha = 1; T.globalCompositeOperation = 'source-over'; T.clearRect(0, 0, TK_TW, PH);
    if (!A) { this.body(T, -i * TK_TW); return; }
    for (const q of this.ops) {
      const L = this.layer(i, q.z, q.mx), B = this.tint(L, q.c), w = L.cv.width, h = L.cv.height, al = q.a ?? 1;
      if (q.t === 'inset') { // часть букв, которую не закрывает их же сдвинутая копия, — внутренняя тень
        B.x.globalCompositeOperation = 'destination-out'; B.x.drawImage(L.cv, q.dx, q.dy); B.x.globalCompositeOperation = 'source-over';
        A.x.globalCompositeOperation = 'source-atop'; A.x.globalAlpha = al; A.x.drawImage(B.cv, -q.mx, 0); A.x.globalAlpha = 1; A.x.globalCompositeOperation = 'source-over';
        this.lay.delete('L1_0');
      } else if (q.t === 'copy') { T.globalAlpha = al; T.drawImage(B.cv, -q.mx + q.dx, q.dy); T.globalAlpha = 1; }
      else if (q.t === 'blur') { const M = this.blur(B, q.s / q.z); T.globalAlpha = al; T.drawImage(M, 0, 0, w >> 1, h >> 1, -q.mx + q.dx, q.dy, w * q.z, h * q.z); T.globalAlpha = 1; }
      else { // объём: сдвиги 1+1+2+4+8… — сплошной «хвост» за несколько шагов
        let X = B, Y = this.scratch('C' + w, w, h), n = Math.max(1, Math.round(q.n / q.z)), d = 1;
        while (d < n) { const st = Math.min(d, n - d); Y.x.clearRect(0, 0, w, h); Y.x.drawImage(X.cv, 0, 0); Y.x.drawImage(X.cv, st * q.sx, st * q.sy); [X, Y] = [Y, X]; d += st; }
        T.drawImage(X.cv, -q.mx, 0, w * q.z, h * q.z);
      }
    }
    T.drawImage(A.cv, 0, 0);
  }
  tile(i) {
    let t = this.tiles.get(i);
    if (t) { this.tiles.delete(i); this.tiles.set(i, t); return t; }
    while (this.tiles.size >= this.maxTiles) { const [k0, v0] = this.tiles.entries().next().value; this.tiles.delete(k0); this.pool.push(v0); }
    t = this.pool.pop() || document.createElement('canvas');
    if (t.width !== TK_TW || t.height !== this.PH) { t.width = TK_TW; t.height = this.PH; }
    this.render(i, t); this.tiles.set(i, t); return t;
  }
  /* где сейчас стоит каждая копия строки */
  copies(W0, W1) {
    const xs = Math.round(this.PW / 2 - this.c * this.kx);
    if (this.o.loop !== 'cont') return [xs];
    const per = Math.max(8, Math.round(this.period * this.kx)), a = [];
    for (let n = Math.floor((W0 - xs - this.xR) / per); xs + n * per + this.xL < W1; n++) if (xs + n * per + this.xR > W0) a.push(xs + n * per);
    return a;
  }
  draw() {
    const { x, PW, PH, o } = this, ls = this.live;
    x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.fillStyle = o.bg; x.fillRect(0, 0, PW, PH);
    let W0 = 0, W1 = PW;
    if (ls !== 1) { x.setTransform(ls, 0, 0, ls, PW / 2 * (1 - ls), PH / 2 * (1 - ls)); W0 = PW / 2 - PW / 2 / ls; W1 = PW / 2 + PW / 2 / ls; }
    for (const off of this.copies(W0, W1)) {
      const i0 = Math.max(this.iMin, Math.floor((W0 - off) / TK_TW)), i1 = Math.min(this.iMax, Math.floor((W1 - 1 - off) / TK_TW));
      for (let i = i0; i <= i1; i++) x.drawImage(this.tile(i), off + i * TK_TW, 0);
    }
  }
  /* заранее готовим плитки, которые вот-вот выедут на экран (не больше одной за кадр) */
  prefetch() {
    const right = this.o.dir === 'right';
    for (const off of this.copies(-TK_TW * 4, this.PW + TK_TW * 4)) {
      const edge = right ? Math.floor(-off / TK_TW) : Math.floor((this.PW - 1 - off) / TK_TW);
      for (let n = 1; n <= 3; n++) {
        let i = edge + (right ? -n : n);
        if (!right && i < this.iMin) i = this.iMin + n - 1; if (right && i > this.iMax) i = this.iMax - n + 1;
        if (i >= this.iMin && i <= this.iMax && !this.tiles.has(i)) { this.tile(i); return; }
      }
    }
  }
  destroy() {
    for (const t of [...this.tiles.values(), ...this.pool]) t.width = t.height = 0; // телефон сам холсты не освобождает
    for (const q of this.scr.values()) q.cv.width = q.cv.height = 0;
    this.tiles.clear(); this.pool = []; this.scr.clear(); this.cv.width = this.cv.height = 1;
  }
}

/* ===== строка на весь экран ===== */
const TK_MAX = 1.5;
const Ticker = {
  view: null, run: 0, raf: 0, text: '', sizeT: 0, pinch: null,
  async start(text, speed) {
    const run = ++this.run, o = cfg.ticker;
    this.text = text; $('#ticker').classList.add('on'); $('#ticker').style.background = o.bg;
    $('#stageHint').textContent = 'Двойной тап — выключить · свайп вверх/вниз или щипок — размер';
    if (!isIOS) document.documentElement.requestFullscreen?.().catch(() => {}); // на Android убираем строку состояния и кнопки
    await Promise.race([tkLoad(o.font, tkText(text, o)), new Promise(r => setTimeout(r, 1500))]);
    if (run !== this.run) return;
    this.view = new TickerView($('#tickerCv')); this.view.speed = speed; this.fit();
    if (!this.ro) { this.ro = new ResizeObserver(() => { clearTimeout(this.roT); this.roT = setTimeout(() => this.view && this.fit(), 80); }); this.ro.observe($('#ticker')); }
    let last = performance.now();
    const loop = now => {
      if (run !== this.run) return;
      const dt = clamp((now - last) / 1000, 0, .05); last = now;
      this.view.step(dt); this.view.draw(); this.view.prefetch();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
    tkLoad(o.font, tkText(text, o)).then(() => { if (run === this.run && this.view) this.fit(); }); // шрифт мог догрузиться позже
  },
  /* размеры холста; «боком» — строка вдоль длинной стороны */
  fit() {
    const box = $('#ticker'), W = box.clientWidth, H = box.clientHeight, o = cfg.ticker, cv = $('#tickerCv');
    if (!W || !H || !this.view) return;
    const turn = o.pos === 'long' && H > W, w = turn ? H : W, h = turn ? W : H;
    this.view.layout(o, this.text, w, h);
    cv.style.width = w + 'px'; cv.style.height = h + 'px'; cv.style.transform = turn ? `translateX(${W}px) rotate(90deg)` : '';
    box.style.background = o.bg;
  },
  setSize(v) {
    const size = clamp(v, .1, TK_MAX); if (!this.view) return;
    cfg.ticker.size = size; this.view.live = size / this.view.o.size; bubble(size);
    clearTimeout(this.sizeT); this.sizeT = setTimeout(() => { S.set('ticker', cfg.ticker); this.fit(); }, 160); // чётко перерисовываем, когда палец остановился
  },
  stop() {
    this.run++; cancelAnimationFrame(this.raf); clearTimeout(this.sizeT); this.pinch = null;
    if (this.view) { if (this.view.live !== 1) S.set('ticker', cfg.ticker); this.view.destroy(); this.view = null; }
    $('#ticker').classList.remove('on');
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
  view: null, run: 0, tab: S.get('tkTab', 'style'), jobs: [], chip: null,
  open() {
    const pw = $('#shParam'), inp = $('#pIn'), run = ++this.run;
    inp.maxLength = 200; inp.placeholder = 'Текст строки';
    const top = document.createElement('div'); top.className = 'tkprev'; top.innerHTML = '<div class="tkframe"><canvas id="tkPrev"></canvas></div>';
    pw.prepend(top);
    const box = document.createElement('div'); box.className = 'tkbox';
    box.innerHTML = '<div class="seg" id="tkPos"></div><div class="seg tktabs" id="tkTabs"></div><div id="tkPane"></div>';
    pw.append(box);
    this.view = new TickerView($('#tkPrev'));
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
    let last = performance.now();
    const loop = now => {
      if (run !== this.run || $('#sheet').hidden) { this.close(run); return; }
      const dt = clamp((now - last) / 1000, 0, .05); last = now;
      if (this.view.o) { this.view.speed = +$('#shSpeed').value || 1; this.view.step(dt); this.view.draw(); this.view.prefetch(); }
      const j = this.jobs.shift(); if (j) j(); // образцы рисуем по одному за кадр, чтобы ничего не дёргалось
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  },
  close(run) {
    if (run !== undefined && run !== this.run) return;
    this.run++; this.jobs = []; this.view?.destroy(); this.view = null; this.chip?.destroy(); this.chip = null;
  },
  set(o) { Object.assign(cfg.ticker, o); S.set('ticker', cfg.ticker); this.relayout(); },
  /* образец — уменьшенная копия настоящего экрана, с теми же пропорциями */
  relayout() {
    const o = cfg.ticker, run = this.run, text = $('#pIn').value;
    tkLoad(o.font, tkText(text, o)).then(() => {
      if (run !== this.run || !this.view) return;
      let W = innerWidth, H = innerHeight; if (o.pos === 'long' && H > W) [W, H] = [H, W];
      const mw = $('.tkprev').clientWidth - 8, mh = Math.min(170, innerHeight * .24), z = Math.min(mw / W, mh / H), w = Math.round(W * z), h = Math.round(H * z);
      this.view.layout(o, text, w, h); if (this.view.c === this.view.c0) this.view.c = this.view.c0 * .6; // в образце текст появляется сразу
      const cv = $('#tkPrev'); cv.style.width = w + 'px'; cv.style.height = h + 'px';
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
    else p.innerHTML = '<label>Куда бежит</label>' + this.pick('dir', [['left', '← Влево'], ['right', 'Вправо →']]) + '<label>Повтор</label>' + this.pick('loop', [['out', 'Когда вся уйдёт за край'], ['cont', 'Без пауз, по кругу']]) + '<p class="dim">Скорость — ползунком ниже.</p>';
    this.marks();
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
      const o = { ...cfg.ticker, ...s, size: .62, wide: 1, fit: false, upper: false, loop: 'out' };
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
