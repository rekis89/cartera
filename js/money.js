/*
 * Money: cuánto dinero hay y dónde, apuntado mes a mes. Cálculos puros, sin pantalla.
 *
 * Cada apunte es una foto del dinero en una fecha: { id, date, rows: [{ bank, type, state, tin, months, amount }] }.
 *  - tin: interés anual en % (2,4 = 2,40 %); months: meses que dura (12 = todo el año).
 *  - state: 'Disponible' o 'Invertido'. amount negativo = deuda (una tarjeta).
 */
(function (root) {
  'use strict';

  const TAX = 0.19; // retención de los intereses
  const FREE = 'Disponible', INVESTED = 'Invertido';
  const num = (v) => (isFinite(+v) ? +v : 0);
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  const sum = (list, fn) => list.reduce((t, x) => t + fn(x), 0);
  const sort = (snaps) => (snaps || []).slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  const isInvestment = (r) => /^inversion/.test(norm(r.type));
  /** Lo que da una cuenta en un año (o en los meses que dure), antes de impuestos. */
  const gross = (r) => Math.max(0, num(r.amount)) * num(r.tin) / 100 * num(r.months) / 12;

  /** Identifica cada cuenta por banco y tipo; si hay dos iguales, por su orden. */
  function keyed(rows) {
    const seen = {};
    return (rows || []).map((r) => {
      const k = norm(r.bank) + '|' + norm(r.type);
      seen[k] = (seen[k] || 0) + 1;
      return { ...r, amount: num(r.amount), key: k + '#' + seen[k] };
    });
  }

  /** Resumen de una foto, comparada con la anterior (si la hay). */
  function summary(snap, prev) {
    const rows = keyed(snap.rows), before = prev ? keyed(prev.rows) : [];
    const old = new Map(before.map((r) => [r.key, r]));
    const total = sum(rows, (r) => r.amount), was = prev ? sum(before, (r) => r.amount) : null;
    const banks = new Map();
    const bank = (name) => {
      const k = norm(name);
      if (!banks.has(k)) banks.set(k, { name, total: 0, prev: 0, net: 0, rows: [] });
      return banks.get(k);
    };
    const add = (r, amount, prevAmount) => {
      const b = bank(r.bank), net = isInvestment(r) ? 0 : gross({ ...r, amount }) * (1 - TAX);
      b.total += amount; b.prev += prevAmount; b.net += net;
      b.rows.push({ ...r, amount, prev: prevAmount, change: amount - prevAmount, net });
    };
    for (const r of rows) { add(r, r.amount, old.has(r.key) ? old.get(r.key).amount : 0); old.delete(r.key); }
    for (const r of old.values()) if (r.amount) add(r, 0, r.amount); // cuentas que ya no están
    const interest = sum(rows.filter((r) => !isInvestment(r)), gross), hoped = sum(rows.filter(isInvestment), gross);
    const invested = sum(rows.filter((r) => r.state === INVESTED), (r) => r.amount);
    return {
      date: snap.date, total, prev: was, change: was === null ? null : total - was, rate: was > 0 ? (total - was) / was : null,
      invested, free: total - invested,
      interest: { gross: interest, net: interest * (1 - TAX) }, // cuentas y depósitos
      hoped: { gross: hoped, net: hoped * (1 - TAX) }, // rentabilidad que se espera de las inversiones
      banks: [...banks.values()].filter((b) => b.rows.some((r) => r.amount || r.prev)).sort((a, b) => b.total - a.total || b.prev - a.prev),
    };
  }

  /** Todas las fotos resumidas, de la más antigua a la más reciente. */
  function history(snaps) {
    const list = sort(snaps);
    return list.map((s, i) => ({ id: s.id, ...summary(s, list[i - 1]) }));
  }

  const HEAD = {
    bank: ['banco', 'entidad'], date: ['fecha'], type: ['tipo', 'cuenta'], state: ['estado'], tin: ['tin', 'interes', 'interes %'],
    months: ['meses'], amount: ['dinero', 'importe', 'saldo'],
  };
  const ORDER = { bank: 0, date: 1, type: 2, state: 3, tin: 4, months: 5, amount: 6 };

  /** Lee lo copiado de Excel (o un CSV). Sin cabecera, supone el orden Banco, Fecha, Tipo, Estado, TIN, Meses, Dinero. */
  function parse(text) {
    const rows = root.CSV.parse(String(text || '').trim()).rows, errors = [];
    if (!rows.length) return { snaps: [], count: 0, errors: ['No hay nada que leer.'] };
    let map = {};
    rows[0].forEach((h, i) => { for (const k in HEAD) if (map[k] === undefined && HEAD[k].includes(norm(h))) { map[k] = i; break; } });
    let body = rows.slice(1), line = 2;
    if (map.bank === undefined || map.date === undefined || map.amount === undefined) {
      if (!root.CSV.parseDate(rows[0][1])) return { snaps: [], count: 0, errors: ['No encuentro las columnas Banco, Fecha y Dinero. Copia también la fila de los títulos.'] };
      map = ORDER; body = rows; line = 1;
    }
    const cell = (r, k) => (map[k] === undefined ? '' : String(r[map[k]] === undefined ? '' : r[map[k]]).trim());
    const tins = body.map((r) => cell(r, 'tin')).filter(Boolean);
    const asFraction = tins.length && !tins.some((x) => x.includes('%')) && Math.max(...tins.map((x) => num(root.CSV.parseNum(x)))) < 1; // 0,024 = 2,4 %
    const byDate = new Map();
    body.forEach((r, i) => {
      const bank = cell(r, 'bank'), date = root.CSV.parseDate(cell(r, 'date')), raw = cell(r, 'amount');
      if (/^total/.test(norm(bank)) || (!bank && !raw)) return;
      const empty = /^[-–\s€]*$/.test(raw), amount = empty ? 0 : root.CSV.parseNum(raw.replace(/[−–]/g, '-'), true);
      if (!bank || !date || !isFinite(amount)) { errors.push(`Fila ${i + line}: ${!bank ? 'falta el banco' : !date ? 'no entiendo la fecha' : 'no entiendo el dinero'}.`); return; }
      const tin = num(root.CSV.parseNum(cell(r, 'tin'))) * (asFraction ? 100 : 1), months = root.CSV.parseNum(cell(r, 'months'));
      const type = cell(r, 'type') || 'Cuenta', st = norm(cell(r, 'state'));
      if (!byDate.has(date)) byDate.set(date, []);
      byDate.get(date).push({
        bank, type, state: st ? (/^inver/.test(st) ? INVESTED : FREE) : isInvestment({ type }) ? INVESTED : FREE,
        tin: Math.round(tin * 1e4) / 1e4, months: isFinite(months) ? months : 12, amount: Math.round(amount * 100) / 100,
      });
    });
    const snaps = sort([...byDate].map(([date, list]) => ({ date, rows: list })));
    if (!snaps.length && !errors.length) errors.push('No hay ninguna fila con dinero.');
    return { snaps, count: sum(snaps, (s) => s.rows.length), errors };
  }

  function toCsv(snaps) {
    const n = (v, d) => num(v).toFixed(d).replace('.', ','), q = (s) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
    const lines = sort(snaps).flatMap((s) => s.rows.map((r) => [q(r.bank), s.date.split('-').reverse().join('/'), q(r.type), r.state, n(r.tin, 2) + ' %', r.months, n(r.amount, 2)].join(';')));
    return '\uFEFF' + ['Banco;Fecha;Tipo;Estado;TIN;Meses;Dinero', ...lines].join('\r\n') + '\r\n';
  }

  root.Money = { TAX, FREE, INVESTED, sort, summary, history, gross, isInvestment, parse, toCsv, norm };
})(window);
