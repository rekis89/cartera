/* ===================== Cartera FIFO · aplicación ===================== */
(function () {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const THEME_KEY = 'cartera-fifo/theme';
  const PRIV_KEY = 'cartera-fifo/privacy';
  const PALETTE = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
  const TYPE_LABEL = { buy: 'Compra', sell: 'Venta', dividend: 'Dividendo', split: 'Split', transfer: 'Traspaso', adjust: 'Ajuste' };
  const VIEWS = { resumen: 'Resumen', posiciones: 'Posiciones', operaciones: 'Operaciones', fiscal: 'Fiscalidad', activos: 'Activos', ajustes: 'Ajustes' };

  const S = {
    session: null, data: null, demo: false, result: null, tax: null, lastVault: null, ghSha: null,
    ui: { opsFilter: { q: '', asset: '', type: '', year: '' }, showClosed: false, taxYear: null, assetSeg: 'all', expanded: new Set(), broker: '' },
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

  function confirmBox(title, html, okLabel, danger) {
    return new Promise((resolve) => {
      const d = modal(`
        <header class="modal-head"><h2>${esc(title)}</h2></header>
        <div>${html}</div>
        <footer class="modal-foot"><span class="grow"></span>
          <button class="btn ghost" data-r="0">Cancelar</button>
          <button class="btn ${danger ? 'danger' : 'primary'}" data-r="1">${esc(okLabel || 'Aceptar')}</button></footer>`);
      const done = (v) => { d.removeEventListener('close', onClose); closeModal(); resolve(v); };
      const onClose = () => resolve(false);
      d.addEventListener('close', onClose, { once: true });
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
      d.addEventListener('close', () => { if (!answered) resolve(null); }, { once: true });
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
  /** Bróker de un activo: el de su última operación que lo indique. */
  function assetBroker(id) {
    const ops = FIFO.sortOps(S.data.ops.filter((o) => (o.assetId === id || o.toAssetId === id) && o.broker));
    return ops.length ? ops[ops.length - 1].broker : '';
  }
  const assetColor = (a) => PALETTE[Math.max(0, S.data.assets.indexOf(a)) % PALETTE.length];
  const badge = (a) => `<span class="tk-badge" style="background:${assetColor(a)}">${esc((a.ticker || '?').slice(0, 4))}</span>`;

  function recompute() {
    S.result = FIFO.compute(S.data, { washRule: S.data.settings.washRule, fxRates: S.data.settings.fxRates });
    S.tax = FIFO.taxReport(S.result, { untilYear: thisYear() });
  }

  /** Aplica un cambio: recalcula, repinta y guarda (cifrado). */
  function commit() {
    recompute();
    render();
    scheduleSave();
  }

  let saveTimer = null;
  function scheduleSave() {
    if (S.demo) return;
    S.dirty = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(persist, 300);
  }
  async function persist() {
    clearTimeout(saveTimer); saveTimer = null;
    if (S.demo || !S.session) return;
    const session = S.session, data = S.data;
    const vault = await session.encrypt(data);
    Vault.Store.save(vault);
    S.dirty = false;
    if (S.session !== session) return; // se bloqueó mientras cifraba
    S.lastVault = vault;
    if (ghReady() && data.settings.autoSync) scheduleSync();
  }

  /* ---------------- GitHub ---------------- */
  const ghCfg = () => S.data.settings.github || {};
  const ghReady = () => { const g = ghCfg(); return !!(g.owner && g.repo && g.token); };
  let syncTimer = null;
  function scheduleSync() { clearTimeout(syncTimer); syncTimer = setTimeout(() => ghPush(false), 2500); }

  function setBadge(state, text) {
    const b = $('#syncBadge');
    b.className = 'sync-badge ' + (state || '');
    b.innerHTML = `<span class="dot"></span>${esc(text)}`;
  }
  function refreshBadge() {
    if (S.demo) setBadge('', 'Modo demo');
    else if (ghReady()) setBadge('ok', 'GitHub conectado');
    else setBadge('', 'Solo en este navegador');
  }

  async function ghPush(force) {
    if (!ghReady() || S.demo) return;
    setBadge('busy', 'Subiendo a GitHub…');
    try {
      if (!S.lastVault) S.lastVault = await S.session.encrypt(S.data);
      if (S.ghSha === null || force) {
        const remote = await Vault.GitHub.get(ghCfg());
        S.ghSha = remote ? remote.sha : undefined;
      }
      try {
        S.ghSha = await Vault.GitHub.put(ghCfg(), S.lastVault, S.ghSha);
      } catch (e) {
        if (/409|422|does not match|sha/.test(e.message)) {
          const ok = await confirmBox('Hay cambios en GitHub', '<p>La copia de GitHub ha cambiado desde otro dispositivo. ¿Quieres <b>sobrescribirla</b> con la de este navegador? (Si no, usa «Descargar de GitHub» en Ajustes.)</p>', 'Sobrescribir', true);
          if (!ok) { setBadge('err', 'Sin sincronizar'); return; }
          const remote = await Vault.GitHub.get(ghCfg());
          S.ghSha = await Vault.GitHub.put(ghCfg(), S.lastVault, remote && remote.sha);
        } else throw e;
      }
      setBadge('ok', 'Sincronizado ' + new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }));
      return true;
    } catch (e) {
      setBadge('err', 'Error de sincronización');
      toast(e.message, true);
      return false;
    }
  }

  /** Descarga de GitHub y descifra (pidiendo la contraseña si se cambió en otro dispositivo). */
  async function ghPull(silentIfOlder) {
    setBadge('busy', 'Descargando…');
    try {
      const remote = await Vault.GitHub.get(ghCfg());
      if (!remote) { refreshBadge(); toast('No hay copia en GitHub todavía. Pulsa «Subir ahora».'); return; }
      S.ghSha = remote.sha;
      const localAt = S.lastVault && S.lastVault.updatedAt;
      if (silentIfOlder && localAt && remote.vault.updatedAt <= localAt) { refreshBadge(); return; }
      if (silentIfOlder) {
        const ok = await confirmBox('Versión más reciente en GitHub',
          `<p>La copia de GitHub es del <b>${new Date(remote.vault.updatedAt).toLocaleString('es-ES')}</b>, más reciente que la de este navegador. ¿Cargarla?</p>`, 'Cargar');
        if (!ok) { refreshBadge(); return; }
      }
      let data;
      try { data = await S.session.decrypt(remote.vault); }
      catch (e) {
        const pw = await askPassword('Contraseña de la copia de GitHub', 'La copia remota usa otra contraseña (¿la cambiaste en otro dispositivo?).');
        if (!pw) { refreshBadge(); return; }
        const opened = await Vault.Session.open(remote.vault, pw);
        S.session = opened.session; data = opened.data;
      }
      const gh = S.data.settings.github;
      S.data = migrate(data);
      S.data.settings.github = Object.assign({}, S.data.settings.github, gh);
      S.lastVault = remote.vault;
      Vault.Store.save(remote.vault);
      recompute(); render();
      setBadge('ok', 'Actualizado desde GitHub');
      toast('Cartera actualizada desde GitHub');
    } catch (e) {
      setBadge('err', 'Error de sincronización');
      toast(e.message, true);
    }
  }

  /* ---------------- Bloqueo / inicio ---------------- */
  function showLock(mode) {
    $('#app').classList.add('hidden');
    $('#lock').classList.remove('hidden');
    ['#unlockForm', '#createForm', '#ghRestoreForm'].forEach((s) => $(s).classList.add('hidden'));
    const f = { unlock: '#unlockForm', create: '#createForm', gh: '#ghRestoreForm' }[mode];
    $(f).classList.remove('hidden');
    $$('.err', $('#lock')).forEach((e) => (e.textContent = ''));
    const first = $('input', $(f)); if (first) setTimeout(() => first.focus(), 50);
  }

  async function start(session, data, opts) {
    opts = opts || {};
    S.session = session; S.demo = !!opts.demo; S.data = migrate(data);
    S.lastVault = opts.vault || null; S.ghSha = null;
    $('#lock').classList.add('hidden');
    $('#app').classList.remove('hidden');
    $('#demoBanner').classList.toggle('hidden', !S.demo);
    $$('#lock input[type=password]').forEach((i) => (i.value = ''));
    recompute();
    refreshBadge();
    route();
    resetIdle();
    if (!S.demo && ghReady() && !opts.skipPull) ghPull(true);
  }

  function lock() {
    if (S.session && !S.demo && S.dirty) persist();
    clearTimeout(syncTimer);
    S.session = null; S.data = null; S.result = null; S.tax = null; S.demo = false;
    $('#view').innerHTML = '';
    $$('dialog[open]').forEach((d) => d.close());
    Charts.hideTip();
    showLock(Vault.Store.load() ? 'unlock' : 'create');
  }

  let idleTimer = null;
  function resetIdle() {
    clearTimeout(idleTimer);
    const min = S.data && +S.data.settings.autoLockMin;
    if (!S.session || S.demo || !min) return;
    idleTimer = setTimeout(() => { lock(); toast('Bloqueado por inactividad'); }, min * 60000);
  }
  ['mousemove', 'keydown', 'touchstart', 'scroll'].forEach((ev) => document.addEventListener(ev, () => { if (S.session) resetIdle(); }, { passive: true }));

  function bindLock() {
    $('#unlockForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('button[type=submit]', e.target); btn.disabled = true; btn.textContent = 'Descifrando…';
      try {
        const vault = Vault.Store.load();
        const { session, data } = await Vault.Session.open(vault, $('#unlockPass').value);
        await start(session, data, { vault });
      } catch (err) { $('#unlockErr').textContent = err.message; }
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
      const ok = await confirmBox('Empezar de cero',
        '<p>Se <b>borrarán los datos cifrados guardados en este navegador</b>. Si tienes copia de seguridad o GitHub podrás restaurarlos después. Esto no se puede deshacer.</p>', 'Borrar y empezar', true);
      if (ok) { Vault.Store.clear(); showLock('create'); }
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
        Vault.Store.save(vault);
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
        Vault.Store.save(remote.vault);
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
    const fn = { resumen: viewResumen, posiciones: viewPosiciones, operaciones: viewOperaciones, fiscal: viewFiscal, activos: viewActivos, ajustes: viewAjustes }[S.view];
    const scroll = window.scrollY;
    $('#view').innerHTML = fn();
    afterRender[S.view] && afterRender[S.view]();
    window.scrollTo(0, scroll);
  }
  const afterRender = {};

  /* ---------------- Cálculos de apoyo ---------------- */
  function totals() {
    const open = S.result.positions.filter((p) => p.open);
    const cost = open.reduce((s, p) => s + p.cost, 0);
    const priced = open.filter((p) => p.value !== null);
    const value = priced.reduce((s, p) => s + p.value, 0) + open.filter((p) => p.value === null).reduce((s, p) => s + p.cost, 0);
    const pricedCost = priced.reduce((s, p) => s + p.cost, 0);
    const unreal = priced.reduce((s, p) => s + p.unrealized, 0);
    const fees = S.result.positions.reduce((s, p) => s + p.fees + p.taxes, 0);
    return { open, cost, value, unreal, unrealPct: pricedCost ? unreal / pricedCost : null, missing: open.length - priced.length, fees };
  }

  function emptyState_html(title, text, btn) {
    return `<div class="card empty"><h3>${title}</h3><p>${text}</p>${btn || ''}</div>`;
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
        </div></div>`;
    }
    const t = totals();
    const y = thisYear();
    const ty = S.tax[y] || {};
    const divY = S.result.dividends.filter((d) => d.year === y).reduce((s, d) => s + d.net, 0);
    const alerts = buildAlerts(t);
    const recent = FIFO.sortOps(S.data.ops).slice(-6).reverse();
    return `
    <div class="kpis">
      <div class="kpi hero"><div class="lbl">Valor de la cartera</div><div class="val">${M(t.value)}</div>
        <div class="delta ${cls(t.unreal)}">${M(t.unreal, { signed: 1 })} · ${pct(t.unrealPct)} latente</div></div>
      <div class="kpi"><div class="lbl">Capital invertido (coste FIFO)</div><div class="val">${M(t.cost)}</div>
        <div class="delta muted">${t.open.length} posiciones abiertas</div></div>
      <div class="kpi"><div class="lbl">Resultado realizado ${y}</div><div class="val ${cls(ty.netGains)}">${M(ty.netGains || 0, { signed: 1 })}</div>
        <div class="delta muted">${ty.salesCount || 0} ventas${ty.deferred ? ` · ${M(ty.deferred)} diferido` : ''}</div></div>
      <div class="kpi"><div class="lbl">Dividendos netos ${y}</div><div class="val">${M(divY)}</div>
        <div class="delta muted">${M(ty.divGross || 0)} brutos</div></div>
      <div class="kpi"><div class="lbl">Impuesto estimado ${y}</div><div class="val">${M(Math.max(0, ty.result || 0))}</div>
        <div class="delta muted">Base del ahorro ${M(ty.base || 0)}</div></div>
      <div class="kpi"><div class="lbl">Comisiones e impuestos pagados</div><div class="val">${M(t.fees)}</div>
        <div class="delta muted">histórico total</div></div>
    </div>
    <div class="grid-2">
      <div class="card"><div class="card-head"><h3>Capital invertido<span class="sub">Coste de las posiciones abiertas a lo largo del tiempo</span></h3></div>
        <div class="chart" id="chInvested"></div></div>
      <div class="card"><div class="card-head"><h3>Peso en cartera<span class="sub">${t.missing ? 'Por valor (a coste si no hay precio)' : 'Por valor de mercado'}</span></h3></div>
        ${weightsHtml(t)}</div>
    </div>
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
    if (!S.data.ops.length) return;
    Charts.area($('#chInvested'), S.result.invested, { label: 'Capital invertido' });
    const years = Object.values(S.tax).filter((r) => r.salesCount > 0).map((r) => ({ label: String(r.year), value: r.netGains, r }));
    Charts.bars($('#chYears'), years, {
      empty: 'Aún no has cerrado ninguna venta',
      tip: (d) => `<b>${d.label}</b><br>Ganancias ${money(d.r.gains)}<br>Pérdidas ${money(d.r.losses)}<br><b>Neto ${signed(d.value)}</b>`,
      onClick: (d) => { S.ui.taxYear = +d.label; location.hash = '#fiscal'; },
    });
  };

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
        out.push(['warn', '!', `Tus datos solo están en este navegador${lb ? ' y tu última copia es de hace más de 30 días' : ''}. Haz una <a href="#ajustes">copia de seguridad</a> o conecta GitHub.`]);
      }
    }
    if (!out.length) out.push(['ok', '✓', 'Todo en orden.']);
    return out.map(([k, i, h]) => `<div class="alert ${k}"><span class="ico">${i}</span><div>${h}</div></div>`).join('');
  }

  /* ===================== VISTA: POSICIONES ===================== */
  function viewPosiciones() {
    const t = totals();
    let list = S.result.positions.slice();
    if (!S.ui.showClosed) list = list.filter((p) => p.open);
    const brokers = [...new Set(S.result.positions.map((p) => assetBroker(p.assetId)).filter(Boolean))].sort();
    if (S.ui.broker && !brokers.includes(S.ui.broker)) S.ui.broker = '';
    if (S.ui.broker) list = list.filter((p) => assetBroker(p.assetId) === S.ui.broker);
    list.sort((a, b) => (b.open - a.open) || ((b.value ?? b.cost) - (a.value ?? a.cost)));
    const total = t.value || 1;
    const rows = list.map((p) => {
      const a = p.asset;
      const w = p.open ? ((p.value ?? p.cost) / total) : 0;
      return `<tr class="click ${p.open ? '' : 'closed'}" data-asset="${a.id}">
        <td><div class="tk">${badge(a)}<div><div class="tk-name">${esc(a.ticker)}</div><div class="tk-sub">${esc(a.name || [a.type, assetBroker(a.id)].filter(Boolean).join(' · '))}</div></div></div></td>
        <td class="num">${p.open ? qf(p.qty) : '<span class="pill">Cerrada</span>'}</td>
        <td class="num">${p.open ? M(p.avgCost) : '—'}</td>
        <td class="num">${p.open ? M(p.cost) : '—'}</td>
        <td class="num">${p.open ? `<input class="inline-num" data-price="${a.id}" value="${toInput(a.price)}" placeholder="precio" inputmode="decimal" title="Precio actual en ${esc(a.currency)}"> <span class="faint small">${esc(a.currency)}</span>` : ''}</td>
        <td class="num">${p.open ? (p.value !== null ? M(p.value) : '<span class="faint">—</span>') : '—'}</td>
        <td class="num ${cls(p.unrealized)}">${p.unrealized !== null ? `${M(p.unrealized, { signed: 1 })}<div class="small">${pct(p.cost ? p.unrealized / p.cost : null)}</div>` : '—'}</td>
        <td class="num hide-m">${p.open ? (w * 100).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' %' : ''}</td>
        <td class="num hide-m ${cls(p.realized)}">${p.realized ? M(p.realized, { signed: 1 }) : '—'}</td>
        <td class="num hide-m">${p.divNet ? M(p.divNet) : '—'}</td>
      </tr>`;
    }).join('');
    return `
    <div class="kpis">
      <div class="kpi hero"><div class="lbl">Valor de mercado</div><div class="val">${M(t.value)}</div><div class="delta ${cls(t.unreal)}">${M(t.unreal, { signed: 1 })} · ${pct(t.unrealPct)}</div></div>
      <div class="kpi"><div class="lbl">Coste FIFO</div><div class="val">${M(t.cost)}</div><div class="delta muted">${t.open.length} posiciones</div></div>
      <div class="kpi"><div class="lbl">Realizado histórico</div><div class="val ${cls(S.result.positions.reduce((s, p) => s + p.realized, 0))}">${M(S.result.positions.reduce((s, p) => s + p.realized, 0), { signed: 1 })}</div><div class="delta muted">computable</div></div>
      <div class="kpi"><div class="lbl">Dividendos netos históricos</div><div class="val">${M(S.result.positions.reduce((s, p) => s + p.divNet, 0))}</div><div class="delta muted">tras retenciones</div></div>
    </div>
    <div class="card">
      <div class="toolbar">
        ${brokers.length > 1 ? `<div class="seg" id="brokerSeg"><button data-b="" class="${S.ui.broker ? '' : 'on'}">Todos</button>${brokers.map((b) => `<button data-b="${esc(b)}" class="${S.ui.broker === b ? 'on' : ''}">${esc(b)}</button>`).join('')}</div>` : ''}
        <label class="check"><input type="checkbox" id="showClosed" ${S.ui.showClosed ? 'checked' : ''}> Mostrar cerradas</label>
        <span class="grow"></span>
        <span class="faint small">Escribe el precio actual y pulsa Intro. Haz clic en una fila para ver sus lotes FIFO.</span>
      </div>
      ${list.length ? `<div class="table-wrap"><table>
        <thead><tr><th>Activo</th><th class="num">Cantidad</th><th class="num">Coste medio</th><th class="num">Invertido</th><th class="num">Precio actual</th><th class="num">Valor</th><th class="num">Latente</th><th class="num hide-m">Peso</th><th class="num hide-m">Realizado</th><th class="num hide-m">Dividendos</th></tr></thead>
        <tbody>${rows}</tbody></table></div>` : '<div class="empty">No hay posiciones abiertas.</div>'}
    </div>`;
  }
  afterRender.posiciones = () => {
    const sc = $('#showClosed');
    if (sc) sc.addEventListener('change', () => { S.ui.showClosed = sc.checked; render(); });
    $$('#brokerSeg button').forEach((b) => b.addEventListener('click', () => { S.ui.broker = b.dataset.b; render(); }));
    $$('[data-price]').forEach((inp) => {
      inp.addEventListener('click', (e) => e.stopPropagation());
      const save = () => {
        const a = assetById(inp.dataset.price);
        const v = pn(inp.value);
        if (v === a.price || (v === null && !a.price)) return;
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
    const lots = p ? p.lots : [];
    modal(`
      <header class="modal-head"><div class="tk grow">${badge(a)}<div><h2>${esc(a.ticker)} <span class="muted" style="font-weight:400">· ${esc(a.name || '')}</span></h2>
        <div class="tk-sub">${esc([a.isin, a.type, a.currency, a.sector].filter(Boolean).join(' · '))}</div></div></div>
        <button class="icon-btn" data-close>✕</button></header>
      <div class="kpis" style="margin:0">
        <div class="kpi"><div class="lbl">Cantidad</div><div class="val">${qf(p ? p.qty : 0)}</div></div>
        <div class="kpi"><div class="lbl">Coste medio FIFO</div><div class="val">${M(p ? p.avgCost : 0)}</div></div>
        <div class="kpi"><div class="lbl">Latente</div><div class="val ${cls(p && p.unrealized)}">${p && p.unrealized !== null ? M(p.unrealized, { signed: 1 }) : '—'}</div></div>
        <div class="kpi"><div class="lbl">Realizado</div><div class="val ${cls(p && p.realized)}">${M(p ? p.realized : 0, { signed: 1 })}</div></div>
      </div>
      <div class="row gap" style="flex-wrap:wrap">
        <button class="btn primary sm" data-act="add-op" data-asset="${a.id}" data-type="buy">Comprar</button>
        <button class="btn ghost sm" data-act="add-op" data-asset="${a.id}" data-type="sell">Vender</button>
        <button class="btn ghost sm" data-act="add-op" data-asset="${a.id}" data-type="dividend">Dividendo</button>
        <button class="btn ghost sm" data-act="simulate" data-asset="${a.id}" ${p && p.open ? '' : 'disabled'}>Simular venta</button>
        <span class="grow"></span>
        <button class="btn ghost sm" data-act="edit-asset" data-asset="${a.id}">Editar activo</button>
      </div>
      <div><h3 style="margin:6px 0 8px;font-size:14px">Lotes vivos (orden FIFO: se venden primero los de arriba)</h3>
      ${lots.length ? `<div class="table-wrap"><table><thead><tr><th>Fecha compra</th><th class="num">Cantidad</th><th class="num">Coste unitario</th><th class="num">Coste total</th><th class="num">Ajuste regla 2 meses</th></tr></thead><tbody>
        ${lots.map((l) => `<tr><td>${fd(l.date)}${l.via ? ' <span class="pill transfer" title="Llegó por traspaso: conserva la fecha y el coste originales">traspaso</span>' : ''}</td><td class="num">${qf(l.qty)}</td><td class="num">${M(l.unit)}</td><td class="num">${M(l.cost)}</td><td class="num">${l.washAdj > 0.005 ? M(l.washAdj) : '—'}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">Sin acciones en cartera.</p>'}</div>
      ${sales.length ? `<div><h3 style="margin:6px 0 8px;font-size:14px">Ventas</h3><div class="table-wrap"><table><thead><tr><th>Fecha</th><th class="num">Acciones</th><th class="num">Transmisión</th><th class="num">Adquisición</th><th class="num">Computable</th></tr></thead><tbody>
        ${sales.map((s) => `<tr><td>${fd(s.date)}</td><td class="num">${qf(s.qty)}</td><td class="num">${M(s.proceeds)}</td><td class="num">${M(s.cost)}</td><td class="num ${cls(s.computable)}">${M(s.computable, { signed: 1 })}${s.deferred > 0.005 ? ' <span class="pill warn" title="Pérdida diferida por la regla de los dos meses">2M</span>' : ''}</td></tr>`).join('')}
      </tbody></table></div></div>` : ''}
      ${divs.length ? `<p class="muted small">Dividendos cobrados: ${divs.length} · bruto ${M(divs.reduce((s, d) => s + d.gross, 0))} · neto ${M(divs.reduce((s, d) => s + d.net, 0))}</p>` : ''}
      <div><h3 style="margin:6px 0 8px;font-size:14px">Operaciones</h3>${opsTable(ops, false)}</div>
      ${a.notes ? `<div class="preview"><b>Notas:</b> ${esc(a.notes)}</div>` : ''}
    `, { wide: true });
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
        if (s) result = `<span class="${cls(s.computable)}">${M(s.computable, { signed: 1 })}</span>${s.deferred > 0.005 ? ' <span class="pill warn" title="Pérdida diferida por la regla de los dos meses">2M</span>' : ''}`;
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

  function viewOperaciones() {
    const f = S.ui.opsFilter;
    const years = [...new Set(S.data.ops.map((o) => o.date.slice(0, 4)))].sort().reverse();
    let ops = FIFO.sortOps(S.data.ops).reverse();
    if (f.asset) ops = ops.filter((o) => o.assetId === f.asset);
    if (f.type) ops = ops.filter((o) => o.type === f.type);
    if (f.year) ops = ops.filter((o) => o.date.startsWith(f.year));
    if (f.q) {
      const q = f.q.toLowerCase();
      ops = ops.filter((o) => { const a = assetById(o.assetId) || {}; return [a.ticker, a.name, a.isin, o.broker, o.notes].join(' ').toLowerCase().includes(q); });
    }
    const assets = S.data.assets.slice().sort((a, b) => a.ticker.localeCompare(b.ticker));
    return `<div class="card">
      <div class="toolbar">
        <input type="search" id="fQ" placeholder="Buscar ticker, nombre, notas…" value="${esc(f.q)}">
        <select id="fAsset"><option value="">Todos los activos</option>${assets.map((a) => `<option value="${a.id}" ${f.asset === a.id ? 'selected' : ''}>${esc(a.ticker)}</option>`).join('')}</select>
        <select id="fType"><option value="">Todos los tipos</option>${Object.entries(TYPE_LABEL).map(([k, v]) => `<option value="${k}" ${f.type === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
        <select id="fYear"><option value="">Todos los años</option>${years.map((y) => `<option ${f.year === y ? 'selected' : ''}>${y}</option>`).join('')}</select>
        <span class="grow"></span>
        <span class="faint small">${ops.length} operaciones</span>
        <button class="btn ghost sm" data-act="import">Importar CSV</button>
      </div>
      ${opsTable(ops, false)}
    </div>`;
  }
  afterRender.operaciones = () => {
    const f = S.ui.opsFilter;
    const q = $('#fQ');
    q.addEventListener('input', () => { f.q = q.value; const pos = q.selectionStart; render(); const n = $('#fQ'); n.focus(); n.setSelectionRange(pos, pos); });
    $('#fAsset').addEventListener('change', (e) => { f.asset = e.target.value; render(); });
    $('#fType').addEventListener('change', (e) => { f.type = e.target.value; render(); });
    $('#fYear').addEventListener('change', (e) => { f.year = e.target.value; render(); });
  };

  /* ===================== VISTA: FISCALIDAD ===================== */
  function viewFiscal() {
    const years = Object.keys(S.tax).map(Number).filter((y) => S.tax[y].salesCount || S.tax[y].divCount || y === thisYear()).sort((a, b) => b - a);
    const TYPE_GROUP = (t) => (t === 'Cripto' ? 'Monedas virtuales' : t === 'Fondo' ? 'Fondos de inversión' : 'Acciones, ETF y ETC');
    if (!years.length) return emptyState_html('Sin datos fiscales', 'Cuando registres ventas o dividendos verás aquí lo que declarar.');
    if (!S.ui.taxYear || !S.tax[S.ui.taxYear]) S.ui.taxYear = years.includes(thisYear()) && (S.tax[thisYear()].salesCount || S.tax[thisYear()].divCount) ? thisYear() : years.find((y) => S.tax[y].salesCount || S.tax[y].divCount) || years[0];
    const y = S.ui.taxYear;
    const r = S.tax[y];
    const sales = S.result.sales.filter((s) => s.year === y);
    const divs = S.result.dividends.filter((d) => d.year === y);
    const transfers = (S.result.transfers || []).filter((t) => +t.date.slice(0, 4) === y);
    const groups = {};
    sales.forEach((s) => { const k = TYPE_GROUP(s.assetType); groups[k] = (groups[k] || 0) + s.computable; });
    const br = r.brackets.map(([lim, rate], i, arr) => {
      const from = i ? arr[i - 1][0] : 0;
      return `${(rate * 100).toFixed(0)} % ${lim === Infinity ? `desde ${from.toLocaleString('es-ES', { useGrouping: 'always' })} €` : `hasta ${lim.toLocaleString('es-ES', { useGrouping: 'always' })} €`}`;
    }).join(' · ');
    const saleRows = sales.map((s) => {
      const open = S.ui.expanded.has(s.opId);
      return `<tr class="click" data-expand="${s.opId}">
          <td>${fd(s.date)}</td><td><b>${esc(s.ticker)}</b> ${s.assetType === 'Cripto' || s.assetType === 'Fondo' ? `<span class="pill">${esc(s.assetType)}</span>` : ''} <span class="faint small hide-m">${esc(s.isin)}</span></td>
          <td class="num">${qf(s.qty)}</td><td class="num">${M(s.proceeds)}</td><td class="num">${M(s.cost)}</td>
          <td class="num ${cls(s.gain)}">${M(s.gain, { signed: 1 })}</td>
          <td class="num">${s.deferred > 0.005 ? `<span class="pill warn">${M(s.deferred)}</span>` : '—'}</td>
          <td class="num ${cls(s.computable)}"><b>${M(s.computable, { signed: 1 })}</b></td>
          <td class="num faint">${open ? '▾' : '▸'}</td></tr>
        ${open ? s.matches.map((m) => `<tr class="sub"><td></td><td colspan="2">↳ Lote comprado el ${fd(m.buyDate)}</td><td class="num">${qf(m.qty)} acc.</td><td class="num">${M(m.cost)}</td><td colspan="4" class="faint">${m.washAdj > 0.005 ? `incluye ${money(m.washAdj)} de pérdida diferida` : ''}</td></tr>`).join('')
          + s.wash.map((w) => `<tr class="sub"><td></td><td colspan="8" class="faint">⚠ ${qf(w.qty)} acciones recompradas el ${fd(w.buyDate)} (±2 meses): ${money(w.amount)} de pérdida se trasladan a ese lote.</td></tr>`).join('') : ''}`;
    }).join('');
    const pendingTotal = r.pending.reduce((s, p) => s + p.amount, 0);
    return `
    <div class="toolbar">
      <div class="seg" id="yearSeg">${years.map((yy) => `<button data-year="${yy}" class="${yy === y ? 'on' : ''}">${yy}</button>`).join('')}</div>
      <span class="grow"></span>
      <button class="btn ghost sm" id="taxCsv">Exportar CSV ${y}</button>
      <button class="btn ghost sm" onclick="window.print()">Imprimir</button>
    </div>
    <div class="kpis">
      <div class="kpi"><div class="lbl">Ganancias</div><div class="val pos">${M(r.gains)}</div><div class="delta muted">${sales.filter((s) => s.computable > 0).length} ventas</div></div>
      <div class="kpi"><div class="lbl">Pérdidas computables</div><div class="val neg">${M(r.losses)}</div><div class="delta muted">${r.deferred ? `${M(r.deferred)} diferidas (2 meses)` : 'sin pérdidas diferidas'}</div></div>
      <div class="kpi"><div class="lbl">Dividendos brutos</div><div class="val">${M(r.divGross)}</div><div class="delta muted">${divs.length} cobros</div></div>
      <div class="kpi hero"><div class="lbl">Resultado estimado de la Renta</div><div class="val ${r.result > 0.005 ? '' : 'pos'}">${M(r.result)}</div><div class="delta muted">${r.result > 0.005 ? 'a pagar (parte del ahorro)' : 'a devolver / sin cuota'}</div></div>
    </div>
    <div class="grid-2b">
      <div class="card"><div class="card-head"><h3>Cálculo estimado ${y}<span class="sub">Base imponible del ahorro</span></h3></div>
        <div class="tax-lines">
          ${Object.keys(groups).length > 1 ? Object.entries(groups).map(([k, v]) => `<div class="tax-line small"><span class="muted">↳ ${k}</span><span class="${cls(v)}">${M(v, { signed: 1 })}</span></div>`).join('') : ''}
          <div class="tax-line"><span>Saldo ganancias/pérdidas</span><b>${M(r.netGains, { signed: 1 })}</b></div>
          <div class="tax-line"><span>Dividendos brutos − gastos</span><b>${M(r.divGross - r.divFees)}</b></div>
          ${r.compCurrent ? `<div class="tax-line"><span>Pérdidas compensadas con dividendos (máx. 25 %)</span><b>${M(-r.compCurrent)}</b></div>` : ''}
          ${r.compPrev ? `<div class="tax-line"><span>Pérdidas de años anteriores aplicadas</span><b>${M(-r.compPrev)}</b></div>` : ''}
          <div class="tax-line"><span>Base del ahorro</span><b>${M(r.base)}</b></div>
          <div class="tax-line"><span>Cuota íntegra (${(r.avgRate * 100).toLocaleString('es-ES', { maximumFractionDigits: 2 })} % medio)</span><b>${M(r.cuota)}</b></div>
          <div class="tax-line"><span>Retenciones practicadas en España</span><b>${M(-r.whES)}</b></div>
          <div class="tax-line"><span>Deducción doble imposición internacional</span><b>${M(-r.ddi)}</b></div>
          <div class="tax-line total"><span>Resultado</span><span class="money">${money(r.result)}</span></div>
        </div>
        ${r.newCarry ? `<div class="alert warn" style="margin-top:12px"><span class="ico">!</span><div>Este año queda un saldo negativo de ${M(r.newCarry)} que podrás compensar hasta ${y + 4}.</div></div>` : ''}
        ${pendingTotal > 0.005 ? `<div class="alert info" style="margin-top:8px"><span class="ico">i</span><div>Pérdidas pendientes para años siguientes: ${r.pending.map((p) => `${M(p.amount)} de ${p.year} (hasta ${p.expires})`).join(', ')}.</div></div>` : ''}
        ${r.expired.length ? `<div class="alert warn" style="margin-top:8px"><span class="ico">!</span><div>Han caducado pérdidas de ${r.expired.map((e) => e.year).join(', ')} sin compensar.</div></div>` : ''}
        <p class="disclaimer">Tramos ${y}: ${br}.<br>Estimación orientativa de la parte del ahorro (no incluye intereses de cuentas ni otros rendimientos). En Renta Web: acciones y ETF en «transmisión de acciones admitidas a negociación», reembolsos de fondos en «transmisión de acciones o participaciones de IIC», cripto en «transmisión de monedas virtuales» y dividendos en «Rendimientos del capital mobiliario». La regla de los dos meses solo se aplica a valores cotizados (no a cripto ni a fondos). Contrasta siempre con los datos fiscales de tu bróker.</p>
      </div>
      <div class="card"><div class="card-head"><h3>Dividendos ${y}</h3></div>
      ${divs.length ? `<div class="table-wrap"><table><thead><tr><th>Fecha</th><th>Valor</th><th class="num">Bruto</th><th class="num">Ret. origen</th><th class="num">Ret. España</th><th class="num">Gastos</th><th class="num">Neto</th></tr></thead><tbody>
      ${divs.map((d) => `<tr><td>${fd(d.date)}</td><td><b>${esc(d.ticker)}</b> <span class="faint small hide-m">${esc(d.isin)}</span></td><td class="num">${M(d.gross)}</td><td class="num">${M(d.whOrigin)}</td><td class="num">${M(d.whES)}</td><td class="num">${M(d.fee)}</td><td class="num">${M(d.net)}</td></tr>`).join('')}
      <tr><td colspan="2"><b>Total</b></td><td class="num"><b>${M(r.divGross)}</b></td><td class="num"><b>${M(r.whOrigin)}</b></td><td class="num"><b>${M(r.whES)}</b></td><td class="num"><b>${M(r.divFees)}</b></td><td class="num"><b>${M(divs.reduce((s, d) => s + d.net, 0))}</b></td></tr>
      </tbody></table></div>` : '<p class="muted">No hay dividendos este año.</p>'}
      </div>
    </div>
    ${transfers.length ? `<div class="card" style="margin-bottom:16px"><div class="card-head"><h3>Traspasos entre fondos ${y}<span class="sub">No tributan: el fondo de destino hereda el coste y las fechas de compra originales</span></h3></div>
      <div class="table-wrap"><table><thead><tr><th>Fecha</th><th>Origen → destino</th><th class="num">Participaciones</th><th class="num">Coste traspasado</th><th class="num">Valor</th><th class="num">Plusvalía aplazada</th></tr></thead><tbody>
      ${transfers.map((t) => `<tr><td>${fd(t.date)}${t.dateIn !== t.date ? ` <span class="faint small">→ ${fd(t.dateIn)}</span>` : ''}</td><td><b>${esc(t.from)}</b> → <b>${esc(t.to)}</b></td><td class="num">${qf(+t.qtyOut.toFixed(6))} → ${qf(+t.qtyIn.toFixed(7))}</td><td class="num">${M(t.cost)}</td><td class="num">${t.value ? M(t.value) : '—'}</td><td class="num ${cls(t.latent)}">${t.latent !== null ? M(t.latent, { signed: 1 }) : '—'}</td></tr>`).join('')}
      </tbody></table></div></div>` : ''}
    <div class="card"><div class="card-head"><h3>Ventas ${y}<span class="sub">Emparejamiento FIFO · haz clic para ver de qué compras sale cada venta</span></h3></div>
        ${sales.length ? `<div class="table-wrap"><table><thead><tr><th>Fecha</th><th>Valor</th><th class="num">Cantidad</th><th class="num">Transmisión</th><th class="num">Adquisición</th><th class="num">Resultado</th><th class="num">Diferido</th><th class="num">Computable</th><th></th></tr></thead><tbody>${saleRows}</tbody></table></div>` : '<p class="muted">No hay ventas este año.</p>'}
    </div>`;
  }
  afterRender.fiscal = () => {
    $$('#yearSeg button').forEach((b) => b.addEventListener('click', () => { S.ui.taxYear = +b.dataset.year; render(); }));
    const csv = $('#taxCsv');
    if (csv) csv.addEventListener('click', () => {
      const y = S.ui.taxYear;
      download(`fiscal-${y}.csv`, CSV.exportTax(y, S.result.sales.filter((s) => s.year === y), S.result.dividends.filter((d) => d.year === y), S.tax[y]), 'text/csv;charset=utf-8');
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
    let list = S.data.assets.slice().sort((a, b) => a.ticker.localeCompare(b.ticker));
    const state = (a) => { const p = pos.get(a.id); return p && p.open ? 'open' : p ? 'closed' : 'watch'; };
    if (seg === 'open') list = list.filter((a) => state(a) === 'open');
    if (seg === 'watch') list = list.filter((a) => a.watch || state(a) === 'watch');
    if (seg === 'closed') list = list.filter((a) => state(a) === 'closed');
    const curs = [...new Set(S.data.assets.map((a) => a.currency).filter((c) => c && c !== 'EUR'))];
    const fx = S.data.settings.fxRates;
    const cards = list.map((a) => {
      const p = pos.get(a.id); const st = state(a);
      const dist = a.target && a.price ? a.price / a.target - 1 : null;
      return `<div class="card asset-card" data-asset="${a.id}">
        <div class="tk">${badge(a)}<div class="grow"><div class="tk-name">${esc(a.ticker)}</div><div class="tk-sub">${esc(a.name || '')}</div></div>
          ${st === 'open' ? '<span class="pill buy">En cartera</span>' : st === 'closed' ? '<span class="pill">Cerrada</span>' : ''}${a.watch ? ' <span class="pill split">★ Sigo</span>' : ''}</div>
        <div class="meta"><span class="muted">Precio</span><b>${a.price ? cur(a.price, a.currency) : '—'}</b></div>
        ${a.target ? `<div class="meta"><span class="muted">Objetivo</span><span>${cur(a.target, a.currency)} <span class="${dist > 0 ? 'neg' : 'pos'} small">(${pct(dist)})</span></span></div>` : ''}
        ${p && p.open ? `<div class="meta"><span class="muted">Posición</span><span>${qf(p.qty)} acc. · ${M(p.value ?? p.cost)}</span></div>` : ''}
        ${a.notes ? `<div class="notes">${esc(a.notes)}</div>` : ''}
      </div>`;
    }).join('');
    return `
    <div class="toolbar">
      <div class="seg" id="assetSeg">
        ${[['all', 'Todos'], ['open', 'En cartera'], ['watch', 'Seguimiento'], ['closed', 'Cerrados']].map(([k, l]) => `<button data-seg="${k}" class="${seg === k ? 'on' : ''}">${l}</button>`).join('')}
      </div>
      <span class="grow"></span>
      <button class="btn primary sm" data-act="new-asset"><i class="ic ic-plus"></i>Nuevo activo</button>
    </div>
    ${curs.length ? `<div class="card" style="margin-bottom:16px"><div class="card-head"><h3>Tipos de cambio actuales<span class="sub">Para valorar tus posiciones en divisa · ${S.data.settings.fxDate ? 'BCE ' + fd(S.data.settings.fxDate) : 'introdúcelos o descárgalos'}</span></h3>
      <button class="btn ghost sm" id="fxUpdate"><i class="ic ic-sync"></i>Actualizar BCE</button></div>
      <div class="row gap" style="flex-wrap:wrap">${curs.map((c) => `<label class="field" style="width:150px"><span>${c} por 1 €</span><input data-fx="${c}" value="${toInput(fx[c])}" inputmode="decimal"></label>`).join('')}</div></div>` : ''}
    ${list.length ? `<div class="asset-grid">${cards}</div>` : emptyState_html('Nada por aquí', seg === 'watch' ? 'Añade activos que quieras vigilar marcando «Lo sigo».' : 'Añade tu primer activo.', '<button class="btn primary" data-act="new-asset">Nuevo activo</button>')}`;
  }
  afterRender.activos = () => {
    $$('#assetSeg button').forEach((b) => b.addEventListener('click', () => { S.ui.assetSeg = b.dataset.seg; render(); }));
    $$('[data-fx]').forEach((inp) => inp.addEventListener('change', () => {
      const v = pn(inp.value);
      if (v > 0) S.data.settings.fxRates[inp.dataset.fx] = v; else delete S.data.settings.fxRates[inp.dataset.fx];
      commit();
    }));
    const up = $('#fxUpdate');
    if (up) up.addEventListener('click', updateFxRates);
  };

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

      <div class="card"><div class="card-head"><h3>Sincronizar con GitHub</h3><span class="pill ${ghReady() ? 'dividend' : ''}">${ghReady() ? 'Conectado' : 'Opcional'}</span></div>
        <p>Guarda tu cartera <b>cifrada</b> en un repositorio <b>privado</b> para usarla desde el móvil u otro ordenador. Necesitas un token «fine-grained» con permiso <i>Contents: Read and write</i> solo sobre ese repositorio (ver README).</p>
        <form id="ghForm" class="stack">
          <div class="grid2">
            <label class="field"><span>Usuario/organización</span><input name="owner" value="${esc(g.owner || '')}" placeholder="tu-usuario"></label>
            <label class="field"><span>Repositorio privado</span><input name="repo" value="${esc(g.repo || '')}" placeholder="mis-datos-cartera"></label>
          </div>
          <div class="grid2">
            <label class="field"><span>Fichero</span><input name="path" value="${esc(g.path || 'cartera.vault.json')}"></label>
            <label class="field"><span>Rama (opcional)</span><input name="branch" value="${esc(g.branch || '')}" placeholder="main"></label>
          </div>
          <label class="field"><span>Token</span><input name="token" type="password" value="${esc(g.token || '')}" placeholder="github_pat_…" autocomplete="off"></label>
          <label class="check"><input type="checkbox" name="autoSync" ${st.autoSync ? 'checked' : ''}> Subir automáticamente cada cambio</label>
          <div class="btns">
            <button class="btn primary sm" ${S.demo ? 'disabled' : ''}>Guardar y subir</button>
            <button type="button" class="btn ghost sm" id="ghPull" ${ghReady() && !S.demo ? '' : 'disabled'}>Descargar de GitHub</button>
            ${ghReady() ? '<button type="button" class="btn ghost sm danger" id="ghOff">Desconectar</button>' : ''}
          </div>
        </form>
      </div>

      <div class="card"><div class="card-head"><h3>Cálculo fiscal</h3></div>
        <label class="check"><input type="checkbox" id="washRule" ${st.washRule ? 'checked' : ''}> Aplicar la regla de los dos meses (recompra de valores homogéneos)</label>
        <p style="margin-top:10px">Si vendes con pérdidas y compras el mismo valor en los 2 meses anteriores o posteriores, esa pérdida no se declara hasta que vendas las acciones recompradas. La app la suma al coste de esas acciones.</p>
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
        <div class="kv"><span class="muted">Guardado</span><b>${S.demo ? 'No (demo)' : 'Cifrado en este navegador'}</b></div>
        <div class="btns" style="margin-top:12px"><button class="btn danger sm" id="wipeBtn" ${S.demo ? 'disabled' : ''}>Borrar todas las operaciones</button></div>
      </div>
    </div>`;
  }
  afterRender.ajustes = () => {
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
      st.github = { owner: fd2.get('owner').trim(), repo: fd2.get('repo').trim(), path: fd2.get('path').trim() || 'cartera.vault.json', branch: fd2.get('branch').trim(), token: fd2.get('token').trim() };
      st.autoSync = !!fd2.get('autoSync');
      S.ghSha = null;
      if (!ghReady()) { toast('Completa usuario, repositorio y token', true); return; }
      recompute(); await persist(); clearTimeout(syncTimer);
      if (await ghPush(true)) toast('Conectado y subido a GitHub');
      render();
    });
    const pull = $('#ghPull'); if (pull) pull.addEventListener('click', () => ghPull(false));
    const off = $('#ghOff'); if (off) off.addEventListener('click', () => { st.github = {}; S.ghSha = null; commit(); refreshBadge(); });
    $('#washRule').addEventListener('change', (e) => { st.washRule = e.target.checked; commit(); });
    $('#autoLock').addEventListener('change', (e) => { st.autoLockMin = +e.target.value; commit(); resetIdle(); });
    $('#changePw').addEventListener('click', changePassword);
    $('#wipeBtn').addEventListener('click', async () => {
      const ok = await confirmBox('Borrar todo', `<p>Se eliminarán <b>${S.data.ops.length} operaciones y ${S.data.assets.length} activos</b>. Descarga antes una copia si tienes dudas. No se puede deshacer.</p>`, 'Borrar todo', true);
      if (ok) { S.data.ops = []; S.data.assets = []; commit(); toast('Datos borrados'); }
    });
  };

  function changePassword() {
    const d = modal(`<form id="cpForm" class="stack">
      <header class="modal-head"><h2>Cambiar contraseña</h2></header>
      <label class="field"><span>Nueva contraseña</span><input type="password" id="cp1" minlength="8" required></label>
      <label class="field"><span>Repítela</span><input type="password" id="cp2" minlength="8" required></label>
      <p class="hint">Tus copias antiguas seguirán abriéndose con la contraseña anterior.</p>
      <p class="err" id="cpErr"></p>
      <footer class="modal-foot"><span class="grow"></span><button type="button" class="btn ghost" id="cpCancel">Cancelar</button><button class="btn primary">Cambiar</button></footer>
    </form>`);
    $('#cpCancel').addEventListener('click', closeModal);
    $('#cpForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if ($('#cp1').value !== $('#cp2').value) { $('#cpErr').textContent = 'No coinciden.'; return; }
      S.session = await Vault.Session.create($('#cp1').value);
      await persist();
      closeModal();
      toast('Contraseña cambiada');
    });
    return d;
  }

  /* ===================== FORMULARIO DE OPERACIÓN ===================== */
  let opCtx = null; // {op, simulate}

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
    opCtx = { op, simulate: !!preset.simulate };
    const f = $('#opForm');
    f.reset();
    const o = op || { type: preset.type || 'buy', date: today(), assetId: preset.assetId || S.ui.opsFilter.asset || '' };
    $('#opTitle').textContent = preset.simulate ? 'Simular venta (no se guarda)' : op ? 'Editar operación' : 'Nueva operación';
    fillAssetSelect(f.assetId, o.assetId);
    f.date.value = o.date;
    f.qty.value = toInput(o.qty); f.price.value = toInput(o.price);
    f.amount.value = toInput(o.amount); f.withholding.value = toInput(o.withholding); f.withholdingES.value = toInput(o.withholdingES);
    f.dqty.value = o.type === 'dividend' ? toInput(o.qty) : '';
    f.ratio.value = toInput(o.ratio);
    f.fee.value = toInput(o.fee); f.tax.value = toInput(o.tax); f.feeQty.value = toInput(o.feeQty);
    f.tqty.value = o.type === 'transfer' ? toInput(o.qty) : ''; f.tamount.value = o.type === 'transfer' ? toInput(o.amount) : '';
    f.tqtyIn.value = toInput(o.qtyIn); f.tdateIn.value = o.dateIn || '';
    f.aqty.value = o.type === 'adjust' ? toInput(o.qty) : ''; f.aamount.value = o.type === 'adjust' ? toInput(o.amount) : '';
    fillDestSelect(f.toAssetId, o.toAssetId);
    f.broker.value = o.broker || (op ? '' : lastBroker());
    f.notes.value = o.notes || '';
    const a = assetById(o.assetId);
    f.fx.value = toInput(op ? o.fx : (a && a.currency !== 'EUR' ? S.data.settings.fxRates[a.currency] : ''));
    if (preset.simulate && a) {
      const p = S.result.positions.find((x) => x.assetId === a.id);
      f.qty.value = toInput(p ? +p.qty.toFixed(6) : ''); f.price.value = toInput(a.price);
    }
    $('#brokerList').innerHTML = [...new Set(S.data.ops.map((x) => x.broker).filter(Boolean))].map((b) => `<option value="${esc(b)}">`).join('');
    $('#opDelete').classList.toggle('hidden', !op);
    $('#opSave').classList.toggle('hidden', !!preset.simulate);
    setOpType(o.type);
    $('#opDialog').showModal();
    updateOpForm();
  }
  const lastBroker = () => { const ops = FIFO.sortOps(S.data.ops); return (ops.length && ops[ops.length - 1].broker) || ''; };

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
      broker: f.broker.value.trim(), notes: f.notes.value.trim(),
    };
    const fx = a && a.currency !== 'EUR' ? pn(f.fx.value) : 1;
    if (type === 'buy' || type === 'sell') Object.assign(base, { qty: pn(f.qty.value), price: pn(f.price.value), fx, fee: pn(f.fee.value) || 0, tax: pn(f.tax.value) || 0 });
    if ((type === 'buy' || type === 'sell') && pn(f.feeQty.value)) base.feeQty = Math.abs(pn(f.feeQty.value));
    if (type === 'transfer') Object.assign(base, { qty: pn(f.tqty.value), qtyIn: pn(f.tqtyIn.value), amount: pn(f.tamount.value) || 0, toAssetId: f.toAssetId.value, dateIn: f.tdateIn.value || f.date.value });
    if (type === 'adjust') Object.assign(base, { qty: pn(f.aqty.value), amount: pn(f.aamount.value) || 0 });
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
    if (op.type === 'adjust') return op.qty ? null : 'Indica la cantidad (negativa para restar).';
    if (op.type !== 'split' && a.currency !== 'EUR' && !(op.fx > 0)) return `Indica el tipo de cambio ${a.currency}/€ de esa fecha (botón BCE).`;
    return null;
  }

  function updateOpForm() {
    if (!opCtx) return;
    const f = $('#opForm');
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
            <div class="tax-line"><span>Resultado</span><b class="${cls(s.gain)}">${signed(s.gain)}</b></div>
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
    f.assetId.addEventListener('change', () => {
      const a = assetById(f.assetId.value);
      if (a && a.currency !== 'EUR' && !f.fx.value) f.fx.value = toInput(S.data.settings.fxRates[a.currency]);
      updateOpForm();
    });
    $('#opNewAsset').addEventListener('click', () => {
      const d = $('#opDialog');
      openAsset(null, (a) => { const dest = f.toAssetId.value; fillAssetSelect(f.assetId, a.id); fillDestSelect(f.toAssetId, dest); updateOpForm(); if (!d.open) d.showModal(); });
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
  function openAsset(asset, onSaved) {
    assetCtx = { asset, onSaved };
    const f = $('#assetForm');
    f.reset();
    $('#assetTitle').textContent = asset ? `Editar ${asset.ticker}` : 'Nuevo activo';
    const a = asset || { currency: 'EUR', type: 'Acción' };
    f.ticker.value = a.ticker || ''; f.name.value = a.name || ''; f.isin.value = a.isin || '';
    f.type.value = a.type || 'Acción'; f.currency.value = a.currency || 'EUR';
    f.price.value = toInput(a.price); f.target.value = toInput(a.target); f.sector.value = a.sector || '';
    f.watch.checked = !!a.watch; f.notes.value = a.notes || '';
    $('.cur', f).textContent = `(${f.currency.value})`;
    $('#assetDelete').classList.toggle('hidden', !asset);
    $('#assetDialog').showModal();
  }
  function bindAssetForm() {
    const f = $('#assetForm');
    f.currency.addEventListener('change', () => ($('.cur', f).textContent = `(${f.currency.value})`));
    f.addEventListener('submit', (e) => {
      if (!e.submitter || e.submitter.value !== 'ok') return;
      const ticker = f.ticker.value.trim().toUpperCase();
      const dup = S.data.assets.find((x) => x.ticker === ticker && (!assetCtx.asset || x.id !== assetCtx.asset.id));
      if (dup) { e.preventDefault(); toast(`Ya existe un activo con el ticker ${ticker}`, true); return; }
      const data = {
        ticker, name: f.name.value.trim(), isin: f.isin.value.trim().toUpperCase(), type: f.type.value, currency: f.currency.value,
        price: pn(f.price.value), target: pn(f.target.value), sector: f.sector.value.trim(), watch: f.watch.checked, notes: f.notes.value.trim(),
      };
      let a = assetCtx.asset;
      if (a) {
        if (a.currency !== data.currency && S.data.ops.some((o) => o.assetId === a.id)) toast('Ojo: cambiar la divisa no recalcula los tipos de cambio de operaciones ya guardadas', true);
        if (a.price !== data.price) data.priceDate = today();
        Object.assign(a, data);
      } else {
        a = { id: uid(), ...data, priceDate: data.price ? today() : null };
        S.data.assets.push(a);
      }
      const cb = assetCtx.onSaved; assetCtx = null;
      commit();
      if (cb) setTimeout(() => cb(a), 0);
    });
    $('#assetDelete').addEventListener('click', async () => {
      const a = assetCtx.asset;
      const n = S.data.ops.filter((o) => o.assetId === a.id).length;
      $('#assetDialog').close();
      const ok = await confirmBox('Eliminar activo', `<p>¿Eliminar <b>${esc(a.ticker)}</b>${n ? ` y sus <b>${n} operaciones</b>` : ''}? No se puede deshacer.</p>`, 'Eliminar', true);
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
  function bindGlobal() {
    window.addEventListener('hashchange', () => { if (S.data) route(); });
    $('#addOpBtn').addEventListener('click', () => openOp(null));
    $('#lockBtn').addEventListener('click', lock);
    $('#themeBtn').addEventListener('click', () => {
      const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = t; localStorage.setItem(THEME_KEY, t);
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
        if (a === 'simulate') { closeModal(); openOp(null, { assetId: act.dataset.asset, type: 'sell', simulate: true }); }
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
    // Cerrar el diálogo genérico al pulsar fuera
    $('#genericDialog').addEventListener('click', (e) => { if (e.target.id === 'genericDialog') closeModal(); });
    window.addEventListener('resize', () => { if (S.data && S.view === 'resumen') afterRender.resumen(); });
    window.addEventListener('beforeunload', (e) => { if (S.dirty && S.session && !S.demo) { persist(); e.preventDefault(); e.returnValue = ''; } });
  }

  /* ===================== Arranque ===================== */
  function init() {
    document.documentElement.dataset.theme = localStorage.getItem(THEME_KEY) ||
      (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
    if (localStorage.getItem(PRIV_KEY)) { document.body.classList.add('privacy'); $('#privacyBtn').classList.add('on'); }
    if (!window.crypto || !crypto.subtle) {
      $('#lock .lock-sub').innerHTML = '<b class="neg">Este navegador no permite cifrado aquí. Abre la app desde https:// (GitHub Pages) o localhost.</b>';
    }
    bindLock(); bindOpForm(); bindAssetForm(); bindGlobal();
    showLock(Vault.Store.load() ? 'unlock' : 'create');
  }
  init();
})();
