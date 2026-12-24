/*
 * Calculadora de aportaciones: cómo repartir dinero nuevo para acercarse a los pesos deseados sin vender nada.
 * Funciones puras: no tocan el DOM ni el almacenamiento, así se pueden probar aparte (tests.html).
 */
(function (root) {
  'use strict';

  /** Reparte `total` según `weights` ({clave: peso}) en euros enteros (o en céntimos si el total los tiene). Siempre suma `total`. */
  function share(total, weights) {
    const unit = Math.abs(total - Math.round(total)) < 1e-9 ? 1 : 100, keys = Object.keys(weights);
    const sum = keys.reduce((s, k) => s + Math.max(0, weights[k]), 0), out = {};
    if (!(sum > 0)) { for (const k of keys) out[k] = 0; return out; }
    const exact = keys.map((k) => { const v = total * unit * Math.max(0, weights[k]) / sum; return { k, whole: Math.floor(v + 1e-9), rest: v - Math.floor(v + 1e-9) }; });
    let left = Math.round(total * unit) - exact.reduce((s, x) => s + x.whole, 0);
    for (const x of exact.slice().sort((a, b) => b.rest - a.rest)) if (left > 0) { x.whole++; left--; } // lo que sobra al redondear, a los que más perdían
    for (const x of exact) out[x.k] = x.whole / unit;
    return out;
  }

  /**
   * have = {grupo: € que tienes}, want = {grupo: % deseado}, amount = € nuevos.
   * El dinero va solo a los grupos que se quedarían cortos, en proporción a lo que le falta a cada uno.
   * Devuelve {add: {grupo: €}, after: {grupo: %}, exact, needed}. `needed`: € para quedar justo en los pesos sin vender;
   * null si es imposible porque hay dinero en un grupo que se quiere a 0 %.
   */
  function contribute(have, want, amount) {
    const keys = Object.keys(want), v = (k) => have[k] || 0, now = keys.reduce((s, k) => s + v(k), 0), total = now + amount;
    const add = share(amount, Object.fromEntries(keys.map((k) => [k, Math.max(0, total * want[k] / 100 - v(k))])));
    const after = Object.fromEntries(keys.map((k) => [k, total > 0 ? (v(k) + add[k]) / total * 100 : 0]));
    const stuck = keys.some((k) => !(want[k] > 0) && v(k) > 0.005);
    const needed = stuck ? null : Math.max(0, ...keys.filter((k) => want[k] > 0).map((k) => v(k) / (want[k] / 100))) - now;
    return { add, after, exact: needed !== null && amount >= needed - 0.01, needed };
  }

  /**
   * Reajusta los pesos para que sumen 100 sin tocar los de `keep`: el resto se reparte entre los demás en proporción a lo que tenían,
   * con un decimal. null si no se puede (los de `keep` pasan de 100, o los demás están todos a 0 y falta algo por repartir).
   */
  function rebalance(weights, keep) {
    const cents = (v) => Math.round(v * 100), free = Object.keys(weights).filter((k) => !keep.includes(k));
    const rest = 10000 - keep.reduce((s, k) => s + cents(weights[k]), 0), sum = free.reduce((s, k) => s + weights[k], 0);
    if (rest < 0 || (rest > 0 && !(sum > 0))) return null;
    const out = { ...weights }, tenths = Math.floor(rest / 10);
    const parts = share(tenths, Object.fromEntries(free.map((k) => [k, weights[k]])));
    const top = free.slice().sort((a, b) => weights[b] - weights[a])[0]; // las centésimas sueltas, al mayor
    for (const k of free) out[k] = (parts[k] * 10 + (k === top ? rest - tenths * 10 : 0)) / 100;
    return out;
  }

  /** La misma fecha n meses después; si ese mes es más corto, su último día. */
  function plusMonths(iso, n) {
    const [y, m, d] = iso.split('-').map(Number), last = new Date(Date.UTC(y, m + n, 0)).getUTCDate();
    return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
  }
  /**
   * Meta: tener `goal` € invertidos el día `date`, con una aportación igual cada mes. `done`: este mes ya se ha aportado.
   * Devuelve {missing, months, days, count, monthly, last}: lo que falta, el tiempo que queda, cuántas aportaciones caben,
   * de cuánto es cada una (null si no cabe ninguna) y el mes de la última, que es el del día antes de la fecha.
   */
  function toGoal({ invested, goal, today, date, done }) {
    const index = (iso) => +iso.slice(0, 4) * 12 + +iso.slice(5, 7), day = (iso) => Date.parse(iso + 'T00:00:00Z') / 864e5;
    let months = index(date) - index(today);
    if (plusMonths(today, months) > date) months--;
    const days = Math.round(day(date) - day(plusMonths(today, months)));
    const last = new Date((day(date) - 1) * 864e5).toISOString().slice(0, 7);
    const count = Math.max(0, index(last) - index(today) + (done ? 0 : 1)), missing = Math.max(0, Math.round((goal - invested) * 100) / 100);
    return { missing, months, days, count, monthly: count ? Math.ceil(missing * 100 / count - 1e-6) / 100 : null, last };
  }

  /* ---------------- Avisos para aportar ---------------- */
  /** Caídas desde el máximo de 12 meses (en %) a partir de las que toca x2, x3 y x4. Lo que se mueve mucho necesita caer más para que sea noticia. */
  const FALLS = { calm: [10, 15, 20], mid: [20, 30, 40], wild: [30, 45, 60] };
  /**
   * Máximo de los últimos 12 meses y cuánto se mueve el precio, según su historial (días en orden, precio o null por día).
   * Devuelve {max, date, vol, kind}; vol es la volatilidad anual en % con los últimos dos años. null si no hay historial.
   */
  function pace(dias, prices, today, type) {
    const t = (iso) => Date.parse(iso + 'T00:00:00Z') / 864e5, now = t(today);
    let pts = [];
    dias.forEach((d, i) => { const x = t(d); if (prices[i] > 0 && x <= now && x >= now - 730) pts.push([x, prices[i], d]); });
    // Un precio suelto muy lejos de los de alrededor es un error de la fuente: fuera
    const middle = (i) => { const near = pts.slice(Math.max(0, i - 2), i + 3).map((p) => p[1]).sort((a, b) => a - b); return near[near.length >> 1]; };
    pts = pts.filter((p, i) => pts.length < 5 || Math.abs(p[1] / middle(i) - 1) < 0.25);
    const year = pts.filter((p) => p[0] >= now - 365);
    if (!year.length) return null;
    const top = year.reduce((m, p) => (p[1] >= m[1] ? p : m)), steps = pts.slice(1).map((p, i) => Math.log(p[1] / pts[i][1]));
    let vol = null;
    if (steps.length >= 60) {
      const mean = steps.reduce((s, x) => s + x, 0) / steps.length, perYear = steps.length / (pts[pts.length - 1][0] - pts[0][0]) * 365;
      vol = Math.sqrt(steps.reduce((s, x) => s + (x - mean) ** 2, 0) / steps.length * perYear) * 100;
    }
    const kind = vol === null ? (type === 'Cripto' ? 'wild' : type === 'Acción' ? 'mid' : 'calm') : vol < 25 ? 'calm' : vol < 45 ? 'mid' : 'wild'; // poco historial: por su tipo
    return { max: top[1], date: top[2], vol, kind, last: pts[pts.length - 1][1] };
  }
  /** Cuánto aportar respecto a lo normal: {fall (%), mult, falls, single}. Una empresa o una cripto suelta puede no recuperarse: como mucho, x2. */
  function dip(price, p, type) {
    const fall = Math.max(0, Math.round((1 - price / Math.max(p.max, price)) * 1000) / 10), single = type === 'Acción' || type === 'Cripto';
    const falls = single ? FALLS[p.kind].slice(0, 1) : FALLS[p.kind];
    return { fall, mult: 1 + falls.filter((x) => fall >= x).length, falls, single };
  }
  /** Si un grupo pesa bastante más de lo que se quiere: 5 puntos, o una cuarta parte más de su peso (y al menos 1 punto). En %. */
  const tooHeavy = (now, want) => now - want >= 5 || (now - want >= 1 && now >= want * 1.25);

  root.Plan = { share, contribute, rebalance, toGoal, pace, dip, tooHeavy };
})(window);
