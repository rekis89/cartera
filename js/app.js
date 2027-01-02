/* ===================== Cartera FIFO · aplicación ===================== */
(function () {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const THEME_KEY = 'cartera-fifo/theme';
  const PRIV_KEY = 'cartera-fifo/privacy';
  const PALETTE = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
  const TYPE_LABEL = { buy: 'Compra', sell: 'Venta', dividend: 'Dividendo', split: 'Split', transfer: 'Traspaso', adjust: 'Ajuste' };
  const VIEWS = { resumen: 'Resumen', posiciones: 'Posiciones', operaciones: 'Operaciones', fiscal: 'Fiscalidad', activos: 'Activos', money: 'Money', gastos: 'Gastos', ajustes: 'Ajustes' };

  const S = {
    session: null, data: null, demo: false, result: null, tax: null, lastVault: null, ghSha: null,
    access: null, accessCfg: null, syncing: false,
    ui: { opsFilter: { q: '', asset: [], type: [], year: [] }, showClosed: false, taxYear: null, taxDoc: false, gainYear: null, assetSeg: 'all', expanded: new Set(), folded: new Set(), broker: '' },
  };

  /* ---------------- Utilidades de formato ---------------- */
  const eurF = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always' });
  const money = (v) => (v === null || v === undefined || isNaN(v) ? '—' : eurF.format(Math.abs(v) < 0.005 ? 0 : v));
  const signed = (v) => (v > 0.005 ? '+' : '') + money(v);
  const cls = (v) => (v > 0.005 ? 'pos' : v < -0.005 ? 'neg' : '');
  const M = (v, opt) => `<span class="money ${opt && opt.color ? cls(v) : ''}">${opt && opt.signed ? signed(v) : money(v)}</span>`;
  const pct = (v) => (v === null || isNaN(v) || !isFinite(v) ? '—' : (v > 0 ? '+' : '') + (v * 100).toLocaleString('es-ES', { maximumFractionDigits: 2, minimumFractionDigits: 2 }) + ' %');
  // Cantidades: 6 decimales, u 8 si es menor que 1 (restos de cripto como 0,00000206 BTC)
  const qf = (v) => (v === null || v === undefined || v === '' ? '' : Number(v).toLocaleString('es-ES', { maximumFractionDigits: Math.abs(Number(v)) < 1 ? 8 : 6, useGrouping: 'always' }));
  const cur = (v, c) => {
    if (v === null || v === undefined || isNaN(v)) return '—';
    try { return new Intl.NumberFormat('es-ES', { style: 'currency', currency: c || 'EUR', maximumFractionDigits: 4, useGrouping: 'always' }).format(v); }
    catch (e) { return qf(v) + ' ' + c; }
  };
  const fd = (iso) => { if (!iso) return ''; const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };
  const esc = (s) => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toInput = (v) => (v === null || v === undefined || v === '' || isNaN(v) ? '' : String(v).replace('.', ','));
  const pn = (v) => { const n = CSV.parseNum(v); return isNaN(n) ? null : n; };
  /** Importes en euros: «25.000» son veinticinco mil, no 25. */
  const pnEur = (v) => pn(/^\s*\d{1,3}(\.\d{3})+\s*€?\s*$/.test(v) ? String(v).replace(/\./g, '') : v);
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id' + Date.now().toString(36) + Math.random().toString(36).slice(2));
  const today = () => new Date().toISOString().slice(0, 10);
  const thisYear = () => new Date().getFullYear();

  function toast(msg, isErr) {
    const t = document.createElement('div');
    t.className = 'toast' + (isErr ? ' err' : '');
    t.textContent = msg;
    $('#toasts').appendChild(t);
    setTimeout(() => t.remove(), isErr ? 6000 : 3000);
  }

  function download(name, content, type) {
    const blob = new Blob([content], { type: type || 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /* ---------------- Diálogos genéricos ---------------- */
  function modal(html, opts) {
    opts = opts || {};
    const d = $('#genericDialog');
    d.className = 'modal' + (opts.wide ? ' wide' : '');
    $('#genericBody').innerHTML = html;
    if (!d.open) d.showModal();
    return d;
  }
  function closeModal() { const d = $('#genericDialog'); if (d.open) d.close(); }

  /** Avisa cuando se cierra de verdad la ventana actual. El navegador manda «close» con retraso: si llega el de la
   *  ventana anterior con esta ya abierta, no cuenta (si no, se tomaría por un «Cancelar»). */
  function onceClosed(d, fn) {
    const h = () => { if (d.open) return; d.removeEventListener('close', h); fn(); };
    d.addEventListener('close', h);
    return () => d.removeEventListener('close', h);
  }

  function chooseBox(title, html, options) {
    return new Promise((resolve) => {
      const d = modal(`
        <header class="modal-head"><h2>${esc(title)}</h2></header>
        <div>${html}</div>
        <footer class="modal-foot">${options.map(([v, l, c]) => `<button type="button" class="btn ${c}" data-choice="${v}">${esc(l)}</button>`).join('')}</footer>`);
      let value = '';
      $$('[data-choice]', d).forEach((b) => b.addEventListener('click', () => { value = b.dataset.choice; d.close(); }));
      onceClosed(d, () => resolve(value));
    });
  }

  function confirmBox(title, html, okLabel, danger) {
    return new Promise((resolve) => {
      const d = modal(`
        <header class="modal-head"><h2>${esc(title)}</h2></header>
        <div>${html}</div>
        <footer class="modal-foot"><span class="grow"></span>
          <button class="btn ghost" data-r="0">Cancelar</button>
          <button class="btn ${danger ? 'danger' : 'primary'}" data-r="1">${esc(okLabel || 'Aceptar')}</button></footer>`);
      const off = onceClosed(d, () => resolve(false));
      const done = (v) => { off(); closeModal(); resolve(v); };
      $$('[data-r]', d).forEach((b) => b.addEventListener('click', () => done(b.dataset.r === '1')));
    });
  }

  function askPassword(title, text) {
    return new Promise((resolve) => {
      const d = modal(`
        <form id="pwForm" class="stack">
          <header class="modal-head"><h2>${esc(title)}</h2></header>
          <p class="hint">${esc(text || '')}</p>
          <label class="field"><span>Contraseña</span><input type="password" id="pwInput" required></label>
          <footer class="modal-foot"><span class="grow"></span>
            <button type="button" class="btn ghost" id="pwCancel">Cancelar</button>
            <button class="btn primary">Aceptar</button></footer>
        </form>`);
      let answered = false;
      $('#pwInput').focus();
      $('#pwForm').addEventListener('submit', (e) => { e.preventDefault(); answered = true; const v = $('#pwInput').value; closeModal(); resolve(v); });
      $('#pwCancel').addEventListener('click', () => { answered = true; closeModal(); resolve(null); });
      onceClosed(d, () => { if (!answered) resolve(null); });
    });
  }

  /* ---------------- Estado ---------------- */
  function emptyState() {
    return { version: 1, assets: [], ops: [], settings: { washRule: true, autoLockMin: 15, fxRates: {}, github: {}, autoSync: true } };
  }
  function migrate(d) {
    d = d || emptyState();
    d.assets = d.assets || []; d.ops = d.ops || [];
    d.settings = Object.assign({ washRule: true, autoLockMin: 15, fxRates: {}, github: {}, autoSync: true }, d.settings || {});
    d.settings.github = d.settings.github || {};
    d.settings.fxRates = d.settings.fxRates || {};
    return d;
  }
  const assetById = (id) => S.data.assets.find((a) => a.id === id);
  /** Bróker de un activo: el que tiene asociado; si aún no tiene, el de su última operación que lo indique. */
  function assetBroker(id) {
    const a = assetById(id);
    if (a && a.broker) return a.broker;
    const ops = FIFO.sortOps(S.data.ops.filter((o) => (o.assetId === id || o.toAssetId === id) && o.broker));
    return ops.length ? ops[ops.length - 1].broker : '';
  }
  /** Bróker de una venta, un dividendo o una operación: el suyo, si las cuentas del activo se pueden separar por bróker. */
  const brokerAt = (x) => { const b = S.opBroker && S.opBroker.get(x.opId || x.id); return b === undefined ? assetBroker(x.assetId) : b; };
  const brokerKey = (id, x) => (x ? brokerAt(x) : assetBroker(id));
  /** Brókeres en el orden elegido en Ajustes. Sin orden guardado (o si es nuevo): primero el que más valor tiene
   *  en cartera y, a igualdad, el de la operación más reciente. */
  function brokerOrder() {
    const info = new Map(S.data.assets.filter((a) => a.broker).map((a) => [a.broker, { value: 0, last: '' }]));
    for (const o of S.data.ops) if (o.broker) {
      const i = info.get(o.broker) || { value: 0, last: '' };
      if (o.date > i.last) i.last = o.date;
      info.set(o.broker, i);
    }
    for (const p of S.result.positions) {
      const i = p.open && info.get(assetBroker(p.assetId));
      if (i) i.value += p.value ?? p.cost;
    }
    const auto = [...info.keys()].sort((x, y) => {
      const a = info.get(x), b = info.get(y);
      return b.value - a.value || (a.last < b.last ? 1 : a.last > b.last ? -1 : x.localeCompare(y));
    });
    const saved = S.data.settings.brokerOrder || []; // incluye los añadidos a mano que aún no tienen nada
    const order = [...saved, ...auto.filter((b) => !saved.includes(b))];
    if (!saved.length && order.length > 1) S.data.settings.brokerOrder = order.slice(); // queda fijo con el próximo guardado
    return order;
  }
  /** El nombre tal como ya existe, aunque se escriba con otras mayúsculas. */
  const sameBroker = (name) => brokerOrder().find((b) => b.toLowerCase() === name.toLowerCase());
  function addBroker(raw) {
    const name = String(raw).trim();
    if (!name) { toast('Escribe el nombre del bróker.', true); return false; }
    if (sameBroker(name)) { toast(`${sameBroker(name)} ya está en la lista.`, true); return false; }
    S.data.settings.brokerOrder = [...brokerOrder(), name];
    commit(); toast('Bróker añadido');
    return true;
  }
  /** Brókeres que cuentan en la ganancia general (se eligen en Ajustes). null = todos.
   *  used: los que tienen o han tenido algo; off: los que no cuentan; ok(id, x): si cuenta ese activo o, con x, esa operación. */
  function brokerScope() {
    const used = usedBrokers(), out = S.data.settings.offBrokers || [], off = used.filter((b) => out.includes(b));
    return off.length && off.length < used.length ? { off, ok: (id, x) => !off.includes(brokerKey(id, x)) } : null;
  }
  const usedBrokers = () => { const has = new Set([...S.result.positions.map((p) => assetBroker(p.assetId)), ...S.result.sales.map(brokerAt), ...S.result.dividends.map(brokerAt)]); return [...brokerOrder(), ''].filter((b) => has.has(b)); };
  const brokerNames = (list) => list.map((b) => `<b>${esc(b || 'Sin bróker')}</b>`).join(', ').replace(/, (?=[^,]*$)/, ' y ');
  /** Aviso de que las cifras generales no lo cuentan todo. */
  function scopeNote() {
    const sc = brokerScope();
    return sc ? `<div class="scope-note"><span>Sin contar ${brokerNames(sc.off)}. Los pesos y los impuestos sí lo cuentan todo.</span><a href="#ajustes" id="toScope">Cambiar</a></div>` : '';
  }
  const bindScopeNote = () => { const a = $('#toScope'); if (a) a.addEventListener('click', () => { S.ui.toScope = true; }); };
  /** Borra un bróker de la lista. Si tiene activos u operaciones, no se borran: pasan al que se elija. */
  function dropBroker(b) {
    const assets = S.data.assets.filter((a) => assetBroker(a.id) === b), ops = S.data.ops.filter((o) => o.broker === b);
    const used = assets.length || ops.length, others = brokerOrder().filter((x) => x !== b);
    const has = [assets.length ? `${assets.length} ${assets.length === 1 ? 'activo' : 'activos'} (${assets.slice(0, 6).map((a) => esc(a.ticker)).join(', ')}${assets.length > 6 ? '…' : ''})` : '',
      ops.length ? `${ops.length} ${ops.length === 1 ? 'operación' : 'operaciones'}` : ''].filter(Boolean).join(' y ');
    const d = modal(`<header class="modal-head"><h2>Borrar bróker</h2><button class="icon-btn" data-close>✕</button></header>
      <form id="dropBrokerForm" class="stack">
        ${used ? `<p><b>${esc(b)}</b> tiene ${has}. No se borran: elige a qué bróker pasan.</p>
        <label class="field"><span>Pasarlos a</span><select name="to" required><option value="">Elige…</option>${others.map((x) => `<option value="${esc(x)}">${esc(x)}</option>`).join('')}<option value="__none__">Sin bróker</option></select></label>
        <p class="hint">Si es un activo de prueba, cancela y bórralo antes: ábrelo en Activos → «Editar activo» → «Eliminar».</p>`
        : `<p>¿Borrar <b>${esc(b)}</b>? No tiene activos ni operaciones.</p>`}
        <footer class="modal-foot"><span class="grow"></span><button type="button" class="btn ghost" data-close>Cancelar</button><button class="btn danger">Borrar</button></footer>
      </form>`);
    $('#dropBrokerForm', d).addEventListener('submit', (e) => {
      e.preventDefault();
      const to = used ? e.target.elements.to.value : '';
      if (used && !to) return toast('Elige a qué bróker pasan.', true);
      const name = to === '__none__' ? '' : to;
      S.data.settings.brokerOrder = others;
      S.data.settings.offBrokers = (S.data.settings.offBrokers || []).filter((x) => x !== b);
      for (const a of assets) a.broker = name;
      for (const o of ops) o.broker = name;
      closeModal(); commit(); toast('Bróker borrado');
    });
  }
  /** Un bróker en el que ya no hay ningún activo, solo operaciones de cuando se usaba. */
  const pastBroker = (b) => !S.data.assets.some((a) => assetBroker(a.id) === b) && S.data.ops.some((o) => o.broker === b);
  /** Cambia el nombre de un bróker en sus activos y operaciones. Si antes se usaba otro, las operaciones anteriores al cambio
   *  quedan a nombre de aquel, y también los activos con los que no se ha vuelto a operar desde entonces. */
  function renameBroker(b) {
    const d = modal(`<header class="modal-head"><h2>Cambiar ${esc(b)}</h2><button class="icon-btn" data-close>✕</button></header>
      <form id="renameBrokerForm" class="stack" novalidate>
        <label class="field"><span>Nombre de ahora</span><input name="now" autocomplete="off" maxlength="40" value="${esc(b)}"></label>
        <label class="check"><input type="checkbox" name="had"> Antes usaba otra plataforma y me cambié</label>
        <div class="grid2 hidden" id="hadBox">
          <label class="field"><span>Nombre de la de antes</span><input name="before" autocomplete="off" maxlength="40"></label>
          <label class="field"><span>Primer día en la de ahora</span><input name="since" type="date" max="${today()}"></label></div>
        <p class="hint" id="renameInfo" aria-live="polite"></p>
        <footer class="modal-foot"><span class="grow"></span><button type="button" class="btn ghost" data-close>Cancelar</button><button class="btn primary">Guardar</button></footer></form>`);
    const form = $('#renameBrokerForm', d), f = form.elements;
    const ops = S.data.ops.filter((o) => o.broker === b), assets = S.data.assets.filter((a) => assetBroker(a.id) === b);
    const count = (n, one, many) => `<b>${n}</b> ${n === 1 ? one : many}`;
    const old = (o) => f.had.checked && !!f.since.value && o.date < f.since.value;
    const lastOp = (a) => S.data.ops.reduce((m, o) => { const at = o.toAssetId === a.id ? o.dateIn || o.date : o.assetId === a.id ? o.date : ''; return at > m ? at : m; }, '');
    const stayed = (a) => f.had.checked && !!f.since.value && !!lastOp(a) && lastOp(a) < f.since.value; // no se ha tocado desde el cambio
    const tickers = (l) => l.map((a) => `<b>${esc(a.ticker)}</b>`).join(', ').replace(/, (?=[^,]*$)/, ' y ');
    const paint = () => {
      $('#hadBox', d).classList.toggle('hidden', !f.had.checked);
      const n = ops.filter(old).length, now = esc(f.now.value.trim() || '…'), before = esc(f.before.value.trim() || '…'), left = assets.filter(stayed), here = assets.filter((a) => !stayed(a));
      const line = (name, n2, l) => `<br>${name}: ${count(n2, 'operación', 'operaciones')}${l.length ? ` · ${l.length === 1 ? 'activo' : 'activos'} ${tickers(l)}` : ''}`;
      $('#renameInfo', d).innerHTML = `Así queda:${line(now, ops.length - n, here)}${f.had.checked ? line(before, n, left) : ''}<br>No cambian ni las cantidades ni lo que has ganado en total.`;
    };
    form.addEventListener('input', paint); paint();
    f.now.focus(); f.now.select();
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = f.now.value.trim(), taken = (x) => x !== b && (S.data.assets.some((a) => assetBroker(a.id) === x) || S.data.ops.some((o) => o.broker === x));
      if (!name) return toast('Escribe el nombre de ahora.', true);
      const same = sameBroker(name), to = same && same !== b ? same : name; // si ya estaba en la lista sin nada dentro, se aprovecha
      if (taken(to)) return toast(`${to} ya tiene activos u operaciones. Para juntarlos usa «Borrar» en ${b} y pásalos a ${to}.`, true);
      let before = '';
      if (f.had.checked) {
        before = f.before.value.trim(); before = (before && sameBroker(before)) || before;
        if (!before || !f.since.value) return toast('Escribe la plataforma de antes y el primer día en la de ahora.', true);
        if (before.toLowerCase() === to.toLowerCase()) return toast('La plataforma de antes y la de ahora no pueden llamarse igual.', true);
      }
      const st = S.data.settings, past = ops.filter(old);
      const swap = (list) => list.filter((x) => x === b || x !== to).map((x) => (x === b ? to : x));
      const order = swap(brokerOrder());
      const left = assets.filter(stayed), fresh = before && !S.data.assets.some((a) => assetBroker(a.id) === before);
      for (const a of assets) a.broker = left.includes(a) ? before : to;
      for (const o of ops) o.broker = to;
      for (const o of past) o.broker = before;
      st.brokerOrder = before && !order.includes(before) ? order.flatMap((x) => (x === to ? [to, before] : [x])) : order;
      st.offBrokers = swap(st.offBrokers || []);
      if (fresh && st.offBrokers.includes(to) && !st.offBrokers.includes(before)) st.offBrokers.push(before); // si no contaba, su parte antigua tampoco
      if (S.ui.broker === b) S.ui.broker = to;
      if (S.ui.folded.has(b)) S.ui.folded.add(to);
      closeModal(); commit(); toast('Bróker cambiado');
    });
  }
  function askBroker() {
    const d = modal(`<header class="modal-head"><h2>Nuevo bróker</h2><button class="icon-btn" data-close>✕</button></header>
      <form id="brokerForm" class="stack"><label class="field"><span>Nombre</span><input name="name" autocomplete="off" required maxlength="40"></label>
        <p class="hint">Saldrá en Activos, y podrás elegirlo al crear un activo o apuntar una operación.</p>
        <footer class="modal-foot"><span class="grow"></span><button type="button" class="btn ghost" data-close>Cancelar</button><button class="btn primary">Añadir</button></footer></form>`);
    const f = $('#brokerForm', d);
    f.name.focus();
    f.addEventListener('submit', (e) => { e.preventDefault(); if (addBroker(f.elements.name.value)) closeModal(); });
  }
  const assetColor = (a) => PALETTE[Math.max(0, S.data.assets.indexOf(a)) % PALETTE.length];
  const badge = (a) => `<span class="tk-badge" style="--c:${assetColor(a)}">${esc((a.ticker || '?').slice(0, 4))}</span>`;

  /** Precio vigente: siempre el leído de Yahoo o de la gestora; el escrito a mano solo si no hay ninguno leído. */
  function priceOf(a) {
    const q = a.yahoo && S.quotes && S.quotes.precios[a.yahoo];
    if (q && q.p > 0 && q.m === a.currency) return { price: q.p, date: q.f, at: q.t, from: q.o, prev: q.a, prevDate: q.af, auto: true };
    return { price: a.price, date: a.price ? a.priceDate : null, auto: false };
  }
  const hhmm = (d) => d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  /** «auto · 21/12» bajo el precio (la hora, si es de hoy); en amarillo si tiene más de una semana. */
  function priceNote(a) {
    const p = priceOf(a);
    if (!p.price || !p.date) return '';
    const old = Date.now() - Date.parse(p.date) > 8 * 864e5;
    const at = p.at ? new Date(p.at * 1000) : null, isToday = at && at.toDateString() === new Date().toDateString();
    return `<span class="price-note ${old ? 'old' : ''}" title="${p.auto ? 'Precio de ' + esc(p.from || 'Yahoo Finance') : 'Precio escrito a mano o importado'} del ${fd(p.date)}${at ? ' a las ' + hhmm(at) : ''}">${p.auto ? 'auto' : 'manual'} · ${isToday ? hhmm(at) : fd(p.date).slice(0, old ? 10 : 5)}</span>`;
  }

  /** Lo que ha cambiado el precio desde el día anterior con precio: {diff, rate, date, from}. null si no se sabe. */
  function dayMove(a) {
    let { price, date, prev, prevDate } = priceOf(a);
    if (S.demo && S.hist && S.hist.series[a.id]) { // la demo no tiene precios leídos: salen de su historial de ejemplo
      const s = S.hist.series[a.id], n = s.length - 1;
      if (s[n] > 0 && s[n - 1] > 0) { prev = price * s[n - 1] / s[n]; date = S.hist.dias[n]; prevDate = S.hist.dias[n - 1]; }
    }
    return price > 0 && prev > 0 && prevDate ? { diff: price - prev, rate: price / prev - 1, date, from: prevDate } : null;
  }
  /** Franja de la ficha con lo que ha subido o bajado hoy. */
  function dayStrip(a) {
    const m = dayMove(a);
    if (!m) return '';
    const digits = priceOf(a).price < 1 ? 4 : 2, dir = Math.abs(m.rate) < 0.00005 ? 'flat' : m.diff > 0 ? 'up' : 'down';
    const yest = new Date(Date.parse(today()) - 864e5).toISOString().slice(0, 10), dm = (d) => fd(d).slice(0, 5);
    const when = m.date === today() ? 'Hoy' : m.date === yest ? 'Ayer' : 'El ' + dm(m.date);
    const amount = new Intl.NumberFormat('es-ES', { style: 'currency', currency: a.currency || 'EUR', minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: 'always', signDisplay: 'exceptZero' }).format(m.diff);
    const word = (m.date === today() ? { up: 'sube', down: 'baja', flat: 'no cambia' } : { up: 'subió', down: 'bajó', flat: 'no cambió' })[dir];
    return `<div class="day ${dir}" title="Precio del ${fd(m.date)} comparado con el del ${fd(m.from)}"><span class="day-ic"><i class="ic ic-${dir}"></i></span>
      <span class="day-when">${when} ${word}<small>frente al ${dm(m.from)}</small></span><span class="day-num"><b>${pct(dir === 'flat' ? 0 : m.rate)}</b><span>${amount}</span></span></div>`;
  }

  /** Lo que ha cambiado hoy el valor de unas posiciones abiertas: la suma del último cambio de precio de cada activo.
   *  No todos tienen precio del mismo día (los fondos publican el suyo uno o dos después): `days` lo separa por fecha.
   *  Lo comprado después del precio anterior cuenta desde lo que costó: meter dinero no es ganar. null si no hay ningún dato. */
  function dayChange(open) {
    const out = { diff: 0, days: new Map(), missing: [] };
    for (const p of open) {
      const m = p.value !== null && p.qty > 0 ? dayMove(p.asset) : null;
      if (!m || Date.parse(today()) - Date.parse(m.date) > 8 * 864e5) { out.missing.push(p.asset.ticker); continue; }
      const unit = p.value / p.qty, step = unit * (1 - 1 / (1 + m.rate));
      const held = p.asset.type === 'Fondo' ? p.entries : p.lots.map((l) => ({ date: l.date, qty: l.qty, cost: l.cost - (l.washAdj || 0) }));
      const diff = held.reduce((t, l) => t + (l.date > m.from ? l.qty * unit - l.cost : l.qty * step), 0);
      out.diff += diff;
      out.days.set(m.date, (out.days.get(m.date) || 0) + diff);
    }
    return out.days.size ? out : null;
  }
  /** Línea con ese cambio para poner bajo el valor de la cartera (`value`). */
  function dayTotal(open, value) {
    const c = dayChange(open);
    if (!c) return '';
    const dir = Math.abs(c.diff) < 0.005 ? 'flat' : c.diff > 0 ? 'up' : 'down', was = value - c.diff;
    const days = [...c.days].sort((a, b) => (a[0] < b[0] ? 1 : -1)), name = (d) => (d === today() ? 'hoy' : 'el ' + fd(d).slice(0, 5));
    const text = days.length === 1 ? `${name(days[0][0])}, frente al día anterior`
      : `frente al día anterior: ${days.map(([d, v]) => `<span class="nowrap">${name(d)} ${M(v, { signed: 1 })}</span>`).join(', ')}`;
    const title = 'El último precio de cada activo comparado con el de su día anterior. Los fondos publican su precio uno o dos días después.'
      + (c.missing.length ? ` Sin dato del día anterior: ${c.missing.join(', ')}.` : '');
    return `<div class="day-total ${dir}" title="${esc(title)}"><span class="day-ic"><i class="ic ic-${dir}"></i></span><div>
      <b>${M(dir === 'flat' ? 0 : c.diff, { signed: 1 })} · ${pct(dir === 'flat' || was <= 0 ? 0 : c.diff / was)}</b><small>${text}</small></div></div>`;
  }

  /** «1» = 1 € por venta; «0,1%» = porcentaje del importe. Vacío o no válido: null. */
  function parseFee(txt) {
    const v = pn(String(txt || '').replace(/[%€\s]/g, ''));
    return v === null || v < 0 ? null : /%/.test(txt) ? { pct: v / 100 } : { flat: v };
  }
  /** Comisión de venta de un activo: la indicada en su ficha o, si no, la que se deduce de tus últimas ventas. */
  function sellFee(a) {
    const own = parseFee(a.sellFee);
    if (own) return { ...own, from: 'la que has puesto en el activo' };
    const sells = FIFO.sortOps(S.data.ops.filter((o) => o.type === 'sell')).reverse();
    const mine = sells.filter((o) => o.assetId === a.id), kind = (o) => (assetById(o.assetId) || {}).type;
    if (a.type === 'Cripto') { // porcentaje medio de las últimas ventas con comisión
      const paid = (l) => l.filter((o) => o.fee > 0 && o.qty * o.price > 0).slice(0, 3);
      const last = paid(mine).length ? paid(mine) : paid(sells.filter((o) => kind(o) === 'Cripto'));
      const total = last.reduce((t, o) => t + FIFO.toEur(o.qty * o.price, o.fx), 0);
      return { pct: total ? last.reduce((t, o) => t + o.fee, 0) / total : 0, from: total ? 'la media de tus últimas ventas' : 'sin ventas anteriores' };
    }
    if (mine.length) return { flat: mine[0].fee || 0, from: 'la de tu última venta' };
    if (a.type === 'Fondo') return { flat: 0, from: 'los fondos no suelen tener' };
    const broker = assetBroker(a.id), like = sells.find((o) => o.broker === broker && !['Cripto', 'Fondo'].includes(kind(o)));
    return like ? { flat: like.fee || 0, from: `la de tu última venta en ${broker || 'el mismo bróker'}` } : { flat: 0, from: 'sin ventas anteriores' };
  }
  const feeText = (f) => (f.pct !== undefined ? (f.pct * 100).toLocaleString('es-ES', { maximumFractionDigits: 3 }) + ' %' : money(f.flat));
  /** Precio de venta con el que no se gana ni se pierde, redondeado hacia arriba para no quedarse corto. */
  function zeroPrice(p) {
    const fee = sellFee(p.asset), exact = FIFO.breakEven(p, fee);
    if (exact === null) return null;
    const dec = exact < 1 ? 6 : exact < 100 ? 4 : 2, k = 10 ** dec;
    const price = Math.ceil(exact * k - 1e-6) / k, now = priceOf(p.asset).price;
    const wash = p.lots.reduce((t, l) => t + (l.washAdj || 0), 0);
    return {
      price, fee, gap: now > 0 ? price / now - 1 : null,
      text: price.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: dec }) + ' ' + (p.asset.currency === 'EUR' ? '€' : p.asset.currency),
      title: `Vendiendo todo a este precio ganas 0 €. Cuenta las comisiones de compra ya pagadas y la de venta: ${feeText(fee)} (${fee.from}).` + (wash > 0.005 ? ` Incluye ${money(wash)} de pérdidas aplazadas por la regla de los dos meses.` : ''),
    };
  }
  function zeroCell(p) {
    const z = p.open ? zeroPrice(p) : null;
    if (!z) return p.open ? '<span class="faint">—</span>' : '—';
    const gap = z.gap === null ? '' : `<span class="price-note ${z.gap > 0 ? 'neg' : 'pos'}">${z.gap > 0 ? 'falta subir' : 'puede bajar'} ${pct(Math.abs(z.gap)).replace('+', '')}</span>`;
    return `<span title="${esc(z.title)}">${z.text}${gap}</span>`;
  }

  function recompute() {
    for (const a of S.data.assets) if (!a.broker) { const b = assetBroker(a.id); if (b) a.broker = b; } // cada activo queda asociado a su bróker
    S.result = FIFO.compute(S.data, { washRule: S.data.settings.washRule, fxRates: S.data.settings.fxRates, priceOf });
    S.tax = FIFO.taxReport(S.result, { untilYear: thisYear(), otherBase });
    S.opBroker = FIFO.opBrokers(S.data, S.result, assetBroker);
  }

  /** Base liquidable general sin las cuentas de fondeo (el sueldo): la escrita para ese año o, si no, la del año más cercano. */
  function otherBase(y) {
    const all = S.data.settings.otherBase || {};
    const k = Object.keys(all).map(Number).sort((a, b) => Math.abs(a - y) - Math.abs(b - y) || a - b)[0];
    return k === undefined ? 0 : all[k];
  }
  const hasTax = (r) => !!(r && (r.salesCount || r.divCount || r.prop));

  /** Aplica un cambio: recalcula, repinta y guarda (cifrado). */
  function commit() {
    if (S.codes) adoptCodes(S.codes.map); // activos recién importados: conservan el código que ya había en la lista
    recompute();
    render();
    scheduleSave();
    scheduleCodes();
  }

  let saveTimer = null;
  function scheduleSave() {
    if (S.demo) return;
    S.dirty = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(persist, 300);
  }
  /** Cifra y guarda en este navegador. */
  async function saveLocal() {
    clearTimeout(saveTimer); saveTimer = null;
    const session = S.session, data = S.data;
    S.dirty = false; // lo que cambie mientras se cifra vuelve a marcarlo
    const vault = await session.encrypt(data);
    Vault.Store.save(vault);
    if (S.session === session) S.lastVault = vault;
    return vault;
  }
  async function persist() {
    if (S.demo || !S.session) return;
    const session = S.session;
    await saveLocal();
    if (S.session !== session) return; // se bloqueó mientras cifraba
    if (ghReady() && S.data.settings.autoSync) scheduleSync();
  }

  /* ---------------- GitHub ---------------- */
  const ghCfg = () => S.data.settings.github || {};
  const ghReady = () => { const g = ghCfg(); return !!(g.owner && g.repo && g.token); };
  const localDay = (ms) => new Date(ms).toLocaleDateString('sv-SE'); // AAAA-MM-DD en hora local
  /** Cuándo caduca la llave de GitHub: la fecha apuntada en Ajustes o, si no hay, un año desde que se puso (GitHub no deja leerla). */
  function keyInfo() {
    const g = ghCfg(), k = S.data.settings.keyExpires || {};
    const date = k.date && k.at === (g.tokenAt || '') ? k.date : g.tokenAt ? localDay(Date.parse(g.tokenAt) + 365 * 864e5) : '';
    const days = date ? Math.round((Date.parse(date) - Date.parse(localDay(Date.now()))) / 864e5) : null;
    const text = days === null ? '' : days > 1 ? `faltan ${days} días` : days === 1 ? 'mañana' : days === 0 ? 'hoy' : days === -1 ? 'ayer' : `hace ${-days} días`;
    return { date, days, text, soon: days !== null && days <= KEY_WARN };
  }
  const KEY_WARN = 30; // días de antelación del aviso
  let syncTimer = null;
  function scheduleSync() { clearTimeout(syncTimer); syncTimer = setTimeout(() => { syncTimer = null; ghPush(); }, 1200); }

  function setBadge(state, text) {
    const b = $('#syncBadge');
    b.className = 'sync-badge ' + (state || '');
    b.innerHTML = `<span class="dot"></span>${esc(text)}`;
    const m = $('#syncDot');
    m.className = 'sync-dot ' + (state || ''); m.title = text; m.setAttribute('aria-label', text);
  }
  function refreshBadge() {
    if (S.demo) setBadge('', 'Modo demo');
    else if (ghReady()) setBadge('ok', 'Cartera online conectada');
    else setBadge('', 'Solo en este navegador');
  }
  const syncedBadge = () => setBadge('ok', 'Sincronizado ' + new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }));

  /** De dos conexiones, la que tiene la llave más reciente. */
  const newestCfg = (a, b) => (!a || !a.token ? b : !b || !b.token ? a : (b.tokenAt || '') > (a.tokenAt || '') ? b : a);

  /** ¿Hay cambios en este dispositivo que aún no están en GitHub? */
  const localAhead = () => S.dirty || !S.lastVault || S.lastVault.updatedAt !== Vault.Store.synced();

  /** Ejecuta una operación de sincronización; nunca dos a la vez. */
  async function syncing(label, fn) {
    if (!ghReady() || S.demo || !S.session) return false;
    if (S.syncing) { scheduleSync(); return false; }
    S.syncing = true;
    const session = S.session;
    setBadge('busy', label);
    try {
      try { return await fn(); }
      catch (e) {
        // Llave renovada en otro dispositivo: el fichero de acceso publicado puede traer la nueva
        const cfg = e.status === 401 && S.session === session ? await S.accessCfg : null;
        if (!cfg || !cfg.token || cfg.token === ghCfg().token || S.session !== session) throw e;
        S.data.settings.github = cfg;
        return await fn();
      }
    } catch (e) {
      if (S.session) {
        setBadge('err', 'Sin sincronizar');
        toast(e instanceof TypeError ? 'Sin conexión: tus cambios quedan guardados aquí y se subirán después.' : e.message, true);
      }
      return false;
    } finally { S.syncing = false; }
  }

  /** Sube la versión local. Si GitHub tiene cambios que aquí no se han visto, pregunta antes. */
  function ghPush() {
    return syncing('Guardando online…', async () => {
      const session = S.session;
      if (S.dirty || !S.lastVault) { clearTimeout(saveTimer); await saveLocal(); }
      if (S.ghSha === null) {
        const remote = await Vault.GitHub.get(ghCfg());
        if (S.session !== session) return false;
        if (remote && remote.vault.updatedAt !== Vault.Store.synced()) return resolveConflict(remote);
        S.ghSha = remote ? remote.sha : undefined;
      }
      try { await putVault(S.lastVault, S.ghSha); }
      catch (e) {
        if (![409, 422].includes(e.status)) throw e;
        const remote = await Vault.GitHub.get(ghCfg());
        if (S.session !== session) return false;
        if (!remote) throw e;
        if (remote.vault.updatedAt !== Vault.Store.synced()) return resolveConflict(remote);
        await putVault(S.lastVault, remote.sha);
      }
      if (S.session) syncedBadge();
      return true;
    });
  }
  async function putVault(vault, sha) {
    S.ghSha = await Vault.GitHub.put(ghCfg(), vault, sha);
    Vault.Store.setSynced(vault.updatedAt);
  }

  /** Trae la última versión. Sin cambios locales pendientes se carga sola; si los hay, se suben o se pregunta. */
  function ghPull(manual) {
    return syncing('Buscando cambios…', async () => {
      const session = S.session;
      const remote = await Vault.GitHub.get(ghCfg());
      if (S.session !== session) return false;
      if (!remote) {
        S.ghSha = undefined; refreshBadge(); scheduleSync();
        return true;
      }
      if (S.lastVault && !S.dirty && remote.vault.updatedAt === S.lastVault.updatedAt) {
        S.ghSha = remote.sha; Vault.Store.setSynced(remote.vault.updatedAt); syncedBadge();
        if (manual) toast('Ya tienes la última versión');
        return true;
      }
      if (localAhead()) {
        if (remote.vault.updatedAt !== Vault.Store.synced()) return resolveConflict(remote);
        S.ghSha = remote.sha; scheduleSync(); // solo cambió este dispositivo
        return true;
      }
      return loadRemote(remote);
    });
  }

  /** Sustituye los datos abiertos por los de GitHub (pide la contraseña si se cambió en otro dispositivo). */
  async function loadRemote(remote) {
    let session = S.session, data;
    try { data = await session.decrypt(remote.vault); }
    catch (e) {
      const pw = await askPassword('Contraseña de la cartera online', 'Escribe la contraseña de la cartera online para abrirla en este dispositivo.');
      if (!pw) { setBadge('err', 'Sin sincronizar'); return false; }
      ({ session, data } = await Vault.Session.open(remote.vault, pw));
    }
    if (!S.session) return false;
    const gh = ghCfg();
    clearTimeout(saveTimer); clearTimeout(syncTimer);
    S.session = session; S.dirty = false;
    S.data = migrate(data);
    const remoteToken = ghCfg().token;
    S.data.settings.github = newestCfg(gh, ghCfg()); // la que acaba de funcionar, salvo que allí haya otra más nueva
    S.lastVault = remote.vault; S.ghSha = remote.sha;
    Vault.Store.save(remote.vault); Vault.Store.setSynced(remote.vault.updatedAt);
    if (ghCfg().token !== remoteToken) scheduleSave();
    recompute(); render(); syncedBadge();
    toast('Cartera actualizada');
    return true;
  }

  /* ---------------- Precios automáticos ----------------
   * Una tarea diaria del repositorio privado (precios/precios.yml) lee `precios/activos.json` {ticker: código de Yahoo}
   * y deja los precios en la rama «precios». Aquí se leen y se mantiene la lista al día. Nunca se envían cantidades. */
  const quotesCfg = () => Object.assign({}, ghCfg(), { path: 'precios.json', branch: 'precios' });
  const codesCfg = () => Object.assign({}, ghCfg(), { path: 'precios/activos.json' });
  const yahooCodes = () => Object.fromEntries(S.data.assets.filter((a) => a.yahoo).map((a) => [a.ticker, a.yahoo]).sort((x, y) => (x[0] < y[0] ? -1 : 1)));
  const sameCodes = (x, y) => JSON.stringify(Object.entries(x).sort()) === JSON.stringify(Object.entries(y).sort());
  const typing = () => { const e = document.activeElement; return !!(e && /^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName) && $('#view').contains(e)); };

  async function cached(session, v) {
    try { return v ? await session.decrypt(v) : null; } catch (e) { return null; } // de otra contraseña: se piden de nuevo
  }
  /** Trae los precios. `fresh`: la cartera abierta es la última versión, así que se pueden completar códigos. */
  async function syncPrices(fresh) {
    if (!ghReady() || S.demo || !S.session) return;
    const session = S.session;
    let quotes, codes;
    try { [quotes, codes] = await Promise.all([Vault.GitHub.get(quotesCfg()), Vault.GitHub.get(codesCfg())]); }
    catch (e) { return; } // sin conexión: siguen los últimos precios conocidos, con su fecha
    if (S.session !== session) return;
    const changed = takeQuotes(quotes);
    syncHist();
    let adopted = 0;
    if (fresh && !S.syncing) {
      const map = (codes && codes.vault) || {};
      adopted = adoptCodes(map);
      S.codes = { sha: codes ? codes.sha : undefined, map };
    }
    if (adopted) return commit();
    if (changed) { recompute(); if (!typing()) render(); }
    scheduleCodes();
  }
  /** Trae el historial diario (para la gráfica de evolución) si es más antiguo que los precios. */
  const histCfg = () => Object.assign({}, quotesCfg(), { path: 'historial.json' });
  async function syncHist() {
    if (!S.quotes || S.demo || !ghReady() || (S.hist && S.hist.generado >= S.quotes.generado)) return;
    const session = S.session;
    let got = null;
    try { got = await Vault.GitHub.get(histCfg()); } catch (e) { return; } // sin conexión: sigue el que había
    if (S.session !== session || !got || !got.vault.series || (S.hist && S.hist.generado === got.vault.generado)) return;
    S.hist = got.vault;
    session.encrypt(S.hist).then((v) => { if (S.session === session) Vault.Store.saveHist(v); });
    if (['resumen', 'posiciones'].includes(S.view) && !$('dialog[open]') && !typing()) render();
  }
  /** Se queda con los precios recibidos (y los guarda cifrados). Devuelve si han cambiado. */
  function takeQuotes(got) {
    if (!got || !got.vault || !got.vault.precios) return false;
    if (S.quotes && S.quotes.generado > got.vault.generado) return false; // respuesta atrasada
    const before = JSON.stringify(S.quotes), session = S.session;
    S.quotes = got.vault;
    session.encrypt(S.quotes).then((v) => { if (S.session === session) Vault.Store.saveQuotes(v); });
    pricesTitle();
    return JSON.stringify(S.quotes) !== before;
  }

  /* Botón «Actualizar precios»: lanza la tarea del repositorio privado y espera a que deje los precios nuevos. */
  const PRICES_EVERY = 3000, PRICES_MAX = 180000;
  let pricesFor = null; // sesión que está esperando precios
  function pricesTitle() {
    const b = $('#pricesBtn'), busy = !!pricesFor && pricesFor === S.session;
    const at = S.quotes && S.quotes.generado ? new Date(S.quotes.generado) : null;
    b.classList.toggle('busy', busy); b.setAttribute('aria-busy', busy);
    b.title = busy ? 'Consultando Yahoo Finance…'
      : 'Actualizar precios ahora' + (at ? ` · última consulta: ${at.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' })} ${hhmm(at)}` : '');
    b.setAttribute('aria-label', b.title);
  }
  async function refreshPrices() {
    if (S.demo) return toast('En la demo los precios son de ejemplo.');
    if (!S.session || pricesFor === S.session) return;
    if (!ghReady()) return toast('Para traer precios, conecta antes la cartera online en Ajustes.', true);
    if (!Object.keys(yahooCodes()).length) return toast('Ningún activo tiene código de Yahoo. Añádelo en Activos.', true);
    const session = S.session;
    pricesFor = session; pricesTitle();
    toast('Consultando Yahoo Finance. Suele tardar menos de un minuto.');
    try {
      const prev = await Vault.GitHub.get(quotesCfg());
      if (S.session !== session) return;
      const last = (prev && prev.vault.generado) || '';
      await Vault.GitHub.dispatch(ghCfg(), 'precios');
      const end = Date.now() + PRICES_MAX;
      while (Date.now() < end) {
        await new Promise((r) => setTimeout(r, PRICES_EVERY));
        if (S.session !== session) return;
        let got = null;
        try { got = await Vault.GitHub.get(quotesCfg()); }
        catch (e) { if (!(e instanceof TypeError) && !(e.status >= 500)) throw e; } // corte momentáneo: se vuelve a intentar
        if (S.session !== session) return;
        if (!got || !(got.vault.generado > last)) continue;
        if (takeQuotes(got)) { recompute(); if (!typing()) render(); }
        syncHist();
        return pricesDone(got.vault);
      }
      toast('Los precios están tardando más de lo normal. Aparecerán solos cuando lleguen; si no, vuelve a intentarlo.', true);
    } catch (e) {
      if (S.session === session) toast(e instanceof TypeError ? 'Sin conexión: no se han podido pedir los precios.' : e.message, true);
    } finally {
      if (pricesFor === session) pricesFor = null;
      if (S.session) pricesTitle();
    }
  }
  function pricesDone(q) {
    const open = S.data.assets.filter((a) => a.yahoo && S.result.positions.some((p) => p.open && p.assetId === a.id));
    const names = (l) => l.map((a) => a.ticker).join(', ');
    const failed = open.filter((a) => (q.errores || []).includes(a.yahoo));
    if (failed.length) toast(`Precios actualizados, menos ${names(failed)}: Yahoo no ha respondido.`, true);
    else toast(`Precios actualizados a las ${hhmm(new Date(q.generado))}`);
  }

  /** Pone el código de la lista a los activos que nunca han tenido uno. Devuelve cuántos. */
  function adoptCodes(map) {
    let n = 0;
    for (const a of S.data.assets) if (a.yahoo === undefined && map[a.ticker]) { a.yahoo = map[a.ticker]; n++; }
    return n;
  }

  let codesTimer = null;
  /** Si cambió algún código de Yahoo, actualiza la lista del repositorio privado (después de guardar la cartera). */
  function scheduleCodes() {
    clearTimeout(codesTimer); codesTimer = null;
    if (S.demo || !S.codes || !ghReady() || !S.data.assets.length || sameCodes(yahooCodes(), S.codes.map)) return;
    codesTimer = setTimeout(pushCodes, 2500);
  }
  async function pushCodes() {
    codesTimer = null;
    if (!S.session || !S.codes) return;
    if (S.syncing || S.dirty || syncTimer) return scheduleCodes(); // GitHub no admite dos subidas a la vez
    const map = yahooCodes(), session = S.session;
    const added = Object.values(map).some((c) => !Object.values(S.codes.map).includes(c));
    const ok = await syncing('Guardando online…', async () => {
      let sha;
      try { sha = await Vault.GitHub.put(codesCfg(), map, S.codes.sha, 'Lista de precios actualizada'); }
      catch (e) {
        if (![409, 422].includes(e.status)) throw e;
        const now = await Vault.GitHub.get(codesCfg());
        sha = await Vault.GitHub.put(codesCfg(), map, now ? now.sha : undefined, 'Lista de precios actualizada');
      }
      if (S.session === session) { S.codes = { sha, map }; syncedBadge(); }
      return true;
    });
    if (ok && added && S.session === session) {
      toast('Código guardado. Su precio llegará en un par de minutos.');
      setTimeout(() => { if (S.session === session) syncPrices(); }, 120000);
    }
  }

  /** Dos versiones distintas: elige la persona. La versión local descartada se descarga como copia. */
  async function resolveConflict(remote) {
    const when = (at) => new Date(at).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' });
    const pick = await chooseBox('Hay dos versiones de tu cartera',
      `<p>La cartera <b>online</b> (${when(remote.vault.updatedAt)}) y la de <b>este dispositivo</b> (${S.lastVault ? when(S.lastVault.updatedAt) : 'sin guardar'}, ${S.data.ops.length} operaciones) no coinciden. ¿Con cuál te quedas?</p>
       <p class="small muted">Si eliges la online, se descargará antes una copia cifrada de la de este dispositivo.</p>`,
      [['remote', 'Usar la online', 'primary'], ['local', 'Usar la de este dispositivo', 'ghost'], ['', 'Ahora no', 'ghost']]);
    if (!S.session) return false;
    if (pick === 'remote') {
      if (S.data.ops.length) download(`cartera-fifo-${today()}-este-dispositivo.json`, JSON.stringify(await S.session.encrypt(S.data)), 'application/json');
      return loadRemote(remote);
    }
    if (pick === 'local') {
      await saveLocal();
      await putVault(S.lastVault, remote.sha);
      syncedBadge();
      return true;
    }
    setBadge('err', 'Sin sincronizar');
    return false;
  }

  /** Al bloquear o salir: sube en segundo plano lo pendiente. Si falla, se subirá al volver a abrir. */
  async function flush() {
    if (!S.session || S.demo) return;
    const pendingSync = syncTimer !== null || S.dirty;
    const cfg = Object.assign({}, ghCfg()), ready = ghReady() && S.data.settings.autoSync, sha = S.ghSha, session = S.session;
    const busy = S.syncing;
    clearTimeout(syncTimer); syncTimer = null;
    let vault = S.lastVault;
    if (S.dirty) { vault = await saveLocal(); }
    if (!pendingSync || !ready || busy || sha === null || !vault) return;
    try {
      const next = await Vault.GitHub.put(cfg, vault, sha);
      Vault.Store.setSynced(vault.updatedAt);
      if (S.session === session) { S.ghSha = next; syncedBadge(); }
    } catch (e) { if (S.session === session) scheduleSync(); }
  }

  /* ---------------- Bloqueo / inicio ---------------- */
  let f_mode = 'unlock';
  /** Pantalla inicial: cartera de este dispositivo, cartera online o crear una nueva. */
  const lockMode = () => (Vault.Store.load() ? 'unlock' : S.access ? 'online' : 'create');

  function showLock(mode) {
    $('#app').classList.add('hidden');
    $('#lock').classList.remove('hidden');
    ['#unlockForm', '#createForm', '#ghRestoreForm'].forEach((s) => $(s).classList.add('hidden'));
    const f = { unlock: '#unlockForm', online: '#unlockForm', create: '#createForm', gh: '#ghRestoreForm' }[mode];
    $(f).classList.remove('hidden');
    if (f === '#unlockForm') {
      f_mode = mode;
      $('#unlockHint').classList.toggle('hidden', mode !== 'online');
      $('#forgotBtn').textContent = mode === 'online' ? 'Usar otra cartera en este dispositivo' : '¿Empezar de cero en este navegador?';
    }
    $$('.err', $('#lock')).forEach((e) => (e.textContent = ''));
    const first = $('input', $(f)); if (first) setTimeout(() => first.focus(), 50);
  }

  async function start(session, data, opts) {
    opts = opts || {};
    S.session = session; S.demo = !!opts.demo; S.data = migrate(data);
    S.lastVault = opts.vault || null; S.ghSha = null; S.codes = null;
    [S.quotes, S.hist] = S.demo ? [null, demoHistory(S.data, today())] : await Promise.all([cached(session, Vault.Store.quotes()), cached(session, Vault.Store.hist())]);
    $('#lock').classList.add('hidden');
    $('#app').classList.remove('hidden');
    $('#demoBanner').classList.toggle('hidden', !S.demo);
    $$('#lock input[type=password]').forEach((i) => (i.value = ''));
    recompute();
    refreshBadge(); pricesTitle();
    route();
    resetIdle();
    if (!S.demo && ghReady()) (opts.skipPull ? Promise.resolve(true) : ghPull()).then(syncPrices);
  }

  function lock() {
    flush();
    clearTimeout(syncTimer); syncTimer = null; clearTimeout(codesTimer); codesTimer = null;
    S.quotes = null; S.hist = null; S.evo = null; S.codes = null;
    S.accessCfg = null; S.dirty = false;
    S.session = null; S.data = null; S.result = null; S.tax = null; S.demo = false;
    $('#view').innerHTML = '';
    $$('dialog[open]').forEach((d) => d.close());
    Charts.hideTip();
    showLock(lockMode());
  }

  let idleTimer = null;
  function resetIdle() {
    clearTimeout(idleTimer);
    const min = S.data && +S.data.settings.autoLockMin;
    if (!S.session || S.demo || !min) return;
    idleTimer = setTimeout(() => { lock(); toast('Bloqueado por inactividad'); }, min * 60000);
  }
  ['mousemove', 'keydown', 'touchstart', 'scroll'].forEach((ev) => document.addEventListener(ev, () => { if (S.session) resetIdle(); }, { passive: true }));

  /** Abre la cartera local y, si hay acceso online, la conecta con la misma contraseña. */
  async function unlock(pw) {
    const vault = f_mode === 'online' ? null : Vault.Store.load();
    let local = null;
    if (vault) {
      try { local = await Vault.Session.open(vault, pw); }
      catch (e) { if (!S.access) throw e; }
    }
    const connected = local && (((local.data.settings || {}).github || {}).token);
    if (local && (connected || !S.access)) {
      // Se descifra aparte por si el token guardado aquí ya no vale
      S.accessCfg = S.access ? Vault.Access.open(S.access, pw).catch(() => null) : null;
      return start(local.session, local.data, { vault });
    }
    let cfg;
    try { cfg = await Vault.Access.open(S.access, pw); }
    catch (e) {
      if (local) return start(local.session, local.data, { vault }); // cartera local con otra contraseña que la online
      throw new Error('Contraseña incorrecta');
    }
    let remote;
    try { remote = await Vault.GitHub.get(cfg); }
    catch (e) {
      if (!local) throw e.status === 401 ? new Error('La llave de la cartera online ha caducado. Renuévala en Ajustes desde un dispositivo ya conectado.') : e;
      await start(local.session, local.data, { vault });
      toast('No se pudo abrir la cartera online: ' + e.message, true);
      return;
    }
    if (!remote) {
      if (local) return start(local.session, local.data, { vault });
      throw new Error('Todavía no hay ninguna cartera guardada online.');
    }
    // Este dispositivo ya tenía otra cartera: no se pierde sin preguntar
    const ops = local ? (local.data.ops || []).length : null;
    if (vault && ops !== 0 && vault.updatedAt !== Vault.Store.synced()) {
      const pick = await chooseBox('Este dispositivo ya tenía una cartera',
        `<p>Aquí hay guardada una cartera ${local ? `con <b>${ops} operaciones</b>` : 'con otra contraseña'} que no está conectada con la online. ¿Cuál quieres abrir?</p>
         <p class="small muted">Si abres la online, se descargará antes una copia cifrada de la de aquí.</p>`,
        [['remote', 'Abrir la online', 'primary'], ...(local ? [['local', 'Abrir la de aquí', 'ghost']] : []), ['', 'Cancelar', 'ghost']]);
      if (pick === 'local') return start(local.session, local.data, { vault });
      if (pick !== 'remote') return;
      download(`cartera-fifo-${today()}-este-dispositivo.json`, JSON.stringify(vault), 'application/json');
    }
    let opened;
    try { opened = await Vault.Session.open(remote.vault, pw); }
    catch (e) { // contraseña cambiada sin renovar el fichero de acceso
      const pw2 = await askPassword('Contraseña nueva', 'La contraseña de la cartera se cambió después de crear el acceso. Escribe la nueva.');
      if (!pw2) return;
      opened = await Vault.Session.open(remote.vault, pw2);
    }
    const data = migrate(opened.data);
    const savedToken = data.settings.github.token;
    data.settings.github = newestCfg(cfg, data.settings.github);
    Vault.Store.save(remote.vault); Vault.Store.setSynced(remote.vault.updatedAt);
    await start(opened.session, data, { vault: remote.vault, skipPull: true });
    S.ghSha = remote.sha; S.accessCfg = Promise.resolve(cfg);
    syncedBadge();
    if (data.settings.github.token !== savedToken) scheduleSave();
  }

  function bindLock() {
    $('#unlockForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('button[type=submit]', e.target); btn.disabled = true; btn.textContent = 'Descifrando…';
      $('#unlockErr').textContent = '';
      try { await unlock($('#unlockPass').value); }
      catch (err) { $('#unlockErr').textContent = err instanceof TypeError ? 'No hay conexión con GitHub. Inténtalo de nuevo.' : err.message; }
      btn.disabled = false; btn.textContent = 'Desbloquear';
    });

    $('#createForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const p1 = $('#newPass').value, p2 = $('#newPass2').value;
      if (p1.length < 8) { $('#createErr').textContent = 'Mínimo 8 caracteres.'; return; }
      if (p1 !== p2) { $('#createErr').textContent = 'Las contraseñas no coinciden.'; return; }
      const session = await Vault.Session.create(p1);
      await start(session, emptyState());
      await persist();
      toast('Cartera creada y cifrada en este navegador');
    });

    $('#forgotBtn').addEventListener('click', async () => {
      if (f_mode === 'online') { showLock('create'); return; }
      const ok = await confirmBox('Empezar de cero',
        '<p>Se <b>borrarán los datos cifrados guardados en este navegador</b>. Si tienes copia de seguridad o GitHub podrás restaurarlos después. Esto no se puede deshacer.</p>', 'Borrar y empezar', true);
      if (ok) { Vault.Store.clear(); showLock(lockMode()); }
    });

    $('#demoBtn').addEventListener('click', () => start(null, demoState(), { demo: true }));
    $('#exitDemo').addEventListener('click', lock);

    $('#restoreFileBtn').addEventListener('click', () => $('#restoreFile').click());
    $('#restoreFile').addEventListener('change', async (e) => {
      const file = e.target.files[0]; e.target.value = '';
      if (!file) return;
      try {
        const vault = JSON.parse(await file.text());
        if (!Vault.isVault(vault)) throw new Error('Este fichero no es una copia de Cartera FIFO.');
        const pw = await askPassword('Contraseña de la copia', 'Introduce la contraseña con la que se creó esta copia.');
        if (!pw) return;
        const { session, data } = await Vault.Session.open(vault, pw);
        Vault.Store.save(vault); Vault.Store.setSynced(null);
        await start(session, data, { vault });
        toast('Copia restaurada');
      } catch (err) { $('#createErr').textContent = err.message; }
    });

    $('#restoreGhBtn').addEventListener('click', () => showLock('gh'));
    $$('[data-back]').forEach((b) => b.addEventListener('click', () => showLock('create')));
    $('#ghRestoreForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('button[type=submit]', e.target); btn.disabled = true;
      try {
        const cfg = { owner: $('#ghrOwner').value.trim(), repo: $('#ghrRepo').value.trim(), path: $('#ghrPath').value.trim(), token: $('#ghrToken').value.trim() };
        const remote = await Vault.GitHub.get(cfg);
        if (!remote) throw new Error('No existe ese fichero en el repositorio.');
        const { session, data } = await Vault.Session.open(remote.vault, $('#ghrPass').value);
        data.settings = data.settings || {};
        data.settings.github = Object.assign({}, data.settings.github, cfg);
        Vault.Store.save(remote.vault); Vault.Store.setSynced(remote.vault.updatedAt);
        await start(session, data, { vault: remote.vault, skipPull: true });
        S.ghSha = remote.sha;
        await persist();
        toast('Cartera descargada de GitHub');
      } catch (err) { $('#ghrErr').textContent = err.message; }
      btn.disabled = false;
    });
  }

  /* ---------------- Navegación ---------------- */
  function route() {
    const v = (location.hash || '#resumen').slice(1);
    S.view = VIEWS[v] ? v : 'resumen';
    render();
  }

  function render() {
    if (!S.data) return;
    Charts.hideTip();
    $('#viewTitle').textContent = VIEWS[S.view];
    $$('#nav a').forEach((a) => a.classList.toggle('on', a.dataset.view === S.view));
    const fn = { resumen: viewResumen, posiciones: viewPosiciones, operaciones: viewOperaciones, fiscal: viewFiscal, activos: viewActivos, money: viewMoney, gastos: viewGastos, ajustes: viewAjustes }[S.view];
    $('#addOpBtn').classList.toggle('hidden', S.view === 'money' || S.view === 'gastos'); // tienen su propio botón
    const scroll = window.scrollY;
    $('#view').innerHTML = fn();
    afterRender[S.view] && afterRender[S.view]();
    window.scrollTo(0, scroll);
  }
  const afterRender = {};

  /* ---------------- Cálculos de apoyo ---------------- */
  /** Suma de las posiciones abiertas (todas, o solo las de la lista que se pase). */
  function totals(list) {
    const open = (list || S.result.positions).filter((p) => p.open);
    const cost = open.reduce((s, p) => s + p.cost, 0);
    const priced = open.filter((p) => p.value !== null);
    const value = priced.reduce((s, p) => s + p.value, 0) + open.filter((p) => p.value === null).reduce((s, p) => s + p.cost, 0);
    const pricedCost = priced.reduce((s, p) => s + p.cost, 0);
    const unreal = priced.reduce((s, p) => s + p.unrealized, 0);
    const fees = (list || S.result.positions).reduce((s, p) => s + p.fees + p.taxes, 0);
    return { open, cost, value, unreal, unrealPct: pricedCost ? unreal / pricedCost : null, missing: open.length - priced.length, fees };
  }

  /** Lo mismo, solo con los brókeres que cuentan en la ganancia general. */
  function countedTotals() {
    const sc = brokerScope();
    if (!sc) return totals();
    const paid = (o) => (['buy', 'sell', 'dividend', 'transfer'].includes(o.type) && sc.ok(o.assetId, o) ? (o.fee || 0) + (['buy', 'sell'].includes(o.type) ? o.tax || 0 : 0) : 0);
    return { ...totals(S.result.positions.filter((p) => sc.ok(p.assetId))), fees: S.data.ops.reduce((s, o) => s + paid(o), 0) };
  }

  function emptyState_html(title, text, btn) {
    return `<div class="card empty"><h3>${title}</h3><p>${text}</p>${btn || ''}</div>`;
  }

  /* ---------------- Lo ganado por año (Resumen y Posiciones) ---------------- */
  const COUNTED = Symbol('los brókeres que cuentan en Resumen');
  /** Ventas cerradas y dividendos cobrados de un año ('' = todos), con el total y el detalle por activo.
   *  broker: uno en concreto, COUNTED (los elegidos en Ajustes para Resumen), una función (venta) => si cuenta, o nada (todos). */
  function gains(year, broker) {
    const sc = broker === COUNTED ? brokerScope() : null, one = broker === COUNTED ? '' : broker;
    const ok = (x) => (!year || x.year === +year) && (sc ? sc.ok(x.assetId, x) : typeof one === 'function' ? one(x) : !one || brokerAt(x) === one);
    const g = { total: 0, won: 0, lost: 0, div: 0, tax: 0, cost: 0, sold: 0, sales: 0, wins: 0, wonCost: 0, lostCost: 0, assets: new Map() };
    const row = (x) => {
      if (!g.assets.has(x.assetId)) g.assets.set(x.assetId, { id: x.assetId, total: 0, div: 0, cost: 0, sold: 0, sales: 0, years: {}, sold1: {} });
      return g.assets.get(x.assetId);
    };
    for (const s of S.result.sales.filter(ok)) {
      const r = row(s), cost = s.proceeds - s.real;
      g.sales++; r.sales++; g.cost += cost; r.cost += cost; g.sold += s.proceeds; r.sold += s.proceeds;
      g.total += s.real; r.total += s.real; r.years[s.year] = (r.years[s.year] || 0) + s.real; g.tax += s.computable;
      const yr = r.sold1[s.year] || (r.sold1[s.year] = { real: 0, cost: 0 }); // solo ventas, para el porcentaje
      yr.real += s.real; yr.cost += cost;
      if (s.real > 0) { g.won += s.real; g.wonCost += cost; g.wins++; } else { g.lost += s.real; g.lostCost += cost; }
    }
    for (const d of S.result.dividends.filter(ok)) {
      const r = row(d);
      g.div += d.net; r.div += d.net; g.total += d.net; r.total += d.net; r.years[d.year] = (r.years[d.year] || 0) + d.net;
    }
    return g;
  }
  /** Porcentaje ganado o perdido sobre lo que costó, para poner junto al importe. Vacío si no hay coste. */
  const rate = (gain, cost, tag) => (cost > 0.005 ? `<${tag || 'div'} class="small rate ${cls(gain)}" title="Sobre lo que costó">${pct(gain / cost)}</${tag || 'div'}>` : '');
  /** Años con ventas o dividendos, y siempre el actual (aunque aún no haya nada en él). */
  const gainYears = () => {
    const done = [...S.result.sales, ...S.result.dividends, ...S.result.props].map((x) => x.year);
    return done.length ? [...new Set([thisYear(), ...done])].sort((a, b) => b - a) : [];
  };
  const YEARS_SHOWN = 3; // los más recientes, con botón; los demás van en un desplegable
  /** Selector de año: «Todo», los últimos años y, si hay más, un desplegable con los anteriores. `years`, del más nuevo al más viejo. */
  function yearSeg(id, years, y, all, label) {
    const old = years.slice(YEARS_SHOWN), cur = String(y), inOld = old.some((k) => String(k) === cur);
    const btn = (k, text) => `<button type="button" data-y="${k}" class="${String(k) === cur ? 'on' : ''}" aria-pressed="${String(k) === cur}">${text}</button>`;
    return `<div class="seg" id="${id}" role="group" aria-label="${label || 'Año'}">${btn(all[0], all[1])}${years.slice(0, YEARS_SHOWN).map((k) => btn(k, k)).join('')}${old.length
      ? `<select class="${inOld ? 'on' : ''}" aria-label="Años anteriores"><option value="" disabled hidden ${inOld ? '' : 'selected'}>Anteriores</option>${old.map((k) => `<option value="${k}" ${String(k) === cur ? 'selected' : ''}>${k}</option>`).join('')}</select>` : ''}</div>`;
  }
  function bindYears(id, pick) {
    const go = (v, sel) => { pick(v); const el = $(`#${id} ${sel}`); if (el) el.focus({ preventScroll: true }); };
    $$(`#${id} button`).forEach((b) => b.addEventListener('click', () => go(b.dataset.y, `[data-y="${b.dataset.y}"]`)));
    const more = $(`#${id} select`);
    if (more) more.addEventListener('change', () => go(more.value, 'select'));
  }
  /** Año elegido ('' = todos). Es el mismo en todas las tarjetas; al abrir la app, el actual. */
  function gainYear(years) {
    if (S.ui.gainYear === null || (S.ui.gainYear && !years.includes(+S.ui.gainYear))) S.ui.gainYear = String(thisYear());
    return S.ui.gainYear;
  }
  /** Tarjeta de arriba en Posiciones: lo ganado en el año elegido, con todos los años debajo. */
  function gainsKpi(all) {
    const years = gainYears();
    if (!years.length) return `<div class="kpi"><div class="lbl">Ganado en total</div><div class="val">${M(0)}</div><div class="delta muted">sin ventas ni dividendos</div></div>`;
    const y = gainYear(years), g = y ? gains(y) : all, total = g.total;
    return `<div class="kpi"><div class="lbl won-head"><span>${total < -0.005 ? 'Perdido' : 'Ganado'} ${y ? 'en el año' : 'en total'}</span>
        <select id="gainKpiYear" aria-label="Año de lo ganado"><option value="" ${y ? '' : 'selected'}>Todos</option>${years.map((k) => `<option value="${k}" ${String(k) === y ? 'selected' : ''}>${k}</option>`).join('')}</select></div>
      <div class="val ${cls(total)}">${M(total, { signed: 1 })}</div>
      <div class="delta muted">${rate(g.total - g.div, g.cost)}ventas y dividendos${y ? `<br>Todos los años: ${M(all.total, { signed: 1 })} ${rate(all.total - all.div, all.cost, 'span')}` : ''}</div></div>`;
  }

  /** Por qué el porcentaje de las ventas no es lo que ha rendido el dinero (eso lo da la Evolución de Resumen). */
  function gainsWhy(g, real) {
    const again = g.sales > 1 ? ' Si vendes y vuelves a comprar con el mismo dinero, ese dinero se suma otra vez, así que puede salir mucho más de lo que has tenido puesto de verdad.' : '';
    return `<details class="gains-why" ${S.ui.gainsWhy ? 'open' : ''}><summary>¿Qué significa este porcentaje?</summary><div class="evo-why">
      <div class="kv"><span>${real < -0.005 ? 'Perdido' : 'Ganado'} con las ventas</span><b class="${cls(real)}">${M(real, { signed: 1 })}</b></div>
      <div class="kv"><span>Lo que costó comprar todo lo vendido</span><b>${M(g.cost)}</b></div>
      <div class="kv scope-sum"><span>Lo primero dividido entre lo segundo</span><b class="${cls(real)}">${pct(real / g.cost)}</b></div>
      <p class="hint">Es lo que ${real < -0.005 ? 'pierdes' : 'ganas'} de media en cada venta, no lo que ha ${real < -0.005 ? 'bajado' : 'crecido'} tu dinero.${again}</p>
      ${evolution() ? '<p class="hint">Para saber cuánto ha rendido tu dinero, mira el porcentaje de «Evolución de tu cartera», en Resumen. Ese cuenta el dinero que has tenido puesto y durante cuánto tiempo, y también lo que aún no has vendido. Por eso los dos pueden ser muy distintos.</p>' : ''}
    </div></details>`;
  }
  /** Tarjeta con el filtro de año. `detail`: añade la tabla por activo. */
  function gainsCard(detail, broker) {
    const years = gainYears();
    if (!years.length) return '';
    const y = gainYear(years), g = gains(y, broker), sc = broker === COUNTED ? brokerScope() : null;
    const cols = y ? [] : years.slice().reverse();
    // Orden de la tabla: el elegido en la cabecera (S.ui.gainSort) si esa columna está a la vista; si no, lo más ganado primero
    const ticker = (x) => (assetById(x.id) || { ticker: '?' }).ticker;
    const sorts = { asset: null, sales: (x) => x.sales, ...(y ? { cost: (x) => x.cost, sold: (x) => x.sold, div: (x) => x.div, rate: (x) => (x.cost ? (x.total - x.div) / x.cost : undefined) } : Object.fromEntries(cols.map((c) => ['y' + c, (x) => x.years[c]]))), total: (x) => x.total };
    const by = S.ui.gainSort && S.ui.gainSort.key in sorts ? S.ui.gainSort : { key: 'total', up: false };
    const list = [...g.assets.values()].sort((a, b) => {
      const abc = ticker(a).localeCompare(ticker(b)), f = sorts[by.key];
      if (!f) return by.up ? abc : -abc;
      const u = f(a), v = f(b);
      return u === undefined || v === undefined ? (u === undefined) - (v === undefined) || abc : (by.up ? u - v : v - u) || abc; // sin dato, siempre al final
    });
    const head = (key, label, tip) => `<th ${key === 'asset' ? '' : 'class="num"'} aria-sort="${by.key !== key ? 'none' : by.up ? 'ascending' : 'descending'}"><button type="button" class="sort ${by.key === key ? 'on' : ''}" data-sort="${key}" title="${tip ? tip + '. ' : ''}Pulsa para ordenar; otra vez, al revés">${label}<i aria-hidden="true">${by.key !== key ? '↕' : by.up ? '▲' : '▼'}</i></button></th>`;
    const sum = (k) => list.reduce((t, r) => t + (r.years[k] || 0), 0);
    const gain = (v, tag, sold) => `<${tag || 'td'} class="num ${cls(v)}">${M(v, { signed: 1 })}${sold ? rate(sold.real, sold.cost) : ''}</${tag || 'td'}>`;
    const soldIn = (k) => list.reduce((t, r) => { const s = r.sold1[k]; return s ? { real: t.real + s.real, cost: t.cost + s.cost } : t; }, { real: 0, cost: 0 });
    const soldAll = (r) => ({ real: r.total - r.div, cost: r.cost });
    const name = (r) => { const a = assetById(r.id) || { ticker: '?' }; return `<td><div class="tk">${badge(a)}<div class="tk-name">${esc(a.ticker)}</div></div></td>`; };
    const table = !detail || !list.length ? '' : `<div class="table-wrap"><table class="gains-table">
      <thead><tr>${head('asset', 'Activo')}${head('sales', 'Ventas')}${y ? `${head('cost', 'Costó')}${head('sold', 'Cobrado')}${g.div ? head('div', 'Dividendos') : ''}${head('total', 'Ganado')}${head('rate', '%', 'Ganado con las ventas sobre lo que costó, sin dividendos')}` : cols.map((c) => head('y' + c, c)).join('') + head('total', 'Ganado')}</tr></thead>
      <tbody>${list.map((r) => `<tr class="click" data-asset="${r.id}">${name(r)}<td class="num">${r.sales}</td>${y
        ? `<td class="num">${M(r.cost)}</td><td class="num">${M(r.sold)}</td>${g.div ? `<td class="num">${r.div ? M(r.div) : '—'}</td>` : ''}${gain(r.total)}<td class="num ${cls(r.total - r.div)}">${pct(r.cost ? (r.total - r.div) / r.cost : null)}</td>`
        : cols.map((c) => (r.years[c] === undefined ? '<td class="num faint">—</td>' : gain(r.years[c], 'td', r.sold1[c]))).join('') + gain(r.total, 'td', soldAll(r))}</tr>`).join('')}</tbody>
      <tfoot><tr><th>Total</th><th class="num">${g.sales}</th>${y
        ? `<th class="num">${M(g.cost)}</th><th class="num">${M(g.sold)}</th>${g.div ? `<th class="num">${M(g.div)}</th>` : ''}${gain(g.total, 'th')}<th class="num ${cls(g.total - g.div)}">${pct(g.cost ? (g.total - g.div) / g.cost : null)}</th>`
        : cols.map((c) => gain(sum(c), 'th', soldIn(c))).join('') + gain(g.total, 'th', soldAll(g))}</tr></tfoot></table></div>`;
    const real = g.total - g.div;
    return `<div class="card gains">
      <div class="card-head"><h3>${g.total < -0.005 ? 'Perdido' : 'Ganado'} ${y ? 'en ' + y : 'en total'}${broker && broker !== COUNTED ? ' · ' + esc(broker) : ''}<span class="sub">Ventas ya hechas y dividendos, con las comisiones descontadas. Lo que aún tienes no cuenta aquí.${sc ? ` Sin ${brokerNames(sc.off)}.` : ''}</span></h3>
        ${yearSeg('gainYears', years, y, ['', 'Todo'])}</div>
      <div class="gains-row">
        <div><div class="gains-total ${cls(g.total)}">${M(g.total, { signed: 1 })}</div>${g.cost ? `<div class="gains-rate"><b class="${cls(real)}">${pct(real / g.cost)}</b> <span class="muted small">${g.sales > 1 ? 'de media en cada venta' : 'en la única venta'}${g.div ? ', sin dividendos' : ''}</span></div>` : ''}</div>
        <dl class="gains-parts">
          <div><dt>Ventas con ganancia</dt><dd class="pos">${M(g.won, { signed: 1 })} ${rate(g.won, g.wonCost, 'span')} <span class="faint small">${g.wins} de ${g.sales}</span></dd></div>
          <div><dt>Ventas con pérdida</dt><dd class="${cls(g.lost)}">${M(g.lost, { signed: 1 })} ${rate(g.lost, g.lostCost, 'span')} <span class="faint small">${g.sales - g.wins} de ${g.sales}</span></dd></div>
          ${g.div ? `<div><dt>Dividendos netos</dt><dd>${M(g.div, { signed: 1 })}</dd></div>` : ''}
        </dl></div>
      ${Math.abs(g.tax - real) > 0.005 ? `<p class="hint">Para Hacienda, las ventas ${y ? 'de ' + y + ' ' : ''}cuentan ${M(g.tax, { signed: 1 })}: la regla de los dos meses cambia de fecha parte de las pérdidas. Lo tienes en <a href="#fiscal">Fiscalidad</a>.</p>` : ''}
      ${g.cost ? gainsWhy(g, real) : ''}
      ${table}
      ${detail ? '' : '<a href="#posiciones" class="small" id="gainsMore">Ver por activo →</a>'}
    </div>`;
  }
  /** Resumen: lo cobrado de cuentas de fondeo el año elegido, y la suma con las inversiones. */
  function propsCard() {
    if (!S.result.props.length) return '';
    const y = gainYear(gainYears()), p = FIFO.propReport(S.result.props.filter((x) => !y || x.year === +y)), inv = gains(y, COUNTED).total;
    return `<div class="card gains">
      <div class="card-head"><h3>Cuentas de fondeo ${y ? 'en ' + y : 'en total'}<span class="sub">Lo cobrado menos las cuotas y otros gastos, antes de impuestos</span></h3></div>
      <div class="gains-row">
        <div class="gains-total ${cls(p.cash)}">${M(p.cash, { signed: 1 })}</div>
        <dl class="gains-parts">
          <div><dt>Pagos recibidos</dt><dd>${M(p.paid + p.refunds)}</dd></div>
          <div><dt>Cuotas y gastos</dt><dd>${M(-p.fees)}</dd></div>
          <div><dt>Junto con tus inversiones</dt><dd class="${cls(p.cash + inv)}">${M(p.cash + inv, { signed: 1 })}</dd></div>
        </dl></div>
      <a href="#operaciones" class="small" id="propsMore">Ver los pagos →</a>
    </div>`;
  }
  function bindGains() {
    const pm = $('#propsMore');
    if (pm) pm.addEventListener('click', () => { S.ui.opsTab = 'props'; });
    bindYears('gainYears', (v) => { S.ui.gainYear = v; render(); });
    $$('.gains [data-sort]').forEach((b) => b.addEventListener('click', () => { // la primera vez: A-Z o de más a menos; luego, al revés
      const key = b.dataset.sort, left = b.closest('.table-wrap').scrollLeft, was = b.closest('th').getAttribute('aria-sort');
      S.ui.gainSort = { key, up: was === 'none' ? key === 'asset' : was === 'descending' };
      render();
      const again = $(`.gains [data-sort="${key}"]`);
      if (again) { again.closest('.table-wrap').scrollLeft = left; again.focus({ preventScroll: true }); }
    }));
    const why = $('.gains-why');
    if (why) why.ontoggle = () => { S.ui.gainsWhy = why.open; };
    const more = $('#gainsMore');
    if (more) more.addEventListener('click', () => { S.ui.toGains = true; });
    if (S.ui.toGains && S.view === 'posiciones') {
      S.ui.toGains = false;
      setTimeout(() => { const c = $('.gains'); if (c) c.scrollIntoView({ block: 'start' }); }, 60);
    }
  }

  /* ---------------- Evolución: lo que valía cada día ---------------- */
  /** Serie diaria (se recalcula solo si cambian las operaciones, los precios o el historial). */
  function evolution() {
    if (!S.hist || !S.data.ops.length) return null;
    if (!S.evo || S.evo.result !== S.result || S.evo.hist !== S.hist) {
      const fx = S.data.settings.fxRates, sc = brokerScope();
      const e = Evolution.build({ only: sc ? sc.ok : undefined, assets: S.data.assets, ops: S.data.ops, hist: S.hist, today: today(), value: countedTotals().value,
        codeOf: S.demo ? (a) => a.id : undefined,
        priceNow: (a) => { const r = a.currency && a.currency !== 'EUR' ? fx[a.currency] || a.fxNow : 1; return r ? priceOf(a).price / r : 0; } });
      S.evo = { result: S.result, hist: S.hist, ...e, months: Evolution.months(e.days) };
    }
    return S.evo.days.length > 1 ? S.evo : null;
  }
  function evoPeriods(e) {
    const y = thisYear(), start = e.days[0].date;
    return [['1m', '1 mes', FIFO.addMonths(today(), -1), 'en el último mes'], ['3m', '3 meses', FIFO.addMonths(today(), -3), 'en 3 meses'], ['y', String(y), `${y - 1}-12-31`, 'en ' + y],
      ['12m', '1 año', FIFO.addMonths(today(), -12), 'en un año'], ['', 'Todo', null, 'desde el principio']].filter((p) => !p[2] || p[2] > start);
  }
  function evoNow(e) {
    const list = evoPeriods(e), p = list.find((x) => x[0] === (S.ui.evo || '')) || list[list.length - 1];
    return { list, p, r: Evolution.period(e.days, p[2]) };
  }
  /** «¿De dónde sale esta cifra?»: la resta que da lo ganado y, desde el principio, de qué está hecho. */
  function evoWhy(p, r) {
    const last = r.points[r.points.length - 1], start = p[2] ? r.points[0].value : 0, put = last.put - start;
    const row = (label, v, o = {}) => `<div class="kv ${o.sum ? 'scope-sum' : ''}"><span>${label}</span><b class="${o.color ? cls(v) : ''}">${M(v, { signed: o.color || o.plus })}</b></div>`;
    const word = (v, a, b) => (v < -0.005 ? b : a);
    let more = '<p class="hint">Pulsa «Todo» para ver cuánto viene de ventas, de lo que aún tienes y de cada bróker.</p>';
    if (!p[2]) {
      const sc = brokerScope(), g = FIFO.gainParts(S.result, sc ? sc.ok : undefined), rest = r.gain - g.total, by = FIFO.gainBy(S.result, brokerKey);
      const used = usedBrokers().filter((b) => !sc || !sc.off.includes(b)), some = (v) => Math.abs(v) >= 0.005;
      more = `<h4>De qué está hecho</h4>
        ${some(g.sales) ? row('Ventas ya hechas', g.sales, { color: 1 }) : ''}${some(g.div) ? row('Dividendos', g.div, { color: 1 }) : ''}
        ${some(g.held) ? row(`Lo que ${word(g.held, 'ganas', 'pierdes')} hoy con lo que aún tienes`, g.held, { color: 1 }) : ''}
        ${some(g.moved) ? row(`Lo que tus fondos ya habían ${word(g.moved, 'ganado', 'perdido')} al traspasarlos`, g.moved, { color: 1 }) : ''}
        ${some(rest) ? row('Restos y comisiones sueltas', rest, { color: 1 }) : ''}
        ${row(word(r.gain, 'Ganado', 'Perdido'), r.gain, { color: 1, sum: 1 })}
        ${some(g.moved) ? '<p class="hint">Al traspasar, tu bróker empieza a contar de cero en el fondo nuevo. Por eso esa parte no sale en el «latente» de arriba.</p>' : ''}
        ${used.length > 1 ? `<h4>Por bróker</h4>${used.map((b) => row(esc(b || 'Sin bróker'), by.get(b) || 0, { color: 1 })).join('')}` : ''}`;
    }
    return `<details id="evoWhy" ${S.ui.evoWhy ? 'open' : ''}><summary>¿De dónde sale esta cifra?</summary><div class="evo-why">
      ${row('Lo que vale hoy', last.value)}
      ${p[2] ? row(`Lo que valía al empezar, el ${fd(r.points[0].date)}`, -start) : ''}
      ${row(put < -0.005 ? 'Lo que has sacado' : 'Lo que has puesto de tu bolsillo', -put, { plus: put < -0.005 })}
      ${row(word(r.gain, 'Ganado', 'Perdido'), r.gain, { color: 1, sum: 1 })}
      <p class="hint">Lo puesto son tus compras menos lo cobrado por ventas y dividendos, con las comisiones incluidas. Todo es antes de impuestos.</p>
      ${more}</div></details>`;
  }
  function evoCard() {
    const e = evolution();
    if (!e) return '';
    const { list, p, r } = evoNow(e), world = r.worldGain !== null, last = r.points[r.points.length - 1], diff = r.gain - r.worldGain, name = esc(S.hist.nombre || 'fondo mundial');
    const per = (v) => `${pct(v)} <span class="muted small">${r.yearly ? 'al año' : p[3]}</span>`;
    const putName = last.put < -0.005 ? 'Has sacado de más' : p[2] ? 'Valor al empezar más lo puesto' : 'Lo que has puesto';
    const shut = !!S.data.settings.evoFolded, title = `<h3><button type="button" class="fold" id="evoFold" aria-expanded="${!shut}">Evolución de tu cartera</button>`;
    if (shut) return `<div class="card gains evo shut"><div class="card-head">${title}</h3><span class="small"><span class="muted">${r.gain < -0.005 ? 'Perdido' : 'Ganado'} ${p[3]}</span> <b class="${cls(r.gain)}">${M(r.gain, { signed: 1 })}</b></span></div></div>`;
    return `<div class="card gains evo">
      <div class="card-head">${title}<span class="sub">Lo que vale cada día, comparado con lo que has puesto y con un fondo del mundo entero</span></h3>
        <div class="seg" id="evoSeg" role="group" aria-label="Periodo">${list.map((x) => `<button data-p="${x[0]}" class="${x === p ? 'on' : ''}" aria-pressed="${x === p}">${x[1]}</button>`).join('')}</div></div>
      <div class="gains-row">
        <div><div class="gains-total ${cls(r.gain)}">${M(r.gain, { signed: 1 })}</div><div class="muted small">${r.gain < -0.005 ? 'Perdido' : 'Ganado'} ${p[3]}, con lo vendido y lo que aún tienes</div></div>
        <dl class="gains-parts">
          <div><dt>Tu rentabilidad</dt><dd class="${cls(r.rate)}">${per(r.rate)}</dd></div>
          ${world ? `<div><dt>El fondo mundial</dt><dd class="${cls(r.worldRate)}">${per(r.worldRate)}</dd></div>
          <div><dt>Comparado con el fondo</dt><dd>${Math.abs(diff) < 1 ? 'Igual' : `${M(Math.abs(diff))} <span class="muted small">${diff > 0 ? 'más que con él' : 'menos que con él'}</span>`}</dd></div>` : ''}
        </dl></div>
      ${evoWhy(p, r)}
      <div class="legend evo-legend"><span><i class="ln-1"></i>Tu cartera <b>${M(last.value)}</b></span><span><i class="ln-0"></i>${putName} <b>${M(last.put < -0.005 ? -last.put : last.put)}</b></span>${world ? `<span><i class="ln-2"></i>En el fondo mundial <b>${M(last.world)}</b></span>` : ''}</div>
      <div class="chart" id="chEvo"></div>
      ${world ? `<p class="hint">El fondo mundial es el ${name}: el mismo dinero, puesto y sacado los mismos días que tú. Los porcentajes tienen en cuenta cuándo entró y salió cada euro.</p>` : r.short ? '<p class="hint">Aquí no se compara con el fondo mundial: has sacado más dinero del que habría en él.</p>' : ''}
      ${e.approx.length ? `<p class="hint">Sin precio guardado algunos días, que van aproximados: ${e.approx.map((a) => `${esc(a.ticker)} (${a.days} ${a.days === 1 ? 'día' : 'días'})`).join(', ')}.</p>` : ''}
      <details id="evoMonths" ${S.ui.evoOpen ? 'open' : ''}><summary>Ver mes a mes</summary><div class="table-wrap"><table class="evo-table">
        <thead><tr><th>Mes</th><th class="num">Ganado</th><th class="num">%</th><th class="num">Puesto o sacado</th><th class="num">Valía al acabar</th></tr></thead>
        <tbody>${e.months.map((x) => `<tr><td class="nowrap">${monthName(x.month + '-01')}</td><td class="num ${cls(x.gain)}">${M(x.gain, { signed: 1 })}</td><td class="num ${cls(x.gain)}">${pct(x.rate)}</td><td class="num">${M(x.flow, { signed: 1 })}</td><td class="num">${M(x.value)}</td></tr>`).join('')}</tbody></table></div></details>
    </div>`;
  }
  function bindEvo() {
    const e = evolution(), box = $('#chEvo'), fold = $('#evoFold');
    if (fold) fold.onclick = () => { // se recuerda, cifrado con lo demás
      if (S.data.settings.evoFolded) delete S.data.settings.evoFolded; else S.data.settings.evoFolded = true;
      render(); scheduleSave(); $('#evoFold').focus({ preventScroll: true });
    };
    if (!e || !box) return;
    const { r } = evoNow(e), world = r.worldGain !== null;
    const series = [{ key: 'put', cls: 'ln-0', step: true }, ...(world ? [{ key: 'world', cls: 'ln-2' }] : []), { key: 'value', cls: 'ln-1' }];
    const row = (c, label, v) => `<i class="ln ${c}"></i><span>${label}</span><b class="money">${money(v)}</b>`;
    Charts.lines(box, r.points, series, { label: 'Evolución del valor de la cartera',
      tip: (p, date) => `<b>${date}</b><div class="evo-tip">${row('ln-1', 'Tu cartera', p.value)}${row('ln-0', 'Puesto', p.put)}${world ? row('ln-2', 'Fondo mundial', p.world) : ''}</div>` });
    $$('#evoSeg button').forEach((b) => { b.onclick = () => { S.ui.evo = b.dataset.p; render(); }; });
    $('#evoWhy').ontoggle = (ev) => { S.ui.evoWhy = ev.target.open; };
    $('#evoMonths').ontoggle = (ev) => { S.ui.evoOpen = ev.target.open; };
  }

  /* ===================== VISTA: RESUMEN ===================== */
  function viewResumen() {
    if (!S.data.ops.length) {
      return `<div class="card empty" style="padding:56px 20px">
        <div class="brand brand-lg" style="margin-bottom:12px"><span class="logo"></span></div>
        <h3>Tu cartera está vacía</h3>
        <p>Empieza añadiendo una operación o importa el CSV que exportes desde tu Excel.</p>
        <div class="row gap" style="justify-content:center;margin-top:16px">
          <button class="btn primary" data-act="add-op"><i class="ic ic-plus"></i>Añadir operación</button>
          <button class="btn ghost" data-act="import">Importar CSV</button>
        </div></div>${propsCard()}`;
    }
    const t = totals(), c = countedTotals(), sc = brokerScope();
    const y = thisYear();
    const ty = S.tax[y] || {};
    const alerts = buildAlerts(t);
    const recent = FIFO.sortOps(S.data.ops).slice(-6).reverse();
    return `
    ${scopeNote()}
    <div class="kpis">
      <div class="kpi hero"><div class="lbl">Valor de la cartera</div><div class="val">${M(c.value)}</div>
        <div class="delta ${cls(c.unreal)}">${M(c.unreal, { signed: 1 })} · ${pct(c.unrealPct)} latente</div>${dayTotal(c.open, c.value)}</div>
      <div class="kpi"><div class="lbl">Capital invertido</div><div class="val">${M(c.cost)}</div>
        <div class="delta muted">${c.open.length} posiciones abiertas</div></div>
      <div class="kpi"><div class="lbl">Impuesto estimado ${y}</div><div class="val">${M(Math.max(0, ty.total || 0))}</div>
        <div class="delta muted">${ty.prop ? `Inversiones ${M(ty.result)} · fondeo ${M(ty.prop.result)}` : `Base del ahorro ${M(ty.base || 0)}`}</div></div>
      <div class="kpi"><div class="lbl">Comisiones e impuestos pagados</div><div class="val">${M(c.fees)}</div>
        <div class="delta muted">histórico total</div></div>
    </div>
    ${gainsCard(false, COUNTED)}
    ${propsCard()}
    <div class="grid-2">
      <div class="card"><div class="card-head"><h3>Capital invertido<span class="sub">Coste de las posiciones abiertas a lo largo del tiempo</span></h3></div>
        <div class="chart" id="chInvested"></div></div>
      <div class="card"><div class="card-head"><h3>Peso en cartera<span class="sub">${t.missing ? 'Por valor (a coste si no hay precio)' : 'Por valor de mercado'}${sc ? ', con todos tus brókeres' : ''}</span></h3></div>
        ${weightsHtml(t)}</div>
    </div>
    ${targetsHtml(t)}
    ${evoCard()}
    <div class="grid-2b">
      <div class="card"><div class="card-head"><h3>Ganancias y pérdidas por año<span class="sub">Resultado computable fiscalmente (FIFO, tras regla de 2 meses)</span></h3></div>
        <div class="chart" id="chYears"></div></div>
      <div class="card"><div class="card-head"><h3>Avisos</h3></div>
        <div class="alerts">${alerts}</div></div>
    </div>
    <div class="card"><div class="card-head"><h3>Últimas operaciones</h3><a href="#operaciones" class="small">Ver todas →</a></div>
      ${opsTable(recent, true)}</div>`;
  }
  afterRender.resumen = () => {
    bindGains(); bindScopeNote();
    const tk = $('#toKey'); if (tk) tk.addEventListener('click', () => { S.ui.toKey = true; });
    if (!S.data.ops.length) return;
    const sc = brokerScope();
    bindEvo(); bindPlan(totals()); bindGoal(totals());
    const tt = $('#toTargets'); if (tt) tt.addEventListener('click', () => { S.ui.toTargets = true; });
    Charts.area($('#chInvested'), sc ? S.result.investedOf(sc.ok) : S.result.invested, { label: 'Capital invertido' });
    const years = Object.values(S.tax).filter((r) => r.salesCount > 0).map((r) => ({ label: String(r.year), value: r.netGains, r, cost: S.result.sales.reduce((t, s) => t + (s.year === r.year ? s.cost : 0), 0) }));
    Charts.bars($('#chYears'), years, {
      empty: 'Aún no has cerrado ninguna venta',
      tip: (d) => `<b>${d.label}</b><br>Ganancias ${money(d.r.gains)}<br>Pérdidas ${money(d.r.losses)}<br><b>Neto ${signed(d.value)}${d.cost > 0.005 ? ` (${pct(d.value / d.cost)})` : ''}</b>`,
      onClick: (d) => { S.ui.taxYear = +d.label; S.ui.taxDoc = false; location.hash = '#fiscal'; },
    });
  };

  /* ---------------- Pesos: lo que tienes y lo que quieres tener ---------------- */
  const GROUPS = [['fija', 'Renta fija'], ['variable', 'Renta variable'], ['oro', 'Metales preciosos'], ['cripto', 'Cripto']];
  const EXTRA = ['x1', 'x2', 'x3', 'x4']; // huecos para grupos propios, cada uno con su color rayado (.g-x1…)
  /** Los grupos de siempre y los añadidos en Ajustes (settings.groups = [{id, name}]). El nombre lo escribe el usuario: va con esc(). */
  const groups = () => [...GROUPS, ...(S.data.settings.groups || []).filter((g) => EXTRA.includes(g.id)).map((g) => [g.id, g.name])];
  const groupName = (k) => (groups().find(([x]) => x === k) || ['', ''])[1];
  const START_TARGETS = { fija: 0, variable: 90, oro: 5, cripto: 5 };
  const targets = () => { const saved = S.data.settings.targets || {}; return Object.fromEntries(groups().map(([k]) => [k, saved[k] ?? START_TARGETS[k] ?? 0])); };
  /** Grupo de un activo por su tipo y su nombre (se puede cambiar en Ajustes). */
  function autoGroup(a) {
    const text = Money.norm(`${a.ticker || ''} ${a.name || ''} ${a.sector || ''}`);
    if (a.type === 'Cripto') return 'cripto';
    // Un ETC es de oro, plata, platino o paladio salvo que el nombre diga otra materia prima
    if (a.type === 'ETC') return /petrol|\boil\b|\bcrude\b|crudo|brent|\bwti\b|\bgas\b|gasoil|energia|energy|cobre|copper|alumin|niquel|nickel|\bzinc\b|industrial|uranio|uranium|carbon|trigo|wheat|maiz|\bcorn\b|soja|soybean|cafe\b|coffee|cacao|cocoa|azucar|sugar|algodon|cotton|agric|ganado|livestock|materias primas|commodit/.test(text) ? 'variable' : 'oro';
    if (['Fondo', 'ETF', 'Otro'].includes(a.type) && /monetari|money market|renta fija|fixed income|\bbonos?\b|\bbonds?\b|deuda|treasur|tesoro|letras|remunerad|deposito/.test(text)) return 'fija';
    return 'variable';
  }
  /** Opciones para elegir el grupo de un activo; la primera dice cuál le toca solo. */
  const groupOptions = (a) => `<option value="">Automático: ${groupName(autoGroup(a))}</option>${groups().map(([k, l]) => `<option value="${k}" ${a.group === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}`;
  const groupOf = (a) => (groups().some(([k]) => k === a.group) ? a.group : autoGroup(a));

  /** Etiquetas de un activo: el grupo (con su color) y el bróker. */
  const assetTags = (a) => { const g = groupOf(a), b = assetBroker(a.id); return `<div class="tags"><span class="tag" title="Grupo para tus pesos deseados"><i class="dot-g g-${g}"></i>${esc(groupName(g))}</span><span class="tag">${b ? `<span class="muted">Bróker:&nbsp;</span>${esc(b)}` : '<span class="faint">Sin bróker</span>'}</span></div>`; };

  const p1 = (v) => v.toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' %';
  const worth = (p) => (p.value !== null ? p.value : p.cost);
  /** Euros que hay hoy en cada grupo. */
  function inGroups(t) {
    const have = Object.fromEntries(groups().map(([k]) => [k, 0]));
    for (const p of t.open) have[groupOf(p.asset)] += worth(p);
    return have;
  }

  /** Dos barras (tienes y quieres) y, por grupo, el porcentaje y los euros que sobran o faltan con el total de hoy. */
  function targetsHtml(t) {
    if (!t.open.length) return '';
    const want = targets(), have = inGroups(t);
    const total = Object.values(have).reduce((s, v) => s + v, 0) || 1;
    const rows = groups().map(([k, l]) => [k, esc(l)]).map(([k, label]) => ({ k, label, now: have[k] / total * 100, want: want[k], diff: have[k] - total * want[k] / 100, names: t.open.filter((p) => groupOf(p.asset) === k).map((p) => p.asset.ticker) }));
    const strip = (label, key) => `<div class="mix-row"><span class="muted small">${label}</span>
      <div class="mix" role="img" aria-label="${label}: ${rows.map((r) => `${r.label} ${p1(r[key])}`).join(', ')}">${rows.filter((r) => r[key] > 0.05).map((r) => `<i class="g-${r.k}" style="flex:${r[key].toFixed(3)} 1 0" title="${r.label}: ${p1(r[key])}">${r[key] >= 20 && !EXTRA.includes(r.k) ? r.label : ''}</i>`).join('')}</div></div>`;
    const gap = (r) => (Math.abs(r.now - r.want) < 0.5 ? '<span class="muted">En su sitio</span>' : `<span class="muted">${r.diff > 0 ? '▲ Te sobran' : '▼ Te faltan'}</span> <b>${M(Math.abs(r.diff))}</b>`);
    return `<div class="card mix-card"><div class="card-head"><h3>Lo que tienes y lo que quieres<span class="sub">Tus inversiones por grupos, por su valor de hoy${brokerScope() ? ', con todos tus brókeres' : ''}</span></h3><a href="#ajustes" class="small" id="toTargets">Cambiar pesos</a></div>
      ${strip('Tienes', 'now')}${strip('Quieres', 'want')}
      <div class="mix-groups">${rows.map((r) => `<div class="mix-g"><div class="mix-name"><i class="g-${r.k}"></i>${r.label}</div>
        <div class="mix-now">${p1(r.now)} <span class="small muted">quieres ${p1(r.want)}</span></div>
        <div class="small">${gap(r)}</div><div class="small faint mix-tk">${r.names.length ? r.names.map(esc).join(', ') : 'Nada todavía'}</div></div>`).join('')}</div>
      <form class="plan" id="planForm" novalidate>
        <h4>Calculadora de aportaciones</h4>
        <label class="plan-ask"><span>Este mes meto</span><input name="amount" inputmode="decimal" autocomplete="off" placeholder="500" value="${toInput(S.data.settings.monthly)}"><span>€</span></label>
        <div id="planOut" aria-live="polite"></div>
      </form>
      <section class="plan" id="signals"><h4>Avisos para aportar</h4><div id="sigOut"></div></section>
      ${goalHtml()}</div>`;
  }

  /** Meta de inversión mes a mes (DCA): cuánto quieres tener invertido y para cuándo. Se guarda en settings.goal. */
  function goalHtml() {
    const g = S.data.settings.goal || {};
    return `<form class="plan" id="goalForm" novalidate>
        <h4>Tu meta mes a mes (DCA)</h4>
        <div class="goal-ask"><label class="field"><span>Quiero tener invertidos (€)</span><input name="amount" inputmode="decimal" autocomplete="off" placeholder="20.000" value="${toInput(g.amount)}"></label>
          <label class="field"><span>Para el día</span><input name="date" type="date" min="${today()}" value="${esc(g.date || '')}"></label></div>
        <label class="check"><input type="checkbox" name="done" ${g.done === today().slice(0, 7) ? 'checked' : ''}> Este mes ya he aportado</label>
        <div id="goalOut" aria-live="polite"></div>
      </form>`;
  }
  function goalOutHtml(t, amount, date, done) {
    const r = Plan.toGoal({ invested: t.cost, goal: amount, today: today(), date, done }), pct = Math.min(100, t.cost / amount * 100);
    const n = (v, one, many) => `${v} ${v === 1 ? one : many}`;
    const left = [r.months ? n(r.months, 'mes', 'meses') : '', r.days ? n(r.days, 'día', 'días') : ''].filter(Boolean).join(' y ');
    const last = new Date(r.last + '-15T12:00:00Z').toLocaleDateString('es-ES', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const bar = `<div class="goal-bar" role="img" aria-label="Llevas el ${p1(pct)} de tu meta"><i style="width:${pct.toFixed(2)}%"></i></div>
      <div class="small muted">Tienes invertidos ${M(t.cost)}, el <b>${p1(Math.floor(pct * 10) / 10)}</b> de tu meta. Hoy valen ${M(t.value)}.</div>`;
    if (!r.missing) return `${bar}<p class="goal-say"><b class="pos">Ya has llegado a tu meta.</b> Si quieres seguir, pon una cantidad mayor.</p>`;
    const cells = `<div class="goal-nums"><div><span class="small muted">Te quedan</span><b>${left}</b></div>
        <div><span class="small muted">Te falta por invertir</span><b>${M(r.missing)}</b></div>
        <div><span class="small muted">Aporta cada mes</span><b class="goal-main">${r.count ? M(r.monthly) : '—'}</b></div></div>`;
    const say = !r.count ? 'Este mes ya has aportado y no cabe otra aportación mensual antes de esa fecha. Elige una más tarde o mete lo que falta de una vez.'
      : r.count === 1 ? `Es una sola aportación, ${done ? `en ${last}` : 'la de este mes'}.`
      : `Son <b>${r.count}</b> aportaciones, una al mes: la primera, ${done ? 'el mes que viene' : 'este mes'}, y la última, en ${last}.`;
    return `${bar}${cells}<p class="goal-say">${say}</p>
      ${r.count ? `<div class="btns"><button type="button" class="btn ghost sm" id="goalUse" data-v="${r.monthly}">Repartir ${M(r.monthly)} entre mis grupos</button></div>` : ''}
      <p class="hint">Cuenta el dinero que pones, no lo que pueda subir o bajar. Al apuntar una compra o una venta, la cuenta se rehace sola.</p>`;
  }
  function bindGoal(t) {
    const f = $('#goalForm');
    if (!f) return;
    const e = f.elements, read = () => {
      const text = e.amount.value.trim(), v = text ? pnEur(text) : null;
      return { text, amount: v > 0 && v < 1e9 ? Math.round(v * 100) / 100 : null, date: /^2\d{3}-\d\d-\d\d$/.test(e.date.value) ? e.date.value : '' };
    };
    const paint = () => {
      const { text, amount, date } = read(), late = date && date <= today();
      e.amount.classList.toggle('bad', !!text && !amount); e.date.classList.toggle('bad', !!late);
      $('#goalOut').innerHTML = amount && date && !late ? goalOutHtml(t, amount, date, e.done.checked)
        : `<p class="hint">${text && !amount ? 'Escribe una cantidad mayor que cero, por ejemplo 20.000.' : late ? 'Elige una fecha a partir de mañana.' : 'Escribe la cantidad y la fecha, y verás cuántos meses te quedan y cuánto aportar cada mes.'}</p>`;
      const use = $('#goalUse');
      if (use) use.addEventListener('click', () => { // pasa la cantidad a la calculadora de arriba
        const p = $('#planForm');
        p.amount.value = toInput(+use.dataset.v); p.amount.onchange();
        p.scrollIntoView({ block: 'start', behavior: 'smooth' });
      });
    };
    f.addEventListener('input', paint); paint();
    f.addEventListener('submit', (ev) => { ev.preventDefault(); document.activeElement.blur(); });
    f.addEventListener('change', () => { // se recuerda, cifrado con lo demás
      const { text, amount, date } = read(), old = S.data.settings.goal, g = {};
      paint();
      if (text && !amount) return;
      if (amount) g.amount = amount;
      if (date) g.date = date;
      if (e.done.checked) g.done = today().slice(0, 7);
      if (JSON.stringify(g) === JSON.stringify(old || {})) return;
      if (Object.keys(g).length) S.data.settings.goal = g; else delete S.data.settings.goal;
      scheduleSave();
    });
  }

  /* ---------------- Avisos para aportar ---------------- */
  /** Aviso de cada posición abierta: Map(assetId → {k: 'buy' | 'over' | '', mult, text, note, why}). Las reglas están en plan.js. */
  function signals(t) {
    const want = targets(), have = inGroups(t), total = Object.values(have).reduce((s, v) => s + v, 0) || 1, out = new Map();
    for (const p of t.open) {
      const a = p.asset, g = groupOf(a), now = have[g] / total * 100, name = esc(groupName(g));
      const none = (note, why) => out.set(a.id, { k: '', mult: 0, note, why });
      if (worth(p) < total * 0.001) { none('es un resto', 'Tienes muy poco de este activo: no se le da aviso.'); continue; }
      if (Plan.tooHeavy(now, want[g])) {
        out.set(a.id, { k: 'over', mult: 0, text: 'No aportes', note: `${name}: ${p1(now)}, quieres ${p1(want[g])}`,
          why: `${groupName(g)} pesa más de lo que quieres. Lo más sencillo es aportar a lo demás hasta que vuelva a su sitio, sin vender.` });
        continue;
      }
      if (g === 'fija') { out.set(a.id, { k: 'buy', mult: 1, text: 'Normal', note: 'renta fija', why: 'En renta fija no se esperan grandes caídas: se aporta lo normal.' }); continue; }
      const serie = S.hist && S.hist.series[S.demo ? a.id : a.yahoo], pace = serie ? Plan.pace(S.hist.dias, serie, today(), a.type) : null;
      const price = pace && p.value > 0 ? p.value / p.qty : 0;
      if (!price || price / pace.last > 1.5 || price / pace.last < 0.6) { none('sin historial', 'Hace falta el historial de precios de este activo para saber cuánto ha caído.'); continue; } // o historial y precio no son de lo mismo
      const d = Plan.dip(price, pace, a.type);
      out.set(a.id, { k: 'buy', mult: d.mult, text: d.mult > 1 ? `Aporta x${d.mult}` : 'Normal', note: d.fall < 0.1 ? 'en máximos' : `-${p1(d.fall)} del máximo`,
        why: `${d.fall < 0.1 ? 'Está en su máximo de 12 meses.' : `Está un ${p1(d.fall)} por debajo de su máximo de 12 meses (${money(pace.max)} el ${fd(pace.date)}).`} Para este activo, ${d.falls.map((x, i) => `x${i + 2} si cae un ${x} %`).join(', ')}.${d.single ? ' Al ser una sola empresa o cripto, no pasa de x2: puede no recuperarse.' : ''}` });
    }
    return out;
  }
  const signalPill = (s) => (s.text ? `<span class="pill sig sig-${s.k === 'over' ? 'over' : s.mult}">${s.text}</span>` : '<span class="faint">—</span>');
  const signalCell = (s) => (s ? `<span title="${esc(s.why)}">${signalPill(s)}<span class="price-note">${s.note}</span></span>` : '—');
  /** Lista de avisos bajo la calculadora. Con una cantidad escrita, lo normal es su reparto y al lado sale lo que tocaría con el aviso. */
  function signalsHtml(t, amount) {
    const sig = signals(t), parts = amount ? planParts(t, amount).parts : {}, total = t.open.reduce((s, p) => s + worth(p), 0) || 1;
    const rows = t.open.filter((p) => worth(p) >= total * 0.001).map((p) => ({ p, s: sig.get(p.assetId), base: parts[p.assetId] || 0 }))
      .sort((a, b) => b.s.mult - a.s.mult || a.p.asset.ticker.localeCompare(b.p.asset.ticker));
    if (!rows.length) return '';
    const extra = rows.reduce((s, x) => s + x.base * Math.max(0, x.s.mult - 1), 0);
    const euros = (x) => (!amount || !x.base ? '' : x.s.mult > 1 ? `<span class="muted small">${M(x.base)} →</span> <b>${M(x.base * x.s.mult)}</b>` : `<b>${M(x.base)}</b>`);
    return `<div class="sig-rows">${rows.map((x) => `<div class="sig-row"><b class="sig-tk" title="${esc(x.p.asset.name || '')}">${esc(x.p.asset.ticker)}</b>${signalPill(x.s)}<span class="small muted sig-note">${x.s.note}</span><span class="sig-eur">${euros(x)}</span></div>`).join('')}</div>
      ${amount ? `<p class="sig-sum">${extra > 0.005 ? `Con los avisos, este mes serían <b>${M(amount + extra)}</b> en vez de ${M(amount)}. Si solo tienes ${M(amount)}, sigue el reparto de arriba.` : `Hoy ningún aviso cambia tu reparto de ${M(amount)}.`}</p>` : '<p class="hint">Escribe arriba cuánto metes este mes y verás los euros de cada aviso.</p>'}
      <details class="sig-help"><summary>Cómo se calculan</summary>
        <ul><li>Se mira cuánto ha caído cada activo desde su <b>máximo de los últimos 12 meses</b>. No se usa tu precio medio, porque depende de cuándo compraste tú y no de si ahora está barato.</li>
        <li><b>Fondos y activos tranquilos:</b> x2 si cae un 10 %, x3 si cae un 15 % y x4 si cae un 20 %.</li>
        <li><b>Los que se mueven más:</b> 20, 30 y 40 %. <b>Los que se mueven muchísimo:</b> 30, 45 y 60 %. Se decide solo, con su historial.</li>
        <li><b>Una sola empresa o una cripto:</b> como mucho x2, porque puede no recuperarse.</li>
        <li><b>No aportes:</b> su grupo pesa bastante más de lo que quieres (5 puntos, o una cuarta parte más de su peso).</li></ul>
        <p class="hint">Son reglas fijas, no una recomendación: que algo haya caído no asegura que vaya a subir.</p></details>`;
  }

  /** Reparto de una aportación: por grupos (`r`) y por activo (`parts`: {assetId: €}), solo entre lo que ya tienes. */
  function planParts(t, amount) {
    const want = targets(), have = inGroups(t), total = Object.values(have).reduce((s, v) => s + v, 0), r = Plan.contribute(have, want, amount);
    const mine = (k) => t.open.filter((p) => groupOf(p.asset) === k && worth(p) >= Math.max(have[k] * 0.01, total * 0.001)); // sin contar restos
    const parts = {};
    for (const [k] of groups()) if (r.add[k]) Object.assign(parts, Plan.share(r.add[k], Object.fromEntries(mine(k).map((p) => [p.assetId, worth(p)]))));
    return { want, have, total, r, mine, parts };
  }
  /** Cómo repartir una aportación entre los grupos y, dentro de cada uno, entre lo que ya tienes. */
  function planHtml(t, amount) {
    const { want, have, total, r, mine: ownOf, parts } = planParts(t, amount);
    const rows = groups().map(([k, l]) => [k, esc(l)]).map(([k, label]) => ({ k, label, add: r.add[k], now: total ? have[k] / total * 100 : 0 })).filter((x) => x.add > 0 || x.now >= 0.05 || want[x.k] > 0);
    const inside = (x) => {
      if (!x.add) return 'Ya tienes de sobra';
      const mine = ownOf(x.k);
      if (!mine.length) return 'Aquí eliges tú en qué';
      return mine.sort((a, b) => worth(b) - worth(a)).map((p) => `${esc(p.asset.ticker)}${mine.length > 1 ? ` ${M(parts[p.assetId])}` : ''}`).join(' · ');
    };
    const end = r.exact ? 'Con esto te quedas justo en los pesos que quieres.'
      : r.needed === null ? `Tienes dinero en ${groups().filter(([k]) => !(want[k] > 0) && have[k] > 0.005).map(([k, l]) => (EXTRA.includes(k) ? esc(l) : l.toLowerCase())).join(' y ')}, que quieres a 0 %: metiendo dinero su peso baja, pero no llega a cero.`
      : `Para quedarte justo en tus pesos sin vender nada tendrías que meter ${M(r.needed)}.`;
    return `<div class="plan-rows">${rows.map((x) => `<div class="plan-row ${x.add ? '' : 'none'}"><div class="mix-name"><i class="g-${x.k}"></i>${x.label}</div>
        <b class="plan-add">${M(x.add)}</b>
        <div class="small plan-pct">${p1(x.now)} → <b>${p1(r.after[x.k])}</b> <span class="muted">quieres ${p1(want[x.k])}</span></div>
        <div class="small faint plan-in">${inside(x)}</div></div>`).join('')}</div>
      <p class="hint">${end} Si un grupo tiene varios activos, el dinero se reparte como los tienes ahora. Es solo la cuenta: no incluye comisiones ni compras mínimas.</p>`;
  }
  function bindPlan(t) {
    const f = $('#planForm');
    if (!f) return;
    const paint = () => {
      const text = f.amount.value.trim(), v = text ? pnEur(text) : null, ok = v > 0 && v < 1e9;
      f.amount.classList.toggle('bad', !!text && !ok);
      $('#planOut').innerHTML = ok ? planHtml(t, Math.round(v * 100) / 100) : `<p class="hint">${text ? 'Escribe una cantidad mayor que cero, por ejemplo 500.' : 'Escribe cuánto vas a meter y verás cómo repartirlo para acercarte a tus pesos, sin vender nada.'}</p>`;
      const help = $('#sigOut .sig-help'), open = !!help && help.open;
      $('#sigOut').innerHTML = signalsHtml(t, ok ? Math.round(v * 100) / 100 : null);
      if (open) $('#sigOut .sig-help').open = true;
      return ok ? Math.round(v * 100) / 100 : null;
    };
    f.oninput = paint; paint();
    f.onsubmit = (e) => { e.preventDefault(); f.amount.blur(); };
    f.amount.onchange = () => { // se recuerda para la próxima vez, cifrado con lo demás
      const v = paint();
      if (v === null && f.amount.value.trim()) return;
      if (v === (S.data.settings.monthly || null)) return;
      if (v === null) delete S.data.settings.monthly; else S.data.settings.monthly = v;
      scheduleSave();
    };
  }

  /** Tarjeta de Ajustes para escribir los pesos deseados y mover activos de grupo. */
  function targetsCard() {
    const w = targets(), own = S.data.settings.groups || [], open = S.result.positions.filter((p) => p.open).map((p) => p.asset);
    const list = S.data.assets.filter((a) => open.includes(a) || a.group).sort((a, b) => a.ticker.localeCompare(b.ticker));
    return `<div class="card" id="targetsCard"><div class="card-head"><h3>Pesos deseados</h3></div>
      <p>Cómo quieres repartir tus inversiones. Se compara en Resumen con lo que tienes. Cambia un peso y los demás se reajustan solos para sumar 100 %; los que hayas escrito tú no se tocan.</p>
      <form id="targetsForm" class="stack" novalidate>
        <div class="grid2">${groups().map(([k, l]) => `<label class="field"><span><i class="dot-g g-${k}"></i>${esc(l)} (%)</span><input name="${k}" inputmode="decimal" autocomplete="off" value="${toInput(w[k])}"></label>`).join('')}</div>
        <div class="kv"><span class="muted">Suma</span><b id="targetsSum"></b></div>
        <div class="btns"><button class="btn primary sm">Guardar pesos</button>${own.length < EXTRA.length ? '<button type="button" class="btn ghost sm" id="newGroup">Añadir grupo</button>' : ''}</div>
      </form>
      ${own.length ? `<div style="margin-top:14px"><div class="small muted">Grupos que has añadido${own.length === EXTRA.length ? ` (${EXTRA.length} como máximo)` : ''}</div>
        ${own.map((g) => `<div class="kv broker-row"><span><i class="dot-g g-${g.id}"></i><b>${esc(g.name)}</b></span><span class="row gap-s">
          <button class="btn ghost sm" data-regroup="${g.id}" aria-label="Cambiar el nombre de ${esc(g.name)}">Cambiar nombre</button>
          <button class="btn ghost sm" data-ungroup="${g.id}" aria-label="Borrar ${esc(g.name)}">Borrar</button></span></div>`).join('')}</div>` : ''}
      ${list.length ? `<details style="margin-top:14px" ${S.ui.groupsOpen ? 'open' : ''} id="groupsBox"><summary>En qué grupo va cada activo</summary>
        ${list.map((a) => `<div class="kv"><span title="${esc(a.name || '')}"><b>${esc(a.ticker)}</b></span><select data-group="${esc(a.id)}" aria-label="Grupo de ${esc(a.ticker)}" style="width:auto">
          ${groupOptions(a)}</select></div>`).join('')}</details>` : ''}
    </div>`;
  }
  const pctList = (w) => groups().filter(([k]) => w[k] > 0).map(([k, l]) => `${esc(l)} <b>${toInput(w[k])} %</b>`).join(' · ');
  const sameGroup = (name, but) => groups().find(([k, l]) => k !== but && Money.norm(l) === Money.norm(name));
  /** Grupo nuevo: su peso sale de los demás, en proporción a lo que tenía cada uno. `base` son los pesos de partida. */
  function askGroup(base) {
    const d = modal(`<header class="modal-head"><h2>Nuevo grupo</h2><button class="icon-btn" data-close>✕</button></header>
      <form id="groupForm" class="stack" novalidate>
        <label class="field"><span>Nombre</span><input name="name" autocomplete="off" maxlength="30" placeholder="Por ejemplo, Inmobiliario"></label>
        <label class="field"><span>Peso que quieres (%)</span><input name="pct" inputmode="decimal" autocomplete="off" placeholder="0"></label>
        <p class="hint" id="groupInfo" aria-live="polite"></p>
        <footer class="modal-foot"><span class="grow"></span><button type="button" class="btn ghost" data-close>Cancelar</button><button class="btn primary">Añadir</button></footer></form>`);
    const form = $('#groupForm', d), f = form.elements, id = EXTRA.find((x) => !groups().some(([k]) => k === x));
    const next = () => { const v = f.pct.value.trim() === '' ? 0 : CSV.parseNum(f.pct.value); return v >= 0 && v <= 100 ? Plan.rebalance({ ...base, [id]: Math.round(v * 100) / 100 }, [id]) : null; };
    const paint = () => {
      const w = next(), name = f.name.value.trim() || 'Grupo nuevo';
      $('#groupInfo', d).innerHTML = w ? `Así quedan tus pesos: ${[pctList(w), w[id] > 0 ? `${esc(name)} <b>${toInput(w[id])} %</b>` : ''].filter(Boolean).join(' · ')}.<br>Después elige qué activos van en él, en la ficha de cada uno.` : 'El peso tiene que ir de 0 a 100.';
    };
    form.addEventListener('input', paint); paint(); f.name.focus();
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = f.name.value.trim(), w = next(), same = sameGroup(name);
      if (!name) return toast('Escribe el nombre del grupo.', true);
      if (same) return toast(`${same[1]} ya está en la lista.`, true);
      if (!w) return toast('El peso tiene que ir de 0 a 100.', true);
      const st = S.data.settings;
      st.groups = [...(st.groups || []), { id, name }]; st.targets = w;
      closeModal(); commit(); toast('Grupo añadido');
    });
  }
  function renameGroup(id) {
    const d = modal(`<header class="modal-head"><h2>Cambiar nombre</h2><button class="icon-btn" data-close>✕</button></header>
      <form id="groupNameForm" class="stack" novalidate><label class="field"><span>Nombre del grupo</span><input name="name" autocomplete="off" maxlength="30" value="${esc(groupName(id))}"></label>
        <footer class="modal-foot"><span class="grow"></span><button type="button" class="btn ghost" data-close>Cancelar</button><button class="btn primary">Guardar</button></footer></form>`);
    const form = $('#groupNameForm', d), input = form.elements.name;
    input.focus(); input.select();
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = input.value.trim(), same = sameGroup(name, id);
      if (!name) return toast('Escribe el nombre del grupo.', true);
      if (same) return toast(`${same[1]} ya está en la lista.`, true);
      S.data.settings.groups = S.data.settings.groups.map((g) => (g.id === id ? { ...g, name } : g));
      closeModal(); commit(); toast('Nombre cambiado');
    });
  }
  /** Al borrar un grupo, su peso vuelve a los demás en proporción y sus activos, al grupo que les toca solos. */
  async function dropGroup(id) {
    const mine = S.data.assets.filter((a) => a.group === id), name = groupName(id), { [id]: gone, ...rest } = targets();
    const w = Plan.rebalance(rest, []) || { ...START_TARGETS, ...Object.fromEntries(Object.keys(rest).filter((k) => EXTRA.includes(k)).map((k) => [k, 0])) }; // tenía el 100 %: se vuelve a los de partida
    const ok = await confirmBox('Borrar grupo', `<p>¿Borrar <b>${esc(name)}</b>? No se borra ningún activo ni operación.</p>
      ${mine.length ? `<p>Cambian de grupo: ${mine.map((a) => `<b>${esc(a.ticker)}</b> a ${esc(groupName(autoGroup(a)))}`).join(', ')}.</p>` : ''}
      <p>Así quedan tus pesos: ${pctList(w)}.</p>`, 'Borrar', true);
    if (!ok) return;
    for (const a of mine) delete a.group;
    S.data.settings.groups = S.data.settings.groups.filter((g) => g.id !== id);
    S.data.settings.targets = w;
    commit(); toast('Grupo borrado');
  }
  function bindTargets() {
    const f = $('#targetsForm'), keys = groups().map(([k]) => k), touched = new Set(), read = () => keys.map((k) => (f[k].value.trim() === '' ? 0 : CSV.parseNum(f[k].value)));
    const ok = (v) => v.every((x) => x >= 0 && x <= 100) && Math.abs(v.reduce((s, x) => s + x, 0) - 100) < 0.01;
    const paint = () => {
      const v = read(), sum = v.reduce((s, x) => s + x, 0), el = $('#targetsSum');
      el.textContent = isNaN(sum) ? 'Escribe solo números' : sum.toLocaleString('es-ES', { maximumFractionDigits: 2 }) + ' %' + (Math.abs(sum - 100) < 0.01 ? '' : sum < 100 ? ` · faltan ${(100 - sum).toLocaleString('es-ES', { maximumFractionDigits: 2 })}` : ` · sobran ${(sum - 100).toLocaleString('es-ES', { maximumFractionDigits: 2 })}`);
      el.className = ok(v) ? 'pos' : 'neg';
    };
    /** Al terminar de escribir un peso, los que no se han tocado se reajustan para sumar 100. */
    const settle = () => {
      const v = read();
      if (!touched.size || touched.size === keys.length || ok(v) || !v.every((x) => x >= 0 && x <= 100)) return;
      const w = Plan.rebalance(Object.fromEntries(keys.map((k, i) => [k, v[i]])), [...touched]);
      if (w) { for (const k of keys) if (!touched.has(k)) f[k].value = toInput(w[k]); paint(); }
    };
    f.addEventListener('input', (e) => { touched.add(e.target.name); paint(); }); paint();
    f.addEventListener('change', settle);
    const add = $('#newGroup'); if (add) add.addEventListener('click', () => { const v = read(); askGroup(ok(v) ? Object.fromEntries(keys.map((k, i) => [k, v[i]])) : targets()); });
    $$('[data-regroup]').forEach((b) => b.addEventListener('click', () => renameGroup(b.dataset.regroup)));
    $$('[data-ungroup]').forEach((b) => b.addEventListener('click', () => dropGroup(b.dataset.ungroup)));
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      settle();
      const v = read();
      if (!ok(v)) return toast('Los pesos tienen que ir de 0 a 100 y sumar 100 %.', true);
      S.data.settings.targets = Object.fromEntries(keys.map((k, i) => [k, v[i]]));
      commit(); toast('Pesos guardados');
    });
    const box = $('#groupsBox'); if (box) box.addEventListener('toggle', () => { S.ui.groupsOpen = box.open; });
    $$('[data-group]', $('#targetsCard')).forEach((sel) => sel.addEventListener('change', () => {
      const a = assetById(sel.dataset.group);
      if (sel.value) a.group = sel.value; else delete a.group;
      commit(); toast('Guardado');
    }));
    if (S.ui.toTargets) { S.ui.toTargets = false; setTimeout(() => $('#targetsCard').scrollIntoView({ block: 'center' }), 60); }
  }

  /** Tarjeta de Ajustes para elegir qué brókeres suman en la ganancia general. */
  function scopeCard() {
    const used = usedBrokers();
    if (used.length < 2) return '';
    const sc = brokerScope(), by = FIFO.gainBy(S.result, brokerKey), on = used.filter((b) => !sc || !sc.off.includes(b));
    const sum = on.reduce((t, b) => t + (by.get(b) || 0), 0), val = (v) => `<b class="${cls(v)}">${M(v, { signed: 1 })}</b>`;
    return `<div class="card" id="scopeCard"><div class="card-head"><h3>Ganancia general: qué brókeres cuentan</h3></div>
      <p>Desmarca los que no quieras sumar en las cifras de Resumen. No se borra nada: las demás pestañas y los pesos los siguen contando.</p>
      ${used.map((b, i) => `<div class="kv ${on.includes(b) ? '' : 'scope-off'}"><label class="check"><input type="checkbox" data-scope="${i}" ${on.includes(b) ? 'checked' : ''}> ${esc(b || 'Sin bróker')}</label>${val(by.get(b) || 0)}</div>`).join('')}
      <div class="kv scope-sum"><span>${sum < -0.005 ? 'Perdido' : 'Ganado'} en general</span>${val(sum)}</div>
      <p class="hint">Desde el principio: ventas, dividendos y lo que aún tienes a precio de hoy, con las comisiones descontadas.</p>
    </div>`;
  }
  function bindScope() {
    const used = usedBrokers();
    $$('[data-scope]').forEach((box) => box.addEventListener('change', () => {
      const off = $$('[data-scope]').filter((x) => !x.checked).map((x) => used[+x.dataset.scope]);
      if (off.length === used.length) { box.checked = true; return toast('Deja marcado al menos un bróker.', true); }
      S.data.settings.offBrokers = off;
      commit();
      const again = $(`[data-scope="${box.dataset.scope}"]`); if (again) again.focus({ preventScroll: true });
    }));
    if (S.ui.toScope) { S.ui.toScope = false; setTimeout(() => { const c = $('#scopeCard'); if (c) c.scrollIntoView({ block: 'center' }); }, 60); }
  }

  function weightsHtml(t) {
    if (!t.open.length) return '<div class="chart-empty">Sin posiciones abiertas</div>';
    const rows = t.open.map((p) => ({ p, v: p.value !== null ? p.value : p.cost })).sort((a, b) => b.v - a.v);
    const total = rows.reduce((s, r) => s + r.v, 0) || 1;
    return `<div class="weights">${rows.map((r) => `
      <div class="w-row" title="${esc(r.p.asset.name || '')}"><b>${esc(r.p.asset.ticker)}</b>
        <div class="bar"><i style="width:${(r.v / total * 100).toFixed(2)}%"></i></div>
        <span class="num">${(r.v / total * 100).toLocaleString('es-ES', { maximumFractionDigits: 1 })} %</span></div>`).join('')}</div>`;
  }

  function buildAlerts(t) {
    const out = [];
    for (const w of S.result.warnings) out.push(['warn', '!', esc(w.text)]);
    const deferred = S.result.sales.filter((s) => s.deferred > 0.005);
    for (const s of deferred.slice(-3)) {
      out.push(['info', 'i', `Regla de los 2 meses: la pérdida de ${M(s.deferred)} de la venta de <b>${esc(s.ticker)}</b> del ${fd(s.date)} no computa ese año; se suma al coste de las acciones recompradas.`]);
    }
    if (t.missing) out.push(['info', 'i', `${t.missing} posición(es) sin precio actual: se valoran a coste. Actualízalas en <a href="#posiciones">Posiciones</a>.`]);
    const curs = [...new Set(t.open.map((p) => p.asset.currency).filter((c) => c && c !== 'EUR'))];
    const missingFx = curs.filter((c) => !S.data.settings.fxRates[c]);
    if (missingFx.length) out.push(['warn', '!', `Falta el tipo de cambio actual de ${missingFx.join(', ')}. Ve a <a href="#activos">Activos</a> → «Actualizar BCE».`]);
    if (!S.demo) {
      const lb = S.data.settings.lastBackup;
      if (!ghReady() && (!lb || Date.now() - Date.parse(lb) > 30 * 864e5)) {
        out.push(['warn', '!', `Tus datos solo están en este navegador${lb ? ' y tu última copia es de hace más de 30 días' : ''}. Haz una <a href="#ajustes">copia de seguridad</a> o activa la <a href="#ajustes">cartera online</a>.`]);
      }
    }
    if (!S.demo && ghReady()) {
      const k = keyInfo();
      if (k.soon) out.unshift(['warn', '!', `La llave de tu cartera online ${k.days < 0 ? 'caducó' : 'caduca'} el <b>${fd(k.date)}</b> (${k.text}). No pierdes nada, pero ${k.days < 0 ? 'los cambios se guardan solo en este dispositivo hasta que la renueves' : 'conviene renovarla antes'}. <a href="#ajustes" id="toKey">Cómo renovarla</a>`]);
    }
    const openAssets = t.open.map((p) => p.asset);
    const mism = openAssets.filter((a) => { const q = a.yahoo && S.quotes && S.quotes.precios[a.yahoo]; return q && q.m !== a.currency; });
    for (const a of mism) out.push(['warn', '!', `El código de Yahoo de <b>${esc(a.ticker)}</b> cotiza en ${esc(S.quotes.precios[a.yahoo].m)}, pero el activo está en ${esc(a.currency)}: no se usa su precio. Cambia el código en <a href="#activos">Activos</a>.`]);
    const failed = S.quotes ? openAssets.filter((a) => a.yahoo && (S.quotes.errores || []).includes(a.yahoo)) : [];
    if (failed.length) out.push(['warn', '!', `Yahoo Finance no dio precio de ${failed.map((a) => `<b>${esc(a.ticker)}</b>`).join(', ')}. Se usa el último conocido.`]);
    if (S.quotes && Date.now() - Date.parse(S.quotes.generado) > 3 * 864e5) out.push(['warn', '!', `Los precios automáticos no se actualizan desde el ${fd(S.quotes.generado.slice(0, 10))}. Revisa la pestaña «Actions» de tu repositorio privado.`]);
    if (!out.length) out.push(['ok', '✓', 'Todo en orden.']);
    return out.map(([k, i, h]) => `<div class="alert ${k}"><span class="ico">${i}</span><div>${h}</div></div>`).join('');
  }

  /* ===================== VISTA: POSICIONES ===================== */
  function viewPosiciones() {
    const t = totals();
    let list = S.result.positions.slice();
    if (!S.ui.showClosed) list = list.filter((p) => p.open);
    const brokerOf = new Map(S.result.positions.map((p) => [p.assetId, assetBroker(p.assetId)])), used = new Set(brokerOf.values());
    const order = brokerOrder(), sold = new Set(usedBrokers()), brokers = order.filter((b) => used.has(b) || sold.has(b));
    if (S.ui.broker && !brokers.includes(S.ui.broker)) S.ui.broker = '';
    const all = gains(''), mine = S.ui.broker ? gains('', S.ui.broker) : all; // con un bróker elegido, solo lo ganado en él
    if (S.ui.broker) list = list.filter((p) => assetBroker(p.assetId) === S.ui.broker || (!p.open && mine.assets.has(p.assetId)));
    list.sort((a, b) => (b.open - a.open) || a.asset.ticker.localeCompare(b.asset.ticker)); // alfabético, con las cerradas al final
    const sig = signals(t);
    const total = t.value || 1, anyDiv = list.some((p) => p.divNet), byAsset = (id) => { const r = mine.assets.get(id); return r ? r.total - r.div : 0; }, soldCost = (id) => { const r = mine.assets.get(id); return r ? r.cost : 0; };
    const rows = list.map((p) => {
      const a = p.asset;
      const w = p.open ? ((p.value ?? p.cost) / total) : 0;
      return `<tr class="click ${p.open ? '' : 'closed'}" data-asset="${a.id}">
        <td><div class="tk">${badge(a)}<div><div class="tk-name">${esc(a.ticker)}</div><div class="tk-sub">${esc(a.name || [a.type, assetBroker(a.id)].filter(Boolean).join(' · '))}</div></div></div></td>
        <td class="num">${p.open && priceOf(a).auto ? `<b class="auto-price">${cur(priceOf(a).price, a.currency)}</b>${priceNote(a)}` : p.open ? `<input class="inline-num" data-price="${a.id}" value="${toInput(priceOf(a).price)}" placeholder="precio" inputmode="decimal" title="Precio actual en ${esc(a.currency)}"> <span class="faint small">${esc(a.currency)}</span>${priceNote(a)}` : '<span class="pill">Cerrada</span>'}</td>
        <td class="num">${p.open ? M(p.avgCost) : '—'}</td>
        <td class="num">${zeroCell(p)}</td>
        <td class="num">${p.open ? qf(p.qty) : '—'}</td>
        <td class="num">${p.open ? M(p.cost) : '—'}</td>
        <td class="num">${p.open ? (p.value !== null ? M(p.value) : '<span class="faint">—</span>') : '—'}</td>
        <td class="num ${cls(p.unrealized)}">${p.unrealized !== null ? `${M(p.unrealized, { signed: 1 })}<div class="small">${pct(p.cost ? p.unrealized / p.cost : null)}</div>` : '—'}</td>
        <td class="num hide-m ${cls(byAsset(a.id))}">${byAsset(a.id) ? M(byAsset(a.id), { signed: 1 }) + rate(byAsset(a.id), soldCost(a.id)) : '—'}</td>
        ${anyDiv ? `<td class="num hide-m">${p.divNet ? M(p.divNet) : '—'}</td>` : ''}
        <td class="num">${p.open ? signalCell(sig.get(a.id)) : '—'}</td>
        <td class="num hide-m">${p.open ? (w * 100).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' %' : '—'}</td>
      </tr>`;
    }).join('');
    // Fila de total: suma lo que se ve en la tabla (con el bróker elegido y, si se muestran, las cerradas)
    const sum = totals(list), won = list.reduce((s, p) => s + byAsset(p.assetId), 0), n = sum.open.length;
    const foot = `<tfoot><tr><th>Total<div class="tk-sub">${n} ${n === 1 ? 'abierta' : 'abiertas'}${sum.missing ? ` · ${sum.missing} sin precio, a su coste` : ''}</div></th>
        <th></th><th></th><th></th><th></th><th class="num">${M(sum.cost)}</th><th class="num">${M(sum.value)}</th>
        <th class="num ${cls(sum.unreal)}">${M(sum.unreal, { signed: 1 })}<div class="small">${pct(sum.unrealPct)}</div></th>
        <th class="num hide-m ${cls(won)}">${won ? M(won, { signed: 1 }) + rate(won, list.reduce((s, p) => s + soldCost(p.assetId), 0)) : '—'}</th>
        ${anyDiv ? `<th class="num hide-m">${M(list.reduce((s, p) => s + (p.divNet || 0), 0))}</th>` : ''}
        <th></th><th class="num hide-m">${(sum.value / total * 100).toLocaleString('es-ES', { maximumFractionDigits: 1 })} %</th></tr></tfoot>`;
    return `
    <div class="kpis">
      <div class="kpi hero"><div class="lbl">Valor de mercado</div><div class="val">${M(t.value)}</div><div class="delta ${cls(t.unreal)}">${M(t.unreal, { signed: 1 })} · ${pct(t.unrealPct)} latente</div>${dayTotal(t.open, t.value)}</div>
      <div class="kpi"><div class="lbl">Invertido</div><div class="val">${M(t.cost)}</div><div class="delta muted">${t.open.length} posiciones</div></div>
      ${gainsKpi(all)}
    </div>
    <div class="card">
      <div class="toolbar">
        ${brokers.length > 1 ? `<div class="seg" id="brokerSeg"><button data-b="" class="${S.ui.broker ? '' : 'on'}">Todos</button>${brokers.map((b) => `<button data-b="${esc(b)}" class="${S.ui.broker === b ? 'on' : ''}">${esc(b)}</button>`).join('')}</div>` : ''}
        <label class="check"><input type="checkbox" id="showClosed" ${S.ui.showClosed ? 'checked' : ''}> Mostrar cerradas</label>
        ${t.open.length ? '<button class="btn ghost sm" data-act="simulate">Simular una venta</button>' : ''}
        <span class="grow"></span>
        <span class="faint small">${S.data.assets.some((a) => a.yahoo) ? 'Los precios «auto» vienen de Yahoo Finance o de la gestora del fondo y se actualizan solos; pulsa ↻ para pedirlos ahora.' : 'Escribe el precio actual y pulsa Intro.'} Haz clic en una fila para ver sus lotes FIFO.</span>
      </div>
      ${list.length ? `<div class="table-wrap"><table class="gains-table pos-table">
        <thead><tr><th>Activo</th><th class="num">Precio actual</th><th class="num" title="Lo que te ha costado cada unidad de media, con las comisiones de compra">Precio medio</th><th class="num" title="Precio de venta con el que ganas 0 €, con todas las comisiones">Vender a 0 €</th><th class="num">Cantidad</th><th class="num">Invertido</th><th class="num">Valor</th><th class="num">Latente</th><th class="num hide-m">Realizado</th>${anyDiv ? '<th class="num hide-m">Dividendos</th>' : ''}<th class="num" title="Cuánto aportar respecto a lo normal, según lo que ha caído desde su máximo de 12 meses y lo que pesa su grupo. La explicación está en Resumen, en Avisos para aportar">Aviso</th><th class="num hide-m">Peso</th></tr></thead>
        <tbody>${rows}</tbody>${foot}</table></div>` : '<div class="empty">No hay posiciones abiertas.</div>'}
    </div>
    ${gainsCard(true, S.ui.broker)}`;
  }
  afterRender.posiciones = () => {
    bindGains();
    const ky = $('#gainKpiYear');
    if (ky) ky.addEventListener('change', () => { S.ui.gainYear = ky.value; render(); const again = $('#gainKpiYear'); if (again) again.focus(); });
    const sc = $('#showClosed');
    if (sc) sc.addEventListener('change', () => { S.ui.showClosed = sc.checked; render(); });
    $$('#brokerSeg button').forEach((b) => b.addEventListener('click', () => { S.ui.broker = b.dataset.b; render(); }));
    $$('[data-price]').forEach((inp) => {
      inp.addEventListener('click', (e) => e.stopPropagation());
      const save = () => {
        const a = assetById(inp.dataset.price);
        const v = pn(inp.value);
        const now = priceOf(a);
        if (inp.value === toInput(now.price) || (v === null && !a.price)) { inp.value = toInput(now.price); return; }
        a.price = v; a.priceDate = today();
        commit();
      };
      inp.addEventListener('change', save);
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
    });
  };

  /* ---------------- Detalle de un activo ---------------- */
  function openAssetDetail(assetId) {
    const a = assetById(assetId);
    const p = S.result.positions.find((x) => x.assetId === assetId);
    const sales = S.result.sales.filter((s) => s.assetId === assetId).reverse();
    const divs = S.result.dividends.filter((d) => d.assetId === assetId);
    const ops = FIFO.sortOps(S.data.ops.filter((o) => o.assetId === assetId || o.toAssetId === assetId)).reverse();
    const lots = p ? p.lots : [], zero = p && p.open ? zeroPrice(p) : null;
    const soldYears = [...new Set(sales.map((s) => s.year))].sort((x, y) => y - x);
    /** Lo realizado: en total, el dinero real; por año, lo que cuenta para Hacienda. Si no coinciden, se ven los dos. */
    const wonHtml = (year) => {
      const list = sales.filter((s) => !year || s.year === year);
      const real = list.reduce((t, s) => t + s.real, 0), tax = list.reduce((t, s) => t + s.computable, 0);
      const main = year ? tax : real, same = Math.abs(real - tax) < 0.005;
      const cost = list.reduce((t, s) => t + (year ? s.cost : s.proceeds - s.real), 0);
      const note = same ? '' : year ? `para Hacienda · en dinero real ${M(real, { signed: 1 })}` : `en dinero real · para Hacienda, de momento, ${M(tax, { signed: 1 })}`;
      return `<div class="val ${cls(main)}">${M(main, { signed: 1 })}</div><div class="delta muted">${rate(main, cost, 'b')} ${sales.length ? `${list.length} ${list.length === 1 ? 'venta' : 'ventas'}` : 'sin ventas'}${note ? `<br>${note}` : ''}</div>`;
    };
    const dlg = modal(`
      <header class="modal-head"><div class="tk grow">${badge(a)}<div><h2>${esc(a.ticker)} <span class="muted" style="font-weight:400">· ${esc(a.name || '')}</span></h2>
        <div class="tk-sub">${esc([a.isin, a.type, a.currency, a.sector].filter(Boolean).join(' · '))}</div>${assetTags(a)}</div></div>
        <button class="icon-btn" data-close>✕</button></header>
      <div class="kpis" style="margin:0">
        <div class="kpi"><div class="lbl">Cantidad</div><div class="val">${qf(p ? p.qty : 0)}</div></div>
        <div class="kpi"><div class="lbl">Coste medio${p && p.asset.type === 'Fondo' ? '' : ' FIFO'}</div><div class="val">${M(p ? p.avgCost : 0)}</div></div>
        <div class="kpi"><div class="lbl">Latente</div><div class="val ${cls(p && p.unrealized)}">${p && p.unrealized !== null ? M(p.unrealized, { signed: 1 }) : '—'}</div>${p && p.unrealized !== null && p.cost ? `<div class="delta">${rate(p.unrealized, p.cost, 'b')}</div>` : ''}</div>
        <div class="kpi"><div class="lbl won-head"><span>Realizado</span>${soldYears.length ? `<select id="wonYear" aria-label="Año de lo realizado"><option value="">Total</option>${soldYears.map((y) => `<option>${y}</option>`).join('')}</select>` : ''}</div><div id="wonBox">${wonHtml(0)}</div></div>
      </div>
      ${zero ? `<div class="preview"><div class="tax-line"><span>Precio de venta para ganar 0 €</span><b>${zero.text}</b></div>
        ${zero.gap !== null ? `<div class="tax-line"><span>Desde el precio actual (${cur(priceOf(a).price, a.currency)})</span><b class="${zero.gap > 0 ? 'neg' : 'pos'}">${zero.gap > 0 ? 'falta subir' : 'puede bajar'} ${pct(Math.abs(zero.gap)).replace('+', '')}</b></div>` : ''}
        <div class="small faint" style="margin-top:6px">${esc(zero.title)} Puedes cambiar la comisión de venta en «Editar activo».</div></div>` : ''}
      ${p && p.open && p.asset.type === 'Fondo' && Math.abs(p.fiscal.cost - p.cost) > 0.005 ? `<div class="preview"><b>Para Hacienda es distinto</b>
        <div class="tax-line"><span>Lo que te costó</span><b>${M(p.fiscal.cost)}</b></div>
        ${p.fiscal.unrealized !== null ? `<div class="tax-line"><span>Lo que ganas o pierdes</span><b class="${cls(p.fiscal.unrealized)}">${M(p.fiscal.unrealized, { signed: 1 })}</b></div>` : ''}
        <div class="small faint" style="margin-top:6px">Arriba ves los números de tu bróker: coste medio, y cada traspaso como una compra nueva. Hacienda conserva el precio de tus primeras compras, porque al traspasar no pagaste impuestos: los pagas cuando vendas. Fiscalidad y «Simular venta» usan estos datos.</div></div>` : ''}
      <div class="row gap" style="flex-wrap:wrap">
        <button class="btn primary sm" data-act="add-op" data-asset="${a.id}" data-type="buy">Comprar</button>
        <button class="btn ghost sm" data-act="add-op" data-asset="${a.id}" data-type="sell">Vender</button>
        <button class="btn ghost sm" data-act="add-op" data-asset="${a.id}" data-type="dividend">Dividendo</button>
        <button class="btn ghost sm" data-act="add-op" data-asset="${a.id}" data-type="adjust" title="Quitar o añadir unidades sin comprar ni vender">Ajustar</button>
        <button class="btn ghost sm" data-act="simulate" data-asset="${a.id}" ${p && p.open ? '' : 'disabled'}>Simular venta</button>
        <span class="grow"></span>
        <button class="btn ghost sm" data-act="edit-asset" data-asset="${a.id}">Editar activo</button>
      </div>
      <div><h3 style="margin:6px 0 8px;font-size:14px">Lotes vivos${p && p.asset.type === 'Fondo' ? ', con el coste para Hacienda' : ''} (orden FIFO: se venden primero los de arriba)</h3>
      ${lots.length ? `<div class="table-wrap"><table><thead><tr><th>Fecha compra</th><th class="num">Cantidad</th><th class="num">Coste unitario</th><th class="num">Coste total</th><th class="num">Ajuste regla 2 meses</th></tr></thead><tbody>
        ${lots.map((l) => `<tr><td>${fd(l.date)}${l.via ? ' <span class="pill transfer" title="Llegó por traspaso: conserva la fecha y el coste originales">traspaso</span>' : ''}</td><td class="num">${qf(l.qty)}</td><td class="num">${M(l.unit)}</td><td class="num">${M(l.cost)}</td><td class="num">${l.washAdj > 0.005 ? M(l.washAdj) : '—'}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">Sin acciones en cartera.</p>'}</div>
      ${sales.length ? `<div><h3 style="margin:6px 0 8px;font-size:14px">Ventas</h3><div class="table-wrap"><table><thead><tr><th>Fecha</th><th class="num">Acciones</th><th class="num">Transmisión</th><th class="num">Adquisición</th><th class="num">Computable</th></tr></thead><tbody>
        ${sales.map((s) => `<tr data-sold="${s.year}"><td>${fd(s.date)}</td><td class="num">${qf(s.qty)}</td><td class="num">${M(s.proceeds)}</td><td class="num">${M(s.cost)}</td><td class="num ${cls(s.computable)}">${M(s.computable, { signed: 1 })}${s.deferred > 0.005 ? ' <span class="pill warn" title="Pérdida diferida por la regla de los dos meses">2M</span>' : ''}${rate(s.computable, s.cost)}</td></tr>`).join('')}
      </tbody></table></div></div>` : ''}
      ${divs.length ? `<p class="muted small">Dividendos cobrados: ${divs.length} · bruto ${M(divs.reduce((s, d) => s + d.gross, 0))} · neto ${M(divs.reduce((s, d) => s + d.net, 0))}</p>` : ''}
      <div><h3 style="margin:6px 0 8px;font-size:14px">Operaciones</h3>${opsTable(ops, false)}</div>
      ${a.notes ? `<div class="preview"><b>Notas:</b> ${esc(a.notes)}</div>` : ''}
    `, { wide: true });
    const pick = $('#wonYear', dlg);
    if (pick) pick.addEventListener('change', () => {
      $('#wonBox', dlg).innerHTML = wonHtml(+pick.value);
      $$('[data-sold]', dlg).forEach((tr) => tr.classList.toggle('hidden', !!pick.value && tr.dataset.sold !== pick.value));
    });
  }

  /* ---------------- Simulador de venta ---------------- */
  /** Qué pasaría si vendes: dinero, Renta, regla de los dos meses y de qué compras sale. No guarda nada. */
  function openSim(assetId) {
    const list = S.result.positions.filter((p) => p.open).sort((a, b) => a.asset.ticker.localeCompare(b.asset.ticker));
    if (!list.length) return toast('No tienes nada que vender.', true);
    const pos = (id) => list.find((p) => p.assetId === id), start = pos(assetId) || list[0];
    const d = modal(`<header class="modal-head"><div class="grow"><h2>Simular una venta</h2><div class="tk-sub">Es solo una prueba: no se guarda nada.</div></div><button class="icon-btn" data-close>✕</button></header>
      <form id="simForm" class="stack" novalidate>
        <div class="sim-grid">
          <label class="field"><span>Qué vendes</span><select name="asset">${list.map((p) => `<option value="${esc(p.assetId)}" ${p === start ? 'selected' : ''}>${esc(p.asset.ticker)}${p.asset.name ? ` · ${esc(p.asset.name)}` : ''}</option>`).join('')}</select></label>
          <label class="field"><span>Qué día</span><input type="date" name="date"></label>
          <div class="field"><label for="simQty">Cuánto vendes</label><input id="simQty" name="qty" inputmode="decimal" autocomplete="off">
            <div class="seg sim-part" role="group" aria-label="Parte que vendes">${[[25, '25 %'], [50, 'La mitad'], [100, 'Todo']].map(([v, l]) => `<button type="button" data-part="${v}">${l}</button>`).join('')}</div></div>
          <label class="field"><span>A qué precio <span id="simCur"></span></span><input name="price" inputmode="decimal" autocomplete="off"><small class="faint" id="simNow"></small></label>
          <label class="field"><span>Comisión (€)</span><input name="fee" inputmode="decimal" autocomplete="off"><small class="faint" id="simFee"></small></label>
        </div></form>
      <div id="simOut" aria-live="polite"></div>`, { wide: true });
    const f = $('#simForm', d), e = f.elements, whole = (p) => +p.qty.toFixed(8);
    let feeSet = false;
    const fxOf = (a) => (a.currency === 'EUR' ? 1 : S.data.settings.fxRates[a.currency]);
    const paint = () => {
      const p = pos(e.asset.value), a = p.asset, out = $('#simOut', d), price = pn(e.price.value), typed = pn(e.qty.value), fx = fxOf(a);
      const qty = typed !== null && Math.abs(typed - p.qty) <= p.qty * 1e-6 ? p.qty : typed; // «Todo», sin restos de redondeo
      if (!feeSet) {
        const fee = sellFee(a), eur = FIFO.toEur((qty || 0) * (price || 0), fx);
        e.fee.value = toInput(+(fee.pct !== undefined ? fee.pct * eur : fee.flat).toFixed(2));
        $('#simFee', d).textContent = `${feeText(fee)}: ${fee.from}`;
      }
      $$('[data-part]', d).forEach((b) => b.classList.toggle('on', qty !== null && Math.abs(qty - p.qty * b.dataset.part / 100) <= p.qty * 1e-6));
      const fee = e.fee.value.trim() === '' ? 0 : pn(e.fee.value);
      const err = !(qty > 0) ? 'Escribe cuánto vendes.' : qty > p.qty ? `Solo tienes ${qf(p.qty)}.` : !(price > 0) ? 'Escribe el precio.' : !(fee >= 0) ? 'La comisión no es un número válido.'
        : !(fx > 0) ? `Falta el tipo de cambio de ${a.currency}. Ve a Activos → «Actualizar BCE».` : !e.date.value ? 'Elige el día.' : e.date.value < e.date.min ? `Elige un día a partir del ${fd(e.date.min)}, tu última operación con ${a.ticker}.` : '';
      if (err) { out.innerHTML = `<p class="hint">${esc(err)}</p>`; return; }
      const op = { id: '__sim__', seq: Number.MAX_SAFE_INTEGER, type: 'sell', date: e.date.value, assetId: a.id, qty, price, fx, fee, tax: 0 };
      const opts = { washRule: S.data.settings.washRule, fxRates: S.data.settings.fxRates };
      const r = FIFO.trySale(S.data, op, opts);
      out.innerHTML = r ? simHtml(p, op, r, r.year === thisYear() ? FIFO.trySale(S.data, { ...op, date: `${r.year + 1}-01-02` }, opts) : null) : '';
    };
    const fill = () => {
      const p = pos(e.asset.value), a = p.asset, now = priceOf(a);
      feeSet = false;
      e.qty.value = toInput(whole(p)); e.price.value = toInput(now.price);
      e.date.min = p.lastDate; e.date.value = p.lastDate > today() ? p.lastDate : today();
      $('#simCur', d).textContent = `(${a.currency === 'EUR' ? '€' : a.currency})`;
      $('#simNow', d).textContent = now.price ? `Último precio: ${cur(now.price, a.currency)}${now.date ? `, del ${fd(now.date)}` : ''}` : 'Sin precio guardado';
      paint();
    };
    $$('[data-part]', d).forEach((b) => b.addEventListener('click', () => { const p = pos(e.asset.value); e.qty.value = toInput(+(p.qty * b.dataset.part / 100).toFixed(8)); paint(); }));
    e.asset.addEventListener('change', fill);
    f.addEventListener('input', (ev) => { if (ev.target === e.asset) return; if (ev.target === e.fee) { feeSet = true; $('#simFee', d).textContent = 'La has escrito tú'; } paint(); });
    f.addEventListener('submit', (ev) => { ev.preventDefault(); document.activeElement.blur(); });
    fill();
  }
  function simHtml(p, op, r, later) {
    const s = r.sale, a = p.asset, y = r.year, paid = s.proceeds - s.real, cost = r.after - r.before, up = (v) => M(Math.abs(v)), left = p.qty - s.qty;
    const box = (kind, html) => `<div class="alert ${kind}"><span class="ico">${kind === 'warn' ? '!' : 'i'}</span><div>${html}</div></div>`;
    const due = (v) => (v > 0.005 ? `${M(v)} a pagar` : v < -0.005 ? `${M(-v)} a devolver` : 'nada');
    const taxLine = cost > 0.005 ? `Tendrías que pagar ${up(cost)} más en la Renta de ${y}.`
      : cost < -0.005 ? `La pérdida te ahorraría ${up(cost)} en la Renta de ${y}.`
      : s.computable > 0.005 ? `No pagarías nada más en la Renta de ${y}: las pérdidas que llevas tapan esta ganancia.`
      : s.computable < -0.005 ? `La Renta de ${y} no cambiaría, pero la pérdida te quedaría guardada.`
      : `La Renta de ${y} no cambiaría.`;
    const saved = r.saved < -0.005 ? ` Gastarías ${up(r.saved)} de tus pérdidas guardadas.` : r.saved > 0.005 ? ` Tendrías ${up(r.saved)} más de pérdidas guardadas para restar en los cuatro años siguientes.` : '';
    const notes = [], inBroker = s.proceeds - p.cost * s.qty / p.qty;
    if (s.deferred > 0.005) notes.push(box('warn', `<b>Regla de los dos meses:</b> compraste ${esc(a.ticker)} hace menos de dos meses y te lo quedas, así que ${M(s.deferred)} de esta pérdida no los podrías usar todavía. Contarían cuando vendas esas compras.`));
    if (s.computable < -0.005 && S.data.settings.washRule && FIFO.washApplies(a)) notes.push(box('info', `Si vuelves a comprar ${esc(a.ticker)} hasta el ${fd(FIFO.addMonths(op.date, 2))}, esta pérdida quedaría aplazada y no la podrías usar en la Renta de ${y}.`));
    if (Math.abs(s.computable - s.real) > 0.05 && !(s.deferred > 0.005)) notes.push(box('info', `Para Hacienda el resultado sería ${M(s.computable, { signed: 1 })}, porque cuenta ahora una pérdida anterior que quedó aplazada por recomprar en menos de dos meses.`));
    if (a.type === 'Fondo') {
      if (Math.abs(inBroker - s.real) > 0.05) notes.push(box('info', `Tu bróker te enseñará ${M(inBroker, { signed: 1 })}, porque usa el coste medio y empieza de cero en cada traspaso. Hacienda cuenta desde tus primeras compras.`));
      if (s.gain > 0.005) notes.push(box('info', `Al vender un fondo con ganancias te suelen retener el 19 % (unos ${M(s.gain * 0.19)}). Es un adelanto: se descuenta en la Renta. Si lo pasas a otro fondo con un traspaso, no pagas ahora.`));
    }
    const wait = later ? `<h3 class="sim-h">¿Y si esperas a ${later.year}?</h3><div class="preview">
        <div class="tax-line"><span>Impuestos si vendes en ${y}</span><b>${M(r.diff, { signed: 1 })}</b></div>
        <div class="tax-line"><span>Impuestos si vendes en enero de ${later.year}, al mismo precio</span><b>${M(later.diff, { signed: 1 })}</b></div>
        <div class="small faint" style="margin-top:6px">${Math.abs(r.diff - later.diff) < 0.01 ? 'Con lo que tienes apuntado hoy, los impuestos serían los mismos.' : `La diferencia es de ${up(r.diff - later.diff)}.`} El precio puede cambiar mientras tanto, y eso pesa más.</div></div>` : '';
    return `<div class="kpis sim-kpis">
        <div class="kpi"><div class="lbl">Cobrarías</div><div class="val">${M(s.proceeds)}</div><div class="delta muted">${op.fee ? 'con la comisión descontada' : 'sin comisión'}</div></div>
        <div class="kpi"><div class="lbl">${s.real < -0.005 ? 'Perderías' : 'Ganarías'}</div><div class="val ${cls(s.real)}">${M(s.real, { signed: 1 })}</div><div class="delta">${rate(s.real, paid, 'b')}</div></div>
        <div class="kpi"><div class="lbl">Cambio en la Renta de ${y}</div><div class="val">${M(cost, { signed: 1 })}</div><div class="delta muted">${cost > 0.005 ? 'pagas más' : cost < -0.005 ? 'pagas menos' : 'sin cambios'}</div></div>
        <div class="kpi hero"><div class="lbl">Limpio, tras impuestos</div><div class="val ${cls(s.real - r.diff)}">${M(s.real - r.diff, { signed: 1 })}</div><div class="delta muted">${left > p.qty * 1e-6 ? `te quedarían ${qf(+left.toFixed(8))}` : 'cierras la posición'}</div></div>
      </div>
      <p class="tax-sum">${taxLine}${saved}</p>
      <p class="hint">Por tus inversiones de ${y} ahora te saldría ${due(r.before)}; con esta venta, ${due(r.after)}.</p>
      ${notes.join('')}
      ${wait}
      <details class="sim-lots" ${s.matches.length > 6 ? '' : 'open'}><summary>De qué compras sale (${s.matches.length})</summary>
      <p class="hint">Hacienda considera que vendes primero lo que compraste primero.</p>
      <div class="table-wrap"><table><thead><tr><th>Comprado el</th><th class="num">Cantidad</th><th class="num">Te costó</th><th class="num">Resultado</th></tr></thead><tbody>
        ${s.matches.map((m) => { const g = s.proceeds * m.qty / s.qty - m.cost; return `<tr><td>${fd(m.buyDate)}${m.washAdj > 0.005 ? ` <span class="pill warn" title="Incluye ${esc(money(m.washAdj))} de una pérdida aplazada">2M</span>` : ''}</td><td class="num">${qf(+m.qty.toFixed(8))}</td><td class="num">${M(m.cost)}</td><td class="num ${cls(g)}">${M(g, { signed: 1 })}</td></tr>`; }).join('')}
      </tbody></table></div></details>
      <p class="disclaimer">Estimación con las mismas reglas que Fiscalidad y solo con lo que tienes apuntado. No es una recomendación de vender ni de esperar.</p>`;
  }

  /* ===================== VISTA: OPERACIONES ===================== */
  function opsTable(ops, compact) {
    if (!ops.length) return '<div class="empty">No hay operaciones.</div>';
    const saleMap = new Map(S.result.sales.map((s) => [s.opId, s]));
    const divMap = new Map(S.result.dividends.map((d) => [d.opId, d]));
    const rows = ops.map((o) => {
      const a = assetById(o.assetId) || { ticker: '?', currency: 'EUR' };
      let detail = '', amount = '', result = '';
      if (o.type === 'buy' || o.type === 'sell') {
        detail = `${qf(o.qty)} × ${cur(o.price, a.currency)}`;
        const eur = FIFO.toEur(o.qty * o.price, o.fx);
        amount = o.type === 'buy' ? M(-(eur + (o.fee || 0) + (o.tax || 0))) : M(eur - (o.fee || 0) - (o.tax || 0));
        const s = saleMap.get(o.id);
        if (s) result = `<span class="${cls(s.computable)}">${M(s.computable, { signed: 1 })}</span>${s.deferred > 0.005 ? ' <span class="pill warn" title="Pérdida diferida por la regla de los dos meses">2M</span>' : ''}${rate(s.computable, s.cost)}`;
      } else if (o.type === 'dividend') {
        const d = divMap.get(o.id);
        detail = `Bruto ${cur(o.amount, a.currency)}`;
        amount = d ? M(d.net) : '';
      } else if (o.type === 'split') {
        detail = `Ratio ${qf(o.ratio)} : 1`;
      } else if (o.type === 'transfer') {
        const from = assetById(o.assetId) || { ticker: '?' }, to = assetById(o.toAssetId) || { ticker: '?' };
        detail = `${qf(o.qty)} ${esc(from.ticker)} → ${qf(o.qtyIn)} ${esc(to.ticker)}`;
        amount = o.amount ? `<span class="faint">${M(o.amount)}</span>` : '';
        result = '<span class="pill transfer" title="Los traspasos entre fondos no tributan">No tributa</span>';
      } else if (o.type === 'adjust') {
        detail = `${o.qty > 0 ? '+' : ''}${qf(o.qty)} uds.`;
      }
      if (o.feeQty) detail += ` <span class="faint small" title="Comisión cobrada en unidades">−${qf(o.feeQty)}</span>`;
      return `<tr class="click" data-op="${o.id}">
        <td>${fd(o.date)}</td>
        <td><div class="tk">${badge(a)}<div><div class="tk-name">${esc(a.ticker)}</div>${compact ? '' : `<div class="tk-sub">${esc(o.broker || a.name || '')}</div>`}</div></div></td>
        <td><span class="pill ${o.type}">${TYPE_LABEL[o.type]}</span></td>
        <td class="num">${detail}</td>
        <td class="num hide-m">${o.fee || o.tax ? M((o.fee || 0) + (o.tax || 0)) : '—'}</td>
        <td class="num">${amount}</td>
        <td class="num">${result}</td>
      </tr>`;
    }).join('');
    return `<div class="table-wrap"><table><thead><tr><th>Fecha</th><th>Activo</th><th>Tipo</th><th class="num">Detalle</th><th class="num hide-m">Gastos</th><th class="num">Importe €</th><th class="num">Resultado</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  /** Filtros de selección múltiple: {clave: {todos, varios, opciones: [[valor, etiqueta, detalle]]}} */
  function opsFilterDefs() {
    const count = (fn) => { const m = {}; S.data.ops.forEach((o) => new Set(fn(o)).forEach((k) => { if (k) m[k] = (m[k] || 0) + 1; })); return m; };
    const nA = count((o) => [o.assetId, o.toAssetId]), nT = count((o) => [o.type]), nY = count((o) => [o.date.slice(0, 4)]);
    const assets = S.data.assets.slice().sort((a, b) => a.ticker.localeCompare(b.ticker));
    return {
      asset: { all: 'Activos', many: 'activos', search: true, options: assets.map((a) => [a.id, a.ticker, a.name && a.name !== a.ticker ? a.name : '', nA[a.id] || 0]) },
      type: { all: 'Tipos', many: 'tipos', options: Object.entries(TYPE_LABEL).filter(([k]) => nT[k]).map(([k, v]) => [k, v, '', nT[k]]) },
      year: { all: 'Años', many: 'años', options: Object.keys(nY).sort().reverse().map((y) => [y, y, '', nY[y]]) },
    };
  }

  function filteredOps() {
    const f = S.ui.opsFilter, q = f.q.trim().toLowerCase();
    return FIFO.sortOps(S.data.ops).reverse().filter((o) => {
      if (f.asset.length && !f.asset.includes(o.assetId) && !f.asset.includes(o.toAssetId)) return false; // los traspasos salen por origen y por destino
      if (f.type.length && !f.type.includes(o.type)) return false;
      if (f.year.length && !f.year.includes(o.date.slice(0, 4))) return false;
      if (!q) return true;
      const a = assetById(o.assetId) || {}, to = assetById(o.toAssetId) || {};
      return [a.ticker, a.name, a.isin, to.ticker, to.name, to.isin, o.broker, o.notes].join(' ').toLowerCase().includes(q);
    });
  }

  function multiLabel(def, sel) {
    if (!sel.length) return def.all;
    const names = def.options.filter(([v]) => sel.includes(v)).map(([, l]) => l);
    return names.length === 1 ? names[0] : `${names.length} ${def.many}`;
  }

  function multiSelect(key, def) {
    const sel = S.ui.opsFilter[key];
    return `<div class="multi" data-multi="${key}">
      <button type="button" class="multi-btn ${sel.length ? 'on' : ''}" aria-haspopup="true" aria-expanded="false"><span>${esc(multiLabel(def, sel))}</span></button>
      <div class="multi-panel hidden">
        ${def.search ? '<input type="search" class="multi-q" placeholder="Buscar activo…" aria-label="Buscar activo">' : ''}
        <div class="multi-list">${def.options.map(([v, l, sub, n]) => `<label class="multi-opt" data-text="${esc((l + ' ' + sub).toLowerCase())}">
          <input type="checkbox" value="${esc(v)}" ${sel.includes(v) ? 'checked' : ''}><span class="multi-name"><b>${esc(l)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span><span class="faint small">${n}</span></label>`).join('')}
          <p class="multi-none faint small hidden">Sin resultados</p></div>
        <div class="multi-foot"><button type="button" class="link" data-clear>Quitar selección</button><button type="button" class="btn primary sm" data-close>Listo</button></div>
      </div>
    </div>`;
  }
  function closeMulti() {
    $$('.multi-panel:not(.hidden)').forEach((p) => { p.classList.add('hidden'); $('.multi-btn', p.parentElement).setAttribute('aria-expanded', 'false'); });
  }

  const opsCountText = (n) => `${n} ${n === 1 ? 'operación' : 'operaciones'}`;
  const opsTabs = () => `<div class="toolbar"><div class="seg" id="opsTabs">${[['', 'Inversiones'], ['props', 'Cuentas de fondeo']].map(([k, l]) => `<button data-tab="${k}" class="${(S.ui.opsTab || '') === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>`;
  const PROP_LABEL = { pay: 'Pago', fee: 'Gasto', refund: 'Devolución' };
  /** Pagos de empresas de fondeo (prop firms), con las cuotas de las pruebas y otros gastos. */
  function viewProps() {
    const all = S.result.props, years = [...new Set([thisYear(), ...all.map((x) => x.year)])].sort((a, b) => b - a);
    if (S.ui.propYear === undefined || (S.ui.propYear && !years.includes(+S.ui.propYear))) S.ui.propYear = String(thisYear());
    const y = S.ui.propYear, list = all.filter((x) => !y || x.year === +y).reverse(), p = FIFO.propReport(list);
    const buttons = `<button class="btn primary sm" data-prop-new="pay">Añadir pago</button><button class="btn ghost sm" data-prop-new="fee">Añadir gasto</button>`;
    if (!all.length) return `${opsTabs()}<div class="card empty"><h3>Aquí irán los pagos de tus cuentas de fondeo</h3>
      <p>Apunta lo que te pague cada empresa de trading y lo que te cuesten las pruebas. Verás lo ganado por año y se añadirá solo a Fiscalidad.</p>
      <div class="row gap" style="justify-content:center;flex-wrap:wrap;margin-top:14px">${buttons}</div></div>`;
    return `${opsTabs()}
    <div class="kpis">
      <div class="kpi hero"><div class="lbl">Ganado ${y ? 'en ' + y : 'en total'}</div><div class="val ${cls(p.cash)}">${M(p.cash, { signed: 1 })}</div><div class="delta muted">antes de impuestos</div></div>
      <div class="kpi"><div class="lbl">Pagos recibidos</div><div class="val">${M(p.paid + p.refunds)}</div><div class="delta muted">${p.refunds ? `${M(p.refunds)} son cuotas devueltas` : `${list.filter((x) => x.kind === 'pay').length} pagos`}</div></div>
      <div class="kpi"><div class="lbl">Cuotas y gastos</div><div class="val">${M(p.fees)}</div><div class="delta muted">${p.wh ? `y ${M(p.wh)} retenidos` : `${list.filter((x) => x.kind === 'fee').length} gastos`}</div></div>
    </div>
    <div class="card">
      <div class="toolbar">${yearSeg('propYears', years, y, ['', 'Todo'])}<span class="grow"></span>${buttons}</div>
      ${list.length ? `<div class="table-wrap"><table class="gains-table"><thead><tr><th>Fecha</th><th>Tipo</th><th>Empresa</th><th class="num">Importe</th><th class="num">Retención</th><th>Hacienda</th><th class="hide-m">Notas</th></tr></thead>
        <tbody>${list.map((x) => { const v = x.kind === 'fee' ? -x.amount : x.amount; return `<tr class="click" data-prop="${x.id}"><td>${fd(x.date)}</td><td><span class="pill ${x.kind === 'fee' ? 'sell' : 'dividend'}">${PROP_LABEL[x.kind]}</span></td><td><b>${esc(x.firm || '—')}</b></td>
          <td class="num ${cls(v)}">${M(v, { signed: 1 })}</td><td class="num">${x.wh ? M(x.wh) : '—'}</td><td class="small muted">${x.kind === 'pay' ? 'Ingreso' : x.ded ? (x.kind === 'fee' ? 'Se resta' : 'Ingreso') : 'No cuenta'}</td><td class="hide-m small muted">${esc(x.notes || '')}</td></tr>`; }).join('')}</tbody></table></div>` : `<div class="empty">Nada apuntado en ${y}.</div>`}
    </div>`;
  }
  function bindProps() {
    bindYears('propYears', (v) => { S.ui.propYear = v; render(); });
    $$('[data-prop-new]').forEach((b) => b.addEventListener('click', () => openProp(null, b.dataset.propNew)));
    $$('[data-prop]').forEach((tr) => tr.addEventListener('click', () => openProp(S.data.props.find((x) => x.id === tr.dataset.prop))));
  }
  function openProp(item, kind) {
    const o = item || { kind: kind || 'pay', date: today() };
    const last = S.result.props[S.result.props.length - 1], firms = [...new Set(S.result.props.map((x) => x.firm).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const firm = item ? o.firm || '' : (last && last.firm) || '';
    const d = modal(`<header class="modal-head"><h2>${item ? 'Editar' : 'Cuenta de fondeo'}</h2><button class="icon-btn" data-close>✕</button></header>
      <form id="propForm" class="stack">
        <div class="grid2">
          <label class="field"><span>Qué es</span><select name="kind"><option value="pay">Pago recibido</option><option value="fee">Gasto o cuota</option><option value="refund">Cuota devuelta</option></select></label>
          <label class="field"><span>Fecha</span><input type="date" name="date" value="${esc(o.date)}" required></label>
        </div>
        <div class="grid2">
          <label class="field"><span>Empresa</span>${firms.length ? `<select name="firmSel">${firms.map((x) => `<option value="${esc(x)}">${esc(x)}</option>`).join('')}<option value="">Otra…</option></select>` : ''}
            <input name="firm" autocomplete="off" placeholder="Nombre" aria-label="Nombre de la empresa"></label>
          <label class="field"><span>Importe (€)</span><input name="amount" inputmode="decimal" autocomplete="off" value="${toInput(o.amount)}" placeholder="0,00"></label>
        </div>
        <p class="hint" data-kind="pay">Pon lo que te pagan antes de comisiones y retenciones. Si cobras en dólares o en cripto, su valor en euros ese día.</p>
        <label class="field" data-kind="pay"><span>Retención de IRPF (€) <em>(solo si te la descuentan)</em></span><input name="wh" inputmode="decimal" autocomplete="off" value="${toInput(o.wh || '')}" placeholder="0: las empresas extranjeras no suelen retener"></label>
        <label class="check" data-kind="fee refund"><input type="checkbox" name="ded" ${o.ded ? 'checked' : ''}> <span id="propDed"></span></label>
        <label class="field"><span>Notas</span><input name="notes" autocomplete="off" value="${esc(o.notes || '')}"></label>
        <footer class="modal-foot">${item ? '<button type="button" class="btn danger ghost" id="propDel">Eliminar</button>' : ''}<span class="grow"></span>
          <button type="button" class="btn ghost" data-close>Cancelar</button><button class="btn primary">Guardar</button></footer>
      </form>`);
    const f = $('#propForm', d);
    f.kind.value = o.kind;
    if (f.firmSel) f.firmSel.value = firms.includes(firm) ? firm : '';
    f.firm.value = firms.includes(firm) ? '' : firm;
    const paint = () => {
      $$('[data-kind]', f).forEach((el) => el.classList.toggle('hidden', !el.dataset.kind.split(' ').includes(f.kind.value)));
      $('#propDed', f).textContent = f.kind.value === 'fee' ? 'Restarlo en Hacienda. Márcalo solo si estás dado de alta en la actividad y tienes factura.' : 'La cuota la había restado en Hacienda, así que la devolución cuenta como ingreso.';
      if (f.firmSel) f.firm.classList.toggle('hidden', !!f.firmSel.value);
    };
    f.kind.addEventListener('change', paint);
    if (f.firmSel) f.firmSel.addEventListener('change', () => { paint(); if (!f.firmSel.value) f.firm.focus(); });
    paint();
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const kind = f.kind.value, amount = pnEur(f.amount.value), wh = kind === 'pay' ? pnEur(f.wh.value) || 0 : 0;
      if (!f.date.value) return toast('Indica la fecha.', true);
      if (!(amount > 0)) return toast('Escribe el importe, sin signo.', true);
      if (wh < 0 || wh > amount) return toast('La retención no puede ser mayor que el pago.', true);
      const row = { id: item ? item.id : uid(), date: f.date.value, kind, firm: (f.firmSel && f.firmSel.value) || f.firm.value.trim(), amount, wh, ded: kind !== 'pay' && f.ded.checked, notes: f.notes.value.trim() };
      const list = S.data.props || (S.data.props = []);
      if (item) list[list.findIndex((x) => x.id === item.id)] = row; else list.push(row);
      if (S.ui.propYear) S.ui.propYear = row.date.slice(0, 4);
      closeModal(); commit(); toast('Guardado');
    });
    const del = $('#propDel', d);
    if (del) del.addEventListener('click', async () => {
      closeModal();
      if (await confirmBox('Eliminar', `<p>¿Eliminar ${o.kind === 'pay' ? 'el pago' : o.kind === 'fee' ? 'el gasto' : 'la devolución'} de ${M(o.amount)} del ${fd(o.date)}?</p>`, 'Eliminar', true)) {
        S.data.props = S.data.props.filter((x) => x.id !== o.id); commit(); toast('Eliminado');
      }
    });
  }

  function viewOperaciones() {
    if (S.ui.opsTab === 'props') return viewProps();
    const f = S.ui.opsFilter, defs = opsFilterDefs();
    for (const k of Object.keys(defs)) f[k] = f[k].filter((v) => defs[k].options.some(([o]) => o === v)); // activos ya borrados
    const ops = filteredOps();
    return `${opsTabs()}<div class="card">
      <div class="toolbar">
        <input type="search" id="fQ" placeholder="Buscar ticker, nombre, notas…" value="${esc(f.q)}">
        ${Object.entries(defs).map(([k, d]) => multiSelect(k, d)).join('')}
        <button type="button" class="link" id="fClear">Limpiar filtros</button>
        <span class="grow"></span>
        <span class="faint small" id="opsCount">${opsCountText(ops.length)}</span>
        <button class="btn ghost sm" data-act="import">Importar CSV</button>
      </div>
      <div id="opsList">${opsTable(ops, false)}</div>
    </div>`;
  }
  afterRender.operaciones = () => {
    $$('#opsTabs button').forEach((b) => b.addEventListener('click', () => { S.ui.opsTab = b.dataset.tab; render(); }));
    if (S.ui.opsTab === 'props') { bindProps(); return; }
    const f = S.ui.opsFilter, defs = opsFilterDefs();
    // Solo se repinta la tabla: el desplegable sigue abierto y el buscador no pierde el cursor
    const update = () => {
      const ops = filteredOps();
      $('#opsList').innerHTML = opsTable(ops, false);
      $('#opsCount').textContent = opsCountText(ops.length);
      $$('.multi').forEach((m) => {
        const k = m.dataset.multi, b = $('.multi-btn', m);
        $('span', b).textContent = multiLabel(defs[k], f[k]);
        b.classList.toggle('on', f[k].length > 0);
        $('[data-clear]', m).classList.toggle('hidden', !f[k].length);
      });
      $('#fClear').classList.toggle('hidden', !(f.q || f.asset.length || f.type.length || f.year.length));
    };
    $('#fQ').addEventListener('input', (e) => { f.q = e.target.value; update(); });
    $('#fClear').addEventListener('click', () => { Object.assign(f, { q: '', asset: [], type: [], year: [] }); render(); });
    $$('.multi').forEach((m) => {
      const k = m.dataset.multi, panel = $('.multi-panel', m), btn = $('.multi-btn', m), boxes = $$('input[type=checkbox]', m), q = $('.multi-q', m);
      const find = () => {
        const t = q.value.trim().toLowerCase(); let n = 0;
        $$('.multi-opt', m).forEach((o) => { const ok = o.dataset.text.includes(t); o.classList.toggle('hidden', !ok); if (ok) n++; });
        $('.multi-none', m).classList.toggle('hidden', n > 0);
      };
      btn.addEventListener('click', () => {
        const open = panel.classList.contains('hidden');
        closeMulti();
        if (!open) return;
        panel.classList.remove('hidden'); btn.setAttribute('aria-expanded', 'true');
        panel.style.left = '0px';
        const r = panel.getBoundingClientRect(), max = document.documentElement.clientWidth - 12;
        if (r.right > max) panel.style.left = `${Math.max(12 - r.left, max - r.right)}px`;
        if (q) { q.value = ''; find(); if (matchMedia('(hover: hover)').matches) q.focus(); } // en móvil no se abre el teclado solo
      });
      if (q) q.addEventListener('input', find);
      boxes.forEach((b) => b.addEventListener('change', () => { f[k] = boxes.filter((x) => x.checked).map((x) => x.value); update(); }));
      $('[data-clear]', m).addEventListener('click', () => { boxes.forEach((b) => (b.checked = false)); f[k] = []; update(); });
      $('[data-close]', m).addEventListener('click', () => { closeMulti(); btn.focus(); });
    });
    update();
  };

  /* ===================== VISTA: FISCALIDAD ===================== */
  const TAX_GROUP = (t) => (t === 'Cripto' ? 'Monedas virtuales' : t === 'Fondo' ? 'Fondos de inversión' : t === 'ETC' ? 'ETC (oro y materias primas)' : 'Acciones y ETF');
  const taxToolbar = (years, y) => `<div class="toolbar">
      ${yearSeg('yearSeg', years, y, ['all', 'Todo'])}
      <span class="grow"></span>
      ${y === 'all' ? '' : `<button class="btn primary sm" id="taxDoc">Informe para la Renta ${y}</button>`}
      <button class="btn ghost sm" id="taxCsv">Exportar CSV ${y === 'all' ? 'de todo' : y}</button>
      <button class="btn ghost sm" onclick="window.print()">Imprimir</button>
    </div>`;
  /** Suma de todos los años. La cuota es la suma de cada declaración, no la de un único año con todo junto. */
  function taxTotal() {
    const all = Object.values(S.tax).sort((a, b) => a.year - b.year);
    const t = { pending: all.length ? all[all.length - 1].pending : [] };
    for (const k of ['salesCount', 'divCount', 'gains', 'losses', 'netGains', 'gp', 'etc', 'divGross', 'divFees', 'whES', 'ddi', 'compCurrent', 'compPrev', 'base', 'cuota', 'result', 'total']) t[k] = all.reduce((s, r) => s + r[k], 0);
    const props = all.filter((r) => r.prop).map((r) => r.prop);
    t.prop = props.length ? Object.fromEntries(Object.keys(props[0]).map((k) => [k, props.reduce((s, p) => s + p[k], 0)])) : null;
    return t;
  }
  /** Lo ganado o perdido en el año elegido ('all' = todos), con las cifras de Hacienda. Cuentan siempre todos los brókeres (no mira los elegidos para Resumen). */
  function resultCard(y) {
    const r = y === 'all' ? taxTotal() : S.tax[y], g = gains(y === 'all' ? '' : String(y));
    const div = r.divGross - r.divFees, res = r.netGains + div;
    const part = (label, value, color) => `<div><dt>${label}</dt><dd class="${color}">${value}</dd></div>`;
    // Por qué puede no coincidir con lo ganado que sale en Posiciones
    const why = [Math.abs(g.tax - (g.total - g.div)) > 0.005 && 'la regla de los dos meses, que cambia de fecha parte de las pérdidas', Math.abs(div - g.div) > 0.005 && 'los impuestos que ya te quitaron de los dividendos'].filter(Boolean);
    return `<div class="card res-card"><div class="card-head"><h3>${y === 'all' ? 'Resultado de todos los años' : `Resultado de ${y}${y === thisYear() ? ' <span class="pill">en curso</span>' : ''}`}<span class="sub">Lo ${res < -0.005 ? 'perdido' : 'ganado'} antes de impuestos. Cuentan siempre todos tus brókeres.</span></h3></div>
      <div class="gains-row"><div class="gains-total ${cls(res)}">${M(res, { signed: 1 })}</div>
        <dl class="res-sum"><i>=</i>${part('Ganancias', M(r.gains), cls(r.gains))}<i>−</i>${part('Pérdidas computables', M(-r.losses), cls(r.losses))}${r.divCount ? `<i>+</i>${part(r.divFees > 0.005 ? 'Dividendos menos gastos' : 'Dividendos', M(div), div > 0.005 ? 'inc' : cls(div))}` : ''}</dl></div>
      ${why.length ? `<p class="hint">En Posiciones sale ${M(g.total, { signed: 1 })}. La diferencia es por ${why.join(', y por ')}. Para la Renta vale la cifra de aquí.</p>` : ''}
      ${r.prop ? `<p class="hint">Aparte, con las cuentas de fondeo: ${M(r.prop.cash, { signed: 1 })} (lo cobrado menos cuotas y gastos).</p>` : ''}
    </div>`;
  }
  /** Las cuatro tarjetas de arriba, iguales en un año y en «Todo»: primero la Renta, como la tarjeta principal del resto de pestañas. */
  function taxKpis(r, title, sales, losses) {
    const tile = (label, v, c, icon, text) => `<div class="kpi ${c ? 'with-ic' : ''}">${c ? `<span class="k-ic"><i class="ic ${icon}"></i></span>` : ''}<div class="lbl">${label}</div><div class="val ${c}">${M(v)}</div><div class="delta muted">${text}</div></div>`;
    const back = r.total < -0.005;
    return `<div class="kpis tax-kpis">
      <div class="kpi hero"><div class="lbl">${title}</div><div class="val">${M(r.total)}</div><div class="delta ${back ? 'pos' : 'muted'}">${r.prop ? `inversiones ${M(r.result)} · fondeo ${M(r.prop.result)}` : back ? 'a devolver' : r.total > 0.005 ? 'a pagar (parte del ahorro)' : 'nada que pagar'}</div></div>
      ${tile('Ganancias', r.gains, cls(r.gains), 'ic-up', sales)}
      ${tile('Pérdidas computables', r.losses, cls(r.losses), 'ic-down', losses)}
      ${r.divCount ? tile('Dividendos brutos', r.divGross, 'inc', 'ic-wallet', `${r.divCount} ${r.divCount === 1 ? 'cobro' : 'cobros'}`) : ''}
    </div>`;
  }
  function viewFiscalAll(years) {
    const t = taxTotal(), rows = years.slice().reverse().map((y) => S.tax[y]);
    const pend = t.pending.reduce((s, p) => s + p.amount, 0);
    const groups = {};
    S.result.sales.forEach((s) => { const k = TAX_GROUP(s.assetType), g = groups[k] || (groups[k] = {}); g[s.year] = (g[s.year] || 0) + s.computable; });
    const comp = (r) => r.compCurrent + r.compPrev, ded = (r) => r.whES + r.ddi;
    const cols = [
      ['Ventas', (r) => r.salesCount], ['Ganancias', (r) => M(r.gains), (r) => cls(r.gains)], ['Pérdidas', (r) => M(r.losses), (r) => cls(r.losses)],
      ['Saldo', (r) => `<b>${M(r.netGains, { signed: 1 })}</b>`, (r) => cls(r.netGains)],
      t.divCount && ['Dividendos', (r) => M(r.divGross), (r) => (r.divGross > 0.005 ? 'inc' : '')],
      comp(t) > 0.005 && ['Pérdidas aplicadas', (r) => (comp(r) ? M(-comp(r)) : '—')],
      ['Base del ahorro', (r) => M(r.base)], ['Cuota', (r) => M(r.cuota)],
      ded(t) > 0.005 && ['Retenciones y deducción', (r) => (ded(r) ? M(-ded(r)) : '—')],
      t.prop && ['Fondeo, neto', (r) => (r.prop ? M(r.prop.net, { signed: 1 }) : '—')],
      t.prop && ['Impuesto del fondeo', (r) => (r.prop ? M(r.prop.result) : '—')],
      ['Renta', (r) => `<b>${M(r.total)}</b>`],
    ].filter(Boolean);
    const cells = (r, tag) => cols.map(([, f, c]) => `<${tag} class="num ${c ? c(r) : ''}">${f(r)}</${tag}>`).join('');
    const gs = Object.entries(groups);
    return `${taxToolbar(years, 'all')}
    ${resultCard('all')}
    ${taxKpis(t, 'Renta estimada, suma de años', `${t.salesCount} ventas en total`, pend > 0.005 ? `${M(pend)} aún por compensar` : 'nada por compensar')}
    <div class="card" style="margin-bottom:16px"><div class="card-head"><h3>Año por año<span class="sub">Haz clic en un año para ver su detalle</span></h3></div>
      <div class="table-wrap"><table class="gains-table"><thead><tr><th>Año</th>${cols.map(([h]) => `<th class="num">${h}</th>`).join('')}</tr></thead>
        <tbody>${rows.map((r) => `<tr class="click" data-year-row="${r.year}"><td><b>${r.year}</b>${r.year === thisYear() ? ' <span class="pill">en curso</span>' : ''}</td>${cells(r, 'td')}</tr>`).join('')}</tbody>
        <tfoot><tr><th>Total</th>${cells(t, 'th')}</tr></tfoot></table></div>
      ${pend > 0.005 ? `<div class="alert info" style="margin-top:12px"><span class="ico">i</span><div>Pérdidas que aún puedes compensar: ${t.pending.map((p) => `${M(p.amount)} de ${p.year} (hasta ${p.expires})`).join(', ')}.</div></div>` : ''}
      <p class="disclaimer">Cada año se declara por separado: la renta total es la suma de cada año, no un cálculo con todo junto. Estimación orientativa de la parte del ahorro.</p>
    </div>
    ${gs.length ? `<div class="card"><div class="card-head"><h3>Saldo por tipo de inversión</h3></div>
      <div class="table-wrap"><table class="gains-table"><thead><tr><th>Tipo</th>${rows.map((r) => `<th class="num">${r.year}</th>`).join('')}<th class="num">Total</th></tr></thead>
        <tbody>${gs.map(([k, g]) => { const v = Object.values(g).reduce((a, b) => a + b, 0); return `<tr><td>${k}</td>${rows.map((r) => (g[r.year] === undefined ? '<td class="num faint">—</td>' : `<td class="num ${cls(g[r.year])}">${M(g[r.year], { signed: 1 })}</td>`)).join('')}<td class="num ${cls(v)}"><b>${M(v, { signed: 1 })}</b></td></tr>`; }).join('')}</tbody></table></div></div>` : ''}`;
  }

  /* ---------------- Informe para la Renta ---------------- */
  const BOXES_YEAR = 2025; // modelo 100 aprobado por la Orden HAC/277/2026 (BOE de 27/03/2026)
  function viewRenta(y, r) {
    const b = FIFO.taxBoxes(S.result, y);
    const sales = S.result.sales.filter((s) => s.year === y), divs = S.result.dividends.filter((d) => d.year === y);
    const transfers = (S.result.transfers || []).filter((t) => +t.date.slice(0, 4) === y);
    const pr = r.prop, props = S.result.props.filter((x) => x.year === y);
    const box = (n) => `<span class="box">${n}</span>`;
    const sum = (rows, k) => rows.reduce((t, x) => t + x[k], 0);
    const opt = (v) => (v > 0.005 ? M(v) : '—');
    const who = (x) => `<b>${esc(x.name || x.ticker)}</b>${x.name && x.name !== x.ticker ? ` <span class="faint small">${esc(x.ticker)}</span>` : ''}${x.isin ? `<div class="faint small">${esc(x.isin)}</div>` : ''}${x.late ? '<div class="small warn-text">Con pérdida aplazada: ponla en un alta aparte</div>' : ''}`;
    /** Tabla de un apartado: cols = [título, casilla, valor, color]; foot = casillas con la suma */
    const up = (k) => (x) => (x[k] > 0.005 ? 'pos' : ''), down = (k) => (x) => (x[k] > 0.005 ? 'neg' : '');
    const table = (rows, first, cols, foot) => `<div class="table-wrap"><table class="gains-table"><thead><tr><th>${first}</th><th class="num">Ventas</th>${cols.map(([h, n]) => `<th class="num">${h}${n ? `<br>${box(n)}` : ''}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((x) => `<tr><td>${who(x)}</td><td class="num">${x.n}</td>${cols.map((c) => `<td class="num ${c[3] ? c[3](x) : ''}">${c[2](x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      ${foot ? `<div class="box-sums">${foot.map(([n, l, v]) => `<div>${box(n)} <span class="muted">${l}</span> <b class="${v > 0.005 ? (l.includes('pérdidas') ? 'neg' : 'pos') : ''}">${M(v)}</b></div>`).join('')}</div>` : ''}`;
    const card = (title, where, body, note) => `<div class="card"><div class="card-head"><h3>${title}<span class="sub">${where}</span></h3></div>${body}${note ? `<p class="hint">${note}</p>` : ''}</div>`;
    const old = (rows) => { const v = sum(rows, 'oldLoss'); return v > 0.005 ? ` La adquisición incluye ${M(v)} de pérdidas que quedaron aplazadas antes: por eso puede no coincidir con la de tu bróker.` : ''; };
    const F2 = 'Ganancias y pérdidas patrimoniales → transmisiones de elementos patrimoniales → ';
    const std = (a, c, g, p, q) => [['Transmisión', a, (x) => M(x.sold)], ['Adquisición', c, (x) => M(x.cost)], ['Ganancia', g, (x) => opt(x.gain), up('gain')], ['Pérdida', p, (x) => opt(x.loss), down('loss')], ['Pérdida que cuenta este año', q, (x) => opt(x.lossNow), down('lossNow')]];
    const NIF = 'Pide también el NIF del fondo: suele venir en tus datos fiscales; si no, te lo da tu bróker.';
    const out = [];
    if (b.cripto.length) out.push(card('Criptomonedas', F2 + 'monedas virtuales', table(b.cripto, `Moneda ${box('1802')}`,
      [['Transmisión', '1804', (x) => M(x.sold)], ['Adquisición', '1806', (x) => M(x.cost)], ['Ganancia', '1812', (x) => opt(x.gain), up('gain')], ['Pérdida', '1808', (x) => opt(x.lossNow), down('lossNow')]],
      [['1814', 'Suma de ganancias', sum(b.cripto, 'gain')], ['1813', 'Suma de pérdidas', sum(b.cripto, 'lossNow')]]),
      `En el tipo de contraprestación ${box('1803')} elige dinero (euros). Las ventas con ganancia y con pérdida de cada moneda van en líneas separadas; el detalle de cada venta está al final. Suele faltar en los datos fiscales: revísalo.`));
    if (b.acciones.length) out.push(card('Acciones', F2 + 'acciones negociadas', table(b.acciones, `Empresa ${box('0327')}`, std('0328', '0331', '0332', '0337', '0338'),
      [['0339', 'Suma de ganancias', sum(b.acciones, 'gain')], ['0340', 'Suma de pérdidas', sum(b.acciones, 'lossNow')]]), `Si alguna es una SOCIMI española, va en el apartado de fondos.${old(b.acciones)}`));
    if (b.etf.length) out.push(card('ETF', F2 + 'instituciones de inversión colectiva del artículo 75.3.j) (fondos cotizados)', table(b.etf, `ETF ${box('2226')}`, std('2227', '2229', '2230', '2233', '2234'),
      [['2235', 'Suma de ganancias', sum(b.etf, 'gain')], ['2236', 'Suma de pérdidas', sum(b.etf, 'lossNow')]]), NIF.replace('NIF', `NIF ${box('2225')}`) + old(b.etf)));
    if (b.fondos.length) out.push(card('Fondos de inversión', F2 + 'instituciones de inversión colectiva', table(b.fondos, 'Fondo', std('0312', '0315', '0316', '0321', '0322'),
      [['0324', 'Suma de ganancias', sum(b.fondos, 'gain')], ['0325', 'Suma de pérdidas', sum(b.fondos, 'lossNow')]]), NIF.replace('NIF', `NIF ${box('0311')}`) + ` Si te retuvieron un 19 %, la retención va en ${box('0603')}: cópiala de tus datos fiscales.` + old(b.fondos)));
    if (b.etc.length || divs.length) {
      const etc = sum(b.etc, 'net'), lines = [];
      if (divs.length) lines.push(['0029', 'Dividendos (importe bruto)', r.divGross]);
      if (b.etc.length) lines.push(['0031', 'Venta de ETC: transmisión de otros activos financieros', etc]);
      if (r.divFees > 0.005) lines.push(['0037', 'Gastos de administración y depósito', r.divFees]);
      out.push(card([b.etc.length && 'Oro y otros ETC', divs.length && 'Dividendos'].filter(Boolean).join(' · '),'Rendimientos del capital mobiliario → a integrar en la base del ahorro',
        `<div class="tax-lines">${lines.map(([n, l, v]) => `<div class="tax-line"><span>${box(n)} ${l}</span><b class="${n === '0029' ? 'inc' : n === '0031' ? cls(v) : ''}">${M(v)}</b></div>`).join('')}</div>
        ${b.etc.length ? table(b.etc, 'ETC', [['Transmisión', '', (x) => M(x.sold)], ['Adquisición', '', (x) => M(x.cost)], ['Aplazado', '', (x) => opt(x.deferred)], ['Rendimiento', '', (x) => M(x.net, { signed: 1 }), (x) => cls(x.net)]]) : ''}`,
        b.etc.length ? `Un ETC es un valor de deuda y por eso va aquí y no con las acciones (consulta V0267-25 de Tributos, sobre un ETC de petróleo; aplicarla al oro es una interpretación razonable, no literal). Si tu bróker te retuvo un 19 % al vender, la retención va en ${box('0597')}: la app no la guarda, cópiala de tus datos fiscales.${old(b.etc)}` : ''));
    }
    if (r.whES > 0.005 || r.whOrigin > 0.005) out.push(card('Retenciones de dividendos', 'Lo que ya pagaste',
      `<div class="tax-lines">${r.whES > 0.005 ? `<div class="tax-line"><span>${box('0597')} Retenido en España</span><b>${M(r.whES)}</b></div>` : ''}
      ${r.whOrigin > 0.005 ? `<div class="tax-line"><span>Impuesto pagado en el extranjero</span><b>${M(r.whOrigin)}</b></div><div class="tax-line"><span>${box('0588')} Deducción por doble imposición (estimada)</span><b>${M(r.ddi)}</b></div>` : ''}</div>`));
    if (pr) {
      const row = (n, l, v) => `<div class="tax-line"><span>${box(n)} ${l}</span><b>${M(v)}</b></div>`;
      out.push(card('Cuentas de fondeo', 'Rendimientos de actividades económicas en estimación directa (apartado D1)', `<div class="tax-lines">
        <div class="tax-line"><span>${box('0168')} Modalidad</span><b>S (simplificada)</b></div>
        ${row('0171', 'Ingresos de explotación: los pagos recibidos', pr.paid)}
        ${pr.refundsTax ? row('0178', 'Otros ingresos: cuotas devueltas', pr.refundsTax) : ''}
        ${row('0202', 'Otros servicios exteriores: cuotas y gastos', pr.feesDed)}
        ${row('0222', 'Gastos de difícil justificación (5 %, máximo 2.000 €)', pr.hard)}
        ${row('0224', 'Rendimiento neto', pr.net)}
        ${pr.wh ? row('0599', 'Retenciones de actividades económicas', pr.wh) : ''}</div>
        <div class="table-wrap"><table><thead><tr><th>Fecha</th><th>Tipo</th><th>Empresa</th><th class="num">Importe</th><th class="num">Retención</th></tr></thead><tbody>${props.map((x) => `<tr><td>${fd(x.date)}</td><td>${PROP_LABEL[x.kind]}${x.kind !== 'pay' && !x.ded ? ' <span class="faint small">(no se incluye)</span>' : ''}</td><td>${esc(x.firm || '—')}</td><td class="num">${M(x.amount)}</td><td class="num">${opt(x.wh)}</td></tr>`).join('')}</tbody></table></div>`,
        `Va en la base general, según la consulta vinculante V1722-23 de Tributos. Si presentaste el modelo 130 cada trimestre, lo que pagaste se resta en ${box('0604')}. Se cuenta por la fecha de cobro: para hacerlo así hay que marcar ${box('0169')}. El epígrafe del IAE ${box('0167')} es el de tu alta en Hacienda.`));
    }
    const pend = r.pending.reduce((t, p) => t + p.amount, 0);
    const line = (n, l, v, o) => `<div class="tax-line"><span>${n ? box(n) + ' ' : ''}${l}</span><b class="${o ? cls(v) : ''}">${M(v, o)}</b></div>`;
    const check = card('Para comprobar', 'Renta Web lo calcula solo. Si solo tienes estas inversiones, debería salirte casi igual',
      `<div class="tax-lines">
        ${line(r.gp < 0 ? '0425' : '0424', 'Saldo de ganancias y pérdidas patrimoniales', r.gp, { signed: 1 })}
        ${b.etc.length || divs.length ? line(r.rcm < 0 ? '0430' : '0429', 'Saldo de rendimientos del capital mobiliario', r.rcm, { signed: 1 }) : ''}
        ${r.compCurrent > 0.005 ? line('', 'Compensado entre los dos (máximo 25 %)', -r.compCurrent) : ''}
        ${r.compPrev > 0.005 ? line('', 'Pérdidas de años anteriores aplicadas', -r.compPrev) : ''}
        ${line('0460', 'Base imponible del ahorro', r.base)}
        ${line('', 'Impuesto estimado por estas inversiones', r.cuota)}
        ${pr ? line('', 'Impuesto estimado por las cuentas de fondeo', pr.tax) : ''}
      </div>`, pend > 0.005 ? `Pérdidas que te quedan para los años siguientes: ${r.pending.map((p) => `${M(p.amount)} de ${p.year} (hasta ${p.expires})`).join(', ')}. Comprueba que aparecen en la declaración: si no, no podrás usarlas.` : 'Los intereses de cuentas no están en la app: súmalos aparte.');
    const alerts = [];
    if (today() < `${y + 1}-03-01`) alerts.push(['warn', '!', `${y === thisYear() ? `El año ${y} aún no ha terminado: esto es un borrador. ` : ''}Genera el informe definitivo a partir del 1 de marzo de ${y + 1}: si recompras algo en los dos meses siguientes a venderlo con pérdidas, esa pérdida se aplaza.`]);
    if (y !== BOXES_YEAR) alerts.push(['info', 'i', `Los números de casilla son los de la Renta ${BOXES_YEAR}, el modelo con el que se hizo esta app. En la de ${y} pueden ser otros: guíate por el nombre del apartado.`]);
    const saleRows = sales.map((s) => `<tr><td>${fd(s.date)}</td><td><b>${esc(s.ticker)}</b></td><td class="num">${qf(s.qty)}</td><td class="num">${M(s.proceeds)}</td><td class="num">${M(s.cost)}</td><td class="num ${cls(s.gain)}">${M(s.gain, { signed: 1 })}</td><td class="num">${opt(s.deferred)}</td><td class="buy-dates">${(() => { const d = [...new Set(s.matches.map((m) => m.buyDate))].sort(); return d.length > 2 ? `${fd(d[0])} a ${fd(d[d.length - 1])}` : d.map(fd).join(', '); })()}</td></tr>`).join('');
    return `<div class="toolbar">
      <button class="btn ghost sm" id="docBack">← Volver a Fiscalidad</button><span class="grow"></span>
      <button class="btn primary sm" id="docPrint">Guardar en PDF o imprimir</button>
      <button class="btn ghost sm" id="taxCsv">Exportar CSV ${y}</button></div>
    <div class="renta">
      <div class="card"><div class="card-head"><h3 class="renta-title">Informe para la Renta ${y}<span class="sub">Generado el ${fd(today())} · Modelo 100 · ${sales.length} ventas${divs.length ? ` y ${divs.length} dividendos` : ''}</span></h3></div>
        ${alerts.map(([k, i, h]) => `<div class="alert ${k}" style="margin-bottom:8px"><span class="ico">${i}</span><div>${h}</div></div>`).join('')}
        ${out.length ? `<ol class="steps">
          <li>En la web de la Agencia Tributaria, descarga tus <b>datos fiscales</b> de ${y} y compáralos con este informe.</li>
          <li>Abre <b>Renta Web</b> y ve a cada apartado de abajo. Lo que ya esté, compruébalo; lo que falte, añádelo con estos importes.</li>
          <li>Las comisiones ya están incluidas en la transmisión y la adquisición: no las restes otra vez.</li>
          <li>Guarda este informe y los extractos de tus brókers. No hay que enviarlos: solo los necesitas si Hacienda te los pide.</li></ol>`
          : '<p class="muted">Este año no hay ventas ni dividendos: no tienes nada que declarar por lo que hay en la app.</p>'}</div>
      ${out.join('')}
      ${out.length ? check : ''}
      ${transfers.length ? card('Traspasos entre fondos', 'No se declaran', `<p class="muted" style="margin:0">Hiciste ${transfers.length} traspaso${transfers.length > 1 ? 's' : ''} en ${y}. No tributan hasta que vendas: no pongas nada.</p>`) : ''}
      ${sales.length ? `<div class="card renta-annex"><div class="card-head"><h3>Anexo: detalle de las ventas<span class="sub">Por si Hacienda te pide justificarlas</span></h3></div>
        <div class="table-wrap"><table><thead><tr><th>Fecha</th><th>Activo</th><th class="num">Cantidad</th><th class="num">Transmisión</th><th class="num">Adquisición</th><th class="num">Resultado</th><th class="num">Aplazado</th><th>Comprado</th></tr></thead><tbody>${saleRows}</tbody></table></div></div>` : ''}
      <p class="disclaimer">Estimación hecha con las operaciones que has registrado. No sustituye a tus datos fiscales ni a un asesor.</p>
    </div>`;
  }

  /** Explicación en palabras sencillas de cada línea del cálculo, con las cifras del año. */
  function taxWords(y, r, sales) {
    const has = (t) => sales.some((s) => s.assetType === t);
    const list = (a) => (a.length > 1 ? a.slice(0, -1).join(', ') + ' y ' + a[a.length - 1] : a[0] || '');
    const soldG = list([has('Cripto') && 'cripto', sales.some((s) => !['Cripto', 'Fondo', 'ETC', 'ETF'].includes(s.assetType)) && 'acciones', has('ETF') && 'ETF', has('Fondo') && 'fondos'].filter(Boolean));
    const plus = Math.max(r.gp, r.rcm), minus = Math.max(-r.gp, -r.rcm), cap = 0.25 * Math.max(0, plus);
    const first = r.brackets[0], pct0 = (v) => (v * 100).toLocaleString('es-ES', { maximumFractionDigits: 2 }) + ' %';
    /** Aclara por qué lo ganado de verdad no coincide con lo que cuenta para Hacienda este año. */
    const gap = (rows) => {
      const real = rows.reduce((t, x) => t + x.real, 0), tax = rows.reduce((t, x) => t + x.computable, 0);
      if (Math.abs(real - tax) < 0.05) return '';
      return ` En dinero real ${real < 0 ? 'perdiste' : 'ganaste'} ${M(Math.abs(real))}. ${real > tax
        ? `Los ${M(real - tax)} de diferencia son una pérdida anterior que quedó aplazada por recomprar en menos de dos meses y que cuenta ahora.`
        : `Los ${M(tax - real)} de diferencia son una pérdida que aún no puedes usar, por recomprar en menos de dos meses: contará cuando vendas lo recomprado.`}`;
    };
    const end = r.result > 0.005 ? `te saldrían a pagar ${M(r.result)}` : r.result < -0.005 ? `te devolverían ${M(-r.result)}` : 'no tendrías que pagar nada';
    let sum;
    if (!sales.length && !r.divCount) sum = 'Este año no has vendido nada ni has cobrado dividendos: no hay nada que calcular.';
    else if (r.gp < -0.005 && r.rcm > 0.005) sum = `Has perdido ${M(-r.gp)} en el cajón 1 y has ganado ${M(r.rcm)} en el cajón 2. Las pérdidas de un cajón solo pueden tapar una parte de lo ganado en el otro, así que por estas inversiones ${end}.`;
    else if (r.rcm < -0.005 && r.gp > 0.005) sum = `Has ganado ${M(r.gp)} en el cajón 1 y has perdido ${M(-r.rcm)} en el cajón 2. Las pérdidas de un cajón solo pueden tapar una parte de lo ganado en el otro, así que por estas inversiones ${end}.`;
    else if (r.netGains + r.divGross - r.divFees < -0.005) sum = `En conjunto has perdido dinero, así que por estas inversiones ${end}.`;
    else sum = `En conjunto has ganado dinero, y por estas inversiones ${end}.`;
    return {
      sum,
      groups: { 'Monedas virtuales': 'Lo ganado menos lo perdido al vender cripto.', 'Acciones y ETF': 'Lo ganado menos lo perdido al vender acciones y ETF.', 'Fondos de inversión': 'Lo ganado menos lo perdido al vender fondos. Los traspasos no cuentan.' },
      gp: soldG ? `<b>Cajón 1.</b> Lo ganado menos lo perdido al vender ${soldG}.${gap(sales.filter((x) => x.assetType !== 'ETC'))}` : '<b>Cajón 1.</b> No has vendido cripto, acciones, ETF ni fondos.',
      etc: `<b>Cajón 2.</b> Lo ganado menos lo perdido al vender oro u otros ETC. Hacienda los trata como un préstamo, no como una acción.${gap(sales.filter((x) => x.assetType === 'ETC'))}`,
      div: r.divCount ? '<b>Cajón 2.</b> Lo cobrado en dividendos antes de que te quitaran impuestos, menos los gastos.' : '<b>Cajón 2.</b> No has cobrado dividendos.',
      comp: `La parte de lo ganado que tapas con tus pérdidas del otro cajón. ${minus > cap + 0.005 ? `Como mucho puede ser el 25 %: aquí, el 25 % de ${M(plus)}.` : 'Aquí caben enteras, porque no pasan del 25 %.'}`,
      prev: 'Pérdidas que tenías guardadas de otros años y que gastas ahora para pagar menos.',
      base: r.base > 0.005 ? 'La cantidad sobre la que se calcula el impuesto.' : 'La cantidad sobre la que se calcula el impuesto. Es cero: no hay nada por lo que pagar.',
      cuota: r.base > 0.005 ? `El impuesto: el ${pct0(r.avgRate)} de ${M(r.base)}. ${first && first[0] !== Infinity ? `Los primeros ${first[0].toLocaleString('es-ES', { useGrouping: 'always' })} € pagan el ${pct0(first[1])} y lo que pase de ahí, algo más.` : ''}` : 'El impuesto. Sin base, no hay impuesto.',
      ret: `Impuesto que ya te descontaron de los dividendos: se resta para no pagarlo dos veces.${has('ETC') || has('Fondo') ? ' Si también te descontaron algo al vender oro o fondos, aquí no sale: míralo en tus datos fiscales y réstalo.' : ''}`,
      ddi: 'Impuesto que ya pagaste en otro país por dividendos y que Hacienda te descuenta.',
      total: `${r.result > 0.005 ? 'Lo que te saldría a pagar' : r.result < -0.005 ? 'Lo que te devolverían' : 'No pagas nada'} por estas inversiones. No es toda tu Renta: falta tu sueldo y lo demás.`,
    };
  }

  /** Cuentas de fondeo en Fiscalidad: paso a paso y con el sueldo, que decide cuánto se paga. */
  function propTaxCard(y, r) {
    const p = r.prop, known = Object.keys(S.data.settings.otherBase || {}).length > 0;
    const line = (label, value, text, kind) => `<div class="tax-line ${kind || ''}"><span>${label}<small class="why">${text}</small></span><b>${value}</b></div>`;
    const rate = p.net > 0.005 && p.tax > 0.005 ? (p.tax / p.net * 100).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' %' : '';
    const out = p.fees - p.feesDed;
    return `<div class="card" style="margin-bottom:16px"><div class="card-head"><h3>Cuentas de fondeo ${y}<span class="sub">Van aparte de tus inversiones: Hacienda los trata como el trabajo de un profesional</span></h3></div>
      <p class="hint tax-boxes">Estos pagos no van a los cajones 1 y 2. Se suman a tu <b>sueldo</b> y pagan según lo que ganes en total. Las pérdidas de tus inversiones no los tapan.</p>
      <div class="tax-lines">
        ${line('Ingresos', M(p.income), `Lo que te han pagado${p.refundsTax ? ', más las cuotas devueltas que habías restado' : ''}.`)}
        ${line('Gastos que se restan', M(-p.feesDed), out > 0.005 ? `Hay ${M(out)} de gastos que no se restan porque no los has marcado como deducibles.` : 'Cuotas de las pruebas y otros gastos marcados como deducibles.')}
        ${line('Gastos de difícil justificación', M(-p.hard), 'Un 5 % que Hacienda te deja restar sin facturas, con un máximo de 2.000 € al año.')}
        ${line('Rendimiento neto', M(p.net), 'La cantidad que se suma a tu sueldo.')}
        ${line('Impuesto', M(p.tax), rate ? `Lo que sube tu Renta por estos pagos: un ${rate} de lo neto.` : p.tax < -0.005 ? 'Este año has gastado más de lo cobrado: esa pérdida baja lo que pagas por tu sueldo.' : p.net > 0.005 ? 'Con estos ingresos no llegas al mínimo a partir del que se paga.' : 'Sin beneficio, no hay impuesto que pagar por estos pagos.')}
        ${p.wh ? line('Retenciones', M(-p.wh), 'Lo que ya te descontaron al pagarte.') : ''}
        ${line('Resultado', M(p.result), 'Si pagas el modelo 130 cada trimestre, lo pagado se resta de aquí.', 'total')}
      </div>
      <label class="field" style="max-width:340px;margin-top:14px"><span>Tus otros ingresos de ${y} (€)</span><input id="otherBase" inputmode="decimal" autocomplete="off" value="${known ? toInput(p.other) : ''}" placeholder="p. ej. 22000"></label>
      <p class="hint">Pon la «base liquidable general» de tu última Renta (casilla 0505), que es más o menos tu sueldo menos la Seguridad Social y las reducciones.</p>
      ${known ? '' : '<div class="alert warn"><span class="ico">!</span><div>Está calculado como si no tuvieras sueldo ni otros ingresos. Si los tienes, pagarás más: rellena la casilla de arriba.</div></div>'}
      <details class="words"><summary>¿Qué tengo que hacer cuando empiece a cobrar?</summary><dl>
        <dt>Darte de alta</dt><dd>Son ingresos de una actividad profesional: hay que darse de alta en Hacienda (modelo 036) y mirar si te toca pagar autónomos, que depende de si lo haces de forma habitual.</dd>
        <dt>Cada trimestre</dt><dd>Normalmente, el modelo 130: adelantas un 20 % del beneficio, que luego se resta en la Renta.</dd>
        <dt>Facturas</dt><dd>Una por cada pago. A una empresa de otro país suele ir sin IVA; si es de la Unión Europea, hay trámites añadidos.</dd>
        <dt>Antes del primer cobro</dt><dd>Habla con un gestor: son pasos fáciles de hacer mal y las multas cuestan más que la consulta.</dd></dl></details>
      <p class="disclaimer">Según la consulta vinculante V1722-23 de Tributos: rendimiento de actividad económica, en la base general, tanto si la cuenta es simulada como real. Impuesto calculado con una escala orientativa del 19 % al 47 % y el mínimo personal de 5.550 €: cada comunidad tiene la suya. No incluye la cuota de autónomos, que también se resta.</p>
    </div>`;
  }

  function viewFiscal() {
    const years = Object.keys(S.tax).map(Number).filter((y) => hasTax(S.tax[y]) || y === thisYear()).sort((a, b) => b - a);
    if (!years.length) return emptyState_html('Sin datos fiscales', 'Cuando registres ventas o dividendos verás aquí lo que declarar.');
    if (S.ui.taxYear === 'all') return viewFiscalAll(years);
    if (!S.ui.taxYear || !S.tax[S.ui.taxYear]) S.ui.taxYear = years.includes(thisYear()) && hasTax(S.tax[thisYear()]) ? thisYear() : years.find((y) => hasTax(S.tax[y])) || years[0];
    const y = S.ui.taxYear;
    const r = S.tax[y];
    if (S.ui.taxDoc) return viewRenta(y, r);
    const sales = S.result.sales.filter((s) => s.year === y);
    const divs = S.result.dividends.filter((d) => d.year === y);
    const transfers = (S.result.transfers || []).filter((t) => +t.date.slice(0, 4) === y);
    const groups = {};
    sales.filter((s) => s.assetType !== 'ETC').forEach((s) => { const k = TAX_GROUP(s.assetType); groups[k] = (groups[k] || 0) + s.computable; });
    const br = r.brackets.map(([lim, rate], i, arr) => {
      const from = i ? arr[i - 1][0] : 0;
      return `${(rate * 100).toFixed(0)} % ${lim === Infinity ? `desde ${from.toLocaleString('es-ES', { useGrouping: 'always' })} €` : `hasta ${lim.toLocaleString('es-ES', { useGrouping: 'always' })} €`}`;
    }).join(' · ');
    const saleRows = sales.map((s) => {
      const open = S.ui.expanded.has(s.opId);
      return `<tr class="click" data-expand="${s.opId}">
          <td>${fd(s.date)}</td><td><b>${esc(s.ticker)}</b> ${s.assetType === 'Cripto' || s.assetType === 'Fondo' ? `<span class="pill">${esc(s.assetType)}</span>` : ''} <span class="faint small hide-m">${esc(s.isin)}</span></td>
          <td class="num">${qf(s.qty)}</td><td class="num">${M(s.proceeds)}</td><td class="num">${M(s.cost)}</td>
          <td class="num ${cls(s.gain)}">${M(s.gain, { signed: 1 })}${rate(s.gain, s.cost)}</td>
          <td class="num">${s.deferred > 0.005 ? `<span class="pill warn">${M(s.deferred)}</span>` : '—'}</td>
          <td class="num ${cls(s.computable)}"><b>${M(s.computable, { signed: 1 })}</b></td>
          <td class="num faint">${open ? '▾' : '▸'}</td></tr>
        ${open ? s.matches.map((m) => `<tr class="sub"><td></td><td colspan="2">↳ Lote comprado el ${fd(m.buyDate)}</td><td class="num">${qf(m.qty)} acc.</td><td class="num">${M(m.cost)}</td><td colspan="4" class="faint">${m.washAdj > 0.005 ? `incluye ${money(m.washAdj)} de pérdida diferida` : ''}</td></tr>`).join('')
          + s.wash.map((w) => `<tr class="sub"><td></td><td colspan="8" class="faint">⚠ ${qf(w.qty)} acciones recompradas el ${fd(w.buyDate)} (±2 meses): ${money(w.amount)} de pérdida se trasladan a ese lote.</td></tr>`).join('') : ''}`;
    }).join('');
    const carry = r.pending, why = taxWords(y, r, sales);
    const line = (label, value, text, kind, color) => `<div class="tax-line ${kind || ''}"><span>${label}<small class="why">${text || ''}</small></span><b class="${color || ''}">${value}</b></div>`;
    return `
    ${taxToolbar(years, y)}
    ${resultCard(y)}
    ${taxKpis(r, `Renta estimada de ${y}`, ((n) => `${n} ${n === 1 ? 'venta' : 'ventas'}`)(sales.filter((s) => s.computable > 0).length), r.deferred ? `${M(r.deferred)} diferidas (2 meses)` : 'sin pérdidas diferidas')}
    <div class="grid-2b">
      <div class="card"><div class="card-head"><h3>Cálculo estimado ${y}<span class="sub">Lo que pagarías por estas inversiones, paso a paso</span></h3></div>
        <p class="tax-sum">${why.sum}</p>
        <p class="hint tax-boxes">Hacienda separa lo que ganas en dos cajones: el <b>1</b> es lo que ganas o pierdes al vender cripto, acciones, ETF y fondos; el <b>2</b> son los dividendos y el oro (ETC).</p>
        <div class="tax-lines">
          ${Object.keys(groups).length > 1 ? Object.entries(groups).map(([k, v]) => line(`↳ ${k}`, M(v, { signed: 1 }), why.groups[k], 'small', cls(v))).join('') : ''}
          ${line('Saldo de ganancias y pérdidas patrimoniales', M(r.gp, { signed: 1 }), why.gp, '', cls(r.gp))}
          ${sales.some((s) => s.assetType === 'ETC') ? line('Ventas de ETC (capital mobiliario)', M(r.etc, { signed: 1 }), why.etc, '', cls(r.etc)) : ''}
          ${line('Dividendos brutos − gastos', M(r.divGross - r.divFees), why.div, '', r.divGross - r.divFees > 0.005 ? 'inc' : '')}
          ${r.compCurrent ? line('Compensado entre los dos cajones (máx. 25 %)', M(-r.compCurrent), why.comp) : ''}
          ${r.compPrev ? line('Pérdidas de años anteriores aplicadas', M(-r.compPrev), why.prev) : ''}
          ${line('Base del ahorro', M(r.base), why.base)}
          ${line('Cuota íntegra', M(r.cuota), why.cuota)}
          ${line('Retenciones practicadas en España', M(-r.whES), why.ret)}
          ${line('Deducción por doble imposición internacional', M(-r.ddi), why.ddi)}
          ${line('Resultado', M(r.result), why.total, 'total')}
        </div>
        ${carry.map((p) => `<div class="alert info" style="margin-top:12px"><span class="ico">i</span><div>Te quedan <b>${M(p.amount)}</b> de pérdidas de ${p.year} sin usar. Son como un vale hasta ${p.expires}: lo que ganes ${p.kind === 'R' ? 'con dividendos u oro' : 'vendiendo cripto, acciones, ETF o fondos'} no paga impuestos hasta que lo gastes.</div></div>`).join('')}
        ${r.expired.length ? `<div class="alert warn" style="margin-top:8px"><span class="ico">!</span><div>Han caducado pérdidas de ${r.expired.map((e) => e.year).join(', ')} sin compensar.</div></div>` : ''}
        <details class="words"><summary>¿Qué significan las otras palabras?</summary><dl>
          <dt>Transmisión y adquisición</dt><dd>Lo que cobraste al vender (menos la comisión) y lo que te costó comprar (más la comisión).</dd>
          <dt>Computable</dt><dd>Lo que cuenta para Hacienda este año.</dd>
          <dt>Pérdida diferida</dt><dd>Si vendes acciones, ETF u oro con pérdidas y compras lo mismo en los dos meses de antes o de después, no puedes usar esa pérdida todavía. No se pierde: la usas cuando vendas lo que recompraste.</dd>
          <dt>FIFO</dt><dd>Hacienda considera que siempre vendes primero lo que compraste primero.</dd>
          <dt>ETC</dt><dd>Producto de bolsa que sigue el precio del oro u otra materia prima. No es una acción ni un ETF.</dd></dl></details>
        <p class="disclaimer">Tramos ${y}: ${br}.<br>Estimación orientativa de la parte del ahorro (no incluye intereses de cuentas ni otros rendimientos). Los ETC (oro, materias primas) se tratan como rendimiento del capital mobiliario, según la consulta V0267-25 de Tributos. En «Informe para la Renta» tienes cada importe con su casilla. La regla de los dos meses solo se aplica a valores cotizados (no a cripto ni a fondos). Contrasta siempre con los datos fiscales de tu bróker.</p>
      </div>
      <div class="card"><div class="card-head"><h3>Dividendos ${y}</h3></div>
      ${divs.length ? `<div class="table-wrap"><table><thead><tr><th>Fecha</th><th>Valor</th><th class="num">Bruto</th><th class="num">Ret. origen</th><th class="num">Ret. España</th><th class="num">Gastos</th><th class="num">Neto</th></tr></thead><tbody>
      ${divs.map((d) => `<tr><td>${fd(d.date)}</td><td><b>${esc(d.ticker)}</b> <span class="faint small hide-m">${esc(d.isin)}</span></td><td class="num">${M(d.gross)}</td><td class="num">${M(d.whOrigin)}</td><td class="num">${M(d.whES)}</td><td class="num">${M(d.fee)}</td><td class="num inc">${M(d.net)}</td></tr>`).join('')}
      <tr><td colspan="2"><b>Total</b></td><td class="num"><b>${M(r.divGross)}</b></td><td class="num"><b>${M(r.whOrigin)}</b></td><td class="num"><b>${M(r.whES)}</b></td><td class="num"><b>${M(r.divFees)}</b></td><td class="num inc"><b>${M(divs.reduce((s, d) => s + d.net, 0))}</b></td></tr>
      </tbody></table></div>` : '<p class="muted">No hay dividendos este año.</p>'}
      </div>
    </div>
    ${r.prop ? propTaxCard(y, r) : ''}
    ${transfers.length ? `<div class="card" style="margin-bottom:16px"><div class="card-head"><h3>Traspasos entre fondos ${y}<span class="sub">No tributan: el fondo de destino hereda el coste y las fechas de compra originales</span></h3></div>
      <div class="table-wrap"><table><thead><tr><th>Fecha</th><th>Origen → destino</th><th class="num">Participaciones</th><th class="num">Coste traspasado</th><th class="num">Valor</th><th class="num">Plusvalía aplazada</th></tr></thead><tbody>
      ${transfers.map((t) => `<tr><td>${fd(t.date)}${t.dateIn !== t.date ? ` <span class="faint small">→ ${fd(t.dateIn)}</span>` : ''}</td><td><b>${esc(t.from)}</b> → <b>${esc(t.to)}</b></td><td class="num">${qf(+t.qtyOut.toFixed(6))} → ${qf(+t.qtyIn.toFixed(7))}</td><td class="num">${M(t.cost)}</td><td class="num">${t.value ? M(t.value) : '—'}</td><td class="num ${cls(t.latent)}">${t.latent !== null ? M(t.latent, { signed: 1 }) : '—'}</td></tr>`).join('')}
      </tbody></table></div></div>` : ''}
    <div class="card"><div class="card-head"><h3>Ventas ${y}<span class="sub">Emparejamiento FIFO · haz clic para ver de qué compras sale cada venta</span></h3></div>
        ${sales.length ? `<div class="table-wrap"><table><thead><tr><th>Fecha</th><th>Valor</th><th class="num">Cantidad</th><th class="num">Transmisión</th><th class="num">Adquisición</th><th class="num">Resultado</th><th class="num">Diferido</th><th class="num">Computable</th><th></th></tr></thead><tbody>${saleRows}</tbody></table></div>` : '<p class="muted">No hay ventas este año.</p>'}
    </div>`;
  }
  afterRender.fiscal = () => {
    bindYears('yearSeg', (v) => { S.ui.taxYear = v === 'all' ? 'all' : +v; render(); });
    $$('[data-year-row]').forEach((tr) => tr.addEventListener('click', () => { S.ui.taxYear = +tr.dataset.yearRow; render(); window.scrollTo(0, 0); }));
    const ob = $('#otherBase');
    if (ob) ob.addEventListener('change', () => {
      const v = pnEur(ob.value), all = { ...(S.data.settings.otherBase || {}) };
      if (ob.value.trim() && !(v >= 0)) { toast('Escribe una cantidad en euros.', true); return; }
      if (ob.value.trim()) all[S.ui.taxYear] = v; else delete all[S.ui.taxYear];
      S.data.settings.otherBase = all; commit();
    });
    const on = (sel, fn) => { const el = $(sel); if (el) el.addEventListener('click', fn); };
    on('#taxDoc', () => { S.ui.taxDoc = true; render(); window.scrollTo(0, 0); });
    on('#docBack', () => { S.ui.taxDoc = false; render(); window.scrollTo(0, 0); });
    on('#docPrint', () => { const t = document.title; document.title = `Informe Renta ${S.ui.taxYear}`; window.print(); document.title = t; });
    const csv = $('#taxCsv');
    if (csv) csv.addEventListener('click', () => {
      const y = S.ui.taxYear;
      if (y === 'all') { download('fiscal-todos.csv', CSV.exportTax('de todos los años', S.result.sales, S.result.dividends, taxTotal(), S.result.props), 'text/csv;charset=utf-8'); return; }
      download(`fiscal-${y}.csv`, CSV.exportTax(y, S.result.sales.filter((s) => s.year === y), S.result.dividends.filter((d) => d.year === y), S.tax[y], S.result.props.filter((x) => x.year === y)), 'text/csv;charset=utf-8');
    });
    $$('[data-expand]').forEach((tr) => tr.addEventListener('click', () => {
      const id = tr.dataset.expand;
      S.ui.expanded.has(id) ? S.ui.expanded.delete(id) : S.ui.expanded.add(id);
      render();
    }));
  };

  /* ===================== VISTA: ACTIVOS ===================== */
  function viewActivos() {
    const pos = new Map(S.result.positions.map((p) => [p.assetId, p]));
    const seg = S.ui.assetSeg;
    const state = (a) => { const p = pos.get(a.id); return p && p.open ? 'open' : p ? 'closed' : 'watch'; };
    let list = S.data.assets.slice().sort((a, b) => (state(b) === 'open') - (state(a) === 'open') || a.ticker.localeCompare(b.ticker));
    if (seg === 'open') list = list.filter((a) => state(a) === 'open');
    if (seg === 'watch') list = list.filter((a) => a.watch || state(a) === 'watch');
    if (seg === 'closed') list = list.filter((a) => state(a) === 'closed');
    const curs = [...new Set(S.data.assets.map((a) => a.currency).filter((c) => c && c !== 'EUR'))];
    const fx = S.data.settings.fxRates;
    // Lo ganado o perdido con ventas y dividendos en el año elegido (el mismo año que en Resumen y Posiciones)
    const boughtIn = S.result.positions.filter((p) => p.open).flatMap((p) => p.entries.map((l) => +l.date.slice(0, 4))); // también los años en que solo se compró
    const years = [...new Set([...gainYears(), ...(boughtIn.length ? [thisYear(), ...boughtIn] : [])])].sort((a, b) => b - a);
    const y = years.length ? gainYear(years) : '', won = gains(y);
    const wonLabel = (v) => `${v < -0.005 ? 'Perdido' : 'Ganado'} ${y ? 'en ' + y : 'en total'}`;
    const wonText = (v, sold, cost) => `<span class="${cls(v)}">${M(v, { signed: 1 })} ${rate(sold, cost, 'span')}</span>`;
    // Lo que aún se tiene de lo comprado en el año elegido (o todo). La suma de los años da el total.
    const held = (p) => {
      const lots = p && p.open ? p.entries.filter((l) => !y || l.date.slice(0, 4) === y) : [];
      const cost = lots.reduce((t, l) => t + l.cost, 0), part = lots.reduce((t, l) => t + l.qty, 0) / (p ? p.qty || 1 : 1);
      const priced = !!p && p.value !== null, value = priced ? p.value * part : cost;
      return { n: lots.length ? 1 : 0, value, unreal: priced ? value - cost : 0, cost: priced ? cost : 0, priced };
    };
    const HELD_TIP = 'Lo que aún tienes de lo que compraste ese año, a precio de hoy. En los fondos, un traspaso cuenta como una compra del día en que entró, igual que en tu bróker.';
    const heldRow = (p) => {
      if (!p || !p.open || p.unrealized === null) return '';
      const h = held(p);
      return `<div class="meta"><span class="muted" ${y ? `title="${HELD_TIP}"` : ''}>${y ? `Latente, compras de ${y}` : 'Latente'}</span>${h.n ? `<span class="${cls(h.unreal)} nowrap">${M(h.unreal, { signed: 1 })} ${rate(h.unreal, h.cost, 'span')}</span>` : '<span class="faint">nada de ese año</span>'}</div>`;
    };
    /** Si se ha vendido en más de un bróker, cuánto salió de cada uno. */
    const wonSplit = (a) => {
      const by = new Map();
      for (const x of [...S.result.sales, ...S.result.dividends]) if (x.assetId === a.id && (!y || x.year === +y)) by.set(brokerAt(x), (by.get(brokerAt(x)) || 0) + (x.real ?? x.net));
      return by.size < 2 ? '' : [...by].map(([b, v]) => `<span class="price-note">${esc(b || 'Sin bróker')} <span class="${cls(v)}">${M(v, { signed: 1 })}</span></span>`).join('');
    };
    const wonRow = (a) => {
      if (!years.length || !pos.has(a.id)) return '';
      const g = won.assets.get(a.id);
      const what = g ? [g.sales ? `${g.sales} ${g.sales === 1 ? 'venta' : 'ventas'}` : '', g.div ? 'dividendos' : ''].filter(Boolean).join(' y ') : '';
      return `<div class="meta won"><span class="muted">${wonLabel(g ? g.total : 0)}</span><span class="price-cell">${g ? `<b>${wonText(g.total, g.total - g.div, g.cost)}</b><span class="price-note">${what}</span>${wonSplit(a)}` : '<span class="faint">sin ventas</span>'}</span></div>`;
    };
    const card = (a) => {
      const p = pos.get(a.id); const st = state(a);
      const price = priceOf(a).price;
      const dist = a.target && price ? price / a.target - 1 : null;
      return `<div class="card asset-card" data-asset="${a.id}">
        <div class="tk">${badge(a)}<div class="grow"><div class="tk-name">${esc(a.ticker)}</div><div class="tk-sub">${esc(a.name || '')}</div></div>
          ${st === 'open' ? '<span class="pill on">En cartera</span>' : st === 'closed' ? '<span class="pill">Cerrada</span>' : ''}${a.watch ? ' <span class="pill split">★ Sigo</span>' : ''}</div>
        ${assetTags(a)}
        <div class="meta"><span class="muted">Precio</span><span class="price-cell"><b>${price ? cur(price, a.currency) : '—'}</b>${priceNote(a)}</span></div>
        ${dayStrip(a)}
        ${a.target ? `<div class="meta"><span class="muted">Objetivo</span><span>${cur(a.target, a.currency)} <span class="muted small">(${pct(dist)})</span></span></div>` : ''}
        ${p && p.open ? `<div class="meta"><span class="muted">Posición</span><span>${qf(p.qty)} acc. · ${M(p.value ?? p.cost)}</span></div>` : ''}
        ${heldRow(p)}
        ${wonRow(a)}
        ${a.notes ? `<div class="notes">${esc(a.notes)}</div>` : ''}
      </div>`;
    };
    // Un bloque plegable por bróker, en el orden de Ajustes; al final, los activos que aún no tienen
    const groups = [...brokerOrder(), ''].map((b) => [b, list.filter((a) => assetBroker(a.id) === b)]).filter(([b, l]) => l.length || (b && seg === 'all' && !pastBroker(b)));
    const group = ([b, l]) => {
      const n = l.filter((a) => state(a) === 'open').length;
      const h = l.map((a) => held(pos.get(a.id))).reduce((s, x) => ({ n: s.n + x.n, value: s.value + x.value, unreal: s.unreal + x.unreal, cost: s.cost + x.cost }), { n: 0, value: 0, unreal: 0, cost: 0 });
      const w = gains(y, (x) => brokerAt(x) === b && (seg === 'all' || l.some((a) => a.id === x.assetId))), g = { n: w.assets.size, total: w.total, sold: w.total - w.div, cost: w.cost };
      return `<details class="broker-group" data-group="${esc(b)}" ${S.ui.folded.has(b) ? '' : 'open'}>
        <summary><span class="bg-name">${esc(b || 'Sin bróker')}</span><span class="faint small">${l.length} ${l.length === 1 ? 'activo' : 'activos'}${n ? ` · ${n} en cartera` : ''}</span><span class="grow"></span>
          ${g.n ? `<span class="bg-won small"><span class="muted">${wonLabel(g.total)}</span> ${wonText(g.total, g.sold, g.cost)}</span>` : ''}
          ${h.n ? `<span class="bg-sum"><span class="muted small" ${y ? `title="${HELD_TIP}"` : ''}>${y ? `Compras de ${y}, hoy` : 'Tienes'}</span> <b>${M(h.value)}</b> <span class="small ${cls(h.unreal)}">${M(h.unreal, { signed: 1 })}${h.cost > 0.005 ? ' · ' + pct(h.unreal / h.cost) : ''}</span></span>`
            : n && !g.n ? `<span class="muted small">Sin compras ni ventas en ${y}</span>` : ''}</summary>
        ${!b ? '<p class="hint">Abre cada uno y pulsa «Editar activo» para decir de qué bróker es.</p>' : ''}
        ${l.length ? `<div class="asset-grid">${l.map(card).join('')}</div>` : `<div class="row gap" style="flex-wrap:wrap"><span class="muted">Aún no hay activos en este bróker.</span><button class="btn ghost sm" data-new-in="${esc(b)}">Añadir activo</button><button class="btn ghost sm" data-drop="${esc(b)}">Borrar bróker</button></div>`}
      </details>`;
    };
    return `
    <div class="toolbar">
      <div class="seg" id="assetSeg">
        ${[['all', 'Todos'], ['open', 'En cartera'], ['watch', 'Seguimiento'], ['closed', 'Cerrados']].map(([k, l]) => `<button data-seg="${k}" class="${seg === k ? 'on' : ''}">${l}</button>`).join('')}
      </div>
      ${groups.length > 1 ? `<button class="link" id="foldAll">${groups.every(([b]) => S.ui.folded.has(b)) ? 'Desplegar todo' : 'Plegar todo'}</button>` : ''}
      <span class="grow"></span>
      <button class="btn ghost sm" id="newBroker">Nuevo bróker</button>
      <button class="btn primary sm" data-act="new-asset"><i class="ic ic-plus"></i>Nuevo activo</button>
    </div>
    ${years.length ? `<div class="toolbar asset-years"><span class="muted small">Ver los datos de</span>
      ${yearSeg('assetYears', years, y, ['', 'Total'], 'Año de los datos')}</div>` : ''}
    ${curs.length ? `<div class="card" style="margin-bottom:16px"><div class="card-head"><h3>Tipos de cambio actuales<span class="sub">Para valorar tus posiciones en divisa · ${S.data.settings.fxDate ? 'BCE ' + fd(S.data.settings.fxDate) : 'introdúcelos o descárgalos'}</span></h3>
      <button class="btn ghost sm" id="fxUpdate"><i class="ic ic-sync"></i>Actualizar BCE</button></div>
      <div class="row gap" style="flex-wrap:wrap">${curs.map((c) => `<label class="field" style="width:150px"><span>${c} por 1 €</span><input data-fx="${c}" value="${toInput(fx[c])}" inputmode="decimal"></label>`).join('')}</div></div>` : ''}
    ${groups.length ? groups.map(group).join('') : emptyState_html('Nada por aquí', seg === 'watch' ? 'Añade activos que quieras vigilar marcando «Lo sigo».' : 'Añade tu primer activo.', '<button class="btn primary" data-act="new-asset">Nuevo activo</button>')}`;
  }
  afterRender.activos = () => {
    $$('#assetSeg button').forEach((b) => b.addEventListener('click', () => { S.ui.assetSeg = b.dataset.seg; render(); }));
    bindYears('assetYears', (v) => { S.ui.gainYear = v; render(); });
    const all = $$('.broker-group'), fold = $('#foldAll');
    const label = () => { if (fold) fold.textContent = all.every((d) => !d.open) ? 'Desplegar todo' : 'Plegar todo'; };
    all.forEach((d) => d.addEventListener('toggle', () => { d.open ? S.ui.folded.delete(d.dataset.group) : S.ui.folded.add(d.dataset.group); label(); }));
    if (fold) fold.addEventListener('click', () => { const open = all.every((d) => !d.open); all.forEach((d) => { d.open = open; }); });
    $('#newBroker').addEventListener('click', askBroker);
    $$('[data-drop]').forEach((b) => b.addEventListener('click', () => dropBroker(b.dataset.drop)));
    $$('[data-new-in]').forEach((b) => b.addEventListener('click', () => openAsset(null, null, b.dataset.newIn)));
    $$('[data-fx]').forEach((inp) => inp.addEventListener('change', () => {
      const v = pn(inp.value);
      if (v > 0) S.data.settings.fxRates[inp.dataset.fx] = v; else delete S.data.settings.fxRates[inp.dataset.fx];
      commit();
    }));
    const up = $('#fxUpdate');
    if (up) up.addEventListener('click', updateFxRates);
  };

  /* ===================== VISTA: MONEY ===================== */
  const monthName = (iso, long) => new Date(iso + 'T12:00:00').toLocaleDateString('es-ES', { month: long ? 'long' : 'short', year: long ? 'numeric' : '2-digit' }).replace('.', '');
  const pctPlain = (v, d) => (v * 100).toLocaleString('es-ES', { maximumFractionDigits: d === undefined ? 1 : d }) + ' %';
  const tinText = (v) => (+v).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' %';
  /** Color fijo de cada banco: por el orden en que apareció, para que no cambie de un mes a otro. */
  function bankColor(name) {
    const seen = [];
    for (const s of Money.sort(S.data.money)) for (const r of s.rows) { const k = Money.norm(r.bank); if (!seen.includes(k)) seen.push(k); }
    return PALETTE[Math.max(0, seen.indexOf(Money.norm(name))) % PALETTE.length];
  }
  const bankBadge = (name) => `<span class="tk-badge" style="--c:${bankColor(name)}">${esc((/\s/.test(name.trim()) ? name.trim().split(/\s+/).map((w) => w[0]).join('') : name.trim()).slice(0, 3).toUpperCase() || '?')}</span>`;

  function viewMoney() {
    const hist = Money.history(S.data.money);
    if (!hist.length) {
      return `<div class="card empty" style="padding:48px 20px"><h3>Aquí verás todo tu dinero, mes a mes</h3>
        <p>Apunta cuánto tienes en cada banco y qué interés te da. Al mes siguiente las cuentas ya estarán puestas: solo cambias los importes.</p>
        <div class="row gap" style="justify-content:center;flex-wrap:wrap;margin-top:16px">
          <button class="btn primary" data-money="new"><i class="ic ic-plus"></i>Apuntar mi dinero</button>
          <button class="btn ghost" data-money="import">Traerlo de Excel</button></div></div>`;
    }
    let at = hist.findIndex((h) => h.id === S.ui.moneyId);
    if (at < 0) at = hist.length - 1;
    const h = hist[at], first = hist[0], since = h.total - first.total, share = (v) => (h.total > 0 ? pctPlain(v / h.total) : '—');
    const change = (v, r) => `<span class="${cls(v)}">${M(v, { signed: 1 })}${r === null || r === undefined ? '' : ' · ' + pct(r)}</span>`;
    const account = (r) => `<div class="acc ${r.amount ? '' : 'zero'}"><div><span class="acc-name">${esc(r.type)}</span>
        <span class="small faint">${r.state === Money.INVESTED ? 'Invertido' : 'Disponible'}${r.tin && r.amount > 0 ? ` · ${Money.isInvestment(r) ? 'esperas un' : 'te da un'} ${tinText(r.tin)}` : ''}</span></div>
        <div class="num"><b>${M(r.amount)}</b>${h.prev !== null && Math.abs(r.change) > 0.005 ? `<span class="small ${cls(r.change)}">${M(r.change, { signed: 1 })}</span>` : ''}</div></div>`;
    const bank = (b) => `<div class="card bank-card"><div class="bank-head">${bankBadge(b.name)}<div class="grow"><div class="tk-name">${esc(b.name)}</div><div class="small faint">${share(b.total)} de tu dinero</div></div>
        <div class="num"><div class="bank-total">${M(b.total)}</div>${h.prev !== null && Math.abs(b.total - b.prev) > 0.005 ? `<div class="small ${cls(b.total - b.prev)}">${M(b.total - b.prev, { signed: 1 })}</div>` : ''}</div></div>
      ${b.rows.filter((r) => r.amount || r.prev).map(account).join('')}
      ${b.net > 0.5 ? `<div class="bank-foot small"><span class="muted">Intereses en un año</span><b class="pos">${M(b.net, { signed: 1 })}</b></div>` : ''}</div>`;
    const bars = h.banks.filter((b) => b.total > 0), whole = Math.max(h.total, bars.length ? bars[0].total : 1);
    return `
    <div class="toolbar">
      <div class="row gap-s month-nav"><button class="icon-btn" data-step="-1" ${at ? '' : 'disabled'} title="Anterior" aria-label="Apunte anterior">‹</button>
        <select id="moneyDate" aria-label="Fecha del apunte">${hist.slice().reverse().map((x) => `<option value="${esc(x.id)}" ${x.id === h.id ? 'selected' : ''}>${fd(x.date)}</option>`).join('')}</select>
        <button class="icon-btn" data-step="1" ${at < hist.length - 1 ? '' : 'disabled'} title="Siguiente" aria-label="Apunte siguiente">›</button></div>
      <button class="btn ghost sm" data-money="edit">Editar</button>
      <span class="grow"></span>
      <button class="btn ghost sm" data-money="import">Traer de Excel</button>
      <button class="btn primary sm" data-money="new"><i class="ic ic-plus"></i>Añadir mes</button>
    </div>
    <div class="kpis money-kpis"><div class="kpi hero"><div class="lbl">Tu dinero en ${monthName(h.date, true)}</div><div class="val">${M(h.total)}</div>
        <div class="delta">${h.change === null ? '<span class="muted">Es tu primer apunte</span>' : `${change(h.change, h.rate)} <span class="muted nowrap">desde el ${fd(hist[at - 1].date)}</span>`}</div></div>
      <div class="kpi"><div class="lbl">Disponible</div><div class="val">${M(h.free)}</div><div class="delta muted">${share(h.free)} del total</div></div>
      <div class="kpi"><div class="lbl">Invertido</div><div class="val">${M(h.invested)}</div><div class="delta muted">${share(h.invested)} del total</div></div>
      <div class="kpi"><div class="lbl">Intereses en un año</div><div class="val ${cls(h.interest.net)}">${M(h.interest.net, { signed: 1 })}</div>
        <div class="delta muted">unos ${M(h.interest.net / 12)} al mes, limpios</div></div>
    </div>
    <div class="grid-2">
      <div class="card"><div class="card-head"><h3>Mes a mes<span class="sub">${at && hist.length > 1 ? `${since >= 0 ? 'Tienes' : 'Has bajado'} ${M(Math.abs(since))} ${since >= 0 ? 'más que' : 'desde'} el ${fd(first.date)}` : 'Todo tu dinero en cada apunte'}</span></h3>
        <div class="legend"><span><i class="lg-1"></i>Disponible</span><span><i class="lg-2"></i>Invertido</span></div></div>
        <div class="chart" id="chMoney"></div></div>
      <div class="card"><div class="card-head"><h3>Dónde está<span class="sub">Parte de tu dinero en cada banco</span></h3></div>
        <div class="weights banks">${bars.map((b) => `<div class="w-row"><b title="${esc(b.name)}">${esc(b.name)}</b><div class="bar"><i style="width:${Math.max(1, b.total / whole * 100).toFixed(2)}%"></i></div><span class="num">${share(b.total)}</span></div>`).join('')}</div></div>
    </div>
    <h3 class="section-h">Tus cuentas a ${fd(h.date)}</h3>
    <div class="bank-grid">${h.banks.map(bank).join('')}</div>
    <p class="hint money-note">Los intereses son una estimación: suponen que dejas el dinero donde está y restan el 19 % que se queda Hacienda.${h.hoped.net > 0.5 ? ` No incluyen las inversiones; con la rentabilidad que has puesto darían unos ${M(h.hoped.net)} más, pero eso no está asegurado.` : ''}</p>
    <div class="card"><div class="card-head"><h3>Todos los apuntes<span class="sub">Pulsa uno para verlo arriba</span></h3></div>
      <div class="table-wrap"><table class="gains-table money-table"><thead><tr><th>Fecha</th><th class="num">Total</th><th class="num">Cambio</th><th class="num">Disponible</th><th class="num">Invertido</th></tr></thead>
        <tbody>${hist.slice().reverse().map((x) => `<tr class="click ${x.id === h.id ? 'now' : ''}" data-snap="${esc(x.id)}"><td class="nowrap">${fd(x.date)}</td><td class="num"><b>${M(x.total)}</b></td>
          <td class="num ${cls(x.change)}">${x.change === null ? '—' : `${M(x.change, { signed: 1 })}${rate(x.change, x.prev)}`}</td><td class="num">${M(x.free)}</td><td class="num">${M(x.invested)}</td></tr>`).join('')}</tbody></table></div></div>`;
  }
  afterRender.money = () => {
    const hist = Money.history(S.data.money);
    const go = (id, up) => { S.ui.moneyId = id; render(); if (up) window.scrollTo({ top: 0, behavior: 'smooth' }); };
    $$('[data-money]').forEach((b) => b.addEventListener('click', () => {
      const act = b.dataset.money;
      if (act === 'import') return openMoneyImport();
      openMoney(act === 'edit' ? S.data.money.find((s) => s.id === $('#moneyDate').value) : null);
    }));
    const sel = $('#moneyDate');
    if (!sel) return;
    sel.addEventListener('change', () => go(sel.value));
    const at = hist.findIndex((x) => x.id === sel.value);
    $$('[data-step]').forEach((b) => b.addEventListener('click', () => go(hist[at + +b.dataset.step].id)));
    $$('[data-snap]').forEach((tr) => tr.addEventListener('click', () => go(tr.dataset.snap, true)));
    Charts.stack($('#chMoney'), hist.map((x) => ({ id: x.id, label: monthName(x.date), parts: [x.free, x.invested], total: x.total, x })), {
      label: 'Dinero disponible e invertido en cada apunte', selected: sel.value, onClick: (d) => go(d.id),
      tip: ({ x }) => `<span class="muted">${fd(x.date)}</span><br><b>${money(x.total)}</b>${x.change === null ? '' : ` <span class="${cls(x.change)}">${signed(x.change)}</span>`}<br>Disponible ${money(x.free)}<br>Invertido ${money(x.invested)}`,
    });
  };

  /** Alta o edición de un apunte. Uno nuevo trae las cuentas del último, para cambiar solo los importes. */
  function openMoney(snap) {
    const list = Money.sort(S.data.money), last = list[list.length - 1];
    const before = snap ? list[list.indexOf(snap) - 1] : last;
    const seed = snap ? snap.rows : last ? last.rows : [{ bank: '', type: 'Cuenta', state: Money.FREE, tin: 0, months: 12, amount: null }];
    const names = (k) => [...new Set(list.flatMap((s) => s.rows.map((r) => r[k])))].sort((a, b) => a.localeCompare(b));
    const types = [...new Set([...names('type'), 'Cuenta', 'Cuenta remunerada', 'Nómina', 'Depósito', 'Inversión', 'Tarjeta'])];
    const live = (bank) => { // valor de hoy de ese bróker en la cartera
      const p = S.result.positions.filter((x) => x.open && Money.norm(assetBroker(x.assetId)) === Money.norm(bank));
      return p.length ? totals(p).value : null;
    };
    const eurIn = (v) => (+v).toFixed(2).replace('.', ',');
    const rowHtml = (r, open) => {
      const val = Money.isInvestment(r) && r.bank ? live(r.bank) : null;
      return `<div class="mrow ${open ? 'open' : ''}"><div class="mrow-main">
          <button type="button" class="mrow-name" data-toggle aria-expanded="${!!open}"><b></b><span class="small faint"></span></button>
          <input name="amount" class="num" inputmode="decimal" autocomplete="off" placeholder="0,00" aria-label="Dinero" value="${r.amount === null ? '' : eurIn(r.amount)}"></div>
        ${val !== null ? `<button type="button" class="link small" data-live="${val.toFixed(2)}">Poner lo que vale hoy en tu cartera: ${money(val)}</button>` : ''}
        <div class="mrow-more">
          <label class="field"><span>Banco</span><input name="bank" list="mBanks" autocomplete="off" value="${esc(r.bank)}"></label>
          <label class="field"><span>Cuenta</span><input name="type" list="mTypes" autocomplete="off" value="${esc(r.type)}"></label>
          <label class="field"><span>Estado</span><select name="state"><option>${Money.FREE}</option><option ${r.state === Money.INVESTED ? 'selected' : ''}>${Money.INVESTED}</option></select></label>
          <label class="field"><span>Interés al año (%)</span><input name="tin" inputmode="decimal" autocomplete="off" value="${toInput(r.tin || '')}" placeholder="0"></label>
          <label class="field"><span>Meses que dura</span><input name="months" inputmode="numeric" autocomplete="off" value="${r.months === undefined ? 12 : r.months}"></label>
          <button type="button" class="btn danger ghost sm" data-del>Quitar cuenta</button></div></div>`;
    };
    const d = modal(`<header class="modal-head"><h2>${snap ? 'Editar apunte' : 'Tu dinero hoy'}</h2><button class="icon-btn" data-close>✕</button></header>
      <form id="moneyForm" class="stack" novalidate>
        <label class="field" style="max-width:200px"><span>Fecha</span><input type="date" name="date" value="${snap ? snap.date : today()}"></label>
        <p class="hint">${!snap && last ? `Están las cuentas del ${fd(last.date)}. Cambia los importes que hayan variado.` : 'Escribe lo que hay en cada cuenta. Si debes dinero en una tarjeta, ponlo en negativo.'} Pulsa el nombre para cambiar el interés, el banco o quitarla.</p>
        <div id="mRows">${seed.map((r) => rowHtml(r, !r.bank)).join('')}</div>
        <button type="button" class="btn ghost sm" id="mAdd"><i class="ic ic-plus"></i>Añadir cuenta</button>
        <datalist id="mBanks">${names('bank').map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
        <datalist id="mTypes">${types.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
        <div class="mtotal"><span>Total</span><span class="num" id="mTotal"></span></div>
        <footer class="modal-foot">${snap ? '<button type="button" class="btn danger ghost" id="mDel">Eliminar apunte</button>' : ''}<span class="grow"></span>
          <button type="button" class="btn ghost" data-close>Cancelar</button><button class="btn primary">Guardar</button></footer>
      </form>`);
    const f = $('#moneyForm', d), box = $('#mRows', d), at = (row, k) => $(`[name="${k}"]`, row);
    const amountOf = (row) => { const v = at(row, 'amount').value.trim(); return v === '' ? 0 : CSV.parseNum(v.replace(/[−–]/g, '-'), true); };
    const tinOf = (row) => { const v = at(row, 'tin').value.trim(); return v === '' ? 0 : CSV.parseNum(v); };
    const was = before ? Money.summary(before).total : null;
    const paint = () => {
      let total = 0;
      for (const row of $$('.mrow', box)) {
        const v = amountOf(row), tin = tinOf(row); total += v || 0;
        $('.mrow-name b', row).textContent = at(row, 'bank').value.trim() || 'Cuenta nueva';
        $('.mrow-name span', row).textContent = [at(row, 'type').value.trim(), tin > 0 ? tinText(tin) : ''].filter(Boolean).join(' · ');
        at(row, 'amount').classList.toggle('bad', isNaN(v));
        const lv = $('[data-live]', row); if (lv) lv.classList.toggle('hidden', f.date.value !== today() || Math.abs(+lv.dataset.live - v) < 0.005);
      }
      $('#mTotal', f).innerHTML = `<b>${M(total)}</b>${was === null ? '' : `<span class="small ${cls(total - was)}">${M(total - was, { signed: 1 })} desde el ${fd(before.date)}</span>`}`;
    };
    f.addEventListener('input', paint);
    box.addEventListener('focusin', (e) => { if (e.target.name === 'amount') e.target.select(); });
    box.addEventListener('click', (e) => {
      const row = e.target.closest('.mrow'); if (!row) return;
      const lv = e.target.closest('[data-live]'), tg = e.target.closest('[data-toggle]');
      if (lv) { at(row, 'amount').value = eurIn(+lv.dataset.live); paint(); }
      else if (tg) tg.setAttribute('aria-expanded', row.classList.toggle('open'));
      else if (e.target.closest('[data-del]')) { row.remove(); paint(); }
    });
    $('#mAdd', f).addEventListener('click', () => {
      box.insertAdjacentHTML('beforeend', rowHtml({ bank: '', type: 'Cuenta', state: Money.FREE, tin: 0, months: 12, amount: null }, true));
      paint(); at(box.lastElementChild, 'bank').focus();
    });
    paint();
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const date = f.date.value, rows = [];
      const fail = (row, k, msg) => { row.classList.add('open'); at(row, k).focus(); toast(msg, true); };
      if (!date) return toast('Indica la fecha.', true);
      if (date > today()) return toast('La fecha no puede ser futura.', true);
      for (const row of $$('.mrow', box)) {
        const bank = at(row, 'bank').value.trim(), type = at(row, 'type').value.trim() || 'Cuenta', amount = amountOf(row), tin = tinOf(row), months = +(at(row, 'months').value.trim() || 12);
        if (!bank && !amount) continue;
        if (!bank) return fail(row, 'bank', 'Falta el nombre del banco.');
        if (isNaN(amount)) return fail(row, 'amount', `No entiendo el dinero de ${bank}.`);
        if (!(tin >= 0 && tin <= 100)) return fail(row, 'tin', `Revisa el interés de ${bank}: tiene que estar entre 0 y 100.`);
        if (!(months >= 0 && months <= 600)) return fail(row, 'months', `Revisa los meses de ${bank}.`);
        rows.push({ bank, type, state: at(row, 'state').value, tin, months, amount: Math.round(amount * 100) / 100 });
      }
      if (!rows.length) return toast('Añade al menos una cuenta.', true);
      const all = S.data.money || (S.data.money = []), clash = all.find((s) => s.date === date && s !== snap);
      if (clash) return toast(`Ya tienes un apunte del ${fd(date)}. Ábrelo y pulsa «Editar».`, true);
      const row = { id: snap ? snap.id : uid(), date, rows };
      if (snap) all[all.indexOf(snap)] = row; else all.push(row);
      S.ui.moneyId = row.id;
      closeModal(); commit(); toast('Guardado');
    });
    const del = $('#mDel', d);
    if (del) del.addEventListener('click', async () => {
      closeModal();
      if (await confirmBox('Eliminar apunte', `<p>¿Eliminar el apunte del ${fd(snap.date)}, con ${snap.rows.length} ${snap.rows.length === 1 ? 'cuenta' : 'cuentas'}? No se puede deshacer.</p>`, 'Eliminar', true)) {
        S.data.money = S.data.money.filter((s) => s.id !== snap.id); S.ui.moneyId = null; commit(); toast('Eliminado');
      }
    });
  }

  function openMoneyImport() {
    const d = modal(`<header class="modal-head"><h2>Traer tu dinero de Excel</h2><button class="icon-btn" data-close>✕</button></header>
      <p class="hint">En tu hoja, selecciona la tabla con sus títulos (Banco, Fecha, Tipo, Estado, TIN, Meses, Dinero), cópiala y pégala aquí. Si tienes un filtro puesto, quítalo antes: solo se copia lo que se ve.</p>
      <textarea id="mPaste" rows="5" placeholder="Pega aquí" aria-label="Tabla copiada de Excel"></textarea>
      <label class="field"><span>O elige un archivo CSV</span><input type="file" id="mFile" accept=".csv,.txt,text/csv"></label>
      <div id="mResult"></div>`, { wide: true });
    const show = (text) => {
      const out = $('#mResult', d);
      if (!text.trim()) { out.innerHTML = ''; return; }
      const r = Money.parse(text), mine = S.data.money || [], same = r.snaps.filter((s) => mine.some((x) => x.date === s.date));
      const errs = r.errors.length ? `<div class="alert warn"><span class="ico">!</span><div>${r.errors.slice(0, 5).map(esc).join('<br>')}${r.errors.length > 5 ? `<br>y ${r.errors.length - 5} más` : ''}</div></div>` : '';
      out.innerHTML = `<div class="stack">${errs}${r.snaps.length ? `
        <div class="table-wrap"><table class="gains-table"><thead><tr><th>Fecha</th><th class="num">Cuentas</th><th class="num">Total</th></tr></thead><tbody>${r.snaps.map((s) => `<tr><td>${fd(s.date)}${same.includes(s) ? ' <span class="pill warn">sustituye al que tienes</span>' : ''}</td><td class="num">${s.rows.length}</td><td class="num">${M(Money.summary(s).total)}</td></tr>`).join('')}</tbody></table></div>
        <footer class="modal-foot"><span class="grow"></span><button class="btn primary" id="mDo">Guardar ${r.snaps.length} ${r.snaps.length === 1 ? 'apunte' : 'apuntes'}</button></footer>` : ''}</div>`;
      const go = $('#mDo', d);
      if (go) go.addEventListener('click', () => {
        const dates = new Set(r.snaps.map((s) => s.date));
        S.data.money = mine.filter((s) => !dates.has(s.date)).concat(r.snaps.map((s) => ({ id: uid(), ...s })));
        S.ui.moneyId = null; closeModal(); commit(); toast(`${r.snaps.length} ${r.snaps.length === 1 ? 'apunte guardado' : 'apuntes guardados'}`);
      });
    };
    $('#mPaste', d).addEventListener('input', (e) => show(e.target.value));
    $('#mFile', d).addEventListener('change', async (e) => { const file = e.target.files[0]; if (file) show(await readText(file)); });
  }

  /* ===================== VISTA: GASTOS (cuenta común y bancos propios) ===================== */
  const gTx = () => (S.data.gastos && S.data.gastos.tx) || [];
  /** Los movimientos ya clasificados, los que se ven ahora (compartido, míos o todo). Se recalcula solo si cambian: quien los toca pone un objeto nuevo en S.data.gastos. */
  function gModel() {
    if (S.gFor !== S.data.gastos || !S.gAll) { S.gFor = S.data.gastos; S.gAll = Gastos.classify(S.data.gastos); S.gViews = {}; }
    const k = gUi().scope;
    return S.gViews[k] || (S.gViews[k] = Gastos.view(S.gAll, k));
  }
  const G_SCOPES = [['shared', 'Compartido'], ['mine', 'Míos'], ['all', 'Todo']];
  const gUi = () => S.ui.gastos || (S.ui.gastos = { scope: 'shared', year: null, month: '', cat: '', shop: '', q: '', shown: 25, ask: '', allCats: false });
  const gBanks = () => Gastos.banksOf(S.data.gastos);
  const gSave = (change) => { S.data.gastos = { tx: gTx(), rules: [], cats: [], banks: gBanks(), ...S.data.gastos, ...change }; };
  const int = (v) => Math.round(v).toLocaleString('es-ES', { useGrouping: 'always' });
  const times = (n, one, many) => `${int(n)} ${n === 1 ? one : many}`;
  const monthLong = (ym) => new Date(ym + '-15T12:00:00').toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  /** Gastar más es rojo ▲; gastar menos, verde ▼. Siempre con la palabra. */
  function spendDiff(now, was, label) {
    const d = now - was;
    if (Math.abs(d) < 0.5) return `<span class="muted">igual que ${label}</span>`;
    return `<span class="g-diff ${d > 0 ? 'neg' : 'pos'}">${d > 0 ? '▲' : '▼'} ${M(Math.abs(d))} ${d > 0 ? 'más' : 'menos'}</span> <span class="muted">que ${label}</span>`;
  }
  const G_CHIPS = ['¿En qué gastamos más?', '¿Cuánto gastamos al mes en comida?', '¿Cómo podemos ahorrar?', '¿Qué domiciliaciones tenemos?', '¿Gastamos más que el año pasado?', '¿Qué mes gastamos más?', '¿Cuál fue el gasto más grande?', '¿Quién pone más dinero?'];
  const G_CHIPS_MINE = ['¿En qué gasto más?', '¿Cuánto gasto al mes en comida?', '¿Cómo puedo ahorrar?', '¿Qué domiciliaciones tengo?', '¿Gasto más que el año pasado?', '¿Qué mes gasto más?', '¿Cuál fue el gasto más grande?', '¿Cuánto he puesto en la cuenta común?'];
  /** Frases en plural (lo de los dos) o en singular (lo propio). */
  const gWe = (m) => (many, one) => (m.mine ? one : many);
  const catOptions = (m, sel, first) => {
    const opt = (c) => `<option value="${esc(c.id)}" ${c.id === sel ? 'selected' : ''}>${esc(c.name)}</option>`, of = (k) => m.cats.filter((c) => c.kind === k).sort((a, b) => (a.id === 'otros') - (b.id === 'otros') || a.name.localeCompare(b.name, 'es')).map(opt).join('');
    return `${first || ''}<optgroup label="Gastos">${of('gasto')}</optgroup><optgroup label="Dinero que entra">${of('entra')}</optgroup><optgroup label="No cuenta como gasto">${of('no')}</optgroup>`;
  };
  const gBars = (rows, name, max, extra, pick) => `<div class="g-bars">${rows.map((r) => `<button type="button" class="g-bar" ${pick(r)}><span class="g-bar-top"><b>${esc(name(r))}</b><span class="num">${M(r.total)}</span></span>
      <span class="bar"><i style="width:${Math.max(0.8, Math.max(0, r.total) / max * 100).toFixed(1)}%"></i></span>${extra ? `<span class="g-bar-sub small">${extra(r)}</span>` : ''}</button>`).join('')}</div>`;

  const scopeSeg = () => `<div class="seg g-scopes" role="group" aria-label="Qué gastos ver">${G_SCOPES.map(([id, name]) => `<button type="button" data-scope="${id}" class="${gUi().scope === id ? 'on' : ''}" aria-pressed="${gUi().scope === id}">${name}</button>`).join('')}</div>`;
  function viewGastos() {
    if (!gTx().length) {
      return `<div class="card empty" style="padding:48px 20px"><h3>Aquí verás en qué se va el dinero</h3>
        <p style="max-width:60ch;margin-inline:auto">Descarga de tus bancos los movimientos de la cuenta (PDF o CSV) y los de la tarjeta (CSV) y añádelos aquí, todos a la vez. De cada banco dices si es compartido o tuyo. Cada compra se clasifica sola y podrás preguntar lo que quieras.</p>
        <div class="row gap" style="justify-content:center;flex-wrap:wrap;margin-top:16px"><button class="btn primary" data-g="add"><i class="ic ic-plus"></i>Añadir ficheros</button></div>
        <p class="hint" style="margin-top:14px">Los ficheros se leen en este dispositivo y se guardan cifrados con tu contraseña, como el resto.</p></div>`;
    }
    const m = gModel(), u = gUi(), we = gWe(m), several = m.banks.length > 1;
    const tools = `<button class="btn ghost sm" data-g="banks">Bancos</button><button class="btn ghost sm" data-g="sort">Categorías</button>
      <button class="btn primary sm" data-g="add"><i class="ic ic-plus"></i>Añadir ficheros</button>`;
    if (!m.list.length) {
      return `<div class="toolbar">${scopeSeg()}<span class="grow"></span>${tools}</div>
        <div class="card empty" style="padding:48px 20px"><h3>${m.mine ? 'Aún no hay gastos solo tuyos' : 'Aún no hay gastos compartidos'}</h3>
        <p style="max-width:60ch;margin-inline:auto">${m.mine ? 'Añade los movimientos de un banco que uses tú y márcalo como «Solo míos». Lo que pases de ahí a la cuenta común no contará como gasto.' : 'Añade los movimientos de la cuenta común y marca ese banco como «Compartido».'} Si el banco ya está y no es lo que toca, cámbialo en <button class="link" data-g="banks">Bancos</button>.</p></div>`;
    }
    if (u.year === null || (u.year && !m.years.includes(+u.year))) { u.year = String(m.years[0]); u.month = ''; }
    const p = u.month ? Gastos.monthPeriod(+u.month.slice(0, 4), +u.month.slice(5)) : Gastos.yearPeriod(m, u.year || null);
    const s = Gastos.summary(m, p), q = Gastos.before(m, p), old = q ? Gastos.summary(m, q) : null;
    const partial = !u.month && u.year && m.last.slice(0, 4) === u.year && m.last.slice(5) < '12-31', wasLabel = u.month ? monthLong(`${+u.month.slice(0, 4) - 1}-${u.month.slice(5)}`) : u.year ? `en ${+u.year - 1}${partial ? ' por estas fechas' : ''}` : '';
    const shortWas = u.month || !u.year ? wasLabel : `en ${+u.year - 1}`, euros = (v) => `<span class="money">${int(v)} €</span>`;
    const title = u.month ? monthLong(u.month) : u.year || 'todos los años', months = u.year ? Gastos.byMonth(m, Gastos.yearPeriod(m, u.year)) : [];
    const loose = Gastos.group(m.list.filter((x) => x.cat === 'otros' && x.kind === 'gasto'), (x) => x.shop).length;
    const cats = s.cats.filter((c) => c.total > 0), oldCat = (id) => (old && q.detail ? (old.cats.find((c) => c.key === id) || { total: 0 }).total : null);
    const left = s.income - s.total - (m.mine ? s.toCommon : 0), froms = m.scope === 'shared' ? null : s.sources, all = Gastos.bills(m), on = all.filter((b) => b.active), monthly = on.reduce((t, b) => t + b.year, 0) / 12, tips = Gastos.advice(m), save = tips.reduce((t, x) => t + x.save, 0);
    const shownCats = u.allCats ? cats : cats.slice(0, 10), putMax = Math.max(1, ...s.people.map((x) => x.total), s.other);
    return `
    <div class="toolbar g-top">${scopeSeg()}<span class="grow"></span>${tools}</div>
    <div class="toolbar">${yearSeg('gYears', m.years, u.year, ['', 'Total'], 'Año de los gastos')}
      ${u.year ? `<select id="gMonth" aria-label="Mes"><option value="">Todo el año</option>${months.slice().reverse().map((x) => `<option value="${x.month}" ${x.month === u.month ? 'selected' : ''}>${cap(monthLong(x.month))}</option>`).join('')}</select>` : ''}
      ${m.scope === 'shared' ? '' : `<span class="small muted">${m.banks.map((b) => esc(b.name)).join(' · ')}</span>`}</div>

    <div class="card g-ask"><form id="gAsk"><label for="gQ"><b>${we(m.scope === 'all' ? 'Pregunta lo que quieras de todos los gastos' : 'Pregunta lo que quieras de vuestros gastos', 'Pregunta lo que quieras de tus gastos')}</b></label>
        <div class="g-ask-row"><input id="gQ" autocomplete="off" enterkeyhint="search" placeholder="Por ejemplo: ¿cuánto ${we('gastamos', 'gasté')} en gasolina en ${m.years[1] || m.years[0]}?" value="${esc(u.ask)}"><button class="btn primary">Preguntar</button></div></form>
      <div class="g-chips">${(m.mine ? G_CHIPS_MINE : G_CHIPS).map((c) => `<button type="button" class="g-chip" data-ask="${esc(c)}">${esc(c)}</button>`).join('')}</div>
      <div id="gAnswer" aria-live="polite">${u.ask ? answerHtml(Gastos.ask(u.ask, m, today()), m) : ''}</div></div>

    <div class="kpis money-kpis">
      <div class="kpi hero"><div class="lbl">Gastado en ${esc(title)}</div><div class="val">${M(s.total)}</div>
        <div class="${old ? `delta ${s.total - old.total > 0.5 ? 'neg' : s.total - old.total < -0.5 ? 'pos' : ''}` : 'delta'}">${old ? Math.abs(s.total - old.total) < 0.5 ? `Igual que ${esc(wasLabel)}` : `${s.total > old.total ? '▲' : '▼'} ${M(Math.abs(s.total - old.total))} ${s.total > old.total ? 'más' : 'menos'} que ${esc(wasLabel)}` : `<span class="muted">${times(s.spend.filter((x) => x.spent > 0).length, 'pago', 'pagos')}</span>`}</div></div>
      <div class="kpi"><div class="lbl">${u.month ? 'Al día, de media' : 'Al mes, de media'}</div><div class="val">${M(u.month ? s.total / Math.max(1, +(p.to > m.last ? m.last : p.to).slice(8)) : s.perMonth)}</div><div class="delta muted">${times(s.spend.filter((x) => x.spent > 0).length, 'pago', 'pagos')}</div></div>
      ${m.mine ? `<div class="kpi"><div class="lbl">Lo que pones en la común</div><div class="val">${M(s.toCommon)}</div><div class="delta muted">No cuenta como gasto tuyo${u.month ? '' : `: ${M(s.toCommon / Math.max(1, s.months))} al mes`}</div></div>`
    : `<div class="kpi"><div class="lbl">Recibos domiciliados</div><div class="val">${M(s.fixed)}</div><div class="delta muted">${s.total > 0 ? pctPlain(s.fixed / s.total, 0) : '—'} de lo gastado${u.month ? '' : `, ${M(s.fixed / Math.max(1, s.months))} al mes`}</div></div>`}
      <div class="kpi"><div class="lbl">Ha entrado</div><div class="val">${M(s.income)}</div><div class="delta muted">${m.mine ? (left >= 0 ? `Te quedan ${M(left)} después de gastar y de poner en la común` : `Faltan ${M(-left)} para lo que gastas y pones en la común`) : Math.abs(left) < 1 ? 'lo mismo que habéis gastado' : `${M(Math.abs(left))} ${left > 0 ? 'más' : 'menos'} de lo gastado`}${m.balance ? `<br>${several ? 'En las cuentas' : 'En la cuenta'} hay ${M(m.balance.amount)}${several ? '' : ` (${fd(m.balance.date)})`}` : ''}</div></div>
    </div>

    <div class="grid-2">
      <div class="card"><div class="card-head"><h3>${u.year ? `Mes a mes en ${u.year}` : 'Año a año'}<span class="sub">Pulsa ${u.year ? 'un mes' : 'un año'} para verlo todo de ese ${u.year ? 'mes' : 'año'}</span></h3>
        <div class="legend"><span><i class="lg-1"></i>Compras</span><span><i class="lg-2"></i>Recibos</span></div></div><div class="chart" id="chGastos"></div></div>
      ${froms ? `<div class="card"><div class="card-head"><h3>De dónde viene el dinero<span class="sub">En ${esc(title)}</span></h3></div>
        ${froms.length ? gBars(froms, (r) => r.name, Math.max(1, froms[0].total), (r) => `<span class="muted">${s.income > 0 ? pctPlain(r.total / s.income, 0) : '—'} de lo que ha entrado</span>`, (r) => (r.key.startsWith('p:') ? `data-in="${esc(r.name)}"` : `data-cat="${esc(r.key)}"`)) : '<p class="hint">No ha entrado dinero en este periodo.</p>'}
        ${s.invested > 0.5 ? `<p class="hint" style="margin-top:12px">Aparte, has pasado ${M(s.invested)} a inversiones: no cuentan como gasto.</p>` : ''}</div>` : `<div class="card"><div class="card-head"><h3>Quién ha puesto el dinero<span class="sub">En ${esc(title)}</span></h3></div>
        ${s.people.length || s.other > 0 ? gBars([...s.people.map((x) => ({ ...x, key: x.who })), ...(s.other > 0.5 ? [{ key: '', who: 'Ayudas, bizum y otros', total: s.other }] : [])], (r) => r.who, putMax, (r) => `<span class="muted">${s.income > 0 ? pctPlain(r.total / s.income, 0) : '—'} de lo que ha entrado</span>`, (r) => `data-in="${esc(r.key)}"`) : '<p class="hint">No ha entrado dinero en este periodo.</p>'}</div>`}
    </div>

    <div class="grid-2b">
      <div class="card"><div class="card-head"><h3>En qué se va<span class="sub">Pulsa una categoría para ver sus pagos</span></h3></div>
        ${gBars(shownCats, (r) => m.byId.get(r.key).name, cats.length ? cats[0].total : 1, (r) => { const w = oldCat(r.key); return `<span class="muted">${pctPlain(r.total / Math.max(1, s.total), 0)}</span>${w === null ? '' : ` · ${w < 1 ? '<span class="muted">nada ' + esc(shortWas) + '</span>' : spendDiff(r.total, w, esc(shortWas))}`}`; }, (r) => `data-cat="${esc(r.key)}"`)}
        ${cats.length > 10 ? `<button class="link" id="gAllCats" style="margin-top:12px">${u.allCats ? 'Ver menos' : `Ver las ${cats.length}`}</button>` : ''}</div>
      <div class="card"><div class="card-head"><h3>Dónde<span class="sub">Tiendas y comercios, sin contar los recibos</span></h3></div>
        ${s.shops.length ? gBars(s.shops.slice(0, 10), (r) => r.key, s.shops[0].total, (r) => `<span class="muted">${times(r.n, 'compra', 'compras')}${r.n > 1 ? `, ${M(r.total / r.n)} de media` : ''} · ${esc(m.byId.get(r.cat).name)}</span>`, (r) => `data-shop="${esc(r.key)}"`) : '<p class="hint">No hay compras en este periodo.</p>'}</div>
    </div>

    ${tips.length ? `<div class="card g-tips"><div class="card-head"><h3>${we('Dónde podríais ahorrar', 'Dónde podrías ahorrar')}<span class="sub">Con los últimos 12 meses.${save ? ` Sumando todas las ideas, unos ${euros(save)} al año` : ''}</span></h3></div>
      ${tips.map((x, i) => `<div class="g-tip"><div><b>${esc(x.title)}</b><p>${esc(x.text)}</p><button class="link small" data-tip="${i}">Ver los pagos</button></div>${x.save ? `<div class="g-save"><b>${euros(x.save)}</b><span class="small">menos al año</span></div>` : ''}</div>`).join('')}
      <p class="hint">Son cuentas hechas con ${we('vuestros', 'tus')} movimientos y una suposición escrita en cada una. ${we('Vosotros sabéis', 'Tú sabes')} qué merece la pena.</p></div>` : ''}

    <div class="card g-bills"><div class="card-head"><h3>Domiciliaciones<span class="sub">${times(on.length, 'recibo activo', 'recibos activos')}: ${M(monthly)} al mes de media en los últimos 12 meses</span></h3></div>
      ${billsTable(on, m)}
      ${all.length > on.length ? `<details class="sim-lots"><summary>Recibos que ya no llegan (${all.length - on.length})</summary>${billsTable(all.filter((b) => !b.active), m, true)}</details>` : ''}</div>

    <div class="card" id="gMoves"><div class="card-head"><h3>Movimientos<span class="sub">Pulsa uno para cambiar su categoría</span></h3></div>
      <div class="toolbar"><input id="gSearch" type="search" placeholder="Buscar…" aria-label="Buscar en los movimientos" value="${esc(u.q)}">
        <select id="gCat" aria-label="Categoría">${catOptions(m, u.cat, '<option value="">Todas las categorías</option>')}</select>
        ${u.shop ? `<button class="g-chip on" id="gShopOff" title="Quitar este filtro">${esc(u.shop)} ✕</button>` : ''}</div>
      <div id="gList"></div></div>
    <p class="hint money-note">${m.cardFrom ? 'Los recibos de la tarjeta que salen en la cuenta no se suman como gasto: ya está cada compra por separado.' : 'Aún no has añadido los movimientos de la tarjeta: sus recibos salen como «Tarjeta sin detalle».'}${m.banks.filter((b) => b.cardFrom && b.first < b.cardFrom).map((b) => ` ${several ? `En ${esc(b.name)}, antes` : 'Antes'} del ${fd(b.cardFrom)} no hay detalle y salen como «Tarjeta sin detalle».`).join('')}
      Las devoluciones restan. ${m.mine ? 'Lo que pasas a la cuenta común, a otro banco tuyo o a inversiones no cuenta como gasto.' : 'La compra de la casa no cuenta como gasto.'}${m.scope === 'all' ? ' Lo que pasas de tus bancos a la cuenta común se cuenta una sola vez, cuando se gasta.' : ''}${loose ? ` <button class="link" data-g="sort">Quedan ${times(loose, 'comercio', 'comercios')} sin clasificar</button>.` : ''}
      ${several ? `Movimientos de ${m.banks.map((b) => `${esc(b.name)}, del ${fd(b.first)} al ${fd(b.last)}`).join('; ')}.` : `Movimientos del ${fd(m.first)} al ${fd(m.last)}.`} <button class="link" data-g="csv">Descargarlos en CSV</button>.</p>`;
  }

  function billsTable(list, m, off) {
    return `<div class="table-wrap"><table class="gains-table g-table"><thead><tr><th>Recibo</th><th class="hide-s">Cada cuánto</th><th class="num">Último</th>${off ? '<th class="num">En total</th>' : '<th class="num">12 meses</th><th class="num hide-s">Cada recibo</th>'}</tr></thead><tbody>${list.map((b) => `<tr class="click" data-shop="${esc(b.name)}" data-all="1"><td><b>${esc(b.name)}</b><div class="tk-sub">${esc(m.byId.get(b.cat).name)}</div></td><td class="hide-s">${b.every}</td>
      <td class="num">${M(b.lastAmount)}<div class="tk-sub">${fd(b.last)}</div></td>${off ? `<td class="num">${M(b.total)}</td>` : `<td class="num"><b>${M(b.year)}</b></td><td class="num hide-s">${b.rise === null || Math.abs(b.rise) < 0.01 ? '<span class="muted">igual</span>' : `<span class="${b.rise > 0 ? 'neg' : 'pos'}">${b.rise > 0 ? '▲ sube' : '▼ baja'} ${pctPlain(Math.abs(b.rise), 0)}</span>`}</td>`}</tr>`).join('')}</tbody></table></div>`;
  }

  /** Pone en palabras lo que contesta Gastos.ask. Siempre dice de qué y de cuándo habla, para que se vea si ha entendido otra cosa. */
  function answerHtml(a, m) {
    if (!a) return '';
    const we = gWe(m);
    const name = (id) => (m.byId.get(id) || { name: id }).name, per = (p) => (p.year ? `en ${p.year}` : /^(desde|todos)/.test(p.label) ? (p.label.startsWith('todos') ? 'desde el principio' : p.label) : /^(hoy|ayer)$/.test(p.label) ? p.label : /^ultim|^últim/.test(p.label) ? `en ${p.label.endsWith('mes') ? 'el' : 'los'} ${p.label}` : `en ${p.label}`);
    const list = (names) => (names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' y ' + names[names.length - 1]);
    const on = a.about && a.about.length ? ` en <b>${list(a.about.map(esc))}</b>` : '', box = (big, lines, more) => `<div class="g-answer"><p class="g-say">${big}</p>${lines ? `<p>${lines}</p>` : ''}${more || ''}</div>`;
    const moves = (l) => `<ul class="g-mini">${l.map((x) => `<li><span class="muted">${fd(x.date)}</span><span>${esc(x.shop)}</span><b class="num">${M(x.spent)}</b></li>`).join('')}</ul>`;
    const top = (rows, by, whole, k) => `<ul class="g-mini">${rows.slice(0, k || 6).map((r) => `<li><span>${esc(by === 'cat' ? name(r.key) : r.key)}</span><span class="muted">${whole > 0 ? pctPlain(r.total / whole, 0) : ''}</span><b class="num">${M(r.total)}</b></li>`).join('')}</ul>`;
    const see = a.found && a.found.length === 1 && a.found[0].type !== 'text' && a.period ? `<button class="link small" data-see="${esc(a.found[0].type)}" data-id="${esc(a.found[0].id)}" data-y="${a.period.year || ''}">Ver los pagos</button>` : '';
    if (a.kind === 'desconocido') return box(`No encuentro nada con «${esc(a.word)}».`, 'Prueba con el nombre de una tienda o de una categoría, y con un año o un mes si quieres: «¿cuánto ' + we('gastamos', 'gasté') + ' en farmacia en 2024?».' + (m.allBanks.some((x) => x.shared) && m.allBanks.some((x) => !x.shared) && m.scope !== 'all' ? ` Busco solo en «${m.mine ? 'Míos' : 'Compartido'}»: prueba también en «Todo».` : ''));
    if (a.kind === 'nada') return box('Todavía no hay movimientos.');
    if (a.kind === 'comun') return a.n ? box(`Has puesto <b>${M(a.total)}</b> en la cuenta común ${per(a.period)}.`, `${cap(times(a.n, 'vez', 'veces'))}.${a.months >= 1.5 ? ` Sale a ${M(a.perMonth)} al mes.` : ''} No cuenta como gasto tuyo: se gasta después, desde la común.`) : box(`No veo dinero tuyo a la cuenta común ${per(a.period)}.`, 'Si lo hay, pulsa ese movimiento y ponle la categoría «Lo que pongo en la común».');
    if (a.kind === 'ingresos') return a.total > 0 ? box(`Han entrado <b>${M(a.total)}</b> ${per(a.period)}.`, a.months >= 1.5 ? `Sale a ${M(a.perMonth)} al mes.` : '', top(a.sources.map((x) => ({ key: x.name, total: x.total })), 'shop', a.total)) : box(`No veo ingresos ${per(a.period)}.`);
    if (a.kind === 'saldo' && a.banks.length > 1) return box(`Entre todas las cuentas hay <b>${M(a.balance.amount)}</b>.`, 'Es el saldo del último movimiento que has cargado de cada banco.', `<ul class="g-mini">${a.banks.map((x) => `<li><span>${esc(x.name)}</span><span class="muted">${fd(x.balance.date)}</span><b class="num">${M(x.balance.amount)}</b></li>`).join('')}</ul>`);
    if (a.kind === 'saldo') return a.balance ? box(`En la cuenta hay <b>${M(a.balance.amount)}</b>.`, `Es el saldo del último movimiento que has cargado, el ${fd(a.balance.date)}.`) : box('No sé el saldo: falta el fichero de la cuenta.');
    if (a.kind === 'consejos') return a.items.length ? box(`${we('Podríais', 'Podrías')} gastar unos <b class="money">${int(a.items.reduce((t, x) => t + x.save, 0))} €</b> menos al año.`, 'Estas son las ideas que más pesan. Abajo están todas, explicadas.', `<ul class="g-mini">${a.items.filter((x) => x.save).slice(0, 5).map((x) => `<li><span>${esc(x.title)}</span><span></span><b class="num">${M(x.save)}</b></li>`).join('')}</ul>`) : box('No veo nada claro que recortar con los datos que hay.');
    if (a.kind === 'recibos') {
      if (a.up) return a.items.length ? box(`${cap(times(a.items.length, 'recibo ha subido', 'recibos han subido'))} en los últimos 12 meses.`, 'Comparo lo que cuesta cada recibo de media con los 12 meses anteriores.', `<ul class="g-mini">${a.items.map((b) => `<li><span>${esc(b.name)}</span><span class="neg">▲ ${pctPlain(b.rise, 0)}</span><b class="num">${M(b.per)}</b></li>`).join('')}</ul>`) : box('Ningún recibo ha subido de forma clara en los últimos 12 meses.');
      const y = a.items.reduce((t, b) => t + b.year, 0);
      return box(`${we('Tenéis', 'Tienes')} <b>${times(a.items.length, 'recibo activo', 'recibos activos')}</b>, que suman <b>${M(y / 12)}</b> al mes.`, `Son ${M(y)} en los últimos 12 meses.`, `<ul class="g-mini">${a.items.map((b) => `<li><span>${esc(b.name)}</span><span class="muted">${b.every}</span><b class="num">${M(b.year)}</b></li>`).join('')}</ul>`);
    }
    if (a.kind === 'aportaciones') {
      if (!a.people.length) return box(`No veo dinero puesto ${per(a.period)}${a.only.length ? ` por ${list(a.only.map(esc))}` : ''}.`);
      const whole = a.all.reduce((t, x) => t + x.total, 0), one = a.people[0];
      return box(a.only.length === 1 ? `${esc(one.who)} ha puesto <b>${M(one.total)}</b> ${per(a.period)}.` : `${a.people.length > 1 ? `Quien más ha puesto ${per(a.period)} es <b>${esc(one.who)}</b>: ${M(one.total)}` : `${esc(one.who)} ha puesto ${M(one.total)} ${per(a.period)}`}.`, a.other > 0.5 ? `Además han entrado ${M(a.other)} de ayudas, bizum y otros.` : '', top(a.all.map((x) => ({ key: x.who, total: x.total })), 'shop', whole));
    }
    if (a.kind === 'comparar') {
      const d = a.a.total - a.b.total, what = a.b.total > 0 ? ` (${pctPlain(Math.abs(d) / a.b.total, 0)})` : '';
      return box(Math.abs(d) < 1 ? `${we('Habéis', 'Has')} gastado lo mismo${on}.` : `${we('Habéis', 'Has')} gastado <span class="g-diff ${d > 0 ? 'neg' : 'pos'}">${d > 0 ? '▲' : '▼'} ${M(Math.abs(d))} ${d > 0 ? 'más' : 'menos'}</span>${what}${on} ${per(a.a.period)}.`, a.detail || !on ? '' : 'Ojo: en el periodo antiguo faltan los detalles de la tarjeta, así que la comparación se queda corta.',
        `<ul class="g-mini">${[a.a, a.b].map((x) => `<li><span>${esc(cap(x.period.label))}</span><span class="muted">${times(x.n, 'pago', 'pagos')}</span><b class="num">${M(x.total)}</b></li>`).join('')}</ul>`);
    }
    if (a.kind === 'meses') {
      const l = a.months.slice().sort((x, y) => (a.asc ? x.total - y.total : y.total - x.total));
      if (!l.length) return box('No hay datos de ese periodo.');
      return box(`El mes que ${a.asc ? 'menos' : 'más'} ${we('gastasteis', 'gastaste')}${on} ${per(a.period)} fue <b>${monthLong(l[0].month)}</b>: ${M(l[0].total)}.`, '', `<ul class="g-mini">${l.slice(0, 6).map((r) => `<li><span>${esc(cap(monthLong(r.month)))}</span><span></span><b class="num">${M(r.total)}</b></li>`).join('')}</ul>`);
    }
    if (a.kind === 'dias') {
      const D = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'], l = a.days.slice().sort((x, y) => y.total - x.total);
      return box(`El día que más ${we('gastáis', 'gastas')}${on} es el <b>${D[l[0].day]}</b>.`, `Cuento las compras ${per(a.period)}, sin los recibos.`, `<ul class="g-mini">${a.days.map((r) => `<li><span>${cap(D[r.day])}</span><span class="muted">${times(r.n, 'compra', 'compras')}</span><b class="num">${M(r.total)}</b></li>`).join('')}</ul>`);
    }
    if (a.kind === 'ultima') return a.list.length ? box(`La última vez${on} fue el <b>${fd(a.list[0].date)}</b>: ${M(a.list[0].spent)}.`, `En total hay ${times(a.n, 'pago', 'pagos')}.`, moves(a.list.slice(0, 5))) : box(`No veo ningún pago${on}.`);
    if (a.kind === 'grandes') return a.list.length ? box(`El pago más grande${on} ${per(a.period)} fue de <b>${M(a.list[0].spent)}</b> en ${esc(a.list[0].shop)}, el ${fd(a.list[0].date)}.`, '', moves(a.list)) : box(`No veo pagos${on} ${per(a.period)}.`);
    if (a.kind === 'ranking') return a.rows.length ? box(`${a.by === 'cat' ? 'En lo que' : 'Donde'} más ${we('gastáis', 'gastas')}${on} ${per(a.period)} es <b>${esc(a.by === 'cat' ? name(a.rows[0].key) : a.rows[0].key)}</b>: ${M(a.rows[0].total)}.`, `En total fueron ${M(a.total)}.`, top(a.rows, a.by, a.total, 8) + see) : box(`No veo gastos${on} ${per(a.period)}.`);
    if (!a.n && Math.abs(a.total) < 0.005) return box(`No ${we('habéis', 'has')} gastado nada${on} ${per(a.period)}.`);
    const prev = a.prev && a.prev.total > 0 ? `${spendDiff(a.total, a.prev.total, a.period.year ? `en ${a.period.year - 1}` : 'en el mismo periodo del año anterior')}.` : '';
    return box(a.times ? `Han sido <b>${times(a.days, 'día', 'días')}</b>${on} ${per(a.period)}, con ${times(a.n, 'pago', 'pagos')}: ${M(a.total)} en total.` : a.avg && a.months >= 1.5 ? `${we('Gastáis', 'Gastas')} <b>${M(a.perMonth)}</b> al mes${on} ${per(a.period)}.` : `${we('Habéis', 'Has')} gastado <b>${M(a.total)}</b>${on} ${per(a.period)}.`,
      [a.avg && a.months >= 1.5 ? `En total, ${M(a.total)}.` : '', !a.times && a.n ? `${cap(times(a.n, 'pago', 'pagos'))}${a.n > 1 ? `, ${M(a.total / a.n)} de media` : ''}.` : '', !a.avg && a.months >= 1.5 ? `Sale a ${M(a.perMonth)} al mes.` : '', prev].filter(Boolean).join(' '),
      (a.rows.length > 1 ? top(a.rows, on ? 'shop' : 'cat', a.total) : a.list.length ? moves(a.list.filter((x) => x.spent > 0).slice(0, 5)) : '') + see);
  }

  /** Lista de movimientos con sus filtros. Se repinta sola para no perder lo que se escribe en el buscador. */
  function paintMoves() {
    const box = $('#gList'); if (!box) return;
    const m = gModel(), u = gUi(), p = u.month ? Gastos.monthPeriod(+u.month.slice(0, 4), +u.month.slice(5)) : Gastos.yearPeriod(m, u.year || null), t = Gastos.plain(u.q), when = Gastos.inside(p);
    const list = m.list.filter((x) => when(x) && (!u.cat || x.cat === u.cat) && (!u.shop || x.shop === u.shop) && (!t || (Gastos.plain(x.concept) + ' ' + Gastos.plain(x.shop) + ' ' + Gastos.plain(m.byId.get(x.cat).name)).includes(t) || Math.abs(x.amount).toFixed(2).replace('.', ',').startsWith(u.q.trim())));
    const total = list.reduce((s, x) => s + (x.kind === 'gasto' ? x.spent : 0), 0), came = list.reduce((s, x) => s + (x.kind === 'entra' ? x.amount : 0), 0);
    box.innerHTML = list.length ? `<p class="small muted" style="margin:0 0 6px">${times(list.length, 'movimiento', 'movimientos')}${total ? ` · gastado ${M(total)}` : ''}${came ? ` · ha entrado ${M(came)}` : ''}</p>
      <ul class="g-list">${list.slice(0, u.shown).map((x) => `<li><button type="button" data-move="${x.i}"><span class="g-date small muted">${fd(x.date)}</span><span class="g-what"><b>${esc(x.shop)}</b><span class="tk-sub">${esc(m.byId.get(x.cat).name)}${x.src === 't' ? ' · Tarjeta' : x.bill ? ' · Domiciliado' : ''}${x.off ? ' · Anulado o devuelto' : ''}${m.banks.length > 1 ? ' · ' + esc((m.banks.find((b) => b.id === x.bank) || { name: '' }).name) : ''}</span></span>
        <span class="num ${x.kind === 'no' || x.off ? 'muted' : x.amount > 0 ? 'pos' : ''}">${M(x.amount, { signed: 1 })}</span></button></li>`).join('')}</ul>
      ${list.length > u.shown ? `<button class="btn ghost sm" id="gMore" style="margin-top:12px">Ver más (quedan ${int(list.length - u.shown)})</button>` : ''}` : '<p class="hint">Nada con estos filtros.</p>';
  }

  afterRender.gastos = () => {
    $$('[data-g]').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.g === 'add') return openGastosFiles();
      if (b.dataset.g === 'sort') return openGastosSort();
      if (b.dataset.g === 'banks') return openBanks();
      download(`gastos-${today()}.csv`, Gastos.toCsv(gModel()), 'text/csv');
    }));
    $$('[data-scope]').forEach((b) => b.addEventListener('click', () => { const id = b.dataset.scope; Object.assign(gUi(), { scope: id, cat: '', shop: '', q: '', shown: 25, ask: '', allCats: false }); render(); $(`[data-scope="${id}"]`).focus({ preventScroll: true }); }));
    if (!gTx().length || !gModel().list.length) return;
    const m = gModel(), u = gUi(), view = $('#view');
    const show = (f, all) => { Object.assign(u, { cat: '', shop: '', q: '', shown: 25 }, f); if (all) { u.year = ''; u.month = ''; } render(); $('#gMoves').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    bindYears('gYears', (v) => { u.year = v; u.month = ''; u.shown = 25; render(); });
    const mo = $('#gMonth'); if (mo) mo.addEventListener('change', () => { u.month = mo.value; u.shown = 25; render(); $('#gMonth').focus({ preventScroll: true }); });
    const ask = (text) => { u.ask = text.trim(); $('#gQ').value = u.ask; $('#gAnswer').innerHTML = u.ask ? answerHtml(Gastos.ask(u.ask, m, today()), m) : ''; };
    $('#gAsk').addEventListener('submit', (e) => { e.preventDefault(); ask($('#gQ').value); });
    $$('[data-ask]').forEach((b) => b.addEventListener('click', () => ask(b.dataset.ask)));
    $('#gAnswer').addEventListener('click', (e) => { const b = e.target.closest('[data-see]'); if (b) { u.year = b.dataset.y; u.month = ''; show({ [b.dataset.see === 'cat' ? 'cat' : 'shop']: b.dataset.id }); } });
    $$('[data-cat]', view).forEach((b) => b.addEventListener('click', () => show({ cat: b.dataset.cat })));
    $$('[data-shop]', view).forEach((b) => b.addEventListener('click', () => show({ shop: b.dataset.shop }, b.dataset.all)));
    $$('[data-in]', view).forEach((b) => b.addEventListener('click', () => show(b.dataset.in ? { cat: 'aporta', q: '', shop: (m.list.find((x) => x.who === b.dataset.in) || {}).shop || '' } : { cat: 'recibido' })));
    const tips = $$('[data-tip]').length ? Gastos.advice(m) : [];
    $$('[data-tip]').forEach((b) => b.addEventListener('click', () => { const r = tips[+b.dataset.tip].ref; u.year = m.last.slice(0, 4); u.month = ''; show(r.cat ? { cat: r.cat } : { shop: r.shop }); }));
    const more = $('#gAllCats'); if (more) more.addEventListener('click', () => { u.allCats = !u.allCats; render(); });
    $('#gSearch').addEventListener('input', (e) => { u.q = e.target.value; u.shown = 25; paintMoves(); });
    $('#gCat').addEventListener('change', (e) => { u.cat = e.target.value; u.shown = 25; paintMoves(); });
    const off = $('#gShopOff'); if (off) off.addEventListener('click', () => { u.shop = ''; off.remove(); paintMoves(); });
    $('#gList').addEventListener('click', (e) => { const b = e.target.closest('[data-move]'); if (b) openMove(+b.dataset.move); else if (e.target.closest('#gMore')) { u.shown += 100; paintMoves(); } });
    paintMoves();
    const byYear = !u.year, data = byYear ? m.years.slice().reverse().map((y) => { const s = Gastos.summary(m, Gastos.yearPeriod(m, y)); return { id: String(y), label: String(y), fixed: s.fixed, rest: s.total - s.fixed, total: s.total, name: String(y) }; })
      : Gastos.byMonth(m, Gastos.yearPeriod(m, u.year)).map((x) => ({ id: x.month, label: cap(new Date(x.month + '-15T12:00:00').toLocaleDateString('es-ES', { month: 'short' }).replace('.', '')), ...x, name: cap(monthLong(x.month)) }));
    Charts.stack($('#chGastos'), data.map((d) => ({ ...d, parts: [d.rest, d.fixed] })), {
      label: byYear ? 'Gasto de cada año' : 'Gasto de cada mes', selected: u.month || null,
      onClick: (d) => { if (byYear) u.year = d.id; else u.month = u.month === d.id ? '' : d.id; u.shown = 25; render(); },
      tip: (d) => `<span class="muted">${d.name}</span><br><b>${money(d.total)}</b><br>Compras ${money(d.rest)}<br>Recibos ${money(d.fixed)}`,
    });
  };

  /** Regla nueva para un comercio: cambia las que ya le ponen ese nombre y añade la suya. */
  function gRule(rules, x, cat, name) {
    const out = rules.map((r) => (r[2] && r[2] === x.shop ? [r[0], cat, name || r[2]] : r[0] === x.key ? [r[0], cat, name] : r).filter((v, i) => i < 2 || v));
    if (!out.some((r) => Gastos.norm(r[0]) === x.key)) out.push(name && name !== x.shop ? [x.key, cat, name] : [x.key, cat]);
    return out;
  }

  /** Ventana de un movimiento: cambiar su categoría, o la de todos los del mismo sitio. */
  function openMove(i) {
    const m = gModel(), x = m.full[i], same = m.full.filter((y) => y.shop === x.shop).length, bank = m.allBanks.find((b) => b.id === x.bank), special = ['pagotarjeta', 'tarjeta', 'compracasa', 'paso', 'sueldo'].includes(x.cat) || x.pair || x.who && x.who !== 'Otra cuenta' || x.cat === 'ayudas';
    const d = modal(`<header class="modal-head"><h2>${esc(x.shop)}</h2><button class="icon-btn" data-close>✕</button></header>
      <form id="gMoveForm" class="stack">
        <div><div class="kv"><span class="muted">Importe</span><b>${M(x.amount, { signed: 1 })}</b></div><div class="kv"><span class="muted">Fecha</span><b>${fd(x.date)}</b></div>
          <div class="kv"><span class="muted">En el banco sale como</span><b style="text-align:right;overflow-wrap:anywhere">${esc(x.concept)}</b></div><div class="kv"><span class="muted">De</span><b>${x.src === 't' ? 'La tarjeta' : x.bill ? 'La cuenta (domiciliado)' : 'La cuenta'}</b></div>${bank ? `<div class="kv"><span class="muted">Banco</span><b>${esc(bank.name)} (${bank.shared ? 'compartido' : 'mío'})</b></div>` : ''}</div>
        <label class="field"><span>Categoría</span><select name="cat">${catOptions(m, x.cat)}</select></label>
        ${same > 1 || !special ? `<fieldset class="g-scope"><legend class="small muted">Cambiar</legend>
          ${special ? '' : `<label class="check"><input type="radio" name="scope" value="all" checked> ${same > 1 ? `Los ${int(same)} de «${esc(x.shop)}» y los que vengan` : `Este y los que vengan de «${esc(x.shop)}»`}</label>`}
          <label class="check"><input type="radio" name="scope" value="one" ${special ? 'checked' : ''}> Solo este</label></fieldset>` : ''}
        ${special ? '' : `<label class="field"><span>Nombre (para juntarlo con otro, escribe el mismo)</span><input name="name" autocomplete="off" value="${esc(x.shop)}" list="gShops"></label><datalist id="gShops">${[...new Set(m.full.map((y) => y.shop))].sort((a, b) => a.localeCompare(b, 'es')).map((n) => `<option value="${esc(n)}">`).join('')}</datalist>`}
        <footer class="modal-foot"><span class="grow"></span><button type="button" class="btn ghost" data-close>Cancelar</button><button class="btn primary">Guardar</button></footer></form>`);
    $('#gMoveForm', d).addEventListener('submit', (e) => {
      e.preventDefault();
      const f = e.target, cat = f.cat.value, all = f.scope && f.scope.value === 'all', name = f.name && f.elements.name ? f.elements.name.value.trim() : '';
      if (all) {
        const tx = gTx().map((t, k) => (m.full[k].shop === x.shop && t[5] ? Gastos.withCat(t, '') : t));
        gSave({ tx, rules: gRule((S.data.gastos.rules || []), x, cat, name && name !== x.shop ? name : '') });
      } else gSave({ tx: gTx().map((t, k) => (k === i ? Gastos.withCat(t, cat) : t)) });
      closeModal(); commit(); toast('Guardado');
    });
  }

  /** Clasificar de golpe lo que ha quedado sin categoría, y crear categorías propias. */
  function openGastosSort() {
    const m = gModel(), rows = Gastos.group(m.full.filter((x) => x.cat === 'otros'), (x) => x.shop), own = m.cats.filter((c) => c.own), some = new Map(m.full.filter((x) => x.cat === 'otros').map((x) => [x.shop, x]));
    const d = modal(`<header class="modal-head"><h2>Categorías</h2><button class="icon-btn" data-close>✕</button></header><div class="stack">
      <form id="gNewCat" class="g-ask-row"><input name="n" autocomplete="off" maxlength="40" placeholder="Nombre de una categoría nueva" aria-label="Nombre de una categoría nueva"><button class="btn ghost">Crear</button></form>
      ${own.length ? `<div>${own.map((c) => `<div class="kv"><span>${esc(c.name)}</span><button class="btn danger ghost sm" data-delcat="${esc(c.id)}">Borrar</button></div>`).join('')}</div>` : ''}
      ${rows.length ? `<h3 class="sim-h">Sin clasificar (${rows.length})</h3><p class="hint">Elige una categoría en los que reconozcas; el resto puede quedarse así. Valdrá también para los que vengan.</p>
        <form id="gSortForm"><div class="g-sort">${rows.map((r, k) => `<label class="g-sort-row"><span><b>${esc(r.key)}</b><span class="tk-sub">${times(r.n, 'pago', 'pagos')} · ${M(r.total)} · último ${fd(r.last)}</span></span><select data-k="${k}">${catOptions(m, 'otros')}</select></label>`).join('')}</div>
        <footer class="modal-foot"><span class="grow"></span><button type="button" class="btn ghost" data-close>Cancelar</button><button class="btn primary">Guardar</button></footer></form>` : '<p class="hint">Todo está clasificado. Para cambiar algo, pulsa un movimiento de la lista.</p>'}</div>`, { wide: true });
    $('#gNewCat', d).addEventListener('submit', (e) => {
      e.preventDefault();
      const n = e.target.n.value.trim();
      if (!n) return toast('Escribe el nombre.', true);
      if (m.cats.some((c) => Gastos.plain(c.name) === Gastos.plain(n))) return toast('Esa categoría ya existe.', true);
      gSave({ cats: [...(S.data.gastos.cats || []), { id: uid(), name: n }] }); commit(); toast('Categoría creada'); openGastosSort();
    });
    $$('[data-delcat]', d).forEach((b) => b.addEventListener('click', async () => {
      const id = b.dataset.delcat, c = m.byId.get(id), n = m.full.filter((x) => x.cat === id).length;
      closeModal();
      if (await confirmBox('Borrar categoría', `<p>¿Borrar «${esc(c.name)}»?${n ? ` ${n === 1 ? 'Su movimiento vuelve a la categoría que le toque' : `Sus ${int(n)} movimientos vuelven a la categoría que les toque`}; no se pierde ninguno.` : ''}</p>`, 'Borrar', true)) {
        gSave({ cats: S.data.gastos.cats.filter((k) => k.id !== id), rules: (S.data.gastos.rules || []).filter((r) => r[1] !== id), tx: gTx().map((t) => (t[5] === id ? Gastos.withCat(t, '') : t)) }); commit(); toast('Categoría borrada');
      }
    }));
    const f = $('#gSortForm', d);
    if (f) f.addEventListener('submit', (e) => {
      e.preventDefault();
      let rules = S.data.gastos.rules || [], n = 0;
      $$('select[data-k]', f).forEach((el) => { if (el.value !== 'otros') { rules = gRule(rules, some.get(rows[+el.dataset.k].key), el.value, ''); n++; } });
      if (n) { gSave({ rules }); closeModal(); commit(); toast(`${n} ${n === 1 ? 'comercio clasificado' : 'comercios clasificados'}`); } else closeModal();
    });
  }

  const bankKind = (name, shared) => `<select name="${name}"><option value="1" ${shared ? 'selected' : ''}>Compartido</option><option value="" ${shared ? '' : 'selected'}>Solo míos</option></select>`;

  /** Los bancos: cambiar el nombre, decir si son compartidos o propios, o quitarlos con sus movimientos. */
  function openBanks() {
    const c = gModel(), list = c.allBanks;
    const d = modal(`<header class="modal-head"><h2>Bancos</h2><button class="icon-btn" data-close>✕</button></header><form id="gBanks" class="stack">
      <p class="hint">Lo compartido es lo que gastáis desde la cuenta común. Lo tuyo sale de tu dinero. Puedes cambiarlo cuando quieras: no se pierde nada.</p>
      ${list.map((b, i) => `<fieldset class="g-bank"><legend class="sr-only">${esc(b.name)}</legend><label class="field"><span>Nombre</span><input name="n${i}" maxlength="40" autocomplete="off" required value="${esc(b.name)}"></label><label class="field"><span>De quién son los gastos</span>${bankKind('k' + i, b.shared)}</label>
        <p class="small muted">${b.n ? `${times(b.n, 'movimiento', 'movimientos')}, del ${fd(b.first)} al ${fd(b.last)}` : 'Sin movimientos'} <button type="button" class="link small" data-delbank="${esc(b.id)}">Quitar</button></p></fieldset>`).join('')}
      <p class="hint">Para añadir otro banco, pulsa «Añadir ficheros» y elige el suyo.</p>
      <footer class="modal-foot"><span class="grow"></span><button type="button" class="btn ghost" data-close>Cancelar</button><button class="btn primary">Guardar</button></footer></form>`);
    const f = $('#gBanks', d);
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const next = list.map((b, i) => ({ id: b.id, name: f.elements['n' + i].value.trim(), shared: !!f.elements['k' + i].value }));
      if (next.some((b) => !b.name)) return toast('Escribe el nombre de cada banco.', true);
      if (new Set(next.map((b) => Gastos.plain(b.name))).size < next.length) return toast('Hay dos bancos con el mismo nombre.', true);
      gSave({ banks: next }); Object.assign(gUi(), { year: null, month: '', cat: '', shop: '' }); closeModal(); commit(); toast('Guardado');
    });
    $$('[data-delbank]', d).forEach((el) => el.addEventListener('click', async () => {
      const b = list.find((x) => x.id === el.dataset.delbank); closeModal();
      if (await confirmBox('Quitar banco', `<p>¿Quitar «${esc(b.name)}» y ${b.n === 1 ? 'su movimiento' : `sus ${int(b.n)} movimientos`}? No se puede deshacer, pero puedes volver a añadir los ficheros. Las categorías que hayas enseñado se conservan.</p>`, 'Quitar', true)) {
        const banks = gBanks().filter((x) => x.id !== b.id); gSave({ tx: gTx().filter((t) => Gastos.bankOf(t) !== b.id), banks }); Object.assign(gUi(), { year: null, month: '', cat: '', shop: '' }); commit(); toast('Banco quitado');
      }
    }));
  }

  /** Añadir ficheros: se leen aquí mismo, se propone de qué banco es cada uno y solo se guarda lo nuevo al confirmar. */
  function openGastosFiles() {
    const d = modal(`<header class="modal-head"><h2>Añadir ficheros del banco</h2><button class="icon-btn" data-close>✕</button></header><div class="stack">
      <p class="hint">Puedes elegir varios a la vez, también de bancos distintos: los movimientos de la cuenta (PDF o CSV), los de la tarjeta (CSV) y tu lista de categorías (CSV). Lo que ya esté no se repite, así que da igual si las fechas se pisan.</p>
      <label class="field"><span>Ficheros</span><input type="file" id="gFiles" multiple accept=".pdf,.csv,.txt,application/pdf,text/csv"></label><div id="gFilesOut"></div></div>`, { wide: true });
    const banks = gBanks(), out = $('#gFilesOut', d), kinds = new Map(), typed = new Map();
    let items = [], rules = [], cats = [], ruled = 0;
    const nameOf = (v, i) => (v === 'other' ? (typed.get(i) || '').trim() : v.startsWith('new:') ? v.slice(4) : (banks.find((b) => b.id === v) || { name: '' }).name);
    /** Si el nombre escrito ya es un banco de la cartera, es ese mismo. */
    const same = (name) => banks.find((b) => Gastos.plain(b.name) === Gastos.plain(name));
    const fresh = () => [...new Map(items.map((x, i) => (x.r && x.bank ? nameOf(x.bank, i) : '')).filter((n) => n && !same(n)).map((n) => [Gastos.plain(n), n])).entries()];
    /** Junta todo como quedaría: [movimientos, cuántos nuevos por fichero, bancos]. */
    const mix = () => {
      const all = banks.map((b) => ({ ...b })), made = new Map(); let tx = gTx();
      for (const [k, name] of fresh()) { const id = all.some((b) => b.id === 'b1') ? uid().slice(0, 8) : 'b1'; all.push({ id, name, shared: isShared(k) }); made.set(k, id); }
      items.forEach((x, i) => { if (!x.r) return; const name = x.bank ? nameOf(x.bank, i) : ''; if (!name) { x.added = null; return; } const j = Gastos.merge(tx, x.r.tx, (same(name) || { id: made.get(Gastos.plain(name)) }).id); tx = j.tx; x.added = j.added; x.repeated = j.repeated; });
      return { tx, banks: all };
    };
    /** Un banco nuevo se propone compartido si dos personas ponen dinero en él. */
    const isShared = (k) => (kinds.has(k) ? kinds.get(k) : items.some((x, i) => x.r && x.bank && Gastos.plain(nameOf(x.bank, i)) === k && Gastos.givers(x.r.tx).length > 1));
    const note = (ok, file, text) => `<div class="alert ${ok ? 'ok' : 'warn'}"><span class="ico">${ok ? '✓' : '!'}</span><div style="flex:1;min-width:0"><b style="overflow-wrap:anywhere">${esc(file)}</b><br>${text}</div></div>`;
    const paint = () => {
      mix();
      const news = fresh(), added = items.reduce((t, x) => t + (x.added || 0), 0), known = Gastos.BANKS.filter((n) => !same(n));
      out.innerHTML = `<div class="stack">${items.map((x, i) => {
        if (!x.r) return note(x.ok, x.name, x.text);
        const c = Gastos.chain(x.r.tx), dates = x.r.tx.map((t) => t[0]).sort(), errs = x.r.errors;
        return note(!errs.length && !c.bad && !!x.bank, x.name, `${x.r.src === 't' ? 'Tarjeta' : 'Cuenta'}: ${times(x.r.tx.length, 'movimiento', 'movimientos')}, del ${fd(dates[0])} al ${fd(dates[dates.length - 1])}.${x.added === null ? '' : ` ${x.added ? `<b>${int(x.added)} ${x.added === 1 ? 'nuevo' : 'nuevos'}</b>` : 'Ninguno nuevo'}${x.repeated ? `, ${int(x.repeated)} ya ${x.repeated === 1 ? 'estaba' : 'estaban'}` : ''}.`}${c.n ? (c.bad ? ` En ${times(c.bad, 'fila', 'filas')} el saldo no encaja con la anterior: puede faltar algún movimiento.` : ' El saldo encaja fila a fila.') : ''}${errs.length ? `<br>${errs.slice(0, 3).map(esc).join('<br>')}${errs.length > 3 ? `<br>y ${errs.length - 3} más` : ''}` : ''}
          <label class="g-from"><span>De qué banco es</span><select data-bank="${i}"><option value="">Elige el banco…</option>${banks.length ? `<optgroup label="Los que ya tienes">${banks.map((b) => `<option value="${esc(b.id)}" ${x.bank === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</optgroup>` : ''}<optgroup label="Banco nuevo">${known.map((n) => `<option value="new:${esc(n)}" ${x.bank === 'new:' + n ? 'selected' : ''}>${esc(n)}</option>`).join('')}<option value="other" ${x.bank === 'other' ? 'selected' : ''}>Otro…</option></optgroup></select></label>
          ${x.bank === 'other' ? `<label class="g-from"><span>Nombre del banco</span><input data-typed="${i}" maxlength="40" autocomplete="off" value="${esc(typed.get(i) || '')}"></label>` : ''}`);
      }).join('')}
      ${news.length ? `<div><h3 class="sim-h">${news.length === 1 ? 'Banco nuevo' : 'Bancos nuevos'}</h3>${news.map(([k, name]) => `<label class="g-sort-row"><span><b>${esc(name)}</b><span class="tk-sub">¿De quién son estos gastos?</span></span>${bankKind('kind', isShared(k)).replace('<select', `<select data-kind="${esc(k)}"`)}</label>`).join('')}</div>` : ''}
      ${added || ruled || items.some((x) => x.r && x.added === null) ? '<footer class="modal-foot"><span class="grow"></span><button class="btn primary" id="gDo">Guardar</button></footer>' : ''}</div>`;
      $$('[data-bank]', out).forEach((el) => el.addEventListener('change', () => { const i = +el.dataset.bank; items[i].bank = el.value; paint(); const t = $(`[data-typed="${i}"]`, out) || $(`[data-bank="${i}"]`, out); t.focus(); }));
      $$('[data-typed]', out).forEach((el) => el.addEventListener('change', () => { typed.set(+el.dataset.typed, el.value); paint(); }));
      $$('[data-kind]', out).forEach((el) => el.addEventListener('change', () => kinds.set(el.dataset.kind, !!el.value)));
      const go = $('#gDo', out);
      if (go) go.addEventListener('click', () => {
        const at = items.findIndex((x, i) => x.r && !(x.bank && nameOf(x.bank, i)));
        if (at > -1) { toast(`Di de qué banco es «${items[at].name}».`, true); $(`[data-typed="${at}"]`, out) ? $(`[data-typed="${at}"]`, out).focus() : $(`[data-bank="${at}"]`, out).focus(); return; }
        const r = mix(), n = items.reduce((t, x) => t + (x.added || 0), 0), used = new Set(items.map((x, i) => (x.r && x.added ? Gastos.plain(nameOf(x.bank, i)) : '')).filter(Boolean)), sides = new Set(r.banks.filter((b) => used.has(Gastos.plain(b.name))).map((b) => b.shared));
        gSave({ tx: r.tx, rules, cats, banks: r.banks });
        if (n) Object.assign(gUi(), { year: null, month: '', cat: '', shop: '', q: '' }, sides.size === 1 ? { scope: sides.has(true) ? 'shared' : 'mine' } : {});
        closeModal(); commit(); toast(n ? `${times(n, 'movimiento guardado', 'movimientos guardados')}` : 'Categorías guardadas');
      });
    };
    $('#gFiles', d).addEventListener('change', async (e) => {
      const files = [...e.target.files]; if (!files.length) return;
      out.innerHTML = '<p class="hint">Leyendo…</p>';
      items = []; ruled = 0; typed.clear(); kinds.clear(); rules = ((S.data.gastos || {}).rules || []).slice(); cats = ((S.data.gastos || {}).cats || []).slice();
      for (const file of files) {
        const say = (ok, text) => items.push({ name: file.name, ok, text });
        try {
          const head = new TextDecoder('latin1').decode(await file.slice(0, 5).arrayBuffer());
          let r;
          if (head.startsWith('%PDF')) r = Gastos.fromPdf(await PdfText.read(await file.arrayBuffer()));
          else { const text = await readText(file); r = Gastos.fromRules(text) || Gastos.fromCsv(text); }
          if (!r || (r.kind === 'tx' && !r.tx.length)) { say(false, 'No encuentro movimientos. Tiene que tener las columnas Fecha, Concepto (o Establecimiento) e Importe. Si es un PDF escaneado, no se puede leer: descarga el CSV.'); continue; }
          if (r.kind === 'rules') {
            const made = [];
            for (const [text, name, label] of r.rules) {
              let c = [...Gastos.CATS, ...cats].find((k) => Gastos.plain(k.name) === Gastos.plain(name));
              if (!c) { c = { id: uid(), name }; cats.push(c); made.push(name); }
              const row = label ? [text, c.id, label] : [text, c.id], at = rules.findIndex((k) => Gastos.norm(k[0]) === Gastos.norm(text));
              if (at < 0) rules.push(row); else rules[at] = row;
              ruled++;
            }
            say(true, `Lista de categorías con ${times(r.rules.length, 'comercio', 'comercios')}.${made.length ? ` Categorías nuevas: ${made.map(esc).join(', ')}.` : ''}`);
            continue;
          }
          // ¿De qué banco? El que ya tiene esos mismos movimientos; si no, lo que diga el fichero.
          const had = banks.find((b) => Gastos.merge(gTx(), r.tx, b.id).repeated > Math.min(10, r.tx.length / 2)), guess = had ? had.name : Gastos.guessBank(file.name + ' ' + (r.head || ''), r.tx);
          items.push({ name: file.name, r, bank: !guess ? '' : same(guess) ? same(guess).id : 'new:' + guess });
        } catch (err) { say(false, esc(err.message || 'No se puede leer.')); }
      }
      paint();
    });
  }

  async function updateFxRates() {
    const curs = [...new Set(S.data.assets.map((a) => a.currency).filter((c) => c && c !== 'EUR'))];
    try {
      for (const c of curs) {
        const r = await Vault.FX.rate(c);
        S.data.settings.fxRates[c] = r.rate; S.data.settings.fxDate = r.date;
      }
      commit();
      toast('Tipos de cambio actualizados (BCE)');
    } catch (e) { toast('No se pudo conectar con el BCE: ' + e.message, true); }
  }

  /* ===================== VISTA: AJUSTES ===================== */
  function viewAjustes() {
    const key = keyInfo();
    const st = S.data.settings, g = st.github || {};
    return `<div class="settings">
      <div class="card"><div class="card-head"><h3>Copias de seguridad</h3></div>
        <p>La copia está <b>cifrada con tu contraseña</b>; guárdala en tu nube o un USB. ${st.lastBackup ? `Última: ${new Date(st.lastBackup).toLocaleDateString('es-ES')}.` : 'Aún no has hecho ninguna.'}</p>
        <div class="btns">
          <button class="btn primary sm" id="backupBtn" ${S.demo ? 'disabled' : ''}>Descargar copia cifrada</button>
          <button class="btn ghost sm" id="restoreBtn" ${S.demo ? 'disabled' : ''}>Restaurar copia</button>
        </div>
        <input type="file" id="restoreInApp" accept=".json" hidden>
      </div>

      <div class="card"><div class="card-head"><h3>Excel / CSV</h3></div>
        <p>Exporta desde tu Excel como «CSV UTF-8 (delimitado por comas)» e impórtalo aquí. Reconoce columnas en español o inglés y números con coma decimal.</p>
        <div class="btns">
          <button class="btn primary sm" data-act="import">Importar CSV</button>
          <button class="btn ghost sm" id="templateBtn">Descargar plantilla</button>
          <button class="btn ghost sm" id="exportCsvBtn">Exportar operaciones (CSV)</button>
        </div>
      </div>

      <div class="card"><div class="card-head"><h3>Cartera online</h3><span class="pill ${ghReady() ? 'on' : ''}">${ghReady() ? 'Conectada' : 'Sin conectar'}</span></div>
        <p>Ten la misma cartera en el móvil y en el ordenador. Se guarda <b>cifrada</b> en un repositorio <b>privado</b> tuyo de GitHub.</p>
        <form id="ghForm" class="stack">
          <h4 class="step">1 · Conectar este dispositivo</h4>
          <div class="grid2">
            <label class="field"><span>Usuario de GitHub</span><input name="owner" value="${esc(g.owner || pagesSite().owner)}" placeholder="tu-usuario" autocapitalize="none"></label>
            <label class="field"><span>Repositorio privado</span><input name="repo" value="${esc(g.repo || 'cartera-datos')}" autocapitalize="none"></label>
          </div>
          <label class="field"><span>Llave (token) de GitHub</span><input name="token" type="password" value="${esc(g.token || '')}" placeholder="github_pat_…" autocomplete="off"></label>
          <label class="field"><span>La llave caduca el</span><input name="expires" type="date" value="${esc(ghReady() ? key.date : '')}"></label>
          <p class="hint"><a href="${KEY_URL}" target="_blank" rel="noopener">Crear la llave en GitHub</a>: elige <b>Only select repositories</b> → solo el repositorio privado, con permiso <b>Contents: Read and write</b>.</p>
          <details><summary>Opciones avanzadas</summary>
            <div class="grid2" style="margin-top:10px">
              <label class="field"><span>Fichero</span><input name="path" value="${esc(g.path || 'cartera.vault.json')}"></label>
              <label class="field"><span>Rama (opcional)</span><input name="branch" value="${esc(g.branch || '')}" placeholder="main"></label>
            </div>
            <label class="check" style="margin-top:10px"><input type="checkbox" name="autoSync" ${st.autoSync ? 'checked' : ''}> Guardar online automáticamente cada cambio</label>
          </details>
          <div class="btns">
            <button class="btn primary sm" ${S.demo ? 'disabled' : ''}>${ghReady() ? 'Guardar conexión' : 'Conectar'}</button>
            ${ghReady() ? `<button type="button" class="btn ghost sm" id="ghPull">Sincronizar ahora</button>
            <button type="button" class="btn ghost sm danger" id="ghOff">Desconectar</button>` : ''}
          </div>
        </form>
        <div class="stack" style="margin-top:18px">
          <h4 class="step">2 · Entrar solo con la contraseña en cualquier dispositivo ${S.access ? '<span class="pill on">Activo</span>' : ''}</h4>
          <p>${S.access ? 'Cualquier dispositivo que abra esta web te pedirá solo la contraseña. Vuelve a crear el fichero si renuevas la llave.' : 'Crea el fichero <b>acceso.json</b> y súbelo al repositorio de la web. Dentro va la llave, cifrada con tu contraseña.'}</p>
          <div class="btns">
            <button type="button" class="btn ${S.access ? 'ghost' : 'primary'} sm" id="accessBtn" ${ghReady() && !S.demo ? '' : 'disabled'}>Crear acceso.json</button>
            ${pagesSite().upload ? `<a class="btn ghost sm" href="${esc(pagesSite().upload)}" target="_blank" rel="noopener">Subirlo a GitHub</a>` : ''}
          </div>
        </div>
        ${ghReady() && !S.demo ? keyHelp(key) : ''}
      </div>

      <div class="card"><div class="card-head"><h3>Cálculo fiscal</h3></div>
        <label class="check"><input type="checkbox" id="washRule" ${st.washRule ? 'checked' : ''}> Aplicar la regla de los dos meses (recompra de valores homogéneos)</label>
        <p style="margin-top:10px">Si vendes con pérdidas y compras el mismo valor en los 2 meses anteriores o posteriores, esa pérdida no se declara hasta que vendas las acciones recompradas. La app la suma al coste de esas acciones.</p>
      </div>

      ${scopeCard()}

      ${targetsCard()}

      <div class="card"><div class="card-head"><h3>Brókeres</h3></div>
        <p>En este orden salen en Activos, en Posiciones y al apuntar una operación.</p>
        ${brokerOrder().map((b, i, all) => `<div class="kv broker-row"><span><b>${esc(b)}</b>${pastBroker(b) ? ' <span class="faint small">solo operaciones antiguas</span>' : ''}</span><span class="row gap-s">
          <button class="btn ghost sm" data-rename="${esc(b)}" aria-label="Cambiar ${esc(b)}">Cambiar</button>
          <button class="btn ghost sm" data-drop="${esc(b)}" aria-label="Borrar ${esc(b)}">Borrar</button>
          <button class="btn ghost sm" data-move="${i}" data-by="-1" aria-label="Subir ${esc(b)}" ${i ? '' : 'disabled'}>↑</button>
          <button class="btn ghost sm" data-move="${i}" data-by="1" aria-label="Bajar ${esc(b)}" ${i < all.length - 1 ? '' : 'disabled'}>↓</button></span></div>`).join('')}
        <div class="btns" style="margin-top:12px"><button class="btn ghost sm" id="newBroker">Añadir bróker</button></div>
      </div>

      <div class="card"><div class="card-head"><h3>Seguridad</h3></div>
        <label class="field" style="max-width:260px"><span>Bloqueo automático por inactividad</span>
          <select id="autoLock">${[[0, 'Nunca'], [5, '5 minutos'], [15, '15 minutos'], [30, '30 minutos'], [60, '1 hora']].map(([v, l]) => `<option value="${v}" ${+st.autoLockMin === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <div class="btns" style="margin-top:14px">
          <button class="btn ghost sm" id="changePw" ${S.demo ? 'disabled' : ''}>Cambiar contraseña</button>
        </div>
      </div>

      <div class="card"><div class="card-head"><h3>Datos</h3></div>
        <div class="kv"><span class="muted">Activos</span><b>${S.data.assets.length}</b></div>
        <div class="kv"><span class="muted">Operaciones</span><b>${S.data.ops.length}</b></div>
        ${S.result.props.length ? `<div class="kv"><span class="muted">Apuntes de cuentas de fondeo</span><b>${S.result.props.length}</b></div>` : ''}
        ${(S.data.money || []).length ? `<div class="kv"><span class="muted">Apuntes de Money</span><b>${S.data.money.length}</b></div>` : ''}
        ${gTx().length ? `<div class="kv"><span class="muted">Movimientos de Gastos</span><b>${gTx().length.toLocaleString('es-ES')}</b></div>` : ''}
        <div class="kv"><span class="muted">Guardado</span><b>${S.demo ? 'No (demo)' : ghReady() ? 'Cifrado aquí y online' : 'Cifrado en este navegador'}</b></div>
        <div class="btns" style="margin-top:12px"><button class="btn danger sm" id="wipeBtn" ${S.demo ? 'disabled' : ''}>Borrar todas las operaciones</button></div>
      </div>
    </div>`;
  }
  afterRender.ajustes = () => {
    bindTargets(); bindScope();
    $('#newBroker').addEventListener('click', askBroker);
    $$('[data-rename]').forEach((b) => b.addEventListener('click', () => renameBroker(b.dataset.rename)));
    $$('[data-drop]').forEach((b) => b.addEventListener('click', () => dropBroker(b.dataset.drop)));
    $$('[data-move]').forEach((btn) => btn.addEventListener('click', () => {
      const list = brokerOrder(), i = +btn.dataset.move, j = i + +btn.dataset.by;
      [list[i], list[j]] = [list[j], list[i]];
      S.data.settings.brokerOrder = list;
      commit();
    }));
    const st = S.data.settings;
    $('#backupBtn').addEventListener('click', async () => {
      const vault = await S.session.encrypt(S.data);
      download(`cartera-fifo-${today()}.json`, JSON.stringify(vault), 'application/json');
      st.lastBackup = new Date().toISOString();
      commit();
    });
    $('#restoreBtn').addEventListener('click', () => $('#restoreInApp').click());
    $('#restoreInApp').addEventListener('change', async (e) => {
      const file = e.target.files[0]; e.target.value = '';
      if (!file) return;
      try {
        const vault = JSON.parse(await file.text());
        if (!Vault.isVault(vault)) throw new Error('No es una copia de Cartera FIFO.');
        let data;
        try { data = await S.session.decrypt(vault); }
        catch (err) {
          const pw = await askPassword('Contraseña de la copia', 'Esta copia se creó con otra contraseña.');
          if (!pw) return;
          data = (await Vault.Session.open(vault, pw)).data;
        }
        const ok = await confirmBox('Restaurar copia', `<p>Se sustituirán tus datos actuales por los de la copia (${(data.ops || []).length} operaciones). Se mantendrá tu contraseña actual.</p>`, 'Restaurar', true);
        if (!ok) return;
        const gh = st.github;
        S.data = migrate(data); S.data.settings.github = gh;
        commit(); toast('Copia restaurada');
      } catch (err) { toast(err.message, true); }
    });
    $('#templateBtn').addEventListener('click', () => download('plantilla-cartera.csv', CSV.template(), 'text/csv;charset=utf-8'));
    $('#exportCsvBtn').addEventListener('click', () => download(`operaciones-${today()}.csv`, CSV.exportOperations(S.data), 'text/csv;charset=utf-8'));
    $('#ghForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd2 = new FormData(e.target);
      const old = ghCfg();
      const prev = JSON.stringify([ghCfg().owner, ghCfg().repo, ghCfg().path, ghCfg().branch]);
      st.github = { owner: fd2.get('owner').trim(), repo: fd2.get('repo').trim(), path: fd2.get('path').trim() || 'cartera.vault.json', branch: fd2.get('branch').trim(), token: fd2.get('token').trim() };
      st.github.tokenAt = st.github.token === old.token && old.tokenAt ? old.tokenAt : new Date().toISOString();
      st.keyExpires = fd2.get('expires') ? { date: fd2.get('expires'), at: st.github.tokenAt } : undefined;
      st.autoSync = !!fd2.get('autoSync');
      S.ghSha = null;
      if (!ghReady()) { toast('Completa usuario, repositorio y token', true); return; }
      if (prev !== JSON.stringify([st.github.owner, st.github.repo, st.github.path, st.github.branch])) Vault.Store.setSynced(null);
      recompute(); await saveLocal(); clearTimeout(syncTimer); syncTimer = null;
      if (await ghPush()) { toast('Cartera guardada online'); syncPrices(true); }
      if (S.data) render();
    });
    // Al pegar otra llave se propone un año desde hoy, salvo que ya se haya escrito la fecha
    const gf = $('#ghForm').elements; let dated = false;
    gf.expires.addEventListener('input', () => { dated = true; });
    gf.token.addEventListener('input', () => { if (!dated) gf.expires.value = gf.token.value.trim() === (ghCfg().token || '') ? keyInfo().date : localDay(Date.now() + 365 * 864e5); });
    if (S.ui.toKey) { S.ui.toKey = false; setTimeout(() => { const c = $('#keyHelp'); if (c) c.scrollIntoView({ block: 'start' }); }, 60); }
    const pull = $('#ghPull'); if (pull) pull.addEventListener('click', () => ghPull(true).then(syncPrices));
    $('#accessBtn').addEventListener('click', () => createAccess());
    const off = $('#ghOff'); if (off) off.addEventListener('click', () => { st.github = {}; S.ghSha = null; clearTimeout(syncTimer); syncTimer = null; Vault.Store.setSynced(null); commit(); refreshBadge(); });
    $('#washRule').addEventListener('change', (e) => { st.washRule = e.target.checked; commit(); });
    $('#autoLock').addEventListener('change', (e) => { st.autoLockMin = +e.target.value; commit(); resetIdle(); });
    $('#changePw').addEventListener('click', changePassword);
    $('#wipeBtn').addEventListener('click', async () => {
      const ok = await confirmBox('Borrar todo', `<p>Se eliminarán <b>${S.data.ops.length} operaciones y ${S.data.assets.length} activos</b>${S.result.props.length ? `, y también <b>${S.result.props.length} apuntes de cuentas de fondeo</b>` : ''}.${(S.data.money || []).length || gTx().length ? ' Lo que tienes en Money y en Gastos no se toca.' : ''} Descarga antes una copia si tienes dudas. No se puede deshacer.</p>`, 'Borrar todo', true);
      if (ok) { S.data.ops = []; S.data.assets = []; S.data.props = []; S.data.settings.brokerOrder = []; S.data.settings.offBrokers = []; commit(); toast('Datos borrados'); }
    });
  };

  /* ---------------- Renovar la llave ---------------- */
  const KEY_URL = 'https://github.com/settings/personal-access-tokens/new?name=Cartera&amp;description=Cartera%20FIFO&amp;expires_in=365&amp;contents=write';
  /** Ajustes → Cartera online: la fecha límite y los pasos para cambiar la llave. */
  function keyHelp(k) {
    const up = pagesSite().upload;
    return `<div class="stack key-help" id="keyHelp">
      <h4 class="step">3 · Renovar la llave una vez al año</h4>
      ${k.date ? `<div class="alert ${k.soon ? 'warn' : 'info'}"><span class="ico">${k.soon ? '!' : 'i'}</span><div>Fecha límite: <b>${fd(k.date)}</b> (${k.text}). ${k.soon ? '' : `Te avisaré en Resumen ${KEY_WARN} días antes.`}</div></div>` : '<p>Pon arriba, en «La llave caduca el», la fecha que indica GitHub y te avisaré antes.</p>'}
      <details ${k.soon || S.ui.toKey ? 'open' : ''}><summary>Cómo renovarla, paso a paso</summary>
        <ol class="key-steps">
          <li>Mejor desde el ordenador, pulsa <a href="${KEY_URL}" target="_blank" rel="noopener">Crear la llave en GitHub</a> y entra en tu cuenta.</li>
          <li>En <b>Repository access</b> elige <b>Only select repositories</b> y marca solo <b>${esc(ghCfg().repo)}</b>. En los permisos, <b>Contents</b> tiene que estar en <b>Read and write</b>.</li>
          <li>Pulsa <b>Generate token</b> y copia la llave: empieza por <b>github_pat_</b> y solo se enseña una vez. No la pegues en ningún otro sitio.</li>
          <li>Vuelve aquí y pégala arriba, en <b>«Llave (token) de GitHub»</b>, en lugar de la antigua. Comprueba la fecha en <b>«La llave caduca el»</b> y pulsa <b>«Guardar conexión»</b>.</li>
          <li>Pulsa <b>«Crear acceso.json»</b> y escribe la contraseña de tu cartera. Se descargará un fichero.</li>
          <li>${up ? `Entra en <a href="${esc(up)}" target="_blank" rel="noopener">Subirlo a GitHub</a>` : 'Entra en el repositorio de la web, en <b>Add file → Upload files</b>'}, arrastra ese fichero y pulsa <b>Commit changes</b>. Tiene que llamarse <b>acceso.json</b>, sin un «(1)» detrás.</li>
        </ol>
        <p class="hint">En unos minutos, tus otros dispositivos cogerán la llave nueva al entrar con la contraseña.</p>
        <p class="hint"><b>¿Y si se pasa la fecha?</b> No pierdes nada: entras igual en los dispositivos que ya usas y los cambios se guardan ahí. Solo dejan de sincronizarse y de llegar precios nuevos. Hasta renovarla, apunta operaciones en un solo dispositivo.</p>
      </details></div>`;
  }

  /* ---------------- Acceso solo con contraseña ---------------- */
  const MIN_ONLINE = 12; // el fichero de acceso es público: la contraseña es lo único que lo protege

  /** Usuario y repositorio de la web cuando está en GitHub Pages (https://usuario.github.io/repo/). */
  function pagesSite() {
    const m = /^([^.]+)\.github\.io$/.exec(location.hostname);
    if (!m) return { owner: '', upload: '' };
    const repo = location.pathname.split('/').filter(Boolean)[0];
    return { owner: m[1], upload: repo && !/\.html$/.test(repo) ? `https://github.com/${m[1]}/${repo}/upload/main` : '' };
  }

  /** Vuelve a mirar si hay acceso publicado (sin conexión se conserva lo que ya se sabía). */
  async function refreshAccess() { S.access = (await Vault.Access.load()) || S.access; }

  async function saveAccess(pw) {
    const file = await Vault.Access.build(ghCfg(), pw);
    download(Vault.Access.FILE, JSON.stringify(file), 'application/json');
    toast('acceso.json descargado: súbelo al repositorio de la web');
  }

  async function createAccess() {
    const pw = await askPassword('Crear acceso.json', 'Escribe la contraseña de tu cartera. Será la que pida la web en cualquier dispositivo.');
    if (!pw) return;
    try {
      if (S.dirty || !S.lastVault) await saveLocal();
      await Vault.Session.open(S.lastVault, pw);
      if (pw.length < MIN_ONLINE) {
        await chooseBox('Contraseña demasiado corta', `<p>El fichero de acceso será público, así que tu contraseña es lo único que lo protege. Cámbiala en <b>Seguridad</b> por una de al menos ${MIN_ONLINE} caracteres (por ejemplo, cuatro palabras al azar) y vuelve a crearlo.</p>`, [['ok', 'Entendido', 'primary']]);
        return;
      }
      await saveAccess(pw);
    } catch (e) { toast(e.message, true); }
  }

  function changePassword() {
    const d = modal(`<form id="cpForm" class="stack">
      <header class="modal-head"><h2>Cambiar contraseña</h2></header>
      <label class="field"><span>Nueva contraseña</span><input type="password" id="cp1" minlength="8" required></label>
      <label class="field"><span>Repítela</span><input type="password" id="cp2" minlength="8" required></label>
      <p class="hint">Tus copias antiguas seguirán abriéndose con la contraseña anterior.${S.access ? ' Se descargará un <b>acceso.json</b> nuevo: súbelo a GitHub para que los demás dispositivos pidan la contraseña nueva.' : ''}</p>
      <p class="err" id="cpErr"></p>
      <footer class="modal-foot"><span class="grow"></span><button type="button" class="btn ghost" id="cpCancel">Cancelar</button><button class="btn primary">Cambiar</button></footer>
    </form>`);
    $('#cpCancel').addEventListener('click', closeModal);
    $('#cpForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if ($('#cp1').value !== $('#cp2').value) { $('#cpErr').textContent = 'No coinciden.'; return; }
      const pw = $('#cp1').value;
      await refreshAccess(); // puede haberse publicado con la app ya abierta
      if (S.access && ghReady() && pw.length < MIN_ONLINE) { $('#cpErr').textContent = `Con la cartera online usa al menos ${MIN_ONLINE} caracteres.`; return; }
      S.session = await Vault.Session.create(pw);
      await persist();
      closeModal();
      toast('Contraseña cambiada');
      if (S.access && ghReady()) await saveAccess(pw);
    });
    return d;
  }

  /* ===================== FORMULARIO DE OPERACIÓN ===================== */
  let opCtx = null; // {op}

  function fillAssetSelect(sel, selected) {
    const assets = S.data.assets.slice().sort((a, b) => a.ticker.localeCompare(b.ticker));
    sel.innerHTML = `<option value="">Elige…</option>` + assets.map((a) => `<option value="${a.id}" ${a.id === selected ? 'selected' : ''}>${esc(a.ticker)} · ${esc(a.name || '')}</option>`).join('');
  }

  /** Destino de un traspaso: solo fondos de inversión (y el ya elegido, por si su tipo cambió). */
  function fillDestSelect(sel, selected) {
    const funds = S.data.assets.filter((a) => a.type === 'Fondo' || a.id === selected).sort((a, b) => a.ticker.localeCompare(b.ticker));
    sel.innerHTML = `<option value="">${funds.length ? 'Elige fondo…' : 'Crea antes el fondo de destino (tipo Fondo)'}</option>` + funds.map((a) => `<option value="${a.id}" ${a.id === selected ? 'selected' : ''}>${esc(a.ticker)} · ${esc(a.name || '')}</option>`).join('');
  }

  function openOp(op, preset) {
    preset = preset || {};
    if (!S.data.assets.length && !op) {
      toast('Primero crea el activo (ticker) que has comprado');
      openAsset(null, (a) => openOp(null, { assetId: a.id, type: 'buy' }));
      return;
    }
    opCtx = { op };
    const f = $('#opForm');
    f.reset();
    const o = op || { type: preset.type || 'buy', date: today(), assetId: preset.assetId || (S.ui.opsFilter.asset.length === 1 ? S.ui.opsFilter.asset[0] : '') };
    $('#opTitle').textContent = op ? 'Editar operación' : 'Nueva operación';
    fillAssetSelect(f.assetId, o.assetId);
    f.date.value = o.date;
    f.qty.value = toInput(o.qty); f.price.value = toInput(o.price);
    f.amount.value = toInput(o.amount); f.withholding.value = toInput(o.withholding); f.withholdingES.value = toInput(o.withholdingES);
    f.dqty.value = o.type === 'dividend' ? toInput(o.qty) : '';
    f.ratio.value = toInput(o.ratio);
    f.fee.value = toInput(o.fee); f.tax.value = toInput(o.tax); f.feeQty.value = toInput(o.feeQty);
    f.tqty.value = o.type === 'transfer' ? toInput(o.qty) : ''; f.tamount.value = o.type === 'transfer' ? toInput(o.amount) : '';
    f.tqtyIn.value = toInput(o.qtyIn); f.tdateIn.value = o.dateIn || '';
    f.adir.value = o.type === 'adjust' && o.qty > 0 ? 'in' : 'out'; f.aqty.value = o.type === 'adjust' ? toInput(Math.abs(o.qty || 0) || '') : ''; f.aamount.value = o.type === 'adjust' ? toInput(o.amount) : '';
    fillDestSelect(f.toAssetId, o.toAssetId);
    fillBrokers(op ? o.broker || '' : assetBroker(o.assetId) || lastBroker());
    f.notes.value = o.notes || '';
    const a = assetById(o.assetId);
    f.fx.value = toInput(op ? o.fx : (a && a.currency !== 'EUR' ? S.data.settings.fxRates[a.currency] : ''));
    $('#opDelete').classList.toggle('hidden', !op);
    setOpType(o.type);
    $('#opDialog').showModal();
    updateOpForm();
  }
  const lastBroker = () => { const ops = FIFO.sortOps(S.data.ops); return (ops.length && ops[ops.length - 1].broker) || ''; };

  /** Desplegable de brókeres: los ya usados y «Otro…», que deja escribir uno nuevo. */
  const NEW_BROKER = '__new__', NO_BROKER = '__none__';
  function fillBrokers(selected, f, first) {
    f = f || $('#opForm');
    const names = brokerOrder();
    f.broker.innerHTML = `${first || '<option value="">Sin indicar</option>'}${names.map((b) => `<option value="${esc(b)}">${esc(b)}</option>`).join('')}<option value="${NEW_BROKER}">Otro…</option>`;
    f.broker.value = names.length ? selected : NEW_BROKER;
    f.brokerNew.value = '';
    f.brokerNew.classList.toggle('hidden', f.broker.value !== NEW_BROKER);
  }
  function readBroker(f) {
    f = f || $('#opForm');
    if (f.broker.value === NO_BROKER) return '';
    if (f.broker.value !== NEW_BROKER) return f.broker.value;
    const name = f.brokerNew.value.trim();
    return sameBroker(name) || name;
  }
  /** En una operación nueva, el bróker sigue al activo mientras no se elija otro a mano. */
  function followBroker() {
    if (opCtx && !opCtx.op && !opCtx.brokerSet) fillBrokers(assetBroker($('#opForm').assetId.value) || lastBroker());
  }

  function setOpType(type) {
    const f = $('#opForm');
    f.dataset.type = type;
    $$('#opType button').forEach((b) => b.classList.toggle('on', b.dataset.type === type));
    $$('[data-for]', f).forEach((el) => el.classList.toggle('hidden', !el.dataset.for.split(' ').includes(type)));
    updateOpForm();
  }

  function readOp() {
    const f = $('#opForm');
    const type = f.dataset.type;
    const a = assetById(f.assetId.value);
    const base = {
      id: opCtx.op ? opCtx.op.id : '__new__',
      seq: opCtx.op ? opCtx.op.seq : Date.now(),
      type, date: f.date.value, assetId: f.assetId.value,
      broker: readBroker(), notes: f.notes.value.trim(),
    };
    const fx = a && a.currency !== 'EUR' ? pn(f.fx.value) : 1;
    if (type === 'buy' || type === 'sell') Object.assign(base, { qty: pn(f.qty.value), price: pn(f.price.value), fx, fee: pn(f.fee.value) || 0, tax: pn(f.tax.value) || 0 });
    if ((type === 'buy' || type === 'sell') && pn(f.feeQty.value)) base.feeQty = Math.abs(pn(f.feeQty.value));
    if (type === 'transfer') Object.assign(base, { qty: pn(f.tqty.value), qtyIn: pn(f.tqtyIn.value), amount: pn(f.tamount.value) || 0, toAssetId: f.toAssetId.value, dateIn: f.tdateIn.value || f.date.value });
    if (type === 'adjust') {
      const q = pn(f.aqty.value) || 0, add = f.adir.value === 'in';
      Object.assign(base, { qty: add ? q : -Math.abs(q), amount: add ? pn(f.aamount.value) || 0 : 0 });
    }
    if (type === 'dividend') Object.assign(base, { amount: pn(f.amount.value), withholding: pn(f.withholding.value) || 0, withholdingES: pn(f.withholdingES.value) || 0, qty: pn(f.dqty.value), fx, fee: pn(f.fee.value) || 0 });
    if (type === 'split') base.ratio = pn(f.ratio.value);
    return { op: base, asset: a };
  }

  function validateOp(op, a) {
    if (!op.date) return 'Indica la fecha.';
    if (!a) return 'Elige el activo.';
    if ((op.type === 'buy' || op.type === 'sell') && !(op.qty > 0)) return 'La cantidad debe ser mayor que 0.';
    if ((op.type === 'buy' || op.type === 'sell') && !(op.price >= 0) ) return 'Indica el precio.';
    if (op.type === 'dividend' && !(op.amount > 0)) return 'Indica el importe bruto del dividendo.';
    if (op.type === 'split' && !(op.ratio > 0)) return 'Indica el ratio del split.';
    if (op.type === 'transfer') {
      if (!(op.qty > 0)) return 'Indica las participaciones que salen.';
      if (!op.toAssetId || op.toAssetId === op.assetId) return 'Elige el fondo de destino.';
      if (!(op.qtyIn > 0)) return 'Indica las participaciones recibidas en el destino.';
      if (op.dateIn < op.date) return 'La fecha de entrada no puede ser anterior a la de salida.';
      return null;
    }
    if (op.type === 'adjust') {
      if (!op.qty) return 'Indica la cantidad.';
      return op.qty < 0 && $('#opForm').adir.value === 'in' ? 'Escribe la cantidad sin signo. Para restar, elige «Quitar unidades».' : null;
    }
    if (op.type !== 'split' && a.currency !== 'EUR' && !(op.fx > 0)) return `Indica el tipo de cambio ${a.currency}/€ de esa fecha (botón BCE).`;
    return null;
  }

  function updateOpForm() {
    if (!opCtx) return;
    const f = $('#opForm');
    $('#adjCost').classList.toggle('hidden', f.adir.value !== 'in');
    const { op, asset } = readOp();
    const c = asset ? asset.currency : 'EUR';
    $$('.cur', f).forEach((e) => (e.textContent = `(${c})`));
    $$('.cur-name', f).forEach((e) => (e.textContent = c));
    $('#fxRow').classList.toggle('hidden', !asset || c === 'EUR' || !['buy', 'sell', 'dividend'].includes(op.type));
    const pv = $('#opPreview');
    const err = validateOp(op, asset);
    if (err) { pv.innerHTML = `<span class="muted">${esc(err)}</span>`; return; }
    // Simulación con el motor real
    const others = S.data.ops.filter((x) => !opCtx.op || x.id !== opCtx.op.id);
    const trial = { ...S.data, ops: [...others, op] };
    const res = FIFO.compute(trial, { washRule: S.data.settings.washRule, fxRates: S.data.settings.fxRates });
    let html = '';
    if (op.type === 'buy' || op.type === 'sell') {
      const gross = op.qty * op.price;
      const eur = FIFO.toEur(gross, op.fx);
      html += `<div class="tax-line"><span>Importe</span><b>${c !== 'EUR' ? cur(gross, c) + ' → ' : ''}${money(eur)}</b></div>`;
      if (op.type === 'buy') {
        html += `<div class="tax-line"><span>Coste de adquisición (con gastos)</span><b>${money(eur + op.fee + op.tax)}</b></div>`;
        html += `<div class="tax-line"><span>Coste por acción</span><b>${money((eur + op.fee + op.tax) / op.qty)}</b></div>`;
        const affected = res.sales.filter((s) => s.wash.some((w) => w.buyOpId === op.id));
        if (affected.length) html += `<div class="alert warn" style="margin-top:8px"><span class="ico">!</span><div>Esta compra activa la <b>regla de los dos meses</b> sobre la venta con pérdidas del ${affected.map((s) => fd(s.date)).join(', ')}: esa pérdida no computará y se sumará al coste de estas acciones.</div></div>`;
      } else {
        const s = res.sales.find((x) => x.opId === op.id);
        if (s) {
          const y = +op.date.slice(0, 4);
          const before = FIFO.taxReport(S.result, { untilYear: y })[y] || { cuota: 0 };
          const after = FIFO.taxReport(res, { untilYear: y })[y];
          html += `<div class="tax-line"><span>Valor de transmisión (− gastos)</span><b>${money(s.proceeds)}</b></div>
            <div class="tax-line"><span>Valor de adquisición FIFO</span><b>${money(s.cost)}</b></div>
            <div class="tax-line"><span>Resultado</span><b class="${cls(s.gain)}">${signed(s.gain)}${s.cost > 0.005 ? ' · ' + pct(s.gain / s.cost) : ''}</b></div>
            ${s.deferred > 0.005 ? `<div class="tax-line"><span>Pérdida diferida (regla 2 meses)</span><b>${money(s.deferred)}</b></div>` : ''}
            <div class="tax-line"><span>Efecto estimado en tu cuota ${y}</span><b>${signed(after.cuota - before.cuota)}</b></div>
            <div class="small faint" style="margin-top:6px">Sale de: ${s.matches.map((m) => `${qf(m.qty)} uds. compradas el ${fd(m.buyDate)}`).join(' · ')}</div>
            ${asset.type === 'Fondo' ? '<div class="small faint" style="margin-top:4px">¿Es un traspaso a otro fondo? Usa «Traspaso»: no tributa.</div>' : ''}`;
          const w = res.warnings.find((x) => x.opId === op.id);
          if (w) html += `<div class="alert warn" style="margin-top:8px"><span class="ico">!</span><div>${esc(w.text)}</div></div>`;
        }
      }
    } else if (op.type === 'dividend') {
      const d = res.dividends.find((x) => x.opId === op.id);
      if (d) html += `<div class="tax-line"><span>Bruto</span><b>${money(d.gross)}</b></div><div class="tax-line"><span>Retenciones</span><b>${money(-(d.whOrigin + d.whES))}</b></div><div class="tax-line"><span>Neto cobrado</span><b>${money(d.net)}</b></div>`;
    } else if (op.type === 'transfer') {
      const t = (res.transfers || []).find((x) => x.opId === op.id);
      if (t) {
        html += `<div class="tax-line"><span>Coste FIFO que se traspasa</span><b>${money(t.cost)}</b></div>
          ${t.latent !== null ? `<div class="tax-line"><span>Plusvalía que queda aplazada</span><b class="${cls(t.latent)}">${signed(t.latent)}</b></div>` : ''}
          <div class="small faint" style="margin-top:6px">No tributa. Las ${qf(t.qtyIn)} participaciones de ${esc(t.to)} heredan las fechas: ${t.parts.map((m) => fd(m.date)).join(', ')}.</div>`;
        const w = res.warnings.find((x) => x.opId === op.id);
        if (w) html += `<div class="alert warn" style="margin-top:8px"><span class="ico">!</span><div>${esc(w.text)}</div></div>`;
      }
    } else if (op.type === 'adjust') {
      const p = res.positions.find((x) => x.assetId === op.assetId);
      if (p) html += `<div class="tax-line"><span>Cantidad en cartera hoy (con este ajuste)</span><b>${qf(+p.qty.toFixed(8))}</b></div><div class="small faint">${op.qty < 0 ? 'No es una venta: el coste de las unidades retiradas se reparte entre las que quedan.' : 'Unidades añadidas con el coste indicado.'}</div>`;
    } else if (op.type === 'split') {
      const p = S.result.positions.find((x) => x.assetId === op.assetId);
      if (p) html += `<div class="tax-line"><span>Acciones actuales → tras el split</span><b>${qf(p.qty)} → ${qf(p.qty * op.ratio)}</b></div><div class="small faint">El coste total no cambia; solo se reparte entre más (o menos) acciones.</div>`;
    }
    pv.innerHTML = html;
  }

  function bindOpForm() {
    const f = $('#opForm');
    $$('#opType button').forEach((b) => b.addEventListener('click', () => setOpType(b.dataset.type)));
    f.addEventListener('input', updateOpForm);
    f.broker.addEventListener('change', () => {
      if (opCtx) opCtx.brokerSet = true;
      const other = f.broker.value === NEW_BROKER;
      f.brokerNew.classList.toggle('hidden', !other);
      if (other) f.brokerNew.focus();
    });
    f.brokerNew.addEventListener('input', () => { if (opCtx) opCtx.brokerSet = true; });
    f.assetId.addEventListener('change', () => {
      followBroker();
      const a = assetById(f.assetId.value);
      if (a && a.currency !== 'EUR' && !f.fx.value) f.fx.value = toInput(S.data.settings.fxRates[a.currency]);
      updateOpForm();
    });
    $('#opNewAsset').addEventListener('click', () => {
      const d = $('#opDialog');
      openAsset(null, (a) => { const dest = f.toAssetId.value; fillAssetSelect(f.assetId, a.id); fillDestSelect(f.toAssetId, dest); followBroker(); updateOpForm(); if (!d.open) d.showModal(); });
    });
    $('#fxFetch').addEventListener('click', async () => {
      const a = assetById(f.assetId.value);
      if (!a || a.currency === 'EUR') return;
      try {
        const r = await Vault.FX.rate(a.currency, f.date.value);
        f.fx.value = toInput(r.rate);
        toast(`BCE ${fd(r.date)}: 1 € = ${toInput(r.rate)} ${a.currency}`);
        updateOpForm();
      } catch (e) { toast('No se pudo obtener el tipo del BCE', true); }
    });
    f.addEventListener('submit', (e) => {
      const btn = e.submitter;
      if (!btn || btn.value !== 'ok') { opCtx = null; return; }
      const { op, asset } = readOp();
      const err = validateOp(op, asset);
      if (err) { e.preventDefault(); toast(err, true); return; }
      if (op.id === '__new__') op.id = uid();
      if (opCtx.op) S.data.ops[S.data.ops.findIndex((x) => x.id === op.id)] = op;
      else S.data.ops.push(op);
      opCtx = null;
      closeModal();
      commit();
      toast('Operación guardada');
    });
    $('#opDelete').addEventListener('click', async () => {
      const op = opCtx.op;
      $('#opDialog').close();
      const ok = await confirmBox('Eliminar operación', `<p>¿Eliminar la ${TYPE_LABEL[op.type].toLowerCase()} del ${fd(op.date)}?</p>`, 'Eliminar', true);
      if (ok) { S.data.ops = S.data.ops.filter((x) => x.id !== op.id); commit(); toast('Operación eliminada'); }
      opCtx = null;
    });
  }

  /* ===================== FORMULARIO DE ACTIVO ===================== */
  let assetCtx = null;
  function openAsset(asset, onSaved, inBroker) {
    assetCtx = { asset, onSaved };
    const f = $('#assetForm');
    f.reset();
    $('#assetTitle').textContent = asset ? `Editar ${asset.ticker}` : 'Nuevo activo';
    const a = asset || { currency: 'EUR', type: 'Acción' };
    f.ticker.value = a.ticker || ''; f.name.value = a.name || ''; f.isin.value = a.isin || '';
    f.type.value = a.type || 'Acción'; f.currency.value = a.currency || 'EUR';
    f.price.value = toInput(priceOf(a).price); f.yahoo.value = a.yahoo || ''; f.target.value = toInput(a.target); f.sellFee.value = a.sellFee || ''; f.sector.value = a.sector || '';
    f.watch.checked = !!a.watch; f.notes.value = a.notes || '';
    fillGroup(a.group);
    $('.cur', f).textContent = `(${f.currency.value})`;
    const own = asset ? assetBroker(asset.id) || NO_BROKER : inBroker || '';
    fillBrokers(own, f, `${asset ? '' : '<option value="">Elige bróker…</option>'}<option value="${NO_BROKER}">Ninguno todavía</option>`);
    lockPrice();
    f.sellFee.placeholder = asset ? `Automática: ${feeText(sellFee({ ...asset, sellFee: '' }))}` : 'Automática';
    $('#assetDelete').classList.toggle('hidden', !asset);
    $('#assetDialog').showModal();
  }
  /** Grupo para los pesos deseados. «Automático» dice cuál le toca según lo escrito en la ficha. */
  function fillGroup(group) {
    const f = $('#assetForm');
    f.group.innerHTML = groupOptions({ ticker: f.ticker.value, name: f.name.value, type: f.type.value, sector: f.sector.value, group });
  }
  /** Con precio automático no se escribe a mano: para hacerlo hay que quitar el código. */
  function lockPrice() {
    const f = $('#assetForm'), a = assetCtx && assetCtx.asset;
    f.price.disabled = !!(a && priceOf(a).auto && f.yahoo.value.trim().toUpperCase() === a.yahoo);
    f.price.title = f.price.disabled ? 'Se lee solo. Para escribirlo a mano, borra el código de Yahoo Finance.' : '';
  }
  function bindAssetForm() {
    const f = $('#assetForm');
    f.yahoo.addEventListener('input', lockPrice);
    [f.ticker, f.name, f.type, f.sector].forEach((el) => el.addEventListener('input', () => fillGroup(f.group.value)));
    f.broker.addEventListener('change', () => {
      const other = f.broker.value === NEW_BROKER;
      f.brokerNew.classList.toggle('hidden', !other);
      if (other) f.brokerNew.focus();
    });
    f.currency.addEventListener('change', () => ($('.cur', f).textContent = `(${f.currency.value})`));
    f.addEventListener('submit', (e) => {
      if (!e.submitter || e.submitter.value !== 'ok') return;
      const ticker = f.ticker.value.trim().toUpperCase();
      const dup = S.data.assets.find((x) => x.ticker === ticker && (!assetCtx.asset || x.id !== assetCtx.asset.id));
      if (dup) { e.preventDefault(); toast(`Ya existe un activo con el ticker ${ticker}`, true); return; }
      const broker = readBroker(f);
      if (!broker && f.broker.value !== NO_BROKER) { e.preventDefault(); toast(f.broker.value === NEW_BROKER ? 'Escribe el nombre del bróker.' : 'Elige de qué bróker es.', true); return; }
      const data = {
        ticker, broker, name: f.name.value.trim(), isin: f.isin.value.trim().toUpperCase(), type: f.type.value, currency: f.currency.value,
        yahoo: f.yahoo.value.trim().toUpperCase(), price: pn(f.price.value), target: pn(f.target.value), sellFee: parseFee(f.sellFee.value) ? f.sellFee.value.trim() : '', sector: f.sector.value.trim(), watch: f.watch.checked, notes: f.notes.value.trim(),
      };
      let a = assetCtx.asset;
      if (a) {
        if (a.currency !== data.currency && S.data.ops.some((o) => o.assetId === a.id)) toast('Ojo: cambiar la divisa no recalcula los tipos de cambio de operaciones ya guardadas', true);
        const now = priceOf(a);
        if (f.price.value === toInput(now.price)) { // sin tocar: no convierte un precio automático en manual, salvo que se quite el código
          if (now.auto && !data.yahoo) { data.price = now.price; data.priceDate = now.date; } else delete data.price;
        }
        else data.priceDate = today();
        if (!data.yahoo && a.yahoo === undefined) delete data.yahoo;
        Object.assign(a, data);
      } else {
        a = { id: uid(), ...data, priceDate: data.price ? today() : null };
        S.data.assets.push(a);
      }
      if (f.group.value) a.group = f.group.value; else delete a.group;
      const cb = assetCtx.onSaved; assetCtx = null;
      commit();
      if (cb) setTimeout(() => cb(a), 0);
    });
    $('#assetDelete').addEventListener('click', async () => {
      const a = assetCtx.asset;
      const n = S.data.ops.filter((o) => o.assetId === a.id).length;
      $('#assetDialog').close();
      const ok = await confirmBox('Eliminar activo', `<p>¿Eliminar <b>${esc(a.ticker)}</b>${n ? ` y ${n === 1 ? 'su <b>operación</b>' : `sus <b>${n} operaciones</b>`}` : ''}? No se puede deshacer.</p>`, 'Eliminar', true);
      if (ok) { S.data.ops = S.data.ops.filter((o) => o.assetId !== a.id); S.data.assets = S.data.assets.filter((x) => x.id !== a.id); commit(); }
    });
  }

  /* ===================== IMPORTACIÓN CSV ===================== */
  function openImport() {
    modal(`
      <header class="modal-head"><h2>Importar operaciones desde CSV</h2><button class="icon-btn" data-close>✕</button></header>
      <p class="hint">En Excel: <b>Archivo → Guardar como → CSV UTF-8</b>. Columnas mínimas: <code>fecha</code>, <code>ticker</code>, <code>tipo</code> (compra/venta/dividendo/split), <code>cantidad</code>, <code>precio</code>. Opcionales: divisa, tipo_cambio, comision, impuestos, importe, retencion_origen, retencion_es, ratio, nombre, isin, broker, notas.</p>
      <div class="row gap" style="flex-wrap:wrap">
        <input type="file" id="csvFile" accept=".csv,.txt,text/csv" style="flex:1;min-width:220px">
        <button class="btn ghost sm" id="csvTpl">Plantilla</button>
      </div>
      <label class="check"><input type="checkbox" id="csvInvert"> Mi columna de tipo de cambio está en € por divisa (p. ej. 0,92) en vez de divisa por € (1,08)</label>
      <div id="csvResult"></div>`, { wide: true });
    $('#csvTpl').addEventListener('click', () => download('plantilla-cartera.csv', CSV.template(), 'text/csv;charset=utf-8'));
    let text = null;
    const run = () => { if (text !== null) previewImport(text, $('#csvInvert').checked); };
    $('#csvFile').addEventListener('change', async (e) => { const file = e.target.files[0]; if (!file) return; text = await readText(file); run(); });
    $('#csvInvert').addEventListener('change', run);
  }

  async function readText(file) {
    const buf = await file.arrayBuffer();
    const utf8 = new TextDecoder('utf-8').decode(buf);
    // Excel en Windows a veces guarda en ANSI (Windows-1252): si hay caracteres rotos, reintenta
    return utf8.includes('\uFFFD') ? new TextDecoder('windows-1252').decode(buf) : utf8;
  }

  function opKey(o, ticker) { return [o.date, ticker, o.type, +(o.qty || 0).toFixed(8), +(o.price || o.amount || o.ratio || 0).toFixed(6), +(o.fee || 0).toFixed(4)].join('|'); }

  function previewImport(text, invert) {
    const res = CSV.toOperations(text, { invertFx: invert });
    const box = $('#csvResult');
    const existing = new Set(S.data.ops.map((o) => opKey(o, (assetById(o.assetId) || {}).ticker)));
    const fresh = res.items.filter((it) => !existing.has(opKey(it, it.ticker)));
    const dups = res.items.length - fresh.length;
    const needFx = fresh.filter((it) => ['buy', 'sell', 'dividend'].includes(it.type) && it.currency !== 'EUR' && !it.fx);
    const newTickers = [...new Set(fresh.flatMap((i) => [i.ticker, i.toTicker]).filter(Boolean))].filter((t) => !S.data.assets.some((a) => a.ticker === t));
    const mapped = Object.keys(res.map || {});
    box.innerHTML = `
      ${res.errors.length ? `<div class="alert warn"><span class="ico">!</span><div><b>${res.errors.length} filas con problemas</b> (no se importarán):<br>${res.errors.slice(0, 8).map(esc).join('<br>')}${res.errors.length > 8 ? '<br>…' : ''}</div></div>` : ''}
      ${res.items.length ? `
      <div class="alert info" style="margin-top:8px"><span class="ico">i</span><div>
        <b>${fresh.length}</b> operaciones nuevas${dups ? ` · ${dups} ya existían (se omiten)` : ''}${newTickers.length ? ` · se crearán ${newTickers.length} activos: ${newTickers.map(esc).join(', ')}` : ''}.
        <br><span class="faint">Columnas reconocidas: ${mapped.join(', ')}</span></div></div>
      ${needFx.length ? `<div class="alert warn" style="margin-top:8px"><span class="ico">!</span><div>${needFx.length} operaciones en divisa sin tipo de cambio. Pulsa «Importar» y los rellenaré con el tipo oficial del BCE de cada fecha.</div></div>` : ''}
      <div class="table-wrap" style="max-height:300px;overflow:auto;margin-top:10px"><table><thead><tr><th>Fecha</th><th>Ticker</th><th>Tipo</th><th class="num">Cantidad</th><th class="num">Precio/Importe</th><th>Divisa</th><th class="num">Cambio</th><th class="num">Comisión</th></tr></thead><tbody>
        ${fresh.slice(0, 200).map((i) => `<tr><td>${fd(i.date)}</td><td>${esc(i.ticker)}</td><td><span class="pill ${i.type}">${TYPE_LABEL[i.type]}</span></td><td class="num">${qf(i.type === 'split' ? i.ratio : i.qty)}${i.type === 'transfer' ? ` → ${esc(i.toTicker)}` : ''}</td><td class="num">${qf(i.type === 'dividend' || i.type === 'transfer' ? i.amount : i.price)}</td><td>${esc(i.currency)}</td><td class="num">${i.fx ? qf(+i.fx.toFixed(6)) : '<span class="pill warn">BCE</span>'}</td><td class="num">${qf(i.fee)}</td></tr>`).join('')}
      </tbody></table></div>
      <footer class="modal-foot"><span class="grow"></span><button class="btn primary" id="csvGo" ${fresh.length ? '' : 'disabled'}>Importar ${fresh.length} operaciones</button></footer>` : ''}`;
    const go = $('#csvGo');
    if (go) go.addEventListener('click', async () => {
      go.disabled = true; go.textContent = 'Importando…';
      try { await doImport(fresh); } catch (e) { toast(e.message, true); go.disabled = false; go.textContent = 'Reintentar'; }
    });
  }

  async function doImport(items) {
    // Tipos de cambio que faltan → serie del BCE por divisa
    const need = items.filter((i) => ['buy', 'sell', 'dividend'].includes(i.type) && i.currency !== 'EUR' && !i.fx);
    const byCur = {};
    need.forEach((i) => { (byCur[i.currency] = byCur[i.currency] || []).push(i); });
    for (const [c, list] of Object.entries(byCur)) {
      const dates = list.map((i) => i.date).sort();
      const series = await Vault.FX.series(c, dates[0], dates[dates.length - 1]);
      for (const i of list) {
        const r = Vault.FX.pick(series, i.date);
        if (!r) throw new Error(`Sin tipo BCE para ${c} el ${i.date}`);
        i.fx = r;
      }
    }
    let seq = Date.now();
    const TYPES = ['Acción', 'ETF', 'ETC', 'Fondo', 'Cripto', 'REIT/SOCIMI', 'Otro'];
    const normType = (t) => TYPES.find((x) => x.toLowerCase() === String(t || '').trim().toLowerCase()) || '';
    const getAsset = (ticker, it) => {
      let a = S.data.assets.find((x) => x.ticker === ticker);
      if (!a) {
        a = { id: uid(), ticker, name: (it && it.name) || '', isin: (it && it.isin) || '', type: normType(it && it.assetType) || (it ? 'Acción' : 'Fondo'), currency: (it && it.currency) || 'EUR' };
        S.data.assets.push(a);
      } else if (it) {
        if (!a.name && it.name) a.name = it.name;
        if (!a.isin && it.isin) a.isin = it.isin;
        if (normType(it.assetType)) a.type = normType(it.assetType);
      }
      return a;
    };
    for (const it of items) { const a = getAsset(it.ticker, it); if (it.curPrice) { a.price = it.curPrice; a.priceDate = today(); } }
    for (const it of items) {
      const a = getAsset(it.ticker, it);
      const op = { id: uid(), seq: seq++, type: it.type, date: it.date, assetId: a.id, broker: it.broker, notes: it.notes, fee: it.fee || 0 };
      if (it.type === 'buy' || it.type === 'sell') Object.assign(op, { qty: it.qty, price: it.price, fx: it.fx || 1, tax: it.tax || 0 });
      if ((it.type === 'buy' || it.type === 'sell') && it.feeQty) op.feeQty = it.feeQty;
      if (it.type === 'transfer') Object.assign(op, { qty: it.qty, qtyIn: it.qtyIn, amount: it.amount || 0, dateIn: it.dateIn || it.date, toAssetId: getAsset(it.toTicker, null).id });
      if (it.type === 'adjust') Object.assign(op, { qty: it.qty, amount: it.amount || 0 });
      if (it.type === 'dividend') Object.assign(op, { amount: it.amount, qty: it.qty, withholding: it.withholding, withholdingES: it.withholdingES, fx: it.fx || 1 });
      if (it.type === 'split') op.ratio = it.ratio;
      S.data.ops.push(op);
    }
    closeModal();
    commit();
    toast(`${items.length} operaciones importadas`);
    if (S.result.warnings.length) toast(`Hay ${S.result.warnings.length} aviso(s): revisa el Resumen`, true);
  }

  /* ===================== Eventos globales ===================== */
  // El color de la barra del móvil acompaña al tema
  function setTheme(t) {
    document.documentElement.dataset.theme = t;
    $('meta[name="theme-color"]').content = t === 'light' ? '#f2f6f3' : '#0b1310';
  }
  function bindGlobal() {
    window.addEventListener('hashchange', () => { if (S.data) route(); });
    $('#addOpBtn').addEventListener('click', () => (S.view === 'operaciones' && S.ui.opsTab === 'props' ? openProp(null, 'pay') : openOp(null)));
    $('#lockBtn').addEventListener('click', lock);
    $('#pricesBtn').addEventListener('click', refreshPrices);
    $('#themeBtn').addEventListener('click', () => {
      const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      setTheme(t); localStorage.setItem(THEME_KEY, t);
      render();
    });
    $('#privacyBtn').addEventListener('click', () => {
      const on = !document.body.classList.contains('privacy');
      document.body.classList.toggle('privacy', on); $('#privacyBtn').classList.toggle('on', on);
      localStorage.setItem(PRIV_KEY, on ? '1' : '');
    });

    // Delegación de clics para tablas y botones de acción generados dinámicamente
    document.addEventListener('click', (e) => {
      const close = e.target.closest('[data-close]');
      if (close) { closeModal(); return; }
      const act = e.target.closest('[data-act]');
      if (act) {
        const a = act.dataset.act;
        if (a === 'add-op') { closeModal(); openOp(null, { assetId: act.dataset.asset, type: act.dataset.type }); }
        if (a === 'simulate') openSim(act.dataset.asset);
        if (a === 'import') { openImport(); }
        if (a === 'new-asset') openAsset(null);
        if (a === 'edit-asset') { closeModal(); openAsset(assetById(act.dataset.asset)); }
        return;
      }
      const opRow = e.target.closest('tr[data-op]');
      if (opRow) { closeModal(); openOp(S.data.ops.find((o) => o.id === opRow.dataset.op)); return; }
      const assetEl = e.target.closest('[data-asset]');
      if (assetEl && !e.target.closest('input') && (assetEl.matches('tr') || assetEl.classList.contains('asset-card'))) {
        openAssetDetail(assetEl.dataset.asset);
      }
    });
    // Cerrar los desplegables de filtros al pulsar fuera o con Escape
    document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.multi')) closeMulti(); });
    document.addEventListener('keydown', (e) => {
      const m = e.key === 'Escape' && $('.multi-panel:not(.hidden)');
      if (m) { closeMulti(); $('.multi-btn', m.parentElement).focus(); }
    });
    // Cerrar el diálogo genérico al pulsar fuera
    $('#genericDialog').addEventListener('click', (e) => { if (e.target.id === 'genericDialog') closeModal(); });
    window.addEventListener('resize', () => { if (S.data && S.view === 'resumen') afterRender.resumen(); });
    // Al volver a la app se buscan cambios de otros dispositivos; al salir se sube lo pendiente
    let lastCheck = 0;
    document.addEventListener('visibilitychange', () => {
      if (!S.session || S.demo) return;
      if (document.hidden) { flush(); return; }
      refreshAccess();
      if (ghReady() && !$('dialog[open]') && Date.now() - lastCheck > 15000) { lastCheck = Date.now(); ghPull().then(syncPrices); }
    });
    window.addEventListener('beforeunload', (e) => { if (S.dirty && S.session && !S.demo) { persist(); e.preventDefault(); e.returnValue = ''; } });
  }

  /* ===================== Arranque ===================== */
  async function init() {
    setTheme(localStorage.getItem(THEME_KEY) || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'));
    if (localStorage.getItem(PRIV_KEY)) { document.body.classList.add('privacy'); $('#privacyBtn').classList.add('on'); }
    if (!window.crypto || !crypto.subtle) {
      $('#lock .lock-sub').innerHTML = '<b class="neg">Este navegador no permite cifrado aquí. Abre la app desde https:// (GitHub Pages) o localhost.</b>';
    }
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {}); // abrir sin internet
    bindLock(); bindOpForm(); bindAssetForm(); bindGlobal();
    S.access = await Vault.Access.load();
    showLock(lockMode());
  }
  init();
})();
