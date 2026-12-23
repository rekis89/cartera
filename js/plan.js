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

  root.Plan = { share, contribute, rebalance, toGoal };
})(window);
