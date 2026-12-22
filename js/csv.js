/*
 * Importación / exportación CSV (compatible con Excel en español: separador ";" y coma decimal).
 */
(function (root) {
  'use strict';

  /** Parser CSV con comillas, detecta el separador (; , o tabulador). */
  function parse(text) {
    text = text.replace(/^\uFEFF/, '');
    const first = text.split(/\r?\n/)[0] || '';
    const counts = { ';': (first.match(/;/g) || []).length, ',': (first.match(/,/g) || []).length, '\t': (first.match(/\t/g) || []).length };
    const sep = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
    const rows = [];
    let row = [], field = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
        else field += c;
      } else if (c === '"') q = true;
      else if (c === sep) { row.push(field); field = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(field); field = '';
        if (row.some((f) => f.trim() !== '')) rows.push(row);
        row = [];
      } else field += c;
    }
    row.push(field);
    if (row.some((f) => f.trim() !== '')) rows.push(row);
    return { rows, sep };
  }

  /** Número en formato español o inglés: "1.234,56", "1,234.56", "12,5", "-3", "1 234,5 €". */
  function parseNum(v, decimalComma) {
    if (v === null || v === undefined) return NaN;
    if (typeof v === 'number') return v;
    let s = String(v).trim().replace(/[€$£\s\u00a0%]/g, '').replace(/[A-Za-z]/g, '');
    if (!s) return NaN;
    const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
    if (lc > -1 && ld > -1) {
      if (lc > ld) s = s.replace(/\./g, '').replace(',', '.');
      else s = s.replace(/,/g, '');
    } else if (lc > -1) {
      s = s.replace(/,/g, (m, idx) => (idx === lc ? '.' : ''));
    } else if (decimalComma && /^-?\d{1,3}(\.\d{3})+$/.test(s)) {
      s = s.replace(/\./g, ''); // "1.000" en un fichero con coma decimal = mil
    }
    const n = parseFloat(s);
    return isFinite(n) ? n : NaN;
  }

  /** Fecha a ISO: dd/mm/aaaa, dd-mm-aaaa, dd.mm.aa, aaaa-mm-dd, o número de serie de Excel. */
  function parseDate(v) {
    if (!v) return null;
    const s = String(v).trim();
    let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (m) return iso(+m[1], +m[2], +m[3]);
    m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
    if (m) { let y = +m[3]; if (y < 100) y += 2000; return iso(y, +m[2], +m[1]); }
    if (/^\d{5}(\.\d+)?$/.test(s)) { // serie de Excel
      const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(+s) * 864e5);
      return d.toISOString().slice(0, 10);
    }
    return null;
  }
  function iso(y, m, d) {
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  const norm = (h) => String(h).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

  const ALIASES = {
    date: ['fecha', 'date', 'dia', 'fecha_operacion', 'fecha_ejecucion'],
    ticker: ['ticker', 'simbolo', 'symbol', 'activo', 'valor', 'producto', 'codigo'],
    name: ['nombre', 'name', 'descripcion', 'empresa', 'compania'],
    isin: ['isin'],
    type: ['tipo', 'operacion', 'type', 'side', 'tipo_operacion', 'compra_venta'],
    qty: ['cantidad', 'acciones', 'titulos', 'numero', 'qty', 'quantity', 'participaciones', 'n_acciones', 'num_acciones', 'unidades'],
    price: ['precio', 'price', 'precio_unitario', 'cotizacion', 'precio_accion'],
    currency: ['divisa', 'moneda', 'currency'],
    fx: ['tipo_cambio', 'tipo_de_cambio', 'cambio', 'fx', 'tc', 'eur_usd', 'eurusd'],
    fee: ['comision', 'comisiones', 'fee', 'fees', 'gastos', 'comision_eur'],
    tax: ['impuestos', 'tasas', 'tax', 'taxes', 'tasa', 'impuesto', 'tasa_tobin', 'itf'],
    amount: ['importe', 'importe_bruto', 'bruto', 'dividendo', 'amount', 'dividendo_bruto'],
    withholding: ['retencion_origen', 'retencion', 'withholding', 'retencion_extranjera'],
    withholdingES: ['retencion_es', 'retencion_espana', 'retencion_destino', 'retencion_espanola'],
    ratio: ['ratio', 'proporcion', 'factor'],
    broker: ['broker', 'cuenta', 'entidad'],
    notes: ['notas', 'notes', 'comentario', 'comentarios', 'observaciones'],
    assetType: ['tipo_activo', 'clase', 'asset_type', 'categoria'],
    feeQty: ['comision_especie', 'comision_unidades', 'fee_qty'],
    toTicker: ['destino', 'fondo_destino', 'ticker_destino'],
    qtyIn: ['cantidad_destino', 'participaciones_destino'],
    dateIn: ['fecha_destino', 'fecha_entrada'],
    curPrice: ['precio_actual', 'cotizacion', 'current_price'],
  };

  function mapHeaders(headers) {
    const map = {};
    headers.forEach((h, i) => {
      const n = norm(h);
      for (const [k, list] of Object.entries(ALIASES)) {
        if (map[k] === undefined && list.includes(n)) { map[k] = i; break; }
      }
    });
    return map;
  }

  function parseType(v) {
    const s = norm(v || '');
    if (/^(compra|buy|c|b|bought|alta)$/.test(s)) return 'buy';
    if (/^(venta|sell|v|s|sold|baja)$/.test(s)) return 'sell';
    if (/^(dividendo|dividend|div|dividendos|cupon)/.test(s)) return 'dividend';
    if (/(split|desdoblamiento|contrasplit)/.test(s)) return 'split';
    if (/^(traspaso|trasp|transfer)/.test(s)) return 'transfer';
    if (/^(ajuste|adjust)/.test(s)) return 'adjust';
    return null;
  }

  /**
   * Convierte el CSV en filas candidatas. No toca el estado: devuelve {items, errors, map}.
   * opts.invertFx: el fichero trae € por unidad de divisa (0,92) en vez de divisa por € (1,08).
   */
  function toOperations(text, opts) {
    opts = opts || {};
    const { rows } = parse(text);
    if (rows.length < 2) return { items: [], errors: ['El fichero está vacío o solo tiene cabecera.'], map: {} };
    const headers = rows[0];
    const map = mapHeaders(headers);
    const missing = ['date', 'ticker', 'type'].filter((k) => map[k] === undefined);
    if (missing.length) {
      return { items: [], errors: [`No encuentro las columnas obligatorias: ${missing.join(', ')}. Usa la plantilla como guía.`], map, headers };
    }
    const get = (r, k) => (map[k] === undefined ? '' : (r[map[k]] || '').trim());
    // ¿El fichero usa coma decimal? (entonces "1.000" son mil, no uno)
    let commaDec = 0, dotDec = 0;
    rows.slice(1).forEach((r) => r.forEach((c) => {
      const t = c.trim();
      if (/^-?\d+,\d+$/.test(t)) commaDec++;
      else if (/^-?\d+\.\d{1,2}$|^-?\d+\.\d{4,}$/.test(t)) dotDec++;
    }));
    const decimalComma = commaDec > dotDec;
    const items = [], errors = [];
    rows.slice(1).forEach((r, i) => {
      const line = i + 2;
      const type = parseType(get(r, 'type'));
      const date = parseDate(get(r, 'date'));
      const ticker = get(r, 'ticker').toUpperCase();
      if (!type) { errors.push(`Fila ${line}: tipo "${get(r, 'type')}" no reconocido (usa compra, venta, dividendo, split, traspaso o ajuste).`); return; }
      if (!date) { errors.push(`Fila ${line}: fecha "${get(r, 'date')}" no válida.`); return; }
      if (!ticker) { errors.push(`Fila ${line}: falta el ticker.`); return; }
      const n = (k) => { const x = parseNum(get(r, k), decimalComma); return isNaN(x) ? 0 : x; };
      const currency = (get(r, 'currency') || 'EUR').toUpperCase();
      let fx = n('fx');
      if (fx && opts.invertFx) fx = 1 / fx;
      if (currency === 'EUR') fx = 1;
      const op = {
        type, date, ticker, currency,
        name: get(r, 'name'), isin: get(r, 'isin').toUpperCase(),
        fx: fx || null, fee: Math.abs(n('fee')), tax: Math.abs(n('tax')),
        broker: get(r, 'broker'), notes: get(r, 'notes'), line,
        assetType: get(r, 'assetType'),
        curPrice: Math.abs(n('curPrice')) || null,
      };
      if (type === 'buy' || type === 'sell') {
        op.qty = Math.abs(n('qty')); op.price = Math.abs(n('price')); op.feeQty = Math.abs(n('feeQty'));
        if (!op.qty) { errors.push(`Fila ${line}: cantidad vacía.`); return; }
        if (!op.price && n('amount')) op.price = Math.abs(n('amount')) / op.qty;
      } else if (type === 'dividend') {
        op.amount = Math.abs(n('amount')) || Math.abs(n('qty') * n('price'));
        op.qty = Math.abs(n('qty')) || null;
        op.withholding = Math.abs(n('withholding'));
        op.withholdingES = Math.abs(n('withholdingES'));
        if (!op.amount) { errors.push(`Fila ${line}: dividendo sin importe (usa la columna importe, o cantidad × precio por acción).`); return; }
      } else if (type === 'transfer') {
        op.qty = Math.abs(n('qty')); op.amount = Math.abs(n('amount'));
        op.toTicker = get(r, 'toTicker').toUpperCase(); op.qtyIn = Math.abs(n('qtyIn'));
        op.dateIn = parseDate(get(r, 'dateIn')) || date;
        if (!op.qty || !op.toTicker || !op.qtyIn) { errors.push(`Fila ${line}: el traspaso necesita cantidad, destino y cantidad_destino.`); return; }
      } else if (type === 'adjust') {
        op.qty = n('qty'); op.amount = Math.abs(n('amount'));
        if (!op.qty) { errors.push(`Fila ${line}: el ajuste necesita una cantidad (negativa para restar).`); return; }
      } else if (type === 'split') {
        op.ratio = Math.abs(n('ratio')) || Math.abs(n('qty'));
        if (!op.ratio) { errors.push(`Fila ${line}: el split necesita un ratio (p. ej. 4 para 4x1, 0,1 para 1x10).`); return; }
      }
      items.push(op);
    });
    return { items, errors, map, headers };
  }

  /* ----------------------- Exportación ----------------------- */
  const esNum = (v, d) => (v === null || v === undefined || v === '' || isNaN(v) ? '' :
    Number(v).toLocaleString('es-ES', { useGrouping: false, maximumFractionDigits: d === undefined ? 6 : d }));
  const cell = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  function build(rows) { return '\uFEFF' + rows.map((r) => r.map(cell).join(';')).join('\r\n'); }

  const TEMPLATE_HEADERS = ['fecha', 'ticker', 'nombre', 'isin', 'tipo_activo', 'tipo', 'cantidad', 'precio', 'divisa', 'tipo_cambio',
    'comision', 'impuestos', 'comision_especie', 'importe', 'retencion_origen', 'retencion_es', 'ratio',
    'destino', 'cantidad_destino', 'fecha_destino', 'broker', 'notas'];

  const TYPE_ES = { buy: 'compra', sell: 'venta', dividend: 'dividendo', split: 'split', transfer: 'traspaso', adjust: 'ajuste' };

  function exportOperations(state) {
    const assets = new Map(state.assets.map((a) => [a.id, a]));
    const ops = FIFO.sortOps(state.ops);
    const rows = [TEMPLATE_HEADERS];
    for (const o of ops) {
      const a = assets.get(o.assetId) || {};
      const to = assets.get(o.toAssetId) || {};
      const dmy = (iso) => { if (!iso) return ''; const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };
      rows.push([dmy(o.date), a.ticker, a.name, a.isin, a.type, TYPE_ES[o.type], esNum(o.qty), esNum(o.price), a.currency,
        esNum(o.fx), esNum(o.fee, 2), esNum(o.tax, 2), esNum(o.feeQty), esNum(o.amount, 2), esNum(o.withholding, 2), esNum(o.withholdingES, 2),
        esNum(o.ratio), to.ticker || '', esNum(o.qtyIn), o.type === 'transfer' ? dmy(o.dateIn) : '', o.broker, o.notes]);
    }
    return build(rows);
  }

  function template() {
    const row = (o) => TEMPLATE_HEADERS.map((h) => o[h] || '');
    return build([TEMPLATE_HEADERS,
      row({ fecha: '15/01/2024', ticker: 'SAN', nombre: 'Banco Santander', isin: 'ES0113900J37', tipo_activo: 'Acción', tipo: 'compra', cantidad: '500', precio: '3,85', divisa: 'EUR', comision: '3,50', impuestos: '3,85', broker: 'Mi broker' }),
      row({ fecha: '02/02/2024', ticker: 'AAPL', nombre: 'Apple Inc.', isin: 'US0378331005', tipo_activo: 'Acción', tipo: 'compra', cantidad: '10', precio: '185,20', divisa: 'USD', tipo_cambio: '1,0860', comision: '1,00', broker: 'Mi broker' }),
      row({ fecha: '15/05/2024', ticker: 'AAPL', tipo: 'dividendo', cantidad: '10', divisa: 'USD', tipo_cambio: '1,0790', importe: '2,50', retencion_origen: '0,38', retencion_es: '0,40', notas: 'Bruto 2,50 USD' }),
      row({ fecha: '10/06/2024', ticker: 'NVDA', nombre: 'NVIDIA', tipo_activo: 'Acción', tipo: 'split', divisa: 'USD', ratio: '10', notas: 'Split 10x1' }),
      row({ fecha: '20/09/2024', ticker: 'SAN', tipo: 'venta', cantidad: '200', precio: '4,60', divisa: 'EUR', comision: '3,50' }),
      row({ fecha: '03/03/2025', ticker: 'BTC', nombre: 'Bitcoin', tipo_activo: 'Cripto', tipo: 'compra', cantidad: '0,01', precio: '85000', divisa: 'EUR', comision_especie: '0,00001', broker: 'Exchange', notas: 'Comisión cobrada en BTC' }),
      row({ fecha: '01/07/2025', ticker: 'FONDO-A', tipo_activo: 'Fondo', tipo: 'traspaso', cantidad: '26,5', importe: '260,52', destino: 'FONDO-B', cantidad_destino: '0,006', fecha_destino: '03/07/2025', notas: 'Traspaso: no tributa' }),
    ]);
  }

  const PROP_ES = { pay: 'pago recibido', fee: 'gasto', refund: 'devolución de cuota' };
  function exportTax(year, sales, dividends, report, props) {
    const rows = [[`Informe fiscal ${year} — estimación generada por Cartera FIFO`], []];
    rows.push(['GANANCIAS Y PÉRDIDAS PATRIMONIALES (transmisión de acciones/ETF admitidos a negociación)']);
    rows.push(['Fecha transmisión', 'Tipo', 'Ticker', 'Nombre', 'ISIN', 'Cantidad', 'Valor transmisión (€)', 'Valor adquisición (€)', 'Resultado (€)', 'Pérdida diferida regla 2 meses (€)', 'Resultado computable (€)', 'Fechas adquisición (FIFO)']);
    for (const s of sales) {
      rows.push([s.date, s.assetType || '', s.ticker, s.name, s.isin, esNum(s.qty), esNum(s.proceeds, 2), esNum(s.cost, 2), esNum(s.gain, 2),
        esNum(s.deferred, 2), esNum(s.computable, 2), s.matches.map((m) => `${m.buyDate} (${esNum(m.qty)})`).join(' | ')]);
    }
    rows.push([], ['DIVIDENDOS (rendimientos del capital mobiliario)']);
    rows.push(['Fecha', 'Ticker', 'Nombre', 'ISIN', 'Bruto (€)', 'Retención origen (€)', 'Retención España (€)', 'Gastos (€)', 'Neto (€)']);
    for (const d of dividends) {
      rows.push([d.date, d.ticker, d.name, d.isin, esNum(d.gross, 2), esNum(d.whOrigin, 2), esNum(d.whES, 2), esNum(d.fee, 2), esNum(d.net, 2)]);
    }
    if (props && props.length) {
      rows.push([], ['CUENTAS DE FONDEO (rendimientos de actividades económicas, base general)']);
      rows.push(['Fecha', 'Tipo', 'Empresa', 'Importe (€)', 'Retención IRPF (€)', 'Cuenta para Hacienda', 'Notas']);
      for (const x of props) rows.push([x.date, PROP_ES[x.kind], x.firm, esNum(x.amount, 2), esNum(x.wh, 2), x.kind === 'pay' || x.ded ? 'sí' : 'no', x.notes]);
      const p = report && report.prop;
      if (p) rows.push(['Ingresos', esNum(p.income, 2)], ['Gastos deducibles', esNum(p.feesDed, 2)], ['Gastos de difícil justificación (5 %)', esNum(p.hard, 2)],
        ['Rendimiento neto', esNum(p.net, 2)], ['Impuesto estimado', esNum(p.tax, 2)], ['Retenciones', esNum(p.wh, 2)], ['Resultado estimado de las cuentas de fondeo', esNum(p.result, 2)]);
    }
    if (report) {
      rows.push([], ['RESUMEN DE LAS INVERSIONES (base del ahorro)'],
        ['Ganancias computables', esNum(report.gains, 2)], ['Pérdidas computables', esNum(report.losses, 2)],
        ['De ellas, ventas de ETC (capital mobiliario)', esNum(report.etc, 2)], ['Dividendos brutos', esNum(report.divGross, 2)], ['Compensado entre ganancias y capital mobiliario (25 %)', esNum(report.compCurrent, 2)],
        ['Pérdidas de años anteriores aplicadas', esNum(report.compPrev, 2)], ['Base imponible del ahorro estimada', esNum(report.base, 2)],
        ['Cuota estimada', esNum(report.cuota, 2)], ['Retenciones España', esNum(report.whES, 2)],
        ['Deducción doble imposición internacional (estimada)', esNum(report.ddi, 2)], ['Resultado estimado', esNum(report.result, 2)],
        ['Pérdidas pendientes de compensar para años siguientes', esNum(report.pending.reduce((s, p) => s + p.amount, 0), 2)]);
    }
    return build(rows);
  }

  root.CSV = { parse, parseNum, parseDate, toOperations, exportOperations, exportTax, template };
})(window);
