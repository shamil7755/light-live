'use strict';
/* Light Live — живые огоньки на карточках режимов: каждый мигает своим рисунком и цветом.
   Считаются только видимые; частые вспышки в списке замедлены до безопасных двух с половиной в секунду. */
const Lamps = {
  seen: new Set(), raf: 0, last: 0, info: new Map(), still: matchMedia('(prefers-reduced-motion: reduce)'),
  get(id) {
    let q = this.info.get(id); if (q) return q;
    const m = modeById(id), p = paramsOf(m), st = {}, n = m.live ? 5 : 1; let k = 1;
    if (!m.stop && !m.ticker) { try { m.init?.(st, p); } catch {} const r = probe(m, p).rate; if (r > 2.5) k = 2.5 / r; }
    q = { m, p, st, n, k, t0: performance.now() / 1000 }; this.info.set(id, q); return q;
  },
  at(q, i, now) {
    const { m, p, st } = q; let t = (now - q.t0) * q.k;
    if (m.stop) return { l: noise(t * 4) ** 2, c: `hsl(${t * 40 % 360},100%,55%)` }; // цветомузыка: микрофон ради картинки не включаем
    if (m.long) { t = t % 8 / 8 * p.min * 59; return m.f(t, st, p, t); }               // рассвет и закат — ускоренно
    if (m.id === 'countdown') t %= 11;
    if (m.live) return m.sector(i, q.n);
    return m.f(t, st, p, t);
  },
  paint(el, now) {
    const q = this.get(el.dataset.m);
    [...el.children].forEach((b, i) => {
      let r = {}; try { r = this.at(q, i, now) || {}; } catch {}
      const c = r.c || '#ffffff', l = (.1 + .9 * clamp(r.l ?? 0)).toFixed(2);
      if (b.dataset.c !== c) { b.dataset.c = c; b.style.setProperty('--c', c); }
      if (b.dataset.l !== l) { b.dataset.l = l; b.style.opacity = l; }
    });
  },
  loop(ts) {
    this.raf = 0; if (!this.seen.size || !stage.hidden || document.hidden) return;
    if (ts - this.last > 32) { this.last = ts; for (const el of this.seen) if (el.isConnected) this.paint(el, performance.now() / 1000); else this.seen.delete(el); }
    this.wake();
  },
  wake() { if (!this.raf && !this.still.matches) this.raf = requestAnimationFrame(t => this.loop(t)); },
  io: null,
  scan() {
    this.io ||= new IntersectionObserver(es => { for (const e of es) e.isIntersecting ? this.seen.add(e.target) : this.seen.delete(e.target); this.wake(); });
    document.querySelectorAll('.lamp:not([data-ok])').forEach(el => {
      el.dataset.ok = 1; const m = modeById(el.dataset.m); if (!m) return;
      if (m.ticker) { el.classList.add('txt'); el.innerHTML = '<b>ПРИВЕТ!</b>'; return; }
      el.innerHTML = '<i></i>'.repeat(m.live ? 5 : 1);
      if (this.still.matches) { const c = this.at(this.get(m.id), 0, performance.now() / 1000 + .1)?.c || '#ffffff'; for (const b of el.children) b.style.setProperty('--c', c); return; }
      this.io.observe(el);
    });
  }
};
window.lampScan = () => Lamps.scan();
new MutationObserver(() => { if (stage.hidden) Lamps.wake(); }).observe(stage, { attributes: true, attributeFilter: ['hidden'] });
document.addEventListener('visibilitychange', () => Lamps.wake());
Lamps.scan();
