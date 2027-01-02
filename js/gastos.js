/*
 * Gastos: lee los ficheros del banco, clasifica cada movimiento y contesta preguntas. Sin pantalla ni red.
 *
 * Se guarda (cifrado, con el resto) { tx: [[fecha, origen, concepto, importe, saldo, categoría puesta a mano, banco]], rules: [[texto, categoría, nombre]], cats: [{ id, name }], banks: [{ id, name, shared }] }.
 *  - origen: 'c' = cuenta, 't' = tarjeta. Importe negativo = sale dinero.
 *  - Un banco es compartido (la cuenta común) o de quien lleva la cartera. Sin banco apuntado es el primero, 'b1'.
 *  - Los recibos de la tarjeta que salen en la cuenta son las mismas compras del fichero de la tarjeta: no se suman dos veces.
 */
(function (root) {
  'use strict';

  /* kind: gasto (cuenta como gasto) · entra (dinero que entra) · no (ni gasto ni ingreso) */
  const CATS = [
    ['super', 'Supermercado', 'super|supermercados|la compra|comida de casa'],
    ['barrio', 'Panadería, fruta y carne', 'panaderia|pan|fruta|fruteria|carniceria|pescaderia|pasteleria'],
    ['bares', 'Restaurantes y bares', 'restaurante|restaurantes|bar|bares|cenar|cenas|comer fuera|cafe|cafes|hamburguesas'],
    ['domicilio', 'Comida a domicilio', 'domicilio|delivery|comida a casa'],
    ['casa', 'Casa y muebles', 'muebles|hogar|bricolaje|decoracion'],
    ['electro', 'Electrónica', 'electronica|electrodomesticos|tecnologia'],
    ['ropa', 'Ropa y calzado', 'ropa|zapatos|calzado|zapatillas|moda'],
    ['online', 'Compras por internet', 'compras online|online|internet compras|por internet'],
    ['ninos', 'Niños', 'nino|ninos|bebe|juguete|juguetes|hijo|hijos|crio'],
    ['cole', 'Colegio y actividades', 'colegio|cole|escuela|comedor|extraescolares|actividades'],
    ['salud', 'Farmacia y salud', 'farmacia|farmacias|medico|salud|dentista|optica'],
    ['belleza', 'Belleza y cuidado', 'belleza|peluqueria|cosmetica|perfumeria'],
    ['gasolina', 'Gasolina', 'gasolinera|gasolineras|combustible|gasoil|diesel|repostar'],
    ['coche', 'Coche, parking y peajes', 'coche|parking|aparcamiento|peaje|peajes|autopista|itv|taller'],
    ['transporte', 'Tren, bus y taxi', 'transporte|tren|autobus|bus|metro|taxi'],
    ['viajes', 'Viajes y hoteles', 'viaje|viajes|vacaciones|hotel|hoteles|vuelo|vuelos|avion'],
    ['ocio', 'Ocio y regalos', 'ocio|cine|regalo|regalos|libros|entradas|parque|parques|loteria|deporte'],
    ['subs', 'Suscripciones', 'suscripcion|suscripciones|plataformas|streaming'],
    ['hipoteca', 'Préstamo de la casa', 'hipoteca|prestamo'],
    ['comunidad', 'Comunidad y garaje', 'comunidad|garaje|vecinos'],
    ['luz', 'Luz, gas y agua', 'luz|gas|agua|electricidad|suministros|energia'],
    ['telefono', 'Internet y teléfono', 'telefono|movil|internet|fibra'],
    ['seguros', 'Seguros y alarma', 'seguro|seguros|alarma'],
    ['tasas', 'Impuestos y trámites', 'impuesto|impuestos|tasas|ayuntamiento|ibi|tramites'],
    ['banco', 'Comisiones del banco', 'comision|comisiones'],
    ['bizum', 'Bizum y pagos entre personas', 'bizum|bizums'],
    ['tarjeta', 'Tarjeta sin detalle', 'tarjeta sin detalle'],
    ['otros', 'Sin clasificar', 'sin clasificar|sin categoria|otros'],
    ['aporta', 'Dinero que ponéis', 'aportacion|aportaciones', 'entra'],
    ['ayudas', 'Ayudas y devoluciones públicas', 'ayuda|ayudas|gobierno|subvencion', 'entra'],
    ['recibido', 'Otros ingresos y bizum', 'ingresos|otros ingresos', 'entra'],
    ['sueldo', 'Sueldo', 'sueldo|nomina', 'entra'],
    ['comun', 'Lo que pongo en la común', '', 'no'],
    ['traspaso', 'Entre mis cuentas', '', 'no'],
    ['inversion', 'Inversiones', '', 'no'],
    ['pagotarjeta', 'Pago de la tarjeta', '', 'no'],
    ['paso', 'Dinero que entra y sale', '', 'no'],
    ['compracasa', 'Compra de la casa', 'compra de la casa', 'no'],
  ].map(([id, name, words, kind]) => ({ id, name, words: words ? words.split('|') : [], kind: kind || 'gasto' }));

  const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[¥#¤](?=[A-Z])/g, 'N').replace(/\s+/g, ' ').trim();
  const low = (s) => norm(s).toLowerCase();
  const sum = (l, f) => l.reduce((t, x) => t + f(x), 0);
  const cents = (v) => Math.round(v * 100) / 100;

  /* Bancos que se reconocen: [nombre, cómo se nombra (o su código BIC), su número en el IBAN, cómo escribe los conceptos o la cabecera] */
  const BANKS = [
    ['Abanca', 'ABANCA|CAGLES', '2080'], ['Bankinter', 'BANKINTER|BKBKES', '0128'], ['BBVA', 'BBVA', '0182'], ['CaixaBank', 'CAIXABANK|CAIXES|IMAGIN', '2100'], ['Cajamar', 'CAJAMAR|CCRIES', '3058'], ['Evo', 'EVO BANCO', '0239'],
    ['Ibercaja', 'IBERCAJA|CAZRES', '2085'], ['ING', '\\bING\\b|INGDES', '1465'], ['Kutxabank', 'KUTXABANK|BASKES', '2095'], ['Laboral Kutxa', 'LABORAL KUTXA|CAJA LABORAL|CLPEES', '3035', '^(TRAF|TRFI)\\.? ?DE:|CANTIDADES EXPRESADAS EN EUROS'],
    ['MyInvestor', 'MYINVESTOR|ANDBANK', '1544'], ['N26', '\\bN26\\b|NTSBDE', '1563'], ['Openbank', 'OPENBANK|OPENES', '0073'], ['Revolut', 'REVOLUT|REVOES|REVOLT', '1583'], ['Sabadell', 'SABADELL|BSABES', '0081'], ['Santander', 'BANCO SANTANDER|BSCHES', '0049'],
    ['Trade Republic', 'TRADE REPUBLIC|TRBKDE', ''], ['Unicaja', 'UNICAJA|UCJAES', '2103'], ['Wise', '\\bWISE\\b|TRWIBE', ''],
  ].map(([name, re, iban, style]) => ({ name, re: new RegExp(re), iban, style: style ? new RegExp(style) : null }));
  const BROKERS = /TRADE REPUBLIC|MYINVESTOR|DEGIRO|INTERACTIVE BROKERS|ETORO|XTB\b|SCALABLE|INDEXA|FINIZENS|RENTA ?4|FREEDOM24|COINBASE|BINANCE|BITVAVO|KRAKEN|BIT2ME|CRYPTO\.COM|BITPANDA/;

  /** De qué banco es un fichero, por lo que pone en su cabecera o por cómo escribe los conceptos. '' si no se sabe. */
  function guessBank(text, tx) {
    const n = norm(text), iban = n.match(/\bES\d\d ?(\d{4})/), by = (f) => (BANKS.find(f) || { name: '' }).name;
    return (iban && by((b) => b.iban === iban[1])) || by((b) => b.re.test(n)) || by((b) => b.style && (b.style.test(n) || (tx || []).filter((t) => b.style.test(norm(t[2]))).length > 2));
  }
  /** Los bancos de la cartera. Lo que se cargó antes de poder separarlos era la cuenta común. */
  function banksOf(g) {
    if (g && g.banks && g.banks.length) return g.banks;
    return g && g.tx && g.tx.length ? [{ id: 'b1', name: guessBank('', g.tx) || 'Cuenta común', shared: true }] : [];
  }
  const bankOf = (t) => t[6] || 'b1';
  /** El mismo movimiento con otra categoría puesta a mano ('' la quita), sin perder su banco. */
  const withCat = (t, cat) => (t[6] ? [...t.slice(0, 5), cat || null, t[6]] : cat ? [...t.slice(0, 5), cat] : t.slice(0, 5));

  /* Marcas conocidas: [cómo sale en el banco, nombre, categoría]. Las primeras mandan. */
  const BRANDS = [
    ['AMAZON PRIME|PRIME VIDEO', 'Amazon Prime', 'subs'], ['AMAZON|AMZN', 'Amazon', 'online'], ['ALIEXPRESS', 'AliExpress', 'online'], ['TEMU\\b', 'Temu', 'online'], ['SHEIN', 'Shein', 'ropa'],
    ['MIRAVIA', 'Miravia', 'online'], ['WALLAPOP', 'Wallapop', 'online'], ['VINTED', 'Vinted', 'ropa'], ['ZALANDO', 'Zalando', 'ropa'], ['EBAY', 'eBay', 'online'],
    ['GLOVO', 'Glovo', 'domicilio'], ['UBER *\\*? *EATS|UBEREATS', 'Uber Eats', 'domicilio'], ['JUST ?EAT', 'Just Eat', 'domicilio'], ['TGTG|TOOGOOD|TOO GOOD', 'Too Good To Go', 'super'],
    ['MERCADONA', 'Mercadona', 'super'], ['EROSKI|CECOSA', 'Eroski', 'super'], ['^ALDI', 'Aldi', 'super'], ['^LIDL', 'Lidl', 'super'], ['PAYPAL \\*CARREFOUR|CARREF', 'Carrefour', 'super'], ['ALCAMPO|SIMPLY', 'Alcampo', 'super'],
    ['^(SUPERM\\.)?BM[ -]', 'BM', 'super'], ['^DIA ', 'Dia', 'super'], ['^LUPA ', 'Lupa', 'super'], ['CONSUM ', 'Consum', 'super'], ['COVIRAN', 'Covirán', 'super'], ['HIPERCOR', 'Hipercor', 'super'], ['AHORRAMAS', 'Ahorramas', 'super'], ['SQRUPS', 'Sqrups', 'super'],
    ['MC ?DONALD', "McDonald's", 'bares'], ['BURGER KING|^BK ?\\d', 'Burger King', 'bares'], ['FIVE GUYS', 'Five Guys', 'bares'], ['FOSTERS', "Foster's Hollywood", 'bares'], ['TACO BELL', 'Taco Bell', 'bares'], ['^VIPS', 'Vips', 'bares'], ['TELEPIZZA', 'Telepizza', 'bares'], ['DOMINO.?S', "Domino's", 'bares'], ['TOMMYMELS', "Tommy Mel's", 'bares'], ['STARBUCKS', 'Starbucks', 'bares'], ['^KFC', 'KFC', 'bares'], ['POPEYES|^PLK', 'Popeyes', 'bares'],
    ['IKEA.*FOOD', 'Ikea restaurante', 'bares'], ['IKEA', 'Ikea', 'casa'], ['LEROY ?MERLIN', 'Leroy Merlin', 'casa'], ['BRICO ?DEPOT', 'Brico Depot', 'casa'], ['BRICOMART|OBRAMAT', 'Obramat', 'casa'], ['MAISONS DU', 'Maisons du Monde', 'casa'], ['SKLUM', 'Sklum', 'casa'], ['BENUTA', 'Benuta', 'casa'], ['LA REDOUTE', 'La Redoute', 'casa'],
    ['MEDIA ?MARKT|M\\.MARKT', 'MediaMarkt', 'electro'], ['PC ?COMPONENTES', 'PcComponentes', 'electro'], ['FNAC', 'Fnac', 'ocio'],
    ['ZARA HOME', 'Zara Home', 'casa'], ['\\bZARA\\b|ZARA-', 'Zara', 'ropa'], ['PRIMARK', 'Primark', 'ropa'], ['LEFTIES', 'Lefties', 'ropa'], ['^HM |HENNESMAURI|H&M', 'H&M', 'ropa'], ['KIABI', 'Kiabi', 'ropa'], ['PULL ?(&|AND) ?BEAR', 'Pull&Bear', 'ropa'], ['STRADIVA', 'Stradivarius', 'ropa'], ['BERSHKA', 'Bershka', 'ropa'], ['WOMEN ?SECRET', "Women'secret", 'ropa'], ['SPRINGFIELD', 'Springfield', 'ropa'], ['C&A', 'C&A', 'ropa'], ['TEZENIS', 'Tezenis', 'ropa'], ['BENETTON', 'Benetton', 'ropa'], ['LEVI STRAUSS|LEVIS', "Levi's", 'ropa'], ['ADIDAS', 'Adidas', 'ropa'], ['NEW BALANCE', 'New Balance', 'ropa'], ['UNDER ARMOUR', 'Under Armour', 'ropa'], ['DEICHMANN', 'Deichmann', 'ropa'], ['MERKAL', 'Merkal', 'ropa'], ['MEGACALZADO', 'Megacalzado', 'ropa'], ['MISAKO', 'Misako', 'ropa'], ['D\\.?FRANKLIN', 'D.Franklin', 'ropa'], ['BLUE BANANA', 'Blue Banana', 'ropa'], ['PANDORA', 'Pandora', 'ropa'], ['PEPCO|^241\\d{3} ', 'Pepco', 'casa'],
    ['EL CORTE INGLES PARKING', 'Parking El Corte Inglés', 'coche'], ['CORTE ?INGL(?:ES)?[ -]*SUPERM', 'El Corte Inglés (súper)', 'super'], ['CORTE ?INGL', 'El Corte Inglés', 'ropa'],
    ['DECATHLON', 'Decathlon', 'ocio'], ['FORUM ?SPORT', 'Forum Sport', 'ocio'], ['SPRINTER', 'Sprinter', 'ropa'],
    ['STOKKE', 'Stokke', 'ninos'], ['VERTBAUDET', 'Vertbaudet', 'ninos'], ['TWISTSHAKE', 'Twistshake', 'ninos'], ['JUGUETTOS', 'Juguettos', 'ninos'], ['TOY PLANET', 'Toy Planet', 'ninos'], ['JUGUETILANDIA', 'Juguetilandia', 'ninos'], ['TUTETE', 'Tutete', 'ninos'], ['MAS PA.?ALES', 'Más Pañales', 'ninos'], ['TOYS ?R', 'Toys R Us', 'ninos'],
    ['DRUNI', 'Druni', 'belleza'], ['PRIMOR', 'Primor', 'belleza'], ['FRESHLY', 'Freshly Cosmetics', 'belleza'], ['BEAUTY PRO', 'Beauty Pro', 'belleza'], ['REFAN', 'Refan', 'belleza'], ['ROSSMANN', 'Rossmann', 'belleza'], ['SEPHORA', 'Sephora', 'belleza'],
    ['PETROPRIX', 'Petroprix', 'gasolina'], ['REPSOL|WAYLET', 'Repsol', 'gasolina'], ['CEPSA|MOEVE', 'Cepsa', 'gasolina'], ['BALLENOIL', 'Ballenoil', 'gasolina'], ['PLENOIL', 'Plenoil', 'gasolina'], ['GALP', 'Galp', 'gasolina'],
    ['EASYPARK', 'EasyPark', 'coche'], ['TELPARK', 'Telpark', 'coche'], ['AUTODOC', 'Autodoc', 'coche'], ['LINEA DIRECTA', 'Línea Directa', 'seguros'], ['MAPFRE', 'Mapfre', 'seguros'], ['PROSEGUR', 'Prosegur', 'seguros'], ['SECURITAS', 'Securitas', 'seguros'], ['MUTUA MADR', 'Mutua Madrileña', 'seguros'], ['ALLIANZ', 'Allianz', 'seguros'], ['\\bAXA\\b', 'Axa', 'seguros'],
    ['RYANAIR', 'Ryanair', 'viajes'], ['VUELING', 'Vueling', 'viajes'], ['IBERIA ', 'Iberia', 'viajes'], ['RUMBO', 'Rumbo', 'viajes'], ['LASTMINUTE', 'Lastminute', 'viajes'], ['TRIPCOM|TRIP\\.COM', 'Trip.com', 'viajes'], ['BOOKING', 'Booking', 'viajes'], ['AIRBNB', 'Airbnb', 'viajes'], ['RECORD GO', 'Record Go', 'viajes'], ['IBEROSTAR', 'Iberostar', 'viajes'], ['SHERATON', 'Sheraton', 'viajes'], ['ILUNION', 'Ilunion', 'viajes'],
    ['RENFE', 'Renfe', 'transporte'], ['EUSKOTREN', 'Euskotren', 'transporte'], ['METRO DE', 'Metro', 'transporte'], ['CABIFY', 'Cabify', 'transporte'], ['^UBER', 'Uber', 'transporte'], ['\\bALSA\\b', 'Alsa', 'transporte'],
    ['DISNEY PLUS', 'Disney+', 'subs'], ['NETFLIX', 'Netflix', 'subs'], ['SPOTIFY', 'Spotify', 'subs'], ['\\bHBO\\b|^MAX\\.COM', 'HBO Max', 'subs'], ['OPENAI', 'ChatGPT', 'subs'], ['ANTHROPIC|CLAUDE', 'Claude', 'subs'], ['APPLE\\.COM|ICLOUD', 'Apple', 'subs'], ['GOOGLE', 'Google', 'subs'], ['PLAYSTATION', 'PlayStation', 'ocio'], ['NINTENDO', 'Nintendo', 'ocio'], ['XBOX|MICROSOFT', 'Microsoft', 'subs'],
    ['PORT ?AVENTURA', 'PortAventura', 'ocio'], ['PARQUE WARNER|MADRID ?THEME', 'Parque Warner', 'ocio'], ['TULOTERO', 'TuLotero', 'ocio'], ['CASA DEL LIBRO', 'Casa del Libro', 'ocio'], ['YELMO', 'Yelmo Cines', 'ocio'], ['CINESA', 'Cinesa', 'ocio'], ['KIWOKO|TIENDANIMAL', 'Mascotas', 'ocio'], ['FREEPRINTS', 'FreePrints', 'ocio'], ['ALE-HOP', 'Ale-Hop', 'ocio'], ['NESPRESSO', 'Nespresso', 'super'],
    ['TOTALENERGIES', 'TotalEnergies', 'luz'], ['CURENERG', 'Curenergy', 'luz'], ['IBERDROLA', 'Iberdrola', 'luz'], ['ENDESA', 'Endesa', 'luz'], ['NATURGY', 'Naturgy', 'luz'], ['AGUAS MUNICIPALES|CANAL DE ISABEL', 'Agua', 'luz'],
    ['VODAFONE', 'Vodafone', 'telefono'], ['EUSKALTEL', 'Euskaltel', 'telefono'], ['MOVISTAR|TELEFONICA', 'Movistar', 'telefono'], ['ORANGE', 'Orange', 'telefono'], ['DIGI ', 'Digi', 'telefono'], ['MASMOVIL|YOIGO', 'MásMóvil', 'telefono'], ['PEPEPHONE', 'Pepephone', 'telefono'], ['LOWI', 'Lowi', 'telefono'],
    ['DNI/PASAPORTE', 'DNI y pasaporte', 'tasas'],
  ].map(([re, name, cat]) => [new RegExp(re), name, cat]);

  /* Si no es una marca conocida, palabras que delatan de qué va: [expresión, categoría, nombre para agrupar]. */
  const WORDS = [
    ['^PRESTAMO \\d', 'hipoteca', 'Préstamo'], ['\\bC\\.P\\.|CDAD|COMUNIDAD DE', 'comunidad'], ['GARAJE', 'comunidad'], ['MANTENIMIENTO|CALDERA', 'casa'],
    ['\\bCEIP\\b|\\bIES\\b|COLEGIO|GUARDERIA|ESCUELA|ACADEMIA|NATACION|EXTRAESCOLAR', 'cole'],
    ['AYTO|AYUNTAMIENTO|DIPUTACION|AGENCIA TRIB|HACIENDA|NOTARI|REGISTRO', 'tasas'],
    ['^COM\\.|^COMISION|CUOTA (TARJ|SERVICIO|ALERTAS|MANTEN|ANUAL)|DEVOL\\.COM', 'banco', 'Comisiones del banco'],
    ['FARMAC|^FCIA|\\bHOSP|CLINICA|DENTAL|OPTICA|FISIO|DIETETIC|ORTOPED|MEDIC', 'salud'],
    ['PELUQU|ESTILISTA|PERFUM|COSMET|ESTETIC|NAILS|BARBER', 'belleza'],
    ['PARKING|APARCA|ESTACIONAM|INDIGO|IPARK|PARCLICK|^AUT\\.|AUTOPISTA|PEAJE|INTERBIAK|SEITT|\\bITV\\b|TALLER|NEUMATIC|RECAUCHUT|MOTOR|LAVADO|CAR WASH', 'coche'],
    ['^EESS|^E\\.? ?S\\.? |GASOLIN|LOW ?COST|^GASO |PETRO|COMBUST|OIL SL', 'gasolina'],
    ['HOTEL|HOSTAL|APARTAMENT|SUITES|RESORT|AEROPUERT|CAMPING|RENT A CAR|ALQUILER|\\bTOURS?\\b', 'viajes'],
    ['PANADER|PASTELER|^PAN |FRUT|CARNIC|PESCAD|CHARCUT|HORNO |CONFITER|DULCES|TARTAS|OBRADOR', 'barrio'],
    ['RESTAURA|SUSHI|\\bWOK\\b|\\bBAR\\b|CAFE|CERVEC|BURGER|PIZZ|KEBAB|GOFRES|HELAD|GELAT|CHURR|TABERNA|ASADOR|HAMBURG|TORTILLA|TACO|MEXICAN|FOOD|COFFEE|HOSTEL|BUFFET|FREIDUR|CHOCOLATER|YOGUR|COMIDA|CENA\\b', 'bares'],
    ['SUPERM|ALIMENTACION|MARKET|ULTRAMARIN|HIPER|ECONOMATO|CASH ', 'super'],
    ['JUGUET|BEBE|INFANTIL|BABY|KIDS|TOYS', 'ninos'],
    ['FERRETER|MUEBLE|COLCHON|SLEEP|BAZAR|CHINO|\\bHOME\\b|LAVANDER|ILUMIN|BRICO|PINTUR|TINTORER', 'casa'],
    ['\\bMODA|ZAPAT|CALZAD|BOUTIQUE|OUTLET|BAREFOOT|JOYER|LENCER', 'ropa'],
    ['BOWLING|PARQUE|TEATRO|MUSEO|\\bCINE|TICKET|LOTERI|LIBR|AQUOPOLIS|\\bZOO|ATRACCION|SPORT|DEPORT|\\bFOTO|REVELADO|FESTIVAL|FLORIST', 'ocio'],
    ['TELECOM|MOVIL', 'telefono'], ['SEGURO|ASEGURAD|ALARMA', 'seguros'], ['ENERGI|ELECTRIC|\\bGAS\\b|AGUAS? (DE|MUNICIP)', 'luz'], ['TAXI|AUTOBUS|TRANVIA|CERCANIAS', 'transporte'],
  ].map(([re, cat, name]) => [new RegExp(re), cat, name]);

  const SMALL = /^(de|del|la|las|el|los|y|e|en|a)$/i;
  function nice(raw) {
    const t = low(raw).split(' ').map((w, i) => (i && SMALL.test(w) ? w : w.replace(/(^|[.\-/&'(])([a-z])/g, (m, a, b) => a + b.toUpperCase()))).join(' ');
    return t.length > 34 ? t.slice(0, 33).trim() + '…' : t;
  }
  /** Nombre de quien cobra cuando no es una marca: sin prefijos de recibo ni de pasarela, ni códigos. */
  function payee(text) {
    const isBill = /^RBO/.test(text);
    let s = text.replace(/^RBO[. ]+/, '').replace(/^PAYPAL ?_?\*|^SQ ?\*|^SP |^MGP\*|^BIZUM (?=\S)/, '').replace(/(,? ?\bS\.? ?(L|A)\.? ?(U)?\.?|,? S\.C\.?)( 20\d\d)?$/, '').replace(/[*]/g, ' ').replace(/ (MADR|ESPI|VITO|BARC)$/, '').replace(/\?/g, '').replace(/\s+/g, ' ').trim();
    if (isBill) s = s.replace(/ \d+(-[A-Z0-9]+)?\b.*$/, ''); // número de plaza, año…
    return s || text;
  }

  /* ---------------- Lectura de ficheros ---------------- */
  const HEAD = { date: /^fecha( operacion| de operacion)?$/, concept: /^(concepto|establecimiento|descripcion|comercio|movimiento|detalle)$/, type: /^tipo$/, amount: /^importe/, balance: /^saldo/ };

  /** Movimientos de un CSV del banco. Reconoce las columnas por su título, esté en la fila que esté. */
  function fromCsv(text) {
    const { rows } = root.CSV.parse(text);
    for (let h = 0; h < Math.min(rows.length, 15); h++) {
      const map = {};
      rows[h].forEach((c, i) => { const n = low(c); for (const k in HEAD) if (map[k] === undefined && HEAD[k].test(n)) map[k] = i; });
      if (map.date === undefined || map.concept === undefined || map.amount === undefined) continue;
      const src = map.balance === undefined && /^(establecimiento|comercio)$/.test(low(rows[h][map.concept])) ? 't' : 'c', tx = [], errors = [];
      rows.slice(h + 1).forEach((r, i) => {
        const date = root.CSV.parseDate(r[map.date]), amount = root.CSV.parseNum(r[map.amount], true), concept = String(r[map.concept] || '').replace(/\s+/g, ' ').trim();
        if (!date || !isFinite(amount) || !concept) { errors.push(`Fila ${h + i + 2}: no la entiendo.`); return; }
        const bal = map.balance === undefined ? NaN : root.CSV.parseNum(r[map.balance], true);
        tx.push([date, src, concept, cents(amount), isFinite(bal) ? cents(bal) : null]);
      });
      return { kind: 'tx', src, tx, errors, head: rows.slice(0, h + 1).flat().join(' ') };
    }
    return null;
  }

  /** Movimientos del PDF de la cuenta: columnas Fecha · Concepto · Importe · Saldo, con «Valor dd/mm/aaaa» debajo a veces. */
  function fromPdf(pages) {
    const tx = [], errors = [];
    let cur = null, col = null, value = false, head = null;
    for (const items of pages) {
      const at = (t) => items.find((x) => x.text.trim() === t);
      const h = { d: at('Fecha'), c: at('Concepto'), a: at('Importe'), b: at('Saldo') };
      if (h.d && h.c && h.a && h.b && Math.abs(h.d.y - h.b.y) < 2) col = { c: h.c.x, a: h.a.x, b: h.b.x, y: h.d.y }; else if (col) col = { ...col, y: Infinity };
      if (!col) continue;
      if (head === null) head = items.filter((x) => x.y > col.y + 1).map((x) => x.text).join(' ');
      let y = null;
      for (const t of items) {
        const s = t.text.trim();
        if (!s || t.y >= col.y - 1) continue;
        if (t.x < col.c - 4) {
          if (/^valor$/i.test(s)) value = true;
          else if (/^\d\d\/\d\d\/\d{4}$/.test(s)) { if (value) value = false; else { cur = { date: s, c: '', a: '', b: '' }; y = null; tx.push(cur); } }
        } else if (cur) {
          if (t.x < col.a - 4) { if (y !== null && t.y < y - 5 && !/\s$/.test(cur.c)) cur.c += t.x <= col.c + 1 && /[?]$/.test(cur.c) ? '' : ' '; cur.c += t.text; y = t.y; }
          else if (t.x < col.b - 4) cur.a += t.text; else cur.b += t.text;
        }
      }
    }
    const out = [];
    for (const r of tx) {
      const amount = root.CSV.parseNum(r.a, true), bal = root.CSV.parseNum(r.b, true), date = root.CSV.parseDate(r.date), concept = r.c.replace(/\s+/g, ' ').trim();
      if (!date || !isFinite(amount) || !concept) { errors.push(`Movimiento del ${r.date}: no lo entiendo.`); continue; }
      out.push([date, 'c', concept, cents(amount), isFinite(bal) ? cents(bal) : null]);
    }
    return out.length ? { kind: 'tx', src: 'c', tx: out, errors, head } : null;
  }

  /** Lista de categorías propia: columnas Texto, Categoría y (si se quiere) Nombre. Sirve para clasificar comercios de golpe. */
  function fromRules(text) {
    const { rows } = root.CSV.parse(text);
    if (!rows.length || low(rows[0][0]) !== 'texto' || !/^categoria/.test(low(rows[0][1]))) return null;
    return { kind: 'rules', rules: rows.slice(1).map((r) => [0, 1, 2].map((i) => String(r[i] || '').trim())).filter(([a, b]) => a && b) };
  }

  /** ¿Encaja cada saldo con el anterior? El banco los da del más nuevo al más antiguo. */
  function chain(tx) {
    let bad = 0, n = 0;
    for (let i = 0; i + 1 < tx.length; i++) if (tx[i][4] !== null && tx[i + 1][4] !== null) { n++; if (Math.abs(tx[i][4] - tx[i + 1][4] - tx[i][3]) > 0.005) bad++; }
    return { n, bad };
  }

  const sameKey = (t) => `${bankOf(t)}|${t[0]}|${t[1]}|${t[3]}|${t[4] !== null && t[4] !== undefined ? t[4] : norm(t[2])}`;
  /** Junta lo que ya había con lo nuevo. bank: de qué banco es lo nuevo. Si un movimiento está en los dos, no se repite; dos compras iguales el mismo día sí se conservan. */
  function merge(old, add, bank) {
    if (bank && bank !== 'b1') add = add.map((t) => [...t.slice(0, 5), t[5] || null, bank]);
    const have = new Map(), seen = new Map(), fresh = [];
    for (const t of old) have.set(sameKey(t), (have.get(sameKey(t)) || 0) + 1);
    for (const t of add) { const k = sameKey(t), n = (seen.get(k) || 0) + 1; seen.set(k, n); if (n > (have.get(k) || 0)) fresh.push(t); }
    const tx = [...fresh, ...old].map((t, i) => [t, i]).sort((a, b) => (a[0][0] < b[0][0] ? 1 : a[0][0] > b[0][0] ? -1 : a[1] - b[1])).map(([t]) => t);
    return { tx, added: fresh.length, repeated: add.length - fresh.length };
  }

  /* ---------------- Clasificación ---------------- */
  const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

  /** ¿Sale el texto en el concepto, al principio de una palabra? */
  function starts(n, t) {
    for (let i = n.indexOf(t); i > -1; i = n.indexOf(t, i + 1)) if (!i || !/[A-Z0-9]/.test(n[i - 1])) return true;
    return false;
  }

  /** Quién manda dinero a menudo: los nombres que salen en las transferencias recibidas. */
  function givers(tx) {
    const people = new Map();
    for (const t of tx) if (t[1] === 'c' && t[3] > 0) {
      const m = norm(t[2]).match(/^(?:TRAF|TRFI|TRANSF)[A-Z]*\.? ?DE: ?([A-Z].*)/), w = m && m[1].split(/[ .]/);
      if (w && w.length > 1 && w.length < 6 && !/GOBIERN|MINISTERIO|SEGURIDAD|AYUNTAM|DIPUTAC|HACIENDA|AGENCIA|\bS\.?[AL]\b/.test(m[1])) people.set(w[0], (people.get(w[0]) || 0) + 1);
    }
    return [...people].filter(([, n]) => n > 2).map(([k]) => k);
  }

  /** Clasifica todo: cada movimiento con su banco, su comercio, su categoría y si es un recibo domiciliado. */
  function classify(g) {
    g = g || {};
    const raw = g.tx || [], cats = [...CATS.filter((c) => c.kind === 'gasto' && c.id !== 'otros'), ...(g.cats || []).map((c) => ({ id: c.id, name: c.name, words: [low(c.name)], kind: 'gasto', own: true })), ...CATS.filter((c) => c.id === 'otros' || c.kind !== 'gasto')];
    const byId = new Map(cats.map((c) => [c.id, c]));
    const rules = (g.rules || []).filter((r) => byId.has(r[1])).map(([t, c, n]) => [norm(t), c, n]).sort((a, b) => b[0].length - a[0].length);
    const banks = banksOf(g).map((b) => ({ ...b, shared: !!b.shared, n: 0, first: null, last: null, cardFrom: null, balance: null })), bankById = new Map(banks.map((b) => [b.id, b])), stray = { id: '', shared: true, n: 0 };
    for (const t of raw) {
      const b = bankById.get(bankOf(t)) || stray; b.n++;
      if (!b.first || t[0] < b.first) b.first = t[0];
      if (!b.last || t[0] > b.last) b.last = t[0];
      if (t[1] === 't' && (!b.cardFrom || t[0] < b.cardFrom)) b.cardFrom = t[0];
      if (t[1] === 'c' && t[4] !== null && t[4] !== undefined && (!b.balance || t[0] > b.balance.date)) b.balance = { amount: t[4], date: t[0] };
    }
    for (const b of banks) b.covered = b.cardFrom ? addDays(b.cardFrom, 5) : '9999'; // el recibo de los primeros días aún es del mes anterior
    // Quién pone dinero en la cuenta común
    const people = givers(raw.filter((t) => (bankById.get(bankOf(t)) || stray).shared));
    // Cómo se nombran los otros bancos propios y el común
    const names = banks.map((b) => { const k = BANKS.find((x) => x.name === b.name), own = norm(b.name); return { b, re: k ? k.re : own.length > 3 ? new RegExp(`\\b${own.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`) : null }; }).filter((x) => x.re);
    const shops = new Map();
    const shopOf = (concept) => {
      if (shops.has(concept)) return shops.get(concept);
      const n = norm(concept);
      let r = null;
      for (const [re, name, cat] of BRANDS) if (re.test(n)) { r = { name, cat }; break; }
      if (!r) for (const [re, cat, name] of WORDS) if (re.test(n)) { r = { name: name || nice(payee(n)), cat }; break; }
      if (!r) r = { name: nice(payee(n)), cat: null };
      const base = norm(r.name), own = rules.find(([t]) => base === t || starts(n, t));
      r = own ? { name: own[2] || r.name, cat: own[1], own: true, key: own[0] } : { ...r, key: base };
      shops.set(concept, r);
      return r;
    };
    /** Un movimiento de un banco propio: aquí nadie «pone» dinero; hay sueldo, traspasos e inversiones. */
    const own = (x, n, s, bank) => {
      if (x.src === 'c') x.bill = /^(RBO|RECIBO|ADEUDO|DOMICILIACION|PRESTAMO \d)/.test(n) && !/^RECIBO (VISA|TARJ|MASTERCARD)/.test(n) && x.amount < 0;
      if (x.cat === 'aporta') x.cat = x.amount < 0 ? 'comun' : 'recibido';
      if (s.own) return;
      const other = names.find((o) => o.b !== bank && o.re.test(n));
      if (x.src === 'c' && /^RECIBO (VISA|TARJ|MASTERCARD)|^ABONO A LA TARJETA|^RECOBRO RECIBO TARJ|LIQUIDACION (DE )?(LA )?TARJ|PAGO (DE )?(LA )?TARJETA/.test(n)) { x.cat = x.date >= bank.covered ? 'pagotarjeta' : 'tarjeta'; x.shop = 'Tarjeta'; }
      else if (x.src === 'c' && /ESCRITURA|LIQUIDAC\.PROVISION|^FORMALIZ/.test(n)) x.cat = 'compracasa';
      else if (other && !x.bill) x.cat = other.b.shared ? (x.amount < 0 ? 'comun' : 'traspaso') : 'traspaso';
      else if (BROKERS.test(n) && !BANKS.some((b) => b.name === bank.name && b.re.test(n))) x.cat = 'inversion';
      else if (x.src === 't') return;
      else if (x.amount > 0 && /NOMINA|SUELDO|SALARIO|PENSION/.test(n)) { x.cat = 'sueldo'; x.shop = 'Sueldo'; }
      else if (x.amount > 0 && /GOBIERN|AYUDAS? A LAS? FAMILIA|SEGURIDAD SOCIAL|MINISTERIO|AGENCIA TRIB/.test(n)) { x.cat = 'ayudas'; x.shop = 'Ayudas públicas'; }
      else if (x.amount > 0 && s.cat !== 'banco' && !/^(RBO|RECIBO|ADEUDO|DEV)/.test(n)) x.cat = 'recibido';
      else if (!s.cat && !x.bill && x.amount < 0 && /BIZUM|TRANSF|TRASP|^TR(AF|FI)/.test(n)) x.cat = 'bizum';
    };
    const list = raw.map((t, i) => {
      const [date, src, concept, amount, balance, manual] = t, n = norm(concept), s = shopOf(concept), x = { i, date, src, concept, amount, balance: balance ?? null, shop: s.name, key: s.key, cat: s.cat, bill: false, who: '' };
      const bank = bankById.get(bankOf(t)) || stray, covered = bank.covered || '9999'; x.bank = bank.id; x.mine = !bank.shared;
      if (x.mine) own(x, n, s, bank); else if (src === 'c') {
        x.bill = /^RBO|^PRESTAMO \d/.test(n) && amount < 0;
        if (!s.own) {
          const who = amount > 0 && people.find((p) => new RegExp(`\\b${p}\\b`).test(n));
          if (/^RECIBO VISA|^RECIBO TARJ|^ABONO A LA TARJETA|^RECOBRO RECIBO TARJ|^LIQUIDACION TARJ/.test(n)) { x.cat = date >= covered ? 'pagotarjeta' : 'tarjeta'; x.shop = 'Tarjeta'; }
          else if (/ESCRITURA|LIQUIDAC\.PROVISION|^FORMALIZ/.test(n) || amount <= -20000 || amount >= 5000) x.cat = 'compracasa';
          else if (/GOBIERN|AYUDAS? A LAS? FAMILIA|SEGURIDAD SOCIAL|MINISTERIO/.test(n) && amount > 0) { x.cat = 'ayudas'; x.shop = 'Ayudas públicas'; }
          else if (who) { x.cat = 'aporta'; x.who = nice(who); x.shop = x.who; }
          else if (/^TRASPASO DE/.test(n) && amount > 0) { x.cat = 'aporta'; x.who = 'Otra cuenta'; x.shop = 'Traspaso de otra cuenta'; }
          else if (amount > 0 && s.cat !== 'banco' && !/^RBO|^DEV/.test(n)) x.cat = 'recibido';
          else if (!s.cat && amount < 0 && !x.bill) x.cat = 'bizum';
        }
      }
      if (manual && byId.has(manual)) x.cat = manual;
      if (x.cat === 'aporta' && !x.who) x.who = x.shop;
      if (!x.cat) x.cat = 'otros';
      x.manual = !!manual;
      const c = byId.get(x.cat);
      x.kind = c.kind;
      x.spent = c.kind === 'gasto' ? -amount : 0; // las devoluciones restan
      return x;
    });
    // Cobrado y devuelto entero (la retención de la gasolinera, una reserva anulada, una compra devuelta): como si no hubiera pasado
    const charged = new Map(), id = (x) => x.bank + '|' + x.src + '|' + x.shop + '|' + Math.abs(x.amount).toFixed(2);
    for (const x of list) if (x.kind === 'gasto' && x.src === 't' && x.amount < 0) { if (!charged.has(id(x))) charged.set(id(x), []); charged.get(id(x)).push(x); }
    for (const x of list) if (x.kind === 'gasto' && x.src === 't' && x.amount > 0) {
      const l = charged.get(id(x)) || [], k = l.findIndex((y) => y.date <= x.date && y.date >= addDays(x.date, -60)); // del más nuevo al más antiguo
      if (k > -1) { const y = l.splice(k, 1)[0]; x.off = y.off = true; x.spent = y.spent = 0; }
    }
    // Lo que entra y sale con el mismo concepto y casi el mismo importe en dos meses (la paga de otro que pasa por aquí) no es gasto
    const pairs = new Map();
    for (const x of list) if (x.src === 'c' && !x.manual && (x.cat === 'bizum' || x.cat === 'recibido')) { const k = x.bank + '|' + norm(x.concept); if (!pairs.has(k)) pairs.set(k, []); pairs.get(k).push(x); }
    for (const l of pairs.values()) {
      const inn = sum(l.filter((x) => x.amount > 0), (x) => x.amount), out = -sum(l.filter((x) => x.amount < 0), (x) => x.amount), d = l.map((x) => x.date).sort();
      if (inn > 0 && out > 0 && Math.abs(inn - out) <= Math.max(inn, out) * 0.02 && addDays(d[0], 62) >= d[d.length - 1]) for (const x of l) { x.cat = 'paso'; x.kind = 'no'; x.spent = 0; }
    }
    link(list, byId);
    return { list, cats, byId, banks, people: people.map(nice) };
  }

  /**
   * Empareja el mismo dinero visto desde dos bancos: sale de uno y entra en otro, mismo importe y con pocos días de diferencia.
   *  - Propio → común: es lo que se pone en la común. Solo casa con las aportaciones de una persona, la que más coincide: la dueña de la cartera.
   *  - Entre bancos propios: un traspaso. Común → propio: dinero que vuelve.
   */
  function link(list, byId) {
    const acc = list.filter((x) => x.src === 'c' && !x.bill && !x.off), mine = acc.filter((x) => x.mine), common = acc.filter((x) => !x.mine), set = (x, cat) => { if (!x.manual) { x.cat = cat; x.kind = byId.get(cat).kind; x.spent = 0; } };
    if (!mine.length) return;
    const loose = ['bizum', 'otros', 'traspaso', 'comun'], outs = mine.filter((x) => x.amount < 0 && (loose.includes(x.cat) || x.cat === 'inversion')).reverse(), day = (x) => Date.parse(x.date) / 864e5, biz = (x) => /^BIZUM/.test(norm(x.concept));
    const index = (l) => { const m = new Map(); for (const x of l) { const k = Math.abs(x.amount).toFixed(2); if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; };
    const near = (map, o, ok) => (map.get(Math.abs(o.amount).toFixed(2)) || []).filter((x) => !x.pair && day(x) - day(o) >= -1 && day(x) - day(o) <= 5 && ok(x)).sort((a, b) => Math.abs(day(a) - day(o)) - Math.abs(day(b) - day(o)));
    const join = (a, b) => { a.pair = true; b.pair = true; };
    const puts = index(common.filter((x) => x.amount > 0 && x.cat === 'aporta')), votes = new Map();
    for (const o of outs) if (!o.manual || o.cat === 'comun') for (const w of new Set(near(puts, o, () => true).map((x) => x.who))) votes.set(w, (votes.get(w) || 0) + 1);
    const me = [...votes].sort((a, b) => b[1] - a[1]).map(([w]) => w)[0];
    for (const o of outs) if (me && (!o.manual || o.cat === 'comun')) { const x = near(puts, o, (y) => y.who === me)[0]; if (x) { join(o, x); set(o, 'comun'); } }
    const ins = index(mine.filter((x) => x.amount > 0 && ['recibido', 'traspaso', 'inversion'].includes(x.cat) && !biz(x)));
    for (const o of outs) if (!o.pair && !biz(o) && o.cat !== 'comun') { const x = near(ins, o, (y) => y.bank !== o.bank)[0]; if (x) { join(o, x); set(o, 'traspaso'); set(x, 'traspaso'); } }
    const back = index(mine.filter((x) => x.amount > 0 && ['recibido', 'traspaso'].includes(x.cat)));
    for (const o of common.filter((x) => x.amount <= -20 && x.cat === 'bizum').reverse()) { const x = near(back, o, () => true)[0]; if (x) { join(o, x); x.back = o.back = true; } }
  }

  /** Lo que se ve: 'shared' (bancos compartidos), 'mine' (los propios) o 'all'. En 'all', lo que pasa de un lado a otro no es gasto ni ingreso. */
  function view(c, scope) {
    const banks = c.banks.filter((b) => b.n && (scope === 'all' || b.shared === (scope === 'shared'))), ids = new Set(banks.map((b) => b.id)), cats = c.cats;
    let list = scope === 'all' ? c.list : c.list.filter((x) => ids.has(x.bank));
    if (scope === 'all' && c.list.some((x) => x.pair)) list = list.map((x) => (x.pair && (x.cat === 'aporta' || x.back) ? { ...x, cat: x.back ? 'paso' : 'comun', kind: 'no', spent: 0 } : x));
    const low1 = (v) => (v.length ? v.reduce((a, b) => (a < b ? a : b)) : null), top1 = (v) => (v.length ? v.reduce((a, b) => (a > b ? a : b)) : null), firsts = banks.map((b) => b.first), bal = banks.filter((b) => b.balance), cards = banks.map((b) => b.cardFrom).filter(Boolean);
    const m = {
      list, cats, byId: c.byId, banks, allBanks: c.banks, scope, mine: scope === 'mine', full: c.list,
      first: low1(firsts), start: top1(firsts), last: top1(banks.map((b) => b.last)), cardFrom: top1(cards), people: scope === 'mine' ? [] : c.people, everyone: c.people,
      balance: bal.length ? { amount: cents(sum(bal, (b) => b.balance.amount)), date: low1(bal.map((b) => b.balance.date)) } : null,
      years: [...new Set(list.map((x) => +x.date.slice(0, 4)))].sort((a, b) => b - a),
    };
    Object.defineProperty(m, 'common', { get: () => (scope === 'shared' ? m : view(c, 'shared')) });
    return m;
  }
  const build = (g, scope) => view(classify(g), scope || 'all');

  /* ---------------- Sumas ---------------- */
  const inside = (p) => (x) => (!p.from || x.date >= p.from) && (!p.to || x.date <= p.to);
  /** Suma por una clave, de mayor a menor: [{ key, total, n, last }]. n solo cuenta compras, no devoluciones. */
  function group(list, key) {
    const m = new Map();
    for (const x of list) {
      const k = key(x); if (k === '' || k === undefined) continue;
      const r = m.get(k) || { key: k, total: 0, n: 0, last: '', cat: x.cat };
      r.total += x.spent; if (x.spent > 0) r.n++; if (x.date > r.last) r.last = x.date;
      m.set(k, r);
    }
    return [...m.values()].map((r) => ({ ...r, total: cents(r.total) })).sort((a, b) => b.total - a.total);
  }
  /** Meses que hay en un periodo, contando solo los que tienen datos (con el mes a medias por su parte). */
  function monthsIn(m, p) {
    const a = !p.from || p.from < m.first ? m.first : p.from, b = !p.to || p.to > m.last ? m.last : p.to;
    if (!a || a > b) return 0;
    const [y1, m1, d1] = a.split('-').map(Number), [y2, m2, d2] = b.split('-').map(Number), size = new Date(Date.UTC(y2, m2, 0)).getUTCDate();
    return Math.max(d2 / size - (d1 - 1) / new Date(Date.UTC(y1, m1, 0)).getUTCDate() + (y2 - y1) * 12 + m2 - m1, 1 / 30);
  }
  const yearPeriod = (m, y) => (y ? { from: `${y}-01-01`, to: `${y}-12-31`, label: String(y), year: +y } : { from: m.first, to: m.last, label: 'todos los años' });
  /** El mismo tramo del año anterior; null si no hay datos completos con los que comparar. */
  function before(m, p) {
    if (!p.from || !p.to || !m.last || Date.parse(p.to) - Date.parse(p.from) > 367 * 864e5) return null;
    const back = (d) => { const y = +d.slice(0, 4) - 1; return d.slice(5) === '02-29' ? `${y}-02-28` : y + d.slice(4); };
    const q = { from: back(p.from), to: back(p.to > m.last ? m.last : p.to) };
    const start = m.start && m.start.slice(8) <= '07' ? m.start.slice(0, 7) + '-01' : m.start; // desde cuándo hay datos de todos los bancos
    return q.from < start ? null : { ...q, label: q.from.slice(0, 4), detail: !m.cardFrom || q.from >= m.cardFrom.slice(0, 7) + '-01' };
  }

  function summary(m, p) {
    const list = m.list.filter(inside(p)), spend = list.filter((x) => x.kind === 'gasto'), months = monthsIn(m, p);
    const total = cents(sum(spend, (x) => x.spent)), put = list.filter((x) => x.kind === 'entra');
    return {
      list, spend, months, total, perMonth: months >= 1 ? total / months : total,
      fixed: cents(sum(spend.filter((x) => x.bill), (x) => x.spent)),
      income: cents(sum(put, (x) => x.amount)),
      people: [...put.filter((x) => x.cat === 'aporta').reduce((a, x) => a.set(x.who, (a.get(x.who) || 0) + x.amount), new Map())].map(([who, v]) => ({ who, total: cents(v) })).sort((a, b) => b.total - a.total),
      other: cents(sum(put.filter((x) => x.cat !== 'aporta'), (x) => x.amount)),
      sources: [...put.reduce((a, x) => { const k = x.cat === 'aporta' ? 'p:' + x.who : x.cat; return a.set(k, (a.get(k) || 0) + x.amount); }, new Map())].map(([key, v]) => ({ key, name: key.startsWith('p:') ? key.slice(2) : m.byId.get(key).name, total: cents(v) })).sort((a, b) => b.total - a.total),
      toCommon: cents(sum(list.filter((x) => x.cat === 'comun' && x.mine), (x) => -x.amount)), invested: cents(sum(list.filter((x) => x.cat === 'inversion' && x.mine), (x) => -x.amount)),
      cats: group(spend, (x) => x.cat).filter((r) => Math.abs(r.total) > 0.005), shops: group(spend.filter((x) => x.cat !== 'tarjeta' && !x.bill), (x) => x.shop).filter((r) => Math.abs(r.total) > 0.005),
    };
  }

  /** Mes a mes: lo que va domiciliado y el resto. */
  function byMonth(m, p) {
    const out = new Map();
    const a = p.from && p.from > m.first ? p.from : m.first, b = p.to && p.to < m.last ? p.to : m.last;
    if (!a) return [];
    for (let y = +a.slice(0, 4), k = +a.slice(5, 7); `${y}-${String(k).padStart(2, '0')}` <= b.slice(0, 7); k === 12 ? (y++, k = 1) : k++) out.set(`${y}-${String(k).padStart(2, '0')}`, { month: `${y}-${String(k).padStart(2, '0')}`, fixed: 0, rest: 0 });
    for (const x of m.list) if (x.kind === 'gasto' && inside(p)(x)) { const r = out.get(x.date.slice(0, 7)); if (r) r[x.bill ? 'fixed' : 'rest'] += x.spent; }
    return [...out.values()].map((r) => ({ ...r, fixed: cents(r.fixed), rest: cents(r.rest), total: cents(r.fixed + r.rest) }));
  }

  const median = (v) => { const s = v.slice().sort((a, b) => a - b), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
  /** Recibos domiciliados: quién cobra, cada cuánto, cuánto al año y si ha subido. */
  function bills(m) {
    const by = new Map();
    for (const x of m.list) if (x.bill && x.kind === 'gasto') { if (!by.has(x.shop)) by.set(x.shop, []); by.get(x.shop).push(x); }
    const yearAgo = addDays(m.last || '2000-01-01', -365), twoAgo = addDays(m.last || '2000-01-01', -730);
    return [...by].map(([name, l]) => {
      l.sort((a, b) => (a.date < b.date ? 1 : -1));
      const days = [...new Set(l.map((x) => x.date))], gaps = days.slice(0, 13).slice(1).map((d, i) => (Date.parse(days[i]) - Date.parse(d)) / 864e5), gap = gaps.length ? median(gaps) : null;
      const every = gap === null ? 'suelto' : gap < 45 ? 'cada mes' : gap < 75 ? 'cada 2 meses' : gap < 135 ? 'cada 3 o 4 meses' : gap < 250 ? 'cada 6 meses' : 'cada año';
      const age = (Date.parse(m.last) - Date.parse(l[0].date)) / 864e5;
      const recent = l.filter((x) => x.date > yearAgo), older = l.filter((x) => x.date > twoAgo && x.date <= yearAgo);
      const active = gap === null ? age < 370 : age <= Math.max(gap * 1.8, 50) || (gap >= 75 && recent.length > 1 && older.length > 1);
      const year = cents(sum(recent, (x) => x.spent)), prev = cents(sum(older, (x) => x.spent));
      // Subida: compara lo que cuesta cada recibo, no la suma (un año puede traer 11 recibos y otro 13)
      const rise = recent.length > 1 && older.length > 1 ? (year / recent.length) / (prev / older.length) - 1 : null;
      const full = l[l.length - 1].date <= addDays(twoAgo, 45);
      return { name, cat: l[0].cat, n: l.length, every, gap, active, last: l[0].date, lastAmount: l[0].spent, first: l[l.length - 1].date, year, prev: full ? prev : null, rise: full ? rise : null, per: recent.length ? cents(year / recent.length) : null, perBefore: older.length ? cents(prev / older.length) : null, times: recent.length, total: cents(sum(l, (x) => x.spent)) };
    }).sort((a, b) => b.active - a.active || b.year - a.year || b.total - a.total);
  }

  /** Ideas para gastar menos, sacadas de los últimos 12 meses. save: euros al año, siempre con la suposición escrita. */
  function advice(m) {
    if (!m.last) return [];
    const p = { from: addDays(m.last, -364), to: m.last }, q = { from: addDays(m.last, -729), to: addDays(m.last, -365) }, now = summary(m, p), old = m.cardFrom && m.cardFrom <= q.from && m.start <= q.from ? summary(m, q) : null, we = (many, one) => (m.mine ? one : many);
    const cat = (s, id) => (s.cats.find((c) => c.key === id) || { total: 0, n: 0 }), out = [], add = (title, text, save, ref) => out.push({ title, text, save: save ? Math.round(save) : 0, ref });
    const eur = (v) => Math.round(v).toLocaleString('es-ES', { useGrouping: 'always' }) + ' €';
    if (now.months < 2) return [];
    const food = cat(now, 'bares').total + cat(now, 'domicilio').total, times = cat(now, 'bares').n + cat(now, 'domicilio').n;
    if (food > 300) add('Comer fuera y a domicilio', `${eur(food)} en un año, en ${times} veces.${cat(now, 'domicilio').total > 60 ? ` De ahí, ${eur(cat(now, 'domicilio').total)} son pedidos a casa (unos ${eur(cat(now, 'domicilio').total / Math.max(1, cat(now, 'domicilio').n))} cada uno).` : ''} Si ${we('quitarais', 'quitaras')} una de cada cuatro, serían:`, food / 4, { cat: 'bares' });
    const sup = now.spend.filter((x) => x.cat === 'super' && x.spent > 0);
    if (sup.length > 40) {
      const small = sup.filter((x) => x.spent < 15), days = new Set(sup.map((x) => x.date)).size, sm = sum(small, (x) => x.spent);
      add('Muchos viajes al súper', `${we('Compráis', 'Compras')} ${(days / (now.months * 4.345)).toLocaleString('es-ES', { maximumFractionDigits: 1 })} días por semana. ${small.length} compras fueron de menos de 15 € y suman ${eur(sm)}: suelen ser las de «ya que estoy». Con lista y menos visitas, si ${we('evitarais', 'evitaras')} un tercio de esas:`, sm / 3, { cat: 'super' });
    }
    const on = cat(now, 'online');
    if (on.total > 200) add('Compras por internet', `${on.n} pedidos en un año, ${eur(on.total)}. Dejarlos un par de días en la cesta antes de pagar ayuda a quitar los de capricho. Si uno de cada cinco no se hiciera:`, on.total / 5, { cat: 'online' });
    const tel = cat(now, 'telefono').total, ins = now.spend.filter((x) => x.cat === 'seguros'), insT = sum(ins, (x) => x.spent);
    for (const b of bills(m).filter((x) => x.active && x.rise > 0.08 && x.rise < 2 && (x.per - x.perBefore) * x.times > 25 && !['comunidad', 'cole', 'tasas', 'hipoteca', ...(tel > 480 ? ['telefono'] : []), ...(insT > 300 ? ['seguros'] : [])].includes(x.cat))) add(`${b.name} ha subido`, `Cada recibo sale a unos ${eur(b.per)} de media; en los 12 meses anteriores, a ${eur(b.perBefore)}.${b.cat === 'luz' ? ` Puede ser el precio o que ${we('gastáis', 'gastas')} más.` : ''} Compara otra oferta o llama para que ${we('os', 'te')} la mejoren. Volver a lo de antes serían:`, (b.per - b.perBefore) * b.times, { shop: b.name });
    if (insT > 300) add('Seguros y alarma', `${eur(insT)} al año (${group(ins, (x) => x.shop).map((r) => r.key).slice(0, 4).join(', ')}). Antes de cada renovación, pide un par de precios. Si ${we('consiguierais', 'consiguieras')} un 15 % menos:`, insT * 0.15, { cat: 'seguros' });
    if (tel > 480) add('Internet y teléfono', `${eur(tel)} al año. Comparar tarifas una vez al año suele compensar. Con un 20 % menos:`, tel * 0.2, { cat: 'telefono' });
    const subs = now.spend.filter((x) => x.cat === 'subs'), subT = sum(subs, (x) => x.spent);
    if (subT > 40) add('Suscripciones', `${eur(subT)} en un año (${group(subs, (x) => x.shop).map((r) => r.key).slice(0, 5).join(', ')}). Mira si las ${we('usáis', 'usas')} todas.`, 0, { cat: 'subs' });
    const fee = cat(now, 'banco').total; if (fee > 5) add('Comisiones del banco', `${eur(fee)} en un año. Reclámalas o pide que te las quiten.`, fee, { cat: 'banco' });
    if (old) for (const c of now.cats.map((x) => ({ ...x, up: x.total - cat(old, x.key).total })).sort((a, b) => b.up - a.up).slice(0, 5)) {
      const was = c.total - c.up, up = c.up;
      if (up > 250 && was > 50 && c.total / was > 1.25 && !['otros', 'bizum', 'tarjeta', 'bares', 'domicilio', 'hipoteca', 'online'].includes(c.key)) add(`Más gasto en ${m.byId.get(c.key).name.toLowerCase()}`, `${eur(c.total)} en los últimos 12 meses y ${eur(was)} en los 12 anteriores: ${eur(up)} más. Mira si es algo puntual o se ha quedado.`, 0, { cat: c.key });
    }
    return out.sort((a, b) => b.save - a.save);
  }

  /* ---------------- Preguntas ---------------- */
  const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const pad = (n) => String(n).padStart(2, '0'), monthEnd = (y, k) => `${y}-${pad(k)}-${pad(new Date(Date.UTC(y, k, 0)).getUTCDate())}`;
  const monthPeriod = (y, k) => ({ from: `${y}-${pad(k)}-01`, to: monthEnd(y, k), label: `${MONTHS[k - 1]} de ${y}` });
  const NUMS = { un: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, doce: 12 };

  /** Periodos que nombra la frase. today: 'aaaa-mm-dd'. Devuelve también la frase sin esas palabras. */
  function periods(q, m, today) {
    const out = [], ty = +today.slice(0, 4), tm = +today.slice(5, 7);
    let s = ' ' + q + ' ';
    const eat = (re, fn) => { s = s.replace(re, (...a) => { const p = fn(...a); if (p) { out.push(p); return ' '; } return a[0]; }); };
    eat(/ (?:en |de |el |los |las )*(?:ultimos?|ultimas?) (?:(\d+|un|dos|tres|cuatro|cinco|seis|doce) )?(dias?|semanas?|mes(?:es)?|anos?)(?= )/g, (_, n, u) => {
      const k = n ? +n || NUMS[n] : 1, days = u[0] === 'd' ? k : u[0] === 's' ? k * 7 : 0;
      if (days) return { from: addDays(today, 1 - days), to: today, label: `últimos ${days} días` };
      const mo = u[0] === 'm' ? k : k * 12, d = new Date(Date.UTC(ty, tm - 1 - mo, +today.slice(8)));
      return { from: addDays(d.toISOString().slice(0, 10), 1), to: today, label: mo === 1 ? 'último mes' : `últimos ${mo} meses` };
    });
    eat(/ (?:en |de |desde )?(?:este|el) mes(?: actual)?(?= )(?! pasad| anterior| que)/g, () => monthPeriod(ty, tm));
    eat(/ (?:en |del? )?(?:el )?mes (?:pasado|anterior)(?= )/g, () => (tm === 1 ? monthPeriod(ty - 1, 12) : monthPeriod(ty, tm - 1)));
    eat(/ (?:en |de |desde )?este ano(?= )/g, () => yearPeriod(m, ty));
    eat(/ (?:en |del? )?(?:el )?ano (?:pasado|anterior)(?= )/g, () => yearPeriod(m, ty - 1));
    eat(/ (?:en |de )?(?:esta semana|la ultima semana)(?= )/g, () => ({ from: addDays(today, -6), to: today, label: 'últimos 7 días' }));
    eat(/ (?:en |de )?(hoy|ayer)(?= )/g, (_, d) => { const k = d === 'hoy' ? today : addDays(today, -1); return { from: k, to: k, label: d }; });
    eat(/ desde (?:el |ano )*(20\d\d)(?= )/g, (_, y) => ({ from: `${y}-01-01`, to: m.last, label: `desde ${y}` }));
    eat(new RegExp(` (?:en |de |del |desde )*(${MONTHS.join('|')})(?: (?:de |del )?(20\\d\\d))?(?= )`, 'g'), (_, name, y) => { const k = MONTHS.indexOf(name) + 1; return monthPeriod(y ? +y : k > tm ? ty - 1 : ty, k); });
    eat(/ (?:en |de |del |el |ano )*(20\d\d)(?= )/g, (_, y) => yearPeriod(m, +y));
    eat(/ (?:en |de )?(?:total|siempre|todos los anos|desde el principio)(?= )/g, () => yearPeriod(m, null));
    return { periods: out, rest: s.replace(/\s+/g, ' ').trim() };
  }

  const has = (s, w) => new RegExp(`(?:^| )${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?= |$)`).test(s);
  const plain = (s) => low(s).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const STOP = new Set('cuanto cuanta cuantos cuantas cual cuales que en de del la las el los lo un una unos y o a al con por para mi mis nos nuestro nuestra hemos he has han hay se es son fue fueron era gasto gastos gastado gastamos gasta gastan gastar gaste dinero euros eur pagado pagamos pago pagos pagar costado cuesta coste compra compras comprado comprar compramos mas menos donde cuando como veces vez ido ir vamos fui fuimos media mes meses ano anos dia dias semana semanas mensual al total todo todos toda todas dime dame ensename muestrame ver quiero saber movimientos movimiento lista llevo llevamos cada suele solemos normalmente cosas cosa me te sobre hecho tenemos tengo tiene ultimo ultima ultimos ultimas grande grandes caro cara caros mayor mayores principal principales si nuestros nuestras sale salen entre tiendas tienda sitio sitios comercio comercios comparado comparar compara respecto contra vs recibo recibos cobran cobra cobrado'.split(' '));

  const FOOD = ['super', 'barrio', 'bares', 'domicilio'];
  const NARROW = ['garaje', 'agua', 'itv', 'parking', 'alarma', 'taxi', 'metro', 'loteria', 'cine', 'fruteria', 'carniceria', 'hipoteca']; // más concretas que su categoría

  /** De qué habla la frase: categorías, comercios o un texto suelto que salga en los conceptos. */
  function subject(s, m) {
    const text = plain(s), found = [];
    const shops = [...new Set(m.list.filter((x) => x.kind === 'gasto').map((x) => x.shop))].map((n) => ({ n, k: plain(n) })).filter((x) => x.k.length > 2).sort((a, b) => b.k.length - a.k.length);
    const words = m.cats.filter((c) => c.kind !== 'no' && c.id !== 'aporta').flatMap((c) => [plain(c.name), ...c.words].map((w) => [w, c])).sort((a, b) => b[0].length - a[0].length);
    const generic = new Set(['comida', ...words.map(([w]) => w)]);
    let left = text;
    for (const { n, k } of shops) if (!STOP.has(k) && !generic.has(k) && has(left, k)) { found.push({ type: 'shop', id: n, name: n }); left = (' ' + left + ' ').replace(` ${k} `, ' ').trim(); }
    if (!found.length) for (const { n, k } of shops) if (k.length > 6 && !generic.has(k) && !k.includes(' ') && left.includes(' ')) { const re = new RegExp(`(^| )${k.split('').join(' ?')}(?= |$)`); if (re.test(left)) { found.push({ type: 'shop', id: n, name: n }); left = left.replace(re, ' ').trim(); break; } }
    for (const [w, c] of words) if (w && has(left, w)) {
      const narrow = NARROW.includes(w) && m.list.some((x) => x.cat === c.id && has(plain(x.concept) + ' ' + plain(x.shop), w));
      if (narrow) found.push({ type: 'text', id: w, name: `«${w}»`, exact: true }); else if (!found.some((f) => f.id === c.id)) found.push({ type: 'cat', id: c.id, name: c.name });
      left = (' ' + left + ' ').replace(` ${w} `, ' ').trim();
    }
    if (has(left, 'comida')) { for (const id of FOOD) if (!found.some((f) => f.id === id)) found.push({ type: 'cat', id, name: m.byId.get(id).name }); left = (' ' + left + ' ').replace(' comida ', ' ').trim(); }
    if (!found.length) {
      const rest = left.split(' ').filter((w) => w.length > 2 && !STOP.has(w));
      for (const w of rest) {
        const hit = m.list.filter((x) => x.kind === 'gasto' && has(plain(x.concept) + ' ' + plain(x.shop), w)), near = hit.length || w.length < 5 ? hit : m.list.filter((x) => x.kind === 'gasto' && (plain(x.concept) + ' ' + plain(x.shop)).includes(w));
        if (near.length) { found.push({ type: 'text', id: w, name: `«${w}»`, exact: hit.length > 0 }); break; }
      }
      if (!found.length && rest.length) return { found, unknown: rest.join(' ') };
    }
    return { found, unknown: '' };
  }
  const about = (list) => (x) => list.some((f) => (f.type === 'cat' ? x.cat === f.id : f.type === 'shop' ? x.shop === f.id : f.exact ? has(plain(x.concept) + ' ' + plain(x.shop), f.id) : (plain(x.concept) + ' ' + plain(x.shop)).includes(f.id)));

  /**
   * Contesta una pregunta con los datos. Devuelve { kind, period, about: [nombres], ... } con las cifras; la pantalla pone las palabras.
   * No es una inteligencia artificial: busca de qué periodo, categoría o comercio se habla y qué se pregunta. Si no lo sabe, lo dice.
   */
  function ask(text, m, today) {
    const q = plain(text);
    if (!q) return null;
    if (!m.list.length) return { kind: 'nada' };
    const { periods: ps, rest } = periods(q, m, today), { found, unknown } = subject(rest, m), names = found.map((f) => f.name);
    const is = (re) => re.test(q), who = m.everyone.filter((p) => has(q, plain(p)));
    const base = { about: names, found, filter: found.length ? about(found) : null };
    const thisYear = yearPeriod(m, +today.slice(0, 4)), fallback = m.years.includes(+today.slice(0, 4)) ? thisYear : yearPeriod(m, m.years[0]), p = ps[0] || fallback;
    const spend = (per) => m.list.filter((x) => x.kind === 'gasto' && inside(per)(x) && (!base.filter || base.filter(x)));
    const pack = (per) => { const l = spend(per), months = monthsIn(m, per), total = cents(sum(l, (x) => x.spent)); return { period: per, total, n: l.filter((x) => x.spent > 0).length, days: new Set(l.filter((x) => x.spent > 0).map((x) => x.date)).size, months, perMonth: months >= 1 ? total / months : total, list: l }; };

    if (is(/ahorr|consejo|recomend|recort|gastar menos|reducir/)) return { kind: 'consejos', items: advice(m) };
    if (is(/\bsaldo\b|cuanto (dinero )?(hay|queda|tenemos) en la cuenta/) && !found.length) return { kind: 'saldo', balance: m.balance, banks: m.banks.filter((b) => b.balance) };
    const giving = is(/quien (pone|mete|ha |aporta)|aportacion|cuanto (dinero )?(hemos |he |ha |han |has )?(metid|mete|meto|puest|pone|pongo|ingres|aport)/);
    if (!who.length && m.scope !== 'shared' && (is(/cuenta comun|(en|a) la comun/) || (m.mine && giving))) {
      const l = m.list.filter((x) => x.cat === 'comun' && x.mine && inside(p)(x)), months = monthsIn(m, p), total = cents(sum(l, (x) => -x.amount)); return { kind: 'comun', period: p, total, n: l.length, months, perMonth: months >= 1 ? total / months : total };
    }
    if (m.scope !== 'shared' && is(/sueldo|nomina|cuanto (dinero )?(he |hemos )?(cobr|gan|entr)|ingresos/)) { const s = summary(m, p); return { kind: 'ingresos', period: p, total: s.income, months: s.months, perMonth: s.perMonth && s.months >= 1 ? s.income / s.months : s.income, sources: s.sources }; }
    if (who.length && is(/pone|puesto|mete|metido|ingres|aport|transf|pasa/) || giving) {
      const s = summary(m.common, p); return { kind: 'aportaciones', period: p, people: who.length ? s.people.filter((r) => who.includes(r.who)) : s.people, all: s.people, income: s.income, other: s.other, only: who };
    }
    if (is(/domicilia|recibo|gastos fijos|fijo al mes|fijos/) && !found.length) { const all = bills(m).filter((b) => b.active), up = is(/subid|sube|mas caro/); return { kind: 'recibos', up, items: up ? all.filter((b) => b.rise > 0.03).sort((x, y) => y.rise - x.rise) : all }; }
    if (unknown && !is(/^(resumen|todo)$/)) return { kind: 'desconocido', word: unknown };
    if ((is(/compar|frente a|respecto| vs |(mas|menos) ([a-z]+ ){0,4}que |subid|bajad|aumentad/) || ps.length > 1)) {
      let one = p, two = ps[1] || null;
      if (ps.length === 1 && new RegExp(`\\b(que|con|respecto|frente|vs)( en| el| al| a| del| de| la| lo| mes de)* (ano|mes|20\\d\\d|${MONTHS.join('|')})\\b`).test(q)) { // «¿gastamos más que el año pasado?»: ahora frente a eso
        const now = p.year ? thisYear : monthPeriod(+today.slice(0, 4), +today.slice(5, 7));
        if (now.from > p.from) { one = now; two = p.year ? { ...p, to: addDays(before(m, { ...now, to: now.to > m.last ? m.last : now.to })?.to || p.to, 0) } : p; if (two.to.slice(0, 4) !== p.from.slice(0, 4)) two = p; }
      }
      if (two && two.from > one.from) [one, two] = [two, one];
      const b4 = two ? null : before(m, one);
      if (two || b4) return { ...base, kind: 'comparar', a: pack(one), b: pack(two || { ...b4, label: one.year ? String(one.year - 1) : 'el mismo periodo del año anterior' }), detail: two ? !m.cardFrom || two.from >= m.cardFrom.slice(0, 7) + '-01' : b4.detail };
    }
    if (is(/que mes|en que mes|mes (mas|que mas)|mes a mes|por mes(es)?\b|cada mes/) && !is(/media|cuanto/) || is(/que mes/)) {
      const l = spend(p), by = byMonth(m, p).map((r) => ({ month: r.month, total: cents(sum(l.filter((x) => x.date.startsWith(r.month)), (x) => x.spent)) }));
      return { ...base, kind: 'meses', period: p, months: by, asc: is(/menos/) };
    }
    if (is(/dia de la semana|que dia/)) {
      const l = spend(p).filter((x) => !x.bill && x.cat !== 'tarjeta'), d = [0, 1, 2, 3, 4, 5, 6].map((k) => ({ day: k, total: 0, n: 0 }));
      for (const x of l) { const k = (new Date(x.date + 'T00:00:00Z').getUTCDay() + 6) % 7; d[k].total += x.spent; if (x.spent > 0) d[k].n++; }
      return { ...base, kind: 'dias', period: p, days: d };
    }
    if (is(/ultim[ao] vez|cuando (fue|fui|fuimos|hemos|he|compr)|ultim[ao]s? (compra|pago|movimiento)/)) {
      const l = (ps.length ? spend(p) : spend({})).filter((x) => x.spent > 0); return { ...base, kind: 'ultima', list: l.slice(0, 8), n: l.length };
    }
    if (is(/mas (car|grande|alt)|mayor(es)? (gasto|compra|pago)|gasto mayor|compra mayor/)) return { ...base, kind: 'grandes', period: p, list: spend(p).slice().sort((a, b) => b.spent - a.spent).slice(0, 8) };
    const where = is(/donde|que (sitio|tienda|comercio|super)|sitios|tiendas|comercios/), what = is(/en que|que categoria|categorias|a que|reparto|resumen/);
    if (where || what || is(/gasto? mas|gastamos mas|mas gast|mas dinero/)) {
      const s = pack(p); return { ...base, kind: 'ranking', by: where || found.length ? 'shop' : 'cat', ...s, rows: group(s.list.filter((x) => !(where || found.length) || (x.cat !== 'tarjeta' && (found.length || !x.bill))), (x) => (where || found.length ? x.shop : x.cat)).filter((r) => r.total > 0.005) };
    }
    const a = pack(p), prevP = before(m, p), prev = prevP && (prevP.detail || !found.length) ? pack(prevP) : null;
    return { ...base, kind: 'gasto', ...a, prev, times: is(/cuantas veces|cuantos|con que frecuencia/), avg: is(/media(?! ?mar[kc])|al mes|mensual|cada mes/), rows: group(a.list, (x) => (found.length === 1 && found[0].type === 'shop' ? '' : found.length ? x.shop : x.cat)).filter((r) => r.total > 0.005) };
  }

  function toCsv(m) {
    const q = (s) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
    return '\uFEFF' + ['Fecha;Origen;Concepto;Comercio;Categoría;Importe;Saldo;Banco', ...m.list.map((x) => [x.date.split('-').reverse().join('/'), x.src === 't' ? 'Tarjeta' : 'Cuenta', q(x.concept), q(x.shop), m.byId.get(x.cat).name, x.amount.toFixed(2).replace('.', ','), x.balance === null ? '' : x.balance.toFixed(2).replace('.', ','), q((m.banks.find((b) => b.id === x.bank) || { name: '' }).name)].join(';'))].join('\r\n') + '\r\n';
  }

  root.Gastos = { CATS, norm, plain, fromCsv, fromPdf, fromRules, chain, merge, guessBank, banksOf, bankOf, withCat, givers, BANKS: BANKS.map((b) => b.name), classify, view, build, summary, byMonth, bills, advice, ask, before, yearPeriod, monthPeriod, inside, group, monthsIn, about, toCsv };
})(typeof window === 'undefined' ? globalThis : window);
