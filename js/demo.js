/* Datos de ejemplo (ficticios) para explorar la aplicación sin tocar tus datos. */
(function (root) {
  'use strict';
  /** Historial ficticio: une los precios de las operaciones de ejemplo con pequeñas subidas y bajadas. */
  root.demoHistory = function (state, today) {
    const day = 86400000, t = (d) => Date.parse(d + 'T00:00:00Z'), end = t(today), first = Math.min(...state.ops.map((o) => t(o.date)));
    const dias = [], series = {};
    for (let d = first; d <= end; d += day) dias.push(new Date(d).toISOString().slice(0, 10));
    state.assets.forEach((a, n) => {
      const mine = state.ops.filter((o) => o.assetId === a.id), split = (d) => mine.reduce((k, o) => (o.type === 'split' && t(o.date) > d ? k * o.ratio : k), 1);
      const pts = mine.filter((o) => o.price).map((o) => [t(o.date), o.price / o.fx / split(t(o.date))]).sort((x, y) => x[0] - y[0]);
      if (!pts.length) return;
      if (a.id === 'a-vwce') pts.unshift([first, 82]);
      pts.push([end, a.price / (a.currency === 'EUR' ? 1 : state.settings.fxRates[a.currency])]);
      series[a.id] = dias.map((d) => {
        const x = t(d); let i = 0;
        if (x < pts[0][0]) return null;
        while (i < pts.length - 2 && pts[i + 1][0] <= x) i++;
        const [x0, p0] = pts[i], [x1, p1] = pts[i + 1], k = x1 > x0 ? (x - x0) / (x1 - x0) : 0, w = x / day + n * 37;
        return (p0 + (p1 - p0) * k) * (1 + Math.min(k, 1 - k, 0.25) * (0.16 * Math.sin(w / 23) + 0.1 * Math.sin(w / 7.3) + 0.05 * Math.sin(w / 2.1)));
      });
    });
    return { indice: 'a-vwce', nombre: 'Vanguard FTSE All-World', dias, series };
  };

  /** Cuenta común inventada, y la cuenta de Luis: dos años de recibos, compras y transferencias, siempre iguales. */
  function demoGastos() {
    const tx = [], pad = (n) => String(n).padStart(2, '0'); let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, eur = (a, b) => -Math.round((a + rnd() * (b - a)) * 100) / 100;
    const shops = [['MERCADONA CENTRO', 38, 95, 5], ['LIDL', 12, 48, 3], ['EROSKI CITY', 4, 28, 4], ['REPSOL', 38, 62, 2], ['AMAZON* 1A2B3C', 9, 60, 2], ['PANADERIA LA ESPIGA', 1.2, 6, 4], ['BAR LA PLAZA', 6, 24, 3], ['GLOVO 01ENE ABC', 18, 38, 1], ['RESTAURANTE EL PUERTO', 32, 78, 1], ['FARMACIA LOPEZ', 4, 26, 1], ['ZARA', 18, 70, 1], ['PARKING CENTRO', 1.5, 6, 2], ['ZXCV 4412', 8, 22, 1]];
    for (const y of [2025, 2026]) for (let m = 1; m <= 12; m++) {
      const d = (n) => `${y}-${pad(m)}-${pad(n)}`, up = y === 2026 ? 1.12 : 1; let card = 0;
      for (const [name, a, b, n] of shops) for (let i = 0; i < n; i++) { const v = eur(a * up, b * up), day = 1 + Math.floor(rnd() * (y === 2026 && m === 12 ? 19 : 27)); tx.push([d(day), 't', name, v, null]); card += v; }
      if (m === 8) tx.push([d(4), 't', 'HOTEL MIRAMAR', eur(420, 640), null]);
      tx.push([d(1), 'c', 'TRANSF. DE: ANA RUIZ SANZ', 900, null], [d(2), 'c', 'TRANSF. DE: LUIS SOTO GIL', 900 + (m % 3 ? 0 : 150), null], [d(3), 'c', 'PRESTAMO 0000000000', -412.5, null], [d(5), 'c', 'RBO COMUNIDAD DE PROPIETARIOS', -68, null],
        [d(8), 'c', 'RBO ENDESA ENERGIA', eur(48 * up, 76 * up), null], [d(9), 'c', 'RBO MOVISTAR', y === 2026 ? -44.9 : -38.9, null], [d(12), 'c', 'RECIBO VISA 0000000', Math.round(card * 100) / 100, null], [d(11), 't', 'NETFLIX.COM', -13.99, null]);
      if (m === 3) tx.push([d(15), 'c', 'RBO MAPFRE SEGUROS', y === 2026 ? -342 : -298, null]);
    }
    tx.sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0));
    let bal = 1840.2; for (const t of tx) if (t[1] === 'c') { t[4] = Math.round(bal * 100) / 100; bal -= t[3]; }
    // La cuenta propia: sueldo, lo que pone en la común, ahorro en un bróker y sus compras
    const own = []; let left = 3120.5;
    const mine = [['CAFE CENTRAL', 1.6, 4, 7], ['GIMNASIO NORTE', 34.9, 34.9, 1], ['GAME', 15, 60, 1], ['DECATHLON', 12, 55, 1], ['REPSOL', 40, 55, 1], ['RESTAURANTE SOL', 18, 42, 2], ['FARMACIA PLAZA', 4, 15, 1]];
    for (const y of [2025, 2026]) for (let m = 1; m <= 12; m++) {
      const d = (n) => `${y}-${pad(m)}-${pad(n)}`; let card = 0;
      for (const [name, a, b, n] of mine) for (let i = 0; i < n; i++) { const v = eur(a, b); own.push([d(1 + Math.floor(rnd() * (y === 2026 && m === 12 ? 19 : 27))), 't', name, v, null, null, 'b2']); card += v; }
      own.push([d(1), 'c', 'NOMINA EMPRESA DEMO', y === 2026 ? 2180 : 2100, null, null, 'b2'], [d(2), 'c', 'TRANSFERENCIA A CUENTA COMUN', -(900 + (m % 3 ? 0 : 150)), null, null, 'b2'], [d(6), 'c', 'TRANSFERENCIA DEGIRO', -300, null, null, 'b2'],
        [d(7), 'c', 'RECIBO SPOTIFY', y === 2026 ? -11.99 : -10.99, null, null, 'b2'], [d(10), 'c', 'RECIBO DIGI MOVIL', -12, null, null, 'b2'], [d(12), 'c', 'RECIBO VISA 1111', Math.round(card * 100) / 100, null, null, 'b2']);
    }
    own.sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0));
    for (const t of own) if (t[1] === 'c') { t[4] = Math.round(left * 100) / 100; left -= t[3]; }
    tx.push(...own); tx.sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0));
    return { tx, rules: [], cats: [], banks: [{ id: 'b1', name: 'Cuenta común', shared: true }, { id: 'b2', name: 'Banco de Luis', shared: false }] };
  }

  root.demoState = function () {
    const assets = [
      { id: 'a-san', ticker: 'SAN', name: 'Banco Santander', isin: 'ES0113900J37', type: 'Acción', currency: 'EUR', price: 4.45, sector: 'Banca' },
      { id: 'a-aapl', ticker: 'AAPL', name: 'Apple Inc.', isin: 'US0378331005', type: 'Acción', currency: 'USD', price: 255.3, sector: 'Tecnología' },
      { id: 'a-vwce', ticker: 'VWCE', name: 'Vanguard FTSE All-World UCITS ETF', isin: 'IE00BK5BQT80', type: 'ETF', currency: 'EUR', price: 138.2, sector: 'Global' },
      { id: 'a-nvda', ticker: 'NVDA', name: 'NVIDIA Corp.', isin: 'US67066G1040', type: 'Acción', currency: 'USD', price: 178.4, sector: 'Semiconductores' },
      { id: 'a-tef', ticker: 'TEF', name: 'Telefónica', isin: 'ES0178430E18', type: 'Acción', currency: 'EUR', price: 4.32, sector: 'Telecomunicaciones' },
      { id: 'a-msft', ticker: 'MSFT', name: 'Microsoft Corp.', isin: 'US5949181045', type: 'Acción', currency: 'USD', price: 482, target: 430, watch: true, sector: 'Tecnología', notes: 'Entrar si corrige a la zona de 430 $. Nube + IA.' },
      { id: 'a-asml', ticker: 'ASML', name: 'ASML Holding', isin: 'NL0010273215', type: 'Acción', currency: 'EUR', price: 905, target: 780, watch: true, sector: 'Semiconductores', notes: 'Monopolio EUV. Esperar a resultados.' },
    ];
    let seq = 0;
    const op = (type, assetId, date, o) => ({ id: 'd' + (++seq), seq, type, assetId, date, fx: 1, fee: 0, tax: 0, ...o });
    const ops = [
      op('buy', 'a-aapl', '2021-03-15', { qty: 20, price: 123.5, fx: 1.1925, fee: 2 }),
      op('buy', 'a-san', '2022-02-10', { qty: 1500, price: 3.21, fee: 8, tax: 9.63 }),
      op('buy', 'a-tef', '2022-06-01', { qty: 1000, price: 4.62, fee: 8, tax: 9.24 }),
      op('buy', 'a-aapl', '2022-06-20', { qty: 15, price: 135.9, fx: 1.0517, fee: 2 }),
      op('dividend', 'a-aapl', '2022-08-11', { amount: 8.05, withholding: 1.21, fx: 1.0306, withholdingES: 1.25 }),
      op('buy', 'a-vwce', '2022-09-05', { qty: 30, price: 91.4, fee: 2 }),
      op('dividend', 'a-san', '2022-11-02', { amount: 87, withholdingES: 16.53 }),
      op('buy', 'a-vwce', '2023-01-05', { qty: 30, price: 92.1, fee: 2 }),
      op('buy', 'a-nvda', '2023-02-14', { qty: 6, price: 228.4, fx: 1.0723, fee: 2 }),
      op('dividend', 'a-aapl', '2023-05-18', { amount: 8.4, withholding: 1.26, fx: 1.0779, withholdingES: 1.3 }),
      op('sell', 'a-san', '2023-07-20', { qty: 800, price: 3.62, fee: 8 }),
      op('buy', 'a-vwce', '2023-09-05', { qty: 25, price: 101.8, fee: 2 }),
      op('dividend', 'a-san', '2023-11-02', { amount: 68.6, withholdingES: 13.03 }),
      op('buy', 'a-vwce', '2024-01-08', { qty: 20, price: 105.2, fee: 2 }),
      op('sell', 'a-tef', '2024-03-01', { qty: 1000, price: 3.86, fee: 8 }),
      op('buy', 'a-tef', '2024-04-15', { qty: 600, price: 3.92, fee: 8, tax: 4.7 }),
      op('dividend', 'a-aapl', '2024-05-16', { amount: 8.75, withholding: 1.31, fx: 1.0855, withholdingES: 1.38 }),
      op('split', 'a-nvda', '2024-06-10', { ratio: 10 }),
      op('sell', 'a-nvda', '2024-07-10', { qty: 20, price: 134.9, fx: 1.0828, fee: 2 }),
      op('sell', 'a-aapl', '2024-11-12', { qty: 15, price: 224.2, fx: 1.0632, fee: 2 }),
      op('buy', 'a-vwce', '2025-02-03', { qty: 20, price: 128.6, fee: 2 }),
      op('dividend', 'a-tef', '2025-06-17', { amount: 90, withholdingES: 17.1 }),
      op('buy', 'a-nvda', '2025-04-07', { qty: 15, price: 97.6, fx: 1.0965, fee: 2 }),
      op('sell', 'a-san', '2025-05-12', { qty: 700, price: 6.35, fee: 8 }),
      op('buy', 'a-san', '2025-10-01', { qty: 900, price: 8.64, fee: 8, tax: 15.55 }),
      op('buy', 'a-vwce', '2026-03-02', { qty: 15, price: 133.1, fee: 2 }),
      op('sell', 'a-nvda', '2026-06-15', { qty: 20, price: 165.2, fx: 1.1520, fee: 2 }),
      op('dividend', 'a-san', '2026-11-03', { amount: 103.5, withholdingES: 19.67 }),
    ];
    const row = (bank, type, state, tin, amount) => ({ bank, type, state, tin, months: 12, amount });
    const snap = (date, a, b, c, d) => ({ id: 'm' + date, date, rows: [
      row('Banco Norte', 'Nómina', 'Disponible', 0, a), row('Banco Norte', 'Tarjeta', 'Disponible', 0, -120),
      row('Banco Digital', 'Cuenta remunerada', 'Disponible', 2.25, b), row('Banco Digital', 'Depósito', 'Invertido', 2.6, c), row('Mi bróker', 'Inversión', 'Invertido', 6, d)] });
    const money = [snap('2026-06-30', 1850, 9200, 0, 21400), snap('2026-07-31', 2310, 9700, 0, 21950), snap('2026-08-31', 1420, 7900, 3000, 22300),
      snap('2026-09-30', 1980, 8400, 3000, 21800), snap('2026-10-31', 2140, 8900, 3000, 22900), snap('2026-11-30', 2405, 9600, 3000, 23650)];
    return {
      version: 1, assets, ops, money, gastos: demoGastos(),
      settings: { theme: 'dark', washRule: true, autoLockMin: 15, fxRates: { USD: 1.17 }, fxDate: '2026-12-19', github: {} },
    };
  };
})(window);
