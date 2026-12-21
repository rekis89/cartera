/* Datos de ejemplo (ficticios) para explorar la aplicación sin tocar tus datos. */
(function (root) {
  'use strict';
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
    return {
      version: 1, assets, ops,
      settings: { theme: 'dark', washRule: true, autoLockMin: 15, fxRates: { USD: 1.17 }, fxDate: '2026-12-19', github: {} },
    };
  };
})(window);
