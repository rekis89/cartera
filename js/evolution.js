/*
 * Evolución de la cartera: lo que valía cada día, lo que se había puesto y lo que habría con el mismo dinero en un fondo mundial.
 * Funciones puras: no tocan el DOM ni el almacenamiento, así se pueden probar aparte (tests.html).
 *
 * Historial (lo deja la tarea de precios, precios/historial.py): {indice, nombre, dias: [fechas], series: {código: [€ o null]}}.
 * Los precios vienen en euros y ya corregidos por splits.
 */
(function (root) {
  'use strict';

  const DAY = 86400000;
  const FRESH = 10; // días que se da por bueno el último cierre (fines de semana, festivos, fondos)
  const num = (v) => (typeof v === 'number' && isFinite(v) ? v : 0);
  const ms = (d) => Date.parse(d + 'T00:00:00Z');
  const iso = (t) => new Date(t).toISOString().slice(0, 10);
  const between = (a, b) => Math.round((ms(b) - ms(a)) / DAY);
  const eur = (v, fx) => v / (fx > 0 ? fx : 1);

  /** Precio de un activo cualquier día a partir de puntos {date, price, close}. `sure`: es un cierre reciente, no una estimación. */
  function pricer(points) {
    points.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    let i = -1; // los días se piden en orden
    return (date) => {
      while (i + 1 < points.length && points[i + 1].date <= date) i++;
      const a = points[i], b = points[i + 1];
      if (!a) return { price: b ? b.price : 0, sure: false };
      if (a.date === date || (a.close && between(a.date, date) <= FRESH)) return { price: a.price, sure: a.close || a.date === date };
      return { price: b ? a.price + (b.price - a.price) * between(a.date, date) / between(a.date, b.date) : a.price, sure: false };
    };
  }

  const closes = (hist, code) => {
    const s = code && hist.series[code], out = [];
    if (s) hist.dias.forEach((d, i) => { if (s[i] > 0) out.push({ date: d, price: s[i], close: true }); });
    return out;
  };

  /**
   * Serie diaria desde la primera operación hasta hoy.
   * o = {assets, ops, hist, today, value: lo que vale hoy, priceNow: (activo) => precio de hoy en €}
   * only = (id de activo, operación) => si cuenta (sin él, todos); sin operación, si cuenta lo que se tiene del activo. Lo que se traspasa a un activo que no cuenta es dinero sacado, y al revés, puesto.
   * Devuelve {days: [{date, value, flow, world}], approx: [{ticker, days}]}; flow = euros puestos (+) o sacados (−) ese día.
   */
  function build(o) {
    const counts = (id, op) => !o.only || o.only(id, op);
    const ops = o.ops.filter((x) => x.date <= o.today && (counts(x.assetId, x) || (x.type === 'transfer' && counts(x.toAssetId)))).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.seq || 0) - (b.seq || 0)));
    if (!ops.length) return { days: [], approx: [] };
    const st = new Map(o.assets.map((a) => [a.id, { asset: a, off: !counts(a.id), qty: 0, splits: o.ops.filter((x) => x.date <= o.today && x.type === 'split' && x.assetId === a.id && x.ratio > 0), known: [], guess: 0 }]));
    // Cantidades y precios en unidades de hoy: lo anterior a un split se multiplica por él
    const later = (s, op, date) => s.splits.reduce((k, x) => (x.date > date || (x.date === date && (x.seq || 0) > (op.seq || 0)) ? k * x.ratio : k), 1);
    const events = [];
    for (const op of ops) {
      const s = st.get(op.assetId);
      if (!s) continue;
      const k = later(s, op, op.date), costs = num(op.fee) + num(op.tax);
      const known = (x, date, price) => { if (price > 0) x.known.push({ date, price }); };
      if (op.type === 'buy' || op.type === 'sell') known(s, op.date, eur(num(op.price), op.fx) / k);
      if (op.type === 'transfer') {
        const to = st.get(op.toAssetId), dateIn = op.dateIn && op.dateIn > op.date ? op.dateIn : op.date;
        known(s, op.date, num(op.amount) / num(op.qty) / k);
        events.push({ date: op.date, op, s, k, costs, to });
        if (to) {
          const kin = later(to, op, dateIn), qtyIn = num(op.qtyIn) || num(op.qty);
          known(to, dateIn, num(op.amount) / qtyIn / kin);
          events.push({ date: dateIn, op, s: to, k: kin, enter: qtyIn, from: s });
        }
      } else events.push({ date: op.date, op, s, k, costs });
    }
    events.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)); // estable: respeta el orden del mismo día

    for (const s of st.values()) {
      const pts = closes(o.hist, o.codeOf ? o.codeOf(s.asset) : s.asset.yahoo);
      // Donde no hay cierres se usan los precios de las propias operaciones y el de hoy
      const near = (d) => pts.some((p) => p.date <= d && between(p.date, d) <= FRESH);
      const own = s.known.filter((p) => !near(p.date)), now = num(o.priceNow(s.asset));
      if (now && !near(o.today)) own.push({ date: o.today, price: now });
      s.at = pricer(pts.concat(own));
    }
    const world = pricer(closes(o.hist, o.hist.indice));

    const days = [], moving = new Map(); // traspasos en camino: salieron de un fondo y aún no han entrado en el otro
    let e = 0;
    for (let t = ms(ops[0].date); t <= ms(o.today); t += DAY) {
      const date = iso(t);
      let flow = 0;
      for (const s of st.values()) { const q = s.at(date); s.price = q.price; s.sure = q.sure; }
      for (; e < events.length && events[e].date <= date; e++) {
        const { op, s, k, costs, enter, from, to } = events[e];
        if (enter !== undefined) {
          if (!s.off) s.qty += enter * k;
          if (!s.off && from.off) flow += num(op.amount) || enter * k * s.price;
          moving.delete(op.id); continue;
        }
        if (s.off && op.type === 'transfer') continue;
        const q = num(op.qty) * k;
        if (op.type === 'buy') { s.qty += q - num(op.feeQty) * k; flow += eur(num(op.qty) * num(op.price), op.fx) + costs; }
        else if (op.type === 'sell') {
          const part = q > 0 ? Math.min(1, s.qty / q) : 0, f = part > 0.9999 ? 1 : part; // no se vende lo que no hay
          flow -= (eur(num(op.qty) * num(op.price), op.fx) - costs) * f; s.qty = Math.max(0, s.qty - q);
        } else if (op.type === 'transfer') {
          const worth = num(op.amount) || Math.min(q, s.qty) * s.price;
          if (to && to.off) flow -= worth; else moving.set(op.id, worth);
          s.qty = Math.max(0, s.qty - q); flow += costs;
        }
        else if (op.type === 'adjust') { s.qty = Math.max(0, s.qty + q); if (q > 0) flow += num(op.amount); }
        else if (op.type === 'dividend') flow -= eur(num(op.amount) - num(op.withholding), op.fx) - num(op.withholdingES) - num(op.fee);
      }
      let value = [...moving.values()].reduce((a, b) => a + b, 0);
      for (const s of st.values()) {
        if (!(s.qty * s.price > 0.005)) continue;
        value += s.qty * s.price;
        if (!s.sure) s.guess++;
      }
      days.push({ date, value, flow, world: world(date).price });
    }
    if (typeof o.value === 'number') days[days.length - 1].value = o.value; // hoy, lo mismo que enseña el resto de la app
    return { days, approx: [...st.values()].filter((s) => s.guess).map((s) => ({ ticker: s.asset.ticker, days: s.guess })) };
  }

  /**
   * Cuánto creció cada euro (1,10 = +10 %) teniendo en cuenta cuándo se puso y se sacó: rentabilidad ponderada por dinero (TIR).
   * start = valor al empezar, flows = [{at: 0..1 (momento del periodo), amount}]. Devuelve null si no se puede calcular.
   */
  function growth(start, flows, end) {
    const f = (g) => start * g + flows.reduce((s, x) => s + x.amount * Math.pow(g, 1 - x.at), 0) - end;
    if (!(start > 0.005) && !flows.some((x) => x.amount > 0.005)) return null;
    const f1 = f(1);
    if (Math.abs(f1) < 1e-9) return 1;
    // Se busca el cambio de signo más cercano a 1 (sin ganancia), hacia los dos lados a la vez
    let up = 1, down = 1;
    for (let i = 0; i < 400; i++) {
      const u = up * 1.02, d = down / 1.02;
      let a, b;
      if (f(u) * f1 <= 0) [a, b] = [up, u]; else if (f(d) * f1 <= 0) [a, b] = [d, down];
      if (a) {
        const fa = f(a);
        for (let k = 0; k < 60; k++) { const m = (a + b) / 2; if (f(m) * fa > 0) a = m; else b = m; }
        return (a + b) / 2;
      }
      up = u; down = d;
    }
    return null;
  }

  /**
   * Un periodo de la serie. `from`: último día antes de empezar a contar (sin él, desde el principio).
   * points = [{date, value, put, world}], donde put es lo que valía al empezar más lo puesto desde entonces, y world lo mismo en el fondo mundial.
   * short: no se compara con el fondo porque se sacó más dinero del que habría en él.
   * rate y worldRate son del periodo entero; si dura un año o más, `yearly` es cierto y van al año.
   */
  function period(days, from) {
    const first = from ? days.findIndex((d) => d.date >= from) : -1;
    const base = first >= 0 && days[first].date === from ? days[first] : null; // si la cartera empezó después, cuenta desde el principio
    const list = base ? days.slice(first + 1) : days;
    if (!list.length) return null;
    const t0 = base ? base.date : list[0].date, end = list[list.length - 1], span = Math.max(1, between(t0, end.date));
    let put = base ? base.value : 0, units = base && base.world ? base.value / base.world : 0;
    const points = base ? [{ date: base.date, value: base.value, put, world: base.value }] : [], flows = [];
    let hasWorld = list.every((d) => d.world > 0), short = false;
    for (const d of list) {
      put += d.flow;
      if (d.flow) flows.push({ at: between(t0, d.date) / span, amount: d.flow });
      if (hasWorld) units += d.flow / d.world;
      points.push({ date: d.date, value: d.value, put, world: hasWorld ? units * d.world : null });
    }
    // Si se sacó más de lo que habría en el fondo, seguir comparando sería deberle dinero: no hay comparación
    if (hasWorld && points.some((p) => p.world < -1)) { hasWorld = false; short = true; for (const p of points) p.world = null; }
    const last = points[points.length - 1], yearly = span >= 365, start = base ? base.value : 0;
    const rate = (v) => { const g = growth(start, flows, v); return g === null ? null : (yearly ? Math.pow(g, 365 / span) : g) - 1; };
    return { points, from: t0, to: end.date, yearly, gain: last.value - put, rate: rate(last.value),
      worldGain: hasWorld ? last.world - put : null, worldRate: hasWorld ? rate(last.world) : null, worldValue: last.world, short };
  }

  /** Mes a mes, del más reciente al más antiguo: {month: 'AAAA-MM', value, flow, gain, rate}. */
  function months(days) {
    const out = [];
    for (let i = 0; i < days.length;) {
      const month = days[i].date.slice(0, 7);
      let j = i; while (j < days.length && days[j].date.slice(0, 7) === month) j++;
      const p = period(days.slice(Math.max(0, i - 1), j), i ? days[i - 1].date : null);
      out.push({ month, value: days[j - 1].value, flow: days.slice(i, j).reduce((s, d) => s + d.flow, 0), gain: p.gain, rate: p.rate });
      i = j;
    }
    return out.reverse();
  }

  root.Evolution = { build, period, months, growth };
})(window);
