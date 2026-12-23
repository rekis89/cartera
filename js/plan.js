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

  root.Plan = { share, contribute, rebalance };
})(window);
