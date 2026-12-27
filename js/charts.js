/*
 * Gráficos SVG ligeros, sin dependencias. Colores por rol mediante variables CSS (ver styles.css).
 */
(function (root) {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  let tip;
  function tooltip() {
    if (!tip) { tip = document.createElement('div'); tip.className = 'chart-tip'; document.body.appendChild(tip); }
    return tip;
  }
  function showTip(html, x, y) {
    const t = tooltip();
    t.innerHTML = html; t.style.display = 'block';
    const w = t.offsetWidth, h = t.offsetHeight;
    let left = x + 14, top = y - h - 10;
    if (left + w > window.innerWidth - 8) left = x - w - 14;
    if (top < 8) top = y + 16;
    t.style.left = left + 'px'; t.style.top = top + 'px';
  }
  function hideTip() { if (tip) tip.style.display = 'none'; }

  function el(name, attrs, parent) {
    const e = document.createElementNS(NS, name);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }

  function niceTicks(min, max, count) {
    if (min === max) { max = min + 1; }
    const span = max - min;
    const step0 = Math.pow(10, Math.floor(Math.log10(span / count)));
    const err = (span / count) / step0;
    const step = step0 * (err >= 7.5 ? 10 : err >= 3.5 ? 5 : err >= 1.5 ? 2 : 1);
    const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
    const ticks = [];
    for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v / step) * step);
    return ticks;
  }

  const short = (v) => {
    const a = Math.abs(v);
    if (a >= 1e6) return (v / 1e6).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' M€';
    if (a >= 1e3) return (v / 1e3).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' k€';
    return v.toLocaleString('es-ES', { maximumFractionDigits: 0 }) + ' €';
  };

  /** Barras verticales con polaridad (positivo verde / negativo rojo), una por categoría. */
  function bars(container, data, opts) {
    opts = opts || {};
    container.innerHTML = '';
    if (!data.length) { container.innerHTML = `<div class="chart-empty">${opts.empty || 'Sin datos todavía'}</div>`; return; }
    const W = container.clientWidth || 520, H = opts.height || 220;
    const m = { t: 18, r: 8, b: 26, l: 52 };
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', height: H, role: 'img', 'aria-label': opts.label || '' }, container);
    const vals = data.map((d) => d.value);
    const ticks = niceTicks(Math.min(0, ...vals), Math.max(0, ...vals), 4);
    const y0 = ticks[0], y1 = ticks[ticks.length - 1];
    const y = (v) => m.t + (H - m.t - m.b) * (1 - (v - y0) / (y1 - y0));
    for (const t of ticks) {
      el('line', { x1: m.l, x2: W - m.r, y1: y(t), y2: y(t), class: t === 0 ? 'axis' : 'grid' }, svg);
      const tx = el('text', { x: m.l - 8, y: y(t) + 4, 'text-anchor': 'end', class: 'tick' }, svg); tx.textContent = short(t);
    }
    const band = (W - m.l - m.r) / data.length;
    const bw = Math.min(56, band * 0.6);
    data.forEach((d, i) => {
      const cx = m.l + band * i + band / 2;
      const top = y(Math.max(0, d.value)), bot = y(Math.min(0, d.value));
      const h = Math.max(1, bot - top);
      const r = Math.min(4, h / 2, bw / 2);
      const x = cx - bw / 2;
      // Extremo de datos redondeado, anclado a la línea base
      const p = d.value >= 0
        ? `M${x},${bot} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${bot} Z`
        : `M${x},${top} V${bot - r} Q${x},${bot} ${x + r},${bot} H${x + bw - r} Q${x + bw},${bot} ${x + bw},${bot - r} V${top} Z`;
      el('path', { d: p, class: d.value >= 0 ? 'bar-pos' : 'bar-neg' }, svg);
      const lab = el('text', { x: cx, y: H - 8, 'text-anchor': 'middle', class: 'tick' }, svg); lab.textContent = d.label;
      if (data.length <= 8) {
        const vl = el('text', { x: cx, y: d.value >= 0 ? top - 5 : bot + 13, 'text-anchor': 'middle', class: 'val money' }, svg);
        vl.textContent = short(d.value);
      }
      const hit = el('rect', { x: m.l + band * i, y: m.t, width: band, height: H - m.t - m.b, fill: 'transparent', class: 'hit' }, svg);
      hit.addEventListener('mousemove', (e) => showTip(opts.tip ? opts.tip(d) : `<b>${d.label}</b><br>${short(d.value)}`, e.clientX, e.clientY));
      hit.addEventListener('mouseleave', hideTip);
      if (opts.onClick) { hit.style.cursor = 'pointer'; hit.addEventListener('click', () => opts.onClick(d)); }
    });
  }

  /** Columnas apiladas (dos partes por columna), con el total encima. La elegida va con fondo y etiqueta en negrita. */
  function stack(container, data, opts) {
    opts = opts || {};
    container.innerHTML = '';
    const W = container.clientWidth || 520, H = opts.height || 230;
    const m = { t: 20, r: 4, b: 26, l: 46 };
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', height: H, role: 'img', 'aria-label': opts.label || '' }, container);
    const ticks = niceTicks(0, Math.max(1, ...data.map((d) => d.parts.reduce((s, v) => s + Math.max(0, v), 0))), 4), y1 = ticks[ticks.length - 1];
    const y = (v) => m.t + (H - m.t - m.b) * (1 - v / y1);
    for (const t of ticks) {
      el('line', { x1: m.l, x2: W - m.r, y1: y(t), y2: y(t), class: t === 0 ? 'axis' : 'grid' }, svg);
      const tx = el('text', { x: m.l - 8, y: y(t) + 4, 'text-anchor': 'end', class: 'tick' }, svg); tx.textContent = short(t);
    }
    const band = (W - m.l - m.r) / data.length, bw = Math.min(40, band * 0.62), GAP = 2;
    const every = Math.max(1, Math.ceil(44 / band)); // no pisar las etiquetas
    data.forEach((d, i) => {
      const on = d.id === opts.selected, x0 = m.l + band * i, x = x0 + (band - bw) / 2;
      if (on) el('rect', { x: x0 + 1, y: m.t - 16, width: band - 2, height: H - m.t + 14, rx: 8, class: 'band-on' }, svg);
      const vals = d.parts.map((v) => Math.max(0, v)), lastOn = vals.reduce((k, v, j) => (v > 0 ? j : k), -1);
      let base = 0;
      vals.forEach((v, j) => {
        if (!(v > 0)) return;
        const bot = y(base) - (base > 0 ? GAP : 0), topY = Math.min(bot - 1, y(base + v)), r = j === lastOn ? Math.min(4, (bot - topY) / 2, bw / 2) : 0;
        el('path', { d: `M${x},${bot} V${topY + r} Q${x},${topY} ${x + r},${topY} H${x + bw - r} Q${x + bw},${topY} ${x + bw},${topY + r} V${bot} Z`, class: 'part-' + (j + 1) }, svg);
        base += v;
      });
      if ((data.length - 1 - i) % every === 0) {
        const lab = el('text', { x: x0 + band / 2, y: H - 8, 'text-anchor': 'middle', class: 'tick' + (on ? ' on' : '') }, svg); lab.textContent = d.label;
      }
      if (on || band >= 58) {
        const vl = el('text', { x: Math.min(W - 18, Math.max(m.l + 16, x0 + band / 2)), y: y(base) - 6, 'text-anchor': 'middle', class: 'val money' }, svg); vl.textContent = short(d.total);
      }
      const hit = el('rect', { x: x0, y: 0, width: band, height: H, fill: 'transparent', class: 'hit' }, svg);
      hit.addEventListener('mousemove', (e) => showTip(opts.tip(d), e.clientX, e.clientY));
      hit.addEventListener('mouseleave', hideTip);
      if (opts.onClick) { hit.style.cursor = 'pointer'; hit.addEventListener('click', () => { hideTip(); opts.onClick(d); }); }
    });
  }

  /** Área escalonada para una serie temporal (capital invertido), con cruceta y tooltip. */
  function area(container, series, opts) {
    opts = opts || {};
    container.innerHTML = '';
    if (series.length < 2) { container.innerHTML = `<div class="chart-empty">${opts.empty || 'Añade operaciones para ver la evolución'}</div>`; return; }
    const W = container.clientWidth || 520, H = opts.height || 220;
    const m = { t: 14, r: 12, b: 26, l: 52 };
    const today = new Date().toISOString().slice(0, 10);
    const pts = series.slice();
    if (pts[pts.length - 1].date < today) pts.push({ date: today, value: pts[pts.length - 1].value, synthetic: true });
    const t = (d) => Date.parse(d + 'T00:00:00Z');
    const t0 = t(pts[0].date), t1 = t(pts[pts.length - 1].date) || t0 + 1;
    const ticks = niceTicks(Math.min(0, ...pts.map((p) => p.value)), Math.max(...pts.map((p) => p.value)), 4);
    const y0 = ticks[0], y1 = ticks[ticks.length - 1];
    const x = (d) => m.l + (W - m.l - m.r) * ((t(d) - t0) / (t1 - t0 || 1));
    const y = (v) => m.t + (H - m.t - m.b) * (1 - (v - y0) / (y1 - y0));
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', height: H, role: 'img', 'aria-label': opts.label || '' }, container);
    const defs = el('defs', {}, svg);
    const g = el('linearGradient', { id: 'areaGrad', x1: 0, x2: 0, y1: 0, y2: 1 }, defs);
    el('stop', { offset: '0%', 'stop-color': 'var(--series-1)', 'stop-opacity': 0.28 }, g);
    el('stop', { offset: '100%', 'stop-color': 'var(--series-1)', 'stop-opacity': 0 }, g);
    for (const tk of ticks) {
      el('line', { x1: m.l, x2: W - m.r, y1: y(tk), y2: y(tk), class: tk === 0 ? 'axis' : 'grid' }, svg);
      const tx = el('text', { x: m.l - 8, y: y(tk) + 4, 'text-anchor': 'end', class: 'tick' }, svg); tx.textContent = short(tk);
    }
    // Etiquetas de años en el eje X
    const yStart = +pts[0].date.slice(0, 4), yEnd = +pts[pts.length - 1].date.slice(0, 4);
    const stepY = Math.max(1, Math.ceil((yEnd - yStart + 1) / 6));
    for (let yr = yStart; yr <= yEnd; yr += stepY) {
      const d = `${yr}-01-01`;
      const xx = d < pts[0].date ? m.l : x(d);
      const tx = el('text', { x: xx, y: H - 8, 'text-anchor': 'start', class: 'tick' }, svg); tx.textContent = yr;
    }
    let line = `M${x(pts[0].date)},${y(pts[0].value)}`;
    for (let i = 1; i < pts.length; i++) line += ` H${x(pts[i].date)} V${y(pts[i].value)}`;
    const fill = `${line} V${y(Math.max(0, y0))} H${x(pts[0].date)} Z`;
    el('path', { d: fill, fill: 'url(#areaGrad)' }, svg);
    el('path', { d: line, class: 'line-1' }, svg);
    const cross = el('line', { y1: m.t, y2: H - m.b, class: 'crosshair', style: 'display:none' }, svg);
    const dot = el('circle', { r: 5, class: 'dot-1', style: 'display:none' }, svg);
    const hit = el('rect', { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: 'transparent' }, svg);
    hit.addEventListener('mousemove', (e) => {
      const rect = svg.getBoundingClientRect();
      const px = (e.clientX - rect.left) * (W / rect.width);
      const tt = t0 + ((px - m.l) / (W - m.l - m.r)) * (t1 - t0);
      let p = pts[0];
      for (const q of pts) { if (t(q.date) <= tt) p = q; else break; }
      const cx = Math.max(m.l, Math.min(W - m.r, px));
      cross.setAttribute('x1', cx); cross.setAttribute('x2', cx); cross.style.display = '';
      dot.setAttribute('cx', cx); dot.setAttribute('cy', y(p.value)); dot.style.display = '';
      const date = new Date(tt).toISOString().slice(0, 10);
      showTip(`<span class="muted">${fmtDate(date)}</span><br><b>${short(p.value)}</b> invertidos`, e.clientX, e.clientY);
    });
    hit.addEventListener('mouseleave', () => { hideTip(); cross.style.display = 'none'; dot.style.display = 'none'; });
  }

  /**
   * Líneas de una serie temporal con cruceta y tooltip. points = [{date, [key]: número o null}],
   * series = [{key, cls, step}] (step: escalones, para lo que solo cambia algunos días).
   */
  function lines(container, points, series, opts) {
    opts = opts || {};
    container.innerHTML = '';
    if (points.length < 2) { container.innerHTML = `<div class="chart-empty">${opts.empty || 'Aún no hay días suficientes'}</div>`; return; }
    const W = container.clientWidth || 720, H = opts.height || 280, m = { t: 14, r: 12, b: 26, l: 52 };
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', height: H, role: 'img', 'aria-label': opts.label || '' }, container);
    const all = series.flatMap((s) => points.map((p) => p[s.key])).filter((v) => typeof v === 'number');
    const ticks = niceTicks(Math.min(...all), Math.max(...all), 4), y0 = ticks[0], y1 = ticks[ticks.length - 1];
    const time = (d) => Date.parse(d + 'T00:00:00Z'), t0 = time(points[0].date), t1 = time(points[points.length - 1].date);
    const x = (d) => m.l + (W - m.l - m.r) * ((time(d) - t0) / (t1 - t0));
    const y = (v) => m.t + (H - m.t - m.b) * (1 - (v - y0) / (y1 - y0));
    for (const tk of ticks) {
      el('line', { x1: m.l, x2: W - m.r, y1: y(tk), y2: y(tk), class: tk === 0 ? 'axis' : 'grid' }, svg);
      const tx = el('text', { x: m.l - 8, y: y(tk) + 4, 'text-anchor': 'end', class: 'tick money' }, svg); tx.textContent = short(tk);
    }
    // Fechas: días si el periodo es corto; si no, primeros de mes repartidos
    const span = (t1 - t0) / 86400000, room = Math.max(2, Math.floor((W - m.l - m.r) / 78)), marks = [];
    if (span <= 70) { const step = Math.max(1, Math.ceil(span / room)); for (let i = 0; i <= span; i += step) marks.push(new Date(t0 + i * 86400000)); }
    else {
      const step = [1, 2, 3, 6, 12, 24, 60].find((k) => span / 30.4 / k <= room) || 120, a = new Date(t0);
      for (let k = a.getUTCFullYear() * 12 + a.getUTCMonth() + 1; ; k++) { const d = new Date(Date.UTC(Math.floor(k / 12), k % 12, 1)); if (+d > t1) break; if (k % step === 0) marks.push(d); }
    }
    for (const d of marks) {
      const xx = x(d.toISOString().slice(0, 10));
      const tx = el('text', { x: xx, y: H - 8, 'text-anchor': xx > W - 40 ? 'end' : xx < m.l + 20 ? 'start' : 'middle', class: 'tick' }, svg);
      tx.textContent = d.toLocaleDateString('es-ES', span <= 70 ? { day: 'numeric', month: 'short', timeZone: 'UTC' } : { month: 'short', year: '2-digit', timeZone: 'UTC' }).replace('.', '');
    }
    const dots = [];
    for (const s of series) {
      let d = '', on = false;
      for (const p of points) {
        const v = p[s.key];
        if (typeof v !== 'number') { on = false; continue; }
        d += on ? (s.step ? `H${x(p.date).toFixed(1)}V${y(v).toFixed(1)}` : `L${x(p.date).toFixed(1)},${y(v).toFixed(1)}`) : `M${x(p.date).toFixed(1)},${y(v).toFixed(1)}`;
        on = true;
      }
      el('path', { d, class: 'line ' + s.cls }, svg);
    }
    const cross = el('line', { y1: m.t, y2: H - m.b, class: 'crosshair', style: 'display:none' }, svg);
    for (const s of series) dots.push(el('circle', { r: 4.5, class: 'dot ' + s.cls, style: 'display:none' }, svg));
    const hit = el('rect', { x: m.l, y: 0, width: W - m.l - m.r, height: H, fill: 'transparent', style: 'touch-action:pan-y' }, svg);
    const move = (e) => {
      const rect = svg.getBoundingClientRect(), k = ((e.clientX - rect.left) * (W / rect.width) - m.l) / (W - m.l - m.r), want = t0 + k * (t1 - t0);
      let lo = 0, hi = points.length - 1;
      while (hi - lo > 1) { const c = (lo + hi) >> 1; if (time(points[c].date) <= want) lo = c; else hi = c; }
      const p = want - time(points[lo].date) < time(points[hi].date) - want ? points[lo] : points[hi], xx = x(p.date);
      cross.setAttribute('x1', xx); cross.setAttribute('x2', xx); cross.style.display = '';
      series.forEach((s, i) => { const ok = typeof p[s.key] === 'number'; dots[i].style.display = ok ? '' : 'none'; if (ok) { dots[i].setAttribute('cx', xx); dots[i].setAttribute('cy', y(p[s.key])); } });
      showTip(opts.tip(p, fmtDate(p.date)), e.clientX, e.clientY);
    };
    const out = () => { hideTip(); cross.style.display = 'none'; dots.forEach((c) => (c.style.display = 'none')); };
    hit.addEventListener('pointermove', move); hit.addEventListener('pointerdown', move);
    hit.addEventListener('pointerleave', out); hit.addEventListener('pointercancel', out);
  }

  function fmtDate(d) { const [y, m, dd] = d.split('-'); return `${dd}/${m}/${y}`; }

  root.Charts = { bars, stack, area, lines, hideTip };
})(window);
