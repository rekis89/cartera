/*
 * Motor FIFO y fiscalidad española (base del ahorro).
 * Funciones puras: no tocan el DOM ni el almacenamiento, así se pueden probar aparte (tests.html).
 *
 * Convenciones:
 *  - Importes de operación (precio, importe de dividendo, retención en origen) en la DIVISA DEL ACTIVO.
 *  - Comisiones, impuestos/tasas y retención española SIEMPRE en euros.
 *  - fx = unidades de divisa por 1 € (p. ej. 1,0850 USD por €). Para activos en EUR, fx = 1.
 */
(function (root) {
  'use strict';

  const EPS = 1e-9;

  /** Suma n meses naturales a una fecha ISO (AAAA-MM-DD), ajustando fin de mes. */
  function addMonths(iso, n) {
    const [y, m, d] = iso.split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1 + n, 1));
    const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
    t.setUTCDate(Math.min(d, last));
    return t.toISOString().slice(0, 10);
  }

  function sortOps(ops) {
    return ops.slice().sort((a, b) =>
      a.date < b.date ? -1 : a.date > b.date ? 1 : (a.seq || 0) - (b.seq || 0));
  }

  const num = (v) => (typeof v === 'number' && isFinite(v) ? v : 0);
  const toEur = (amount, fx) => amount / (fx > 0 ? fx : 1);

  /** Tipos de activo cotizados en mercado secundario: les aplica la regla de los dos meses. */
  const LISTED = new Set(['Acción', 'ETF', 'ETC', 'REIT/SOCIMI', 'Otro']);
  const washApplies = (asset) => LISTED.has(asset.type || 'Acción');

  /**
   * Recorre todas las operaciones (todas las carteras, en orden cronológico) y devuelve posiciones,
   * ventas (con su emparejamiento FIFO), dividendos, traspasos, avisos y la serie de capital invertido.
   *
   * Tipos de operación:
   *  - buy / sell: compra / venta. feeQty = comisión cobrada en unidades del propio activo (cripto).
   *  - dividend, split.
   *  - transfer: traspaso entre fondos (art. 94 LIRPF). No tributa: las participaciones de destino
   *    heredan el coste y las fechas de adquisición de las de origen. Campos: toAssetId, qtyIn, dateIn.
   *  - adjust: ajuste de cantidad sin venta (comisiones de red, restos). qty negativo retira unidades
   *    por FIFO manteniendo el coste en el resto; positivo añade unidades con coste `amount` (€).
   *
   * En los fondos, `cost`, `avgCost` y `unrealized` de cada posición van como los enseña el bróker: coste medio,
   * y un traspaso entra como una compra a su valor de ese día. Lo de Hacienda (FIFO, con el coste original) está en
   * `fiscal` y en `lots`, y es lo único que usan las ventas y los impuestos.
   *
   * opts.washRule (por defecto true): regla de los dos meses (art. 33.5.f LIRPF), solo valores cotizados.
   */
  function compute(state, opts) {
    opts = opts || {};
    const washRuleOn = opts.washRule !== false;
    const assets = new Map((state.assets || []).map((a) => [a.id, a]));
    const sorted = sortOps(state.ops || []);

    // Eventos: un traspaso genera salida (origen) y entrada (destino, quizá días después).
    const events = [];
    for (const op of sorted) {
      if (op.type === 'transfer') {
        events.push({ kind: 'xout', op, assetId: op.assetId, date: op.date, seq: op.seq || 0 });
        if (op.toAssetId) events.push({ kind: 'xin', op, assetId: op.toAssetId, date: op.dateIn || op.date, seq: (op.seq || 0) + 0.5 });
      } else events.push({ kind: op.type, op, assetId: op.assetId, date: op.date, seq: op.seq || 0 });
    }
    events.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.seq - b.seq));

    const st = new Map(); // estado por activo
    const S = (assetId) => {
      if (!st.has(assetId)) {
        const asset = assets.get(assetId) || { id: assetId, ticker: '?', name: 'Activo desconocido' };
        const buys = sorted.filter((o) => o.assetId === assetId && o.type === 'buy');
        st.set(assetId, {
          asset, fund: asset.type === 'Fondo', book: [], lots: [], pendingAdj: new Map(), washCap: new Map(buys.map((b) => [b.id, num(b.qty) - num(b.feeQty)])),
          processed: new Set(), buys, events: [],
          acc: { fees: 0, taxes: 0, realized: 0, deferred: 0, divGross: 0, divNet: 0, bought: 0, sold: 0 },
        });
      }
      return st.get(assetId);
    };
    for (const a of assets.keys()) if (sorted.some((o) => o.assetId === a || o.toAssetId === a)) S(a);

    const sales = [], dividends = [], transfers = [], warnings = [], costEvents = [];
    const carry = new Map(); // traspaso -> lotes que salen del fondo de origen

    /** Retira `qty` unidades por FIFO. Devuelve los trozos retirados con su coste. */
    function takeFifo(s, qty) {
      let remaining = qty;
      const parts = [];
      while (remaining > EPS && s.lots.length) {
        const lot = s.lots[0];
        const take = Math.min(lot.qty, remaining);
        const f = take / lot.qty;
        const part = { opId: lot.opId, date: lot.date, qty: take, cost: lot.cost * f, washAdj: lot.washAdj * f };
        lot.cost -= part.cost; lot.washAdj -= part.washAdj; lot.qty -= take; remaining -= take;
        parts.push(part);
        if (lot.qty <= EPS) s.lots.shift();
      }
      return { parts, missing: remaining > EPS ? remaining : 0 };
    }
    /** Inserta un lote respetando el orden por fecha de adquisición (clave en traspasos). */
    function insertLot(s, lot) {
      let i = s.lots.length;
      while (i > 0 && s.lots[i - 1].date > lot.date) i--;
      s.lots.splice(i, 0, lot);
    }

    /** Cuenta del bróker (solo fondos): al salir participaciones, todas las compras bajan en proporción (coste medio). */
    const bookIn = (s, date, qty, cost) => { if (s.fund) s.book.push({ date, qty, cost }); };
    function bookOut(s, qty) {
      const held = s.book.reduce((t, l) => t + l.qty, 0), f = held > EPS ? Math.min(1, qty / held) : 0;
      let out = 0;
      for (const l of s.book) { out += l.cost * f; l.cost -= l.cost * f; l.qty -= l.qty * f; }
      return out;
    }

    for (const ev of events) {
      const op = ev.op;
      const s = S(ev.assetId);
      const asset = s.asset;
      const fee = num(op.fee), tax = num(op.tax);
      s.events.push(ev);

      if (ev.kind === 'buy') {
        const gross = toEur(num(op.qty) * num(op.price), op.fx);
        const adj = s.pendingAdj.get(op.id) || 0;
        const cost = gross + fee + tax + adj;
        const qty = num(op.qty) - num(op.feeQty);
        insertLot(s, { opId: op.id, date: op.date, qty, cost, washAdj: adj });
        bookIn(s, op.date, qty, cost - adj);
        s.acc.fees += fee; s.acc.taxes += tax; s.acc.bought += gross + fee + tax;
        costEvents.push({ opId: op.id, assetId: ev.assetId, date: op.date, seq: ev.seq, delta: cost });
      } else if (ev.kind === 'sell') {
        const { parts, missing: miss } = takeFifo(s, num(op.qty));
        // Diferencias de redondeo (p. ej. comisión en especie redondeada por el exchange) no son un error
        const missing = miss > Math.max(1e-8, num(op.qty) * 1e-4) ? miss : 0;
        const soldQty = num(op.qty) - missing;
        const costBasis = parts.reduce((t, p) => t + p.cost, 0);
        if (missing) {
          warnings.push({
            type: 'oversell', opId: op.id, assetId: ev.assetId, date: op.date,
            text: `Venta de ${fmtQ(op.qty)} ${asset.ticker} el ${op.date} pero solo había ${fmtQ(soldQty)} en cartera. Revisa que falte alguna compra, un traspaso o un split.`,
          });
        }
        const gross = toEur(num(op.qty) * num(op.price), op.fx);
        const ratio = op.qty > 0 ? soldQty / op.qty : 0;
        const proceeds = (gross - fee - tax) * ratio;
        const gain = proceeds - costBasis;
        let deferred = 0;
        const wash = [];

        if (washRuleOn && washApplies(asset) && gain < -0.005 && soldQty > EPS) {
          const lo = addMonths(op.date, -2), hi = addMonths(op.date, 2);
          let need = soldQty;
          for (const b of s.buys) {
            if (need <= EPS) break;
            if (b.date < lo || b.date > hi) continue;
            let avail = s.washCap.get(b.id) || 0;
            let lot = null;
            if (s.processed.has(b.id)) {
              lot = s.lots.find((l) => l.opId === b.id);
              avail = Math.min(avail, lot ? lot.qty : 0);
            }
            const take = Math.min(avail, need);
            if (take <= EPS) continue;
            const share = -gain * (take / soldQty);
            deferred += share;
            s.washCap.set(b.id, (s.washCap.get(b.id) || 0) - take);
            if (lot) { lot.cost += share; lot.washAdj += share; costEvents.push({ opId: op.id, assetId: ev.assetId, date: op.date, seq: ev.seq, delta: share }); }
            else s.pendingAdj.set(b.id, (s.pendingAdj.get(b.id) || 0) + share);
            wash.push({ buyOpId: b.id, buyDate: b.date, qty: take, amount: share });
            need -= take;
          }
        }

        s.acc.fees += fee; s.acc.taxes += tax; s.acc.sold += proceeds;
        s.acc.realized += gain + deferred; s.acc.deferred += deferred;
        const booked = bookOut(s, soldQty);
        costEvents.push({ opId: op.id, assetId: ev.assetId, date: op.date, seq: ev.seq, delta: -(s.fund ? booked : costBasis) });
        sales.push({
          opId: op.id, assetId: ev.assetId, ticker: asset.ticker, name: asset.name, isin: asset.isin || '',
          assetType: asset.type || 'Acción', date: op.date, year: +op.date.slice(0, 4), qty: soldQty,
          gross: gross * ratio, fee, tax, proceeds, cost: costBasis,
          gain, deferred, computable: gain + deferred,
          real: gain + parts.reduce((t, p) => t + num(p.washAdj), 0), // dinero de verdad: sin las pérdidas que Hacienda sumó al coste
          matches: parts.map((p) => ({ buyOpId: p.opId, buyDate: p.date, qty: p.qty, cost: p.cost, washAdj: p.washAdj })),
          wash,
        });
      } else if (ev.kind === 'xout') {
        const { parts, missing } = takeFifo(s, num(op.qty));
        if (missing) {
          warnings.push({ type: 'oversell', opId: op.id, assetId: ev.assetId, date: op.date,
            text: `Traspaso de ${fmtQ(op.qty)} participaciones de ${asset.ticker} el ${op.date} pero solo había ${fmtQ(num(op.qty) - missing)}.` });
        }
        carry.set(op.id, parts);
        parts.booked = bookOut(s, num(op.qty) - missing);
        s.acc.fees += fee;
        const cost = parts.reduce((t, p) => t + p.cost, 0);
        const to = assets.get(op.toAssetId) || {};
        transfers.push({ opId: op.id, date: op.date, dateIn: op.dateIn || op.date, fromId: ev.assetId, toId: op.toAssetId,
          from: asset.ticker, to: to.ticker || '?', qtyOut: num(op.qty) - missing, qtyIn: num(op.qtyIn), cost,
          value: num(op.amount), latent: num(op.amount) ? num(op.amount) - cost : null, parts });
        if (!op.toAssetId) warnings.push({ type: 'transfer', opId: op.id, assetId: ev.assetId, date: op.date, text: `El traspaso de ${asset.ticker} del ${op.date} no tiene fondo de destino.` });
      } else if (ev.kind === 'xin') {
        const parts = carry.get(op.id);
        if (!parts) {
          warnings.push({ type: 'transfer', opId: op.id, assetId: ev.assetId, date: ev.date, text: `Entrada de traspaso en ${asset.ticker} el ${ev.date} anterior a su salida: revisa las fechas.` });
          continue;
        }
        const outQty = parts.reduce((t, p) => t + p.qty, 0);
        const inQty = num(op.qtyIn) || outQty;
        const f = outQty > EPS ? inQty / outQty : 0;
        for (const p of parts) insertLot(s, { opId: p.opId, date: p.date, qty: p.qty * f, cost: p.cost, washAdj: p.washAdj, via: op.id });
        const entered = num(op.amount) || parts.booked; // sin valor apuntado, conserva el coste que traía
        bookIn(s, ev.date, inQty, entered);
        if (s.fund) {
          costEvents.push({ opId: op.id, assetId: ev.assetId, date: ev.date, seq: ev.seq, delta: entered });
          costEvents.push({ opId: op.id, assetId: op.assetId, date: ev.date, seq: ev.seq, delta: -parts.booked });
        }
      } else if (ev.kind === 'adjust') {
        const q = num(op.qty);
        if (q < 0) {
          const { parts, missing } = takeFifo(s, -q);
          const lost = parts.reduce((t, p) => t + p.cost, 0);
          const had = s.book.reduce((t, l) => t + l.qty, 0);
          if (had > EPS) for (const l of s.book) l.qty *= Math.max(0, 1 + q / had);
          const rest = s.lots.reduce((t, l) => t + l.qty, 0);
          if (rest > EPS) for (const l of s.lots) l.cost += lost * (l.qty / rest); // el coste no se pierde
          else if (lost > 0.005) costEvents.push({ opId: op.id, assetId: ev.assetId, date: op.date, seq: ev.seq, delta: -lost });
          if (missing > 1e-6) warnings.push({ type: 'oversell', opId: op.id, assetId: ev.assetId, date: op.date, text: `Ajuste de ${fmtQ(q)} ${asset.ticker} el ${op.date} mayor que lo que había en cartera.` });
        } else if (q > 0) {
          insertLot(s, { opId: op.id, date: op.date, qty: q, cost: num(op.amount), washAdj: 0 });
          bookIn(s, op.date, q, num(op.amount));
          if (num(op.amount)) costEvents.push({ opId: op.id, assetId: ev.assetId, date: op.date, seq: ev.seq, delta: num(op.amount) });
        }
      } else if (ev.kind === 'dividend') {
        const gross = toEur(num(op.amount), op.fx);
        const whOrigin = toEur(num(op.withholding), op.fx);
        const whES = num(op.withholdingES);
        const net = gross - whOrigin - whES - fee;
        s.acc.divGross += gross; s.acc.divNet += net; s.acc.fees += fee;
        dividends.push({
          opId: op.id, assetId: ev.assetId, ticker: asset.ticker, name: asset.name, isin: asset.isin || '',
          date: op.date, year: +op.date.slice(0, 4), gross, whOrigin, whES, fee, net,
          foreign: whOrigin > 0 || (asset.currency && asset.currency !== 'EUR'),
        });
      } else if (ev.kind === 'split') {
        const r = num(op.ratio);
        if (r > 0) {
          for (const l of s.lots) l.qty *= r;
          for (const l of s.book) l.qty *= r;
          for (const b of s.buys) if (s.processed.has(b.id)) s.washCap.set(b.id, (s.washCap.get(b.id) || 0) * r);
        }
      }
      if (ev.kind !== 'xin') s.processed.add(op.id);
    }

    const positions = [];
    for (const [assetId, s] of st) {
      if (!s.events.length) continue;
      const asset = s.asset;
      const qty = s.lots.reduce((t, l) => t + l.qty, 0);
      const taxCost = s.lots.reduce((t, l) => t + l.cost, 0);
      const cost = s.fund ? s.book.reduce((t, l) => t + l.cost, 0) : taxCost;
      const open = qty > (asset.type === 'Cripto' ? 1e-9 : 1e-6); // restos de redondeo = cerrada
      const price = num(opts.priceOf ? opts.priceOf(asset).price : asset.price);
      const fxNow = asset.currency && asset.currency !== 'EUR'
        ? num((opts.fxRates || {})[asset.currency]) || num(asset.fxNow) || 0
        : 1;
      const hasPrice = price > 0 && fxNow > 0;
      const value = hasPrice ? toEur(qty * price, fxNow) : null;
      positions.push({
        assetId, asset, qty: open ? qty : 0, cost: open ? cost : 0,
        avgCost: open ? cost / qty : 0,
        lots: s.lots.filter((l) => l.qty > EPS).map((l) => ({ ...l, unit: l.cost / l.qty })),
        entries: (s.fund ? s.book : s.lots).filter((l) => l.qty > EPS).map((l) => ({ date: l.date, qty: l.qty, cost: l.cost })), // suman `cost`
        fiscal: { cost: open ? taxCost : 0, unrealized: open && hasPrice ? value - taxCost : null },
        value: open ? value : 0, fxNow,
        unrealized: open && hasPrice ? value - cost : null,
        ...s.acc,
        open,
        firstDate: s.events[0].date,
        lastDate: s.events[s.events.length - 1].date,
        opsCount: s.events.length,
      });
    }

    // Serie de capital invertido (coste de las posiciones abiertas) a lo largo del tiempo.
    costEvents.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.seq - b.seq));
    /** De todos los activos o solo de lo que diga `only(assetId, {opId})`. */
    const investedOf = (only) => {
      const out = [];
      let run = 0;
      for (const e of costEvents) {
        if (only && !only(e.assetId, e)) continue;
        run += e.delta;
        if (out.length && out[out.length - 1].date === e.date) out[out.length - 1].value = run;
        else out.push({ date: e.date, value: run });
      }
      return out;
    };

    const props = (state.props || []).map((x) => ({ ...x, amount: num(x.amount), wh: num(x.wh), year: +x.date.slice(0, 4) }))
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    return { positions, sales, dividends, transfers, warnings, invested: investedOf(), investedOf, props };
  }

  /**
   * Ganado o perdido desde el principio por grupos de activos (por bróker, por ejemplo): ventas, dividendos y lo que aún se tiene.
   * Un traspaso entre dos grupos deja en cada uno lo que ganó mientras el dinero estuvo en él. Devuelve Map(grupo → €).
   * keyOf(assetId, x): en ventas y dividendos, x lleva su opId, por si el grupo depende de la operación.
   */
  function gainBy(result, keyOf) {
    const out = new Map(), add = (id, v, x) => { const k = keyOf(id, x); out.set(k, (out.get(k) || 0) + v); };
    for (const s of result.sales) add(s.assetId, s.real, s);
    for (const d of result.dividends) add(d.assetId, d.net, d);
    // Las pérdidas que Hacienda suma al coste no son dinero puesto: se descuentan de lo que aún se tiene
    for (const p of result.positions) add(p.assetId, p.fiscal.unrealized === null ? 0 : p.fiscal.unrealized + p.lots.reduce((t, l) => t + num(l.washAdj), 0));
    for (const t of result.transfers) if (t.latent !== null && t.toId && keyOf(t.fromId) !== keyOf(t.toId)) { add(t.fromId, t.latent); add(t.toId, -t.latent); }
    return out;
  }

  /**
   * Bróker al que se apunta cada operación: Map(opId → bróker). Es el de la operación si el activo ha pasado por varios brókeres
   * y en cada uno se vendió lo que se había comprado en él. Si no (monedas movidas de uno a otro sin vender, traspasos…),
   * no se puede separar y todo va al bróker del activo, `brokerOf(assetId)`.
   */
  function opBrokers(state, result, brokerOf) {
    const main = new Map((state.assets || []).map((a) => [a.id, brokerOf(a.id)])), own = new Map(), seen = new Map(), whole = new Set();
    for (const o of state.ops || []) {
      const b = o.broker || main.get(o.assetId) || '';
      own.set(o.id, b);
      if (!seen.has(o.assetId)) seen.set(o.assetId, new Set());
      seen.get(o.assetId).add(b);
      if (o.type === 'transfer') { whole.add(o.assetId); whole.add(o.toAssetId); }
    }
    const check = (id, b, lots, cost) => { // coste que viene de otro bróker; se perdonan los restos de céntimos
      if (lots.reduce((t, l) => t + (own.get(l.opId || l.buyOpId) !== b ? Math.abs(num(l.cost)) : 0), 0) > Math.max(0.05, cost * 0.001)) whole.add(id);
    };
    for (const s of result.sales) {
      check(s.assetId, own.get(s.opId), s.matches, s.cost);
      if (s.wash.some((w) => own.get(w.buyOpId) !== own.get(s.opId))) whole.add(s.assetId);
    }
    for (const p of result.positions) if (p.open) check(p.assetId, main.get(p.assetId) || '', p.lots, p.cost);
    for (const [id, set] of seen) if (!set.has(main.get(id) || '')) whole.add(id); // el activo se cambió de bróker a mano
    const out = new Map();
    for (const o of state.ops || []) out.set(o.id, whole.has(o.assetId) ? main.get(o.assetId) || '' : own.get(o.id));
    return out;
  }

  function fmtQ(q) {
    return (Math.round(q * 1e6) / 1e6).toLocaleString('es-ES');
  }

  /* ---------------- Fiscalidad: base imponible del ahorro ---------------- */

  /** Tramos de la base del ahorro (estatal + autonómico) por ejercicio. */
  function brackets(year) {
    if (year >= 2025) return [[6000, 0.19], [50000, 0.21], [200000, 0.23], [300000, 0.27], [Infinity, 0.30]];
    if (year >= 2023) return [[6000, 0.19], [50000, 0.21], [200000, 0.23], [300000, 0.27], [Infinity, 0.28]];
    if (year >= 2021) return [[6000, 0.19], [50000, 0.21], [200000, 0.23], [Infinity, 0.26]];
    return [[6000, 0.19], [50000, 0.21], [Infinity, 0.23]];
  }

  function progressiveTax(base, year) {
    if (base <= 0) return 0;
    let prev = 0, tax = 0;
    for (const [limit, rate] of brackets(year)) {
      if (base <= prev) break;
      tax += (Math.min(base, limit) - prev) * rate;
      prev = limit;
    }
    return tax;
  }

  /* ---------------- Fiscalidad: cuentas de fondeo (base general) ---------------- */

  /** Escala general orientativa: tramos estatales más unos autonómicos tipo. Cada comunidad tiene los suyos. */
  const GENERAL = [[12450, 0.19], [20200, 0.24], [35200, 0.30], [60000, 0.37], [300000, 0.45], [Infinity, 0.47]];
  const PERSONAL_MIN = 5550; // mínimo personal del contribuyente
  function generalTax(base) {
    const scale = (b) => { let prev = 0, t = 0; for (const [lim, rate] of GENERAL) { if (b <= prev) break; t += (Math.min(b, lim) - prev) * rate; prev = lim; } return t; };
    return base > 0 ? scale(base) - scale(Math.min(base, PERSONAL_MIN)) : 0;
  }

  /**
   * Pagos de empresas de fondeo de un año: rendimiento de actividad económica (profesional), base general (DGT V1722-23).
   * Estimación directa simplificada: 5 % de gastos de difícil justificación, con un máximo de 2.000 €.
   * El impuesto es lo que suben los pagos sobre `other`, la base liquidable general que ya hay sin ellos (el sueldo).
   *  - pay: pago recibido, íntegro · fee: cuota u otro gasto · refund: devolución de una cuota
   *  - ded: el gasto se resta en Hacienda (y entonces su devolución es un ingreso)
   */
  function propReport(rows, other) {
    const sum = (f, k) => rows.filter(f).reduce((t, x) => t + num(x[k || 'amount']), 0);
    const paid = sum((x) => x.kind === 'pay'), fees = sum((x) => x.kind === 'fee'), refunds = sum((x) => x.kind === 'refund');
    const wh = sum((x) => x.kind === 'pay', 'wh');
    const feesDed = sum((x) => x.kind === 'fee' && x.ded), refundsTax = sum((x) => x.kind === 'refund' && x.ded);
    const income = paid + refundsTax, diff = income - feesDed, hard = Math.min(2000, 0.05 * Math.max(0, diff)), net = diff - hard;
    const base = Math.max(0, num(other)), tax = generalTax(base + net) - generalTax(base);
    return { count: rows.length, paid, fees, refunds, wh, cash: paid + refunds - fees - wh, feesDed, refundsTax, income, diff, hard, net, other: base, tax, result: tax - wh };
  }

  /**
   * Estimación anual. Integra y compensa según art. 49 LIRPF:
   *  - Ganancias/pérdidas patrimoniales (G) y rendimientos del capital mobiliario (R) por separado.
   *  - Saldo negativo de G compensa hasta el 25 % de R del mismo año.
   *  - El resto se arrastra 4 años: primero contra G, después contra R (mismo límite del 25 %).
   */
  const isDebt = (x) => x.assetType === 'ETC';

  /**
   * Ventas de un año agrupadas como las pide el modelo 100: un total por activo, redondeado a céntimos.
   * Las ventas con pérdida aplazada (regla de los 2 meses) van en su propia línea, porque la pérdida
   * se declara entera pero solo computa una parte. En cripto se separan ganancias y pérdidas.
   */
  function taxBoxes(result, year) {
    const r2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
    const section = (x) => (isDebt(x) ? 'etc' : x.assetType === 'Cripto' ? 'cripto' : x.assetType === 'Fondo' ? 'fondos' : x.assetType === 'ETF' ? 'etf' : 'acciones');
    const out = { etc: [], cripto: [], fondos: [], etf: [], acciones: [] };
    const map = new Map();
    for (const x of result.sales.filter((q) => q.year === +year)) {
      const sec = section(x), late = x.deferred > 0.005;
      const key = [sec, x.assetId, late, sec === 'cripto' && x.gain < 0].join('|');
      if (!map.has(key)) {
        const row = { assetId: x.assetId, ticker: x.ticker, name: x.name, isin: x.isin, late, n: 0, sold: 0, cost: 0, deferred: 0, oldLoss: 0 };
        map.set(key, row); out[sec].push(row);
      }
      const row = map.get(key);
      row.n++; row.sold += x.proceeds; row.cost += x.cost; row.deferred += x.deferred;
      row.oldLoss += x.matches.reduce((t, m) => t + (m.washAdj || 0), 0);
    }
    for (const rows of Object.values(out)) {
      for (const row of rows) {
        row.sold = r2(row.sold); row.cost = r2(row.cost); row.deferred = r2(row.deferred); row.oldLoss = r2(row.oldLoss);
        const net = r2(row.sold - row.cost);
        row.gain = Math.max(0, net); row.loss = Math.max(0, -net);
        row.lossNow = r2(Math.max(0, row.loss - row.deferred));
        row.net = r2(row.gain - row.lossNow);
      }
      rows.sort((a, b) => a.ticker.localeCompare(b.ticker) || a.late - b.late || b.gain - a.gain);
    }
    return out;
  }

  function taxReport(result, opts) {
    opts = opts || {};
    const years = new Set();
    result.sales.forEach((s) => years.add(s.year));
    result.dividends.forEach((d) => years.add(d.year));
    const props = result.props || [];
    props.forEach((x) => years.add(x.year));
    if (opts.untilYear) years.add(opts.untilYear);
    const sorted = [...years].sort((a, b) => a - b);
    if (sorted.length) for (let y = sorted[0]; y <= sorted[sorted.length - 1]; y++) years.add(y);
    const all = [...years].sort((a, b) => a - b);

    const carries = []; // {year, amount, kind: 'G' ganancias patrimoniales | 'R' capital mobiliario}
    const out = {};
    for (const y of all) {
      const ys = result.sales.filter((s) => s.year === y);
      const yd = result.dividends.filter((d) => d.year === y);
      const gainsRaw = ys.reduce((s, x) => s + x.gain, 0);
      const deferred = ys.reduce((s, x) => s + x.deferred, 0);
      const gains = ys.reduce((s, x) => s + Math.max(0, x.computable), 0);
      const losses = ys.reduce((s, x) => s + Math.min(0, x.computable), 0);
      const divGross = yd.reduce((s, x) => s + x.gross, 0);
      const divFees = yd.reduce((s, x) => s + x.fee, 0);
      const whOrigin = yd.reduce((s, x) => s + x.whOrigin, 0);
      const whES = yd.reduce((s, x) => s + x.whES, 0);
      const foreignGross = yd.filter((x) => x.whOrigin > 0).reduce((s, x) => s + x.gross, 0);

      // Los ETC (oro, materias primas) son valores de deuda: su venta es rendimiento del capital mobiliario (DGT V0267-25)
      const etc = ys.filter(isDebt).reduce((s, x) => s + x.computable, 0);
      const gp = gains + losses - etc;
      const rcm = divGross - divFees + etc;
      const bal = { G: gp, R: rcm };
      const limit = { G: 0.25 * Math.max(0, gp), R: 0.25 * Math.max(0, rcm) };
      const other = { G: 'R', R: 'G' };
      /** Resta una pérdida del tipo k al saldo positivo del otro tipo, con el límite conjunto del 25 %. */
      const cross = (k, amount) => {
        const o = other[k], u = Math.max(0, Math.min(amount, limit[o], bal[o]));
        bal[o] -= u; limit[o] -= u; return u;
      };

      // 1) Saldo negativo del propio año contra el 25 % del otro tipo de renta
      let compCurrent = 0;
      for (const k of ['G', 'R']) if (bal[k] < 0) { const u = cross(k, -bal[k]); bal[k] += u; compCurrent += u; }
      // 2) Pérdidas de años anteriores (máx. 4 años): primero con su mismo tipo y luego con el otro
      const expired = [];
      let compPrev = 0;
      for (const c of carries) {
        if (c.amount <= 0.005) continue;
        if (y - c.year > 4) { expired.push({ ...c }); c.amount = 0; continue; }
        if (bal[c.kind] > 0) { const u = Math.min(c.amount, bal[c.kind]); bal[c.kind] -= u; c.amount -= u; compPrev += u; }
      }
      for (const c of carries) if (c.amount > 0.005) { const u = cross(c.kind, c.amount); c.amount -= u; compPrev += u; }
      // 3) Lo que quede negativo se arrastra
      let newCarry = 0;
      for (const k of ['G', 'R']) if (bal[k] < 0) { newCarry -= bal[k]; carries.push({ year: y, amount: -bal[k], kind: k }); bal[k] = 0; }
      const G = bal.G, R = bal.R;

      const base = G + R;
      const cuota = progressiveTax(base, y);
      const avgRate = base > 0 ? cuota / base : 0;
      const ddi = Math.min(whOrigin, foreignGross * avgRate);
      const pending = carries.filter((c) => c.amount > 0.005 && y - c.year < 4)
        .map((c) => ({ year: c.year, amount: c.amount, kind: c.kind, expires: c.year + 4 }));

      out[y] = {
        year: y, salesCount: ys.length, divCount: yd.length,
        gainsRaw, deferred, gains, losses, netGains: gains + losses, gp, etc, rcm,
        divGross, divFees, whOrigin, whES, compCurrent, compPrev, newCarry,
        expired, pending, base, cuota, avgRate, ddi,
        result: cuota - whES - ddi,
        brackets: brackets(y),
      };
      const yp = props.filter((x) => x.year === y);
      out[y].prop = yp.length ? propReport(yp, opts.otherBase ? opts.otherBase(y) : 0) : null;
      out[y].total = out[y].result + (out[y].prop ? out[y].prop.result : 0); // ahorro + cuentas de fondeo
    }
    return out;
  }

  /**
   * Qué pasaría con una venta que aún no se ha hecho, con el mismo cálculo que las de verdad. No cambia `state`.
   * Devuelve {sale, year, before, after, diff, saved}: el resultado de la Renta de ese año sin la venta y con ella (solo la parte
   * del ahorro), lo que cambian los impuestos contando también el año siguiente, y cuánto cambian las pérdidas guardadas.
   */
  function trySale(state, op, opts) {
    const year = +op.date.slice(0, 4), until = { untilYear: year + 1 };
    const res = compute({ ...state, ops: [...(state.ops || []), op] }, opts), sale = res.sales.find((x) => x.opId === op.id);
    if (!sale) return null;
    const a = taxReport(compute(state, opts), until), b = taxReport(res, until);
    const saved = (r) => (r ? r.pending.reduce((t, c) => t + c.amount, 0) : 0), due = (r) => (r ? r.result : 0);
    const diff = Object.keys(b).reduce((t, y) => t + due(b[y]) - due(a[y]), 0);
    return { sale, year, before: due(a[year]), after: due(b[year]), diff, saved: saved(b[year]) - saved(a[year]) };
  }

  /**
   * Precio (en la divisa del activo) al que vender TODA la posición para ganar exactamente 0 €.
   * El coste ya incluye las comisiones de compra; `fee` es la de venta: {flat: euros fijos, pct: tanto por uno del importe}.
   */
  function breakEven(p, fee) {
    const flat = num(fee && fee.flat), pct = num(fee && fee.pct);
    if (!p || !p.open || !(p.qty > 0) || !(p.fxNow > 0) || pct >= 1) return null;
    return (p.cost + flat) * p.fxNow / (p.qty * (1 - pct));
  }

  /**
   * De qué está hecho lo ganado desde el principio, de todos los activos o de los que diga `only(assetId)`:
   * sales (ventas), div (dividendos), held (lo que aún se tiene) y moved: lo que los fondos ya habían ganado al traspasarlos
   * y sigue dentro (el bróker empieza de cero en el fondo nuevo). Suman total.
   */
  function gainParts(result, only) {
    const ok = only || (() => true), sum = (list, f) => list.filter((x) => ok(x.assetId, x)).reduce((t, x) => t + f(x), 0);
    const g = { sales: sum(result.sales, (s) => s.real), div: sum(result.dividends, (d) => d.net), moved: 0, total: gainBy(result, (id, x) => !!ok(id, x)).get(true) || 0 };
    g.held = g.total - g.sales - g.div;
    if (result.transfers.some((t) => ok(t.fromId) || ok(t.toId))) {
      const shown = sum(result.positions, (p) => (p.unrealized === null ? 0 : p.unrealized + (p.asset.type === 'Fondo' ? 0 : p.lots.reduce((t, l) => t + num(l.washAdj), 0))));
      g.moved = g.held - shown; g.held = shown;
    }
    return g;
  }

  const api = { compute, gainBy, gainParts, opBrokers, trySale, breakEven, washApplies, taxReport, taxBoxes, propReport, generalTax, progressiveTax, brackets, addMonths, sortOps, toEur };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FIFO = api;
})(typeof window !== 'undefined' ? window : globalThis);
