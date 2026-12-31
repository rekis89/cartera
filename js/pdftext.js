/*
 * Lector mínimo de PDF: saca el texto de cada página con su posición. Sin dependencias.
 * Vale para los PDF sencillos que generan los bancos (texto de verdad, sin cifrar); no lee escaneados ni fotos.
 */
(function (root) {
  'use strict';

  const latin = new TextDecoder('latin1');

  async function inflate(bytes) {
    const ds = new DecompressionStream('deflate'), w = ds.writable.getWriter();
    w.write(bytes).catch(() => {}); w.close().catch(() => {});
    const out = [], rd = ds.readable.getReader();
    for (;;) { const { done, value } = await rd.read(); if (done) break; out.push(value); }
    return latin.decode(await new Blob(out).arrayBuffer());
  }

  /** Tabla código -> texto de una fuente (ToUnicode). */
  function cmap(src) {
    const map = new Map(), hex = (h) => { let s = ''; for (let i = 0; i + 3 < h.length; i += 4) s += String.fromCharCode(parseInt(h.slice(i, i + 4), 16)); return s; };
    for (const b of src.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) for (const m of b[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>/gi)) map.set(parseInt(m[1], 16), hex(m[2]));
    for (const b of src.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
      for (const m of b[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*(?:\[([^\]]*)\]|<([0-9a-f]+)>)/gi)) {
        const from = parseInt(m[1], 16), to = Math.min(parseInt(m[2], 16), from + 65535);
        if (m[3] !== undefined) [...m[3].matchAll(/<([0-9a-f]+)>/gi)].forEach((x, i) => { if (from + i <= to) map.set(from + i, hex(x[1])); });
        else { const base = parseInt(m[4], 16); for (let c = from; c <= to; c++) map.set(c, String.fromCharCode(base + c - from)); }
      }
    }
    return map;
  }

  const unescape = (s) => s.replace(/\\(?:([0-7]{1,3})|(\r?\n)|([\s\S]))/g, (_, o, nl, c) => (o ? String.fromCharCode(parseInt(o, 8)) : nl ? '' : ({ n: '\n', r: '\r', t: '\t', b: '', f: '' }[c] ?? c)));

  /** Devuelve [[{ x, y, text }]]: una lista de trozos por página, con la «y» creciendo hacia arriba. */
  async function read(buffer) {
    const bytes = new Uint8Array(buffer), src = latin.decode(bytes);
    if (!src.startsWith('%PDF')) throw new Error('No es un PDF.');
    if (/\/Encrypt\s+\d+ \d+ R/.test(src)) throw new Error('El PDF está protegido con contraseña.');
    const objs = new Map(), re = /(?:^|[\r\n])(\d+) \d+ obj\b/g;
    for (let m; (m = re.exec(src));) {
      const at = re.lastIndex, end = src.indexOf('endobj', at), st = src.indexOf('stream', at);
      if (st > -1 && (end < 0 || st < end)) {
        const dict = src.slice(at, st), len = dict.match(/\/Length (\d+)(?! \d+ R)/), from = st + 6 + (src[st + 6] === '\r' ? 2 : 1);
        const to = len ? from + +len[1] : src.indexOf('endstream', from);
        objs.set(+m[1], { dict, from, to });
        re.lastIndex = to;
      } else objs.set(+m[1], { dict: src.slice(at, end < 0 ? undefined : end) });
    }
    const body = async (id) => {
      const o = objs.get(id);
      if (!o || o.from === undefined) return '';
      return /FlateDecode/.test(o.dict) ? inflate(bytes.slice(o.from, o.to)) : src.slice(o.from, o.to);
    };
    const ref = (d, k) => { const m = d.match(new RegExp('/' + k + '\\s+(\\d+) \\d+ R')); return m ? +m[1] : null; };
    const pages = [];
    const walk = (id) => {
      const o = objs.get(id); if (!o) return;
      const kids = o.dict.match(/\/Kids\s*\[([^\]]*)\]/);
      if (kids) [...kids[1].matchAll(/(\d+) \d+ R/g)].forEach((m) => walk(+m[1])); else pages.push(o.dict);
    };
    const top = [...objs].find(([, o]) => /\/Type\s*\/Pages\b/.test(o.dict) && !/\/Parent\b/.test(o.dict));
    if (top) walk(top[0]);
    const fonts = new Map(), font = async (id) => {
      if (!fonts.has(id)) { const o = objs.get(id), u = o && ref(o.dict, 'ToUnicode'); fonts.set(id, { map: u ? cmap(await body(u)) : null, wide: !!o && /Type0/.test(o.dict) }); }
      return fonts.get(id);
    };
    const out = [];
    for (const page of pages) {
      const rid = ref(page, 'Resources'), res = rid ? objs.get(rid).dict : page, fd = ref(res, 'Font');
      const fdict = fd ? objs.get(fd).dict : (res.match(/\/Font\s*<<([\s\S]*?)>>/) || [])[1] || '';
      const names = {};
      for (const m of fdict.matchAll(/\/([\w.+-]+)\s+(\d+) \d+ R/g)) names[m[1]] = await font(+m[2]);
      const one = ref(page, 'Contents'), many = page.match(/\/Contents\s*\[([^\]]*)\]/);
      let code = '';
      for (const id of one ? [one] : many ? [...many[1].matchAll(/(\d+) \d+ R/g)].map((m) => +m[1]) : []) code += await body(id) + '\n';
      const items = [];
      let f = null, x = 0, y = 0;
      const show = (raw, isHex) => {
        if (isHex) {
          let s = ''; const n = f && f.wide ? 4 : 2, h = raw.replace(/\s/g, '');
          for (let i = 0; i < h.length; i += n) { const c = parseInt(h.slice(i, i + n), 16); s += f && f.map ? f.map.get(c) || '' : String.fromCharCode(c); }
          return s;
        }
        const s = unescape(raw);
        return f && f.map && !f.wide ? [...s].map((c) => f.map.get(c.charCodeAt(0)) || c).join('') : s;
      };
      for (const bt of code.matchAll(/\bBT\b([\s\S]*?)\bET\b/g)) {
        const ops = /([-\d.]+) ([-\d.]+) T[dD]\b|[-\d.]+ [-\d.]+ [-\d.]+ [-\d.]+ ([-\d.]+) ([-\d.]+) Tm\b|\/([\w.+-]+) [-\d.]+ Tf\b|\[((?:<[^>]*>|\((?:\\[\s\S]|[^\\)])*\)|[^\]])*)\]\s*TJ|<([0-9a-f\s]*)>\s*Tj|\(((?:\\[\s\S]|[^\\)])*)\)\s*Tj/gi;
        for (const m of bt[1].matchAll(ops)) {
          if (m[1] !== undefined) { x += +m[1]; y += +m[2]; }
          else if (m[3] !== undefined) { x = +m[3]; y = +m[4]; }
          else if (m[5]) f = names[m[5]] || null;
          else {
            const text = m[6] !== undefined ? [...m[6].matchAll(/<([^>]*)>|\(((?:\\[\s\S]|[^\\)])*)\)/g)].map((p) => (p[1] !== undefined ? show(p[1], true) : show(p[2]))).join('') : m[7] !== undefined ? show(m[7], true) : show(m[8]);
            if (text) items.push({ x, y, text });
          }
        }
      }
      out.push(items);
    }
    return out;
  }

  root.PdfText = { read };
})(typeof window === 'undefined' ? globalThis : window);
