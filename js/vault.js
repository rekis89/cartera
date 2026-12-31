/*
 * Bóveda cifrada: AES-256-GCM con clave derivada de tu contraseña (PBKDF2-SHA256, 600.000 iteraciones).
 * Los datos SOLO salen de tu navegador cifrados (copia de seguridad o GitHub). Sin contraseña no se pueden leer.
 */
(function (root) {
  'use strict';

  const STORAGE_KEY = 'cartera-fifo/vault';
  const HIST_KEY = 'cartera-fifo/hist'; // historial de precios, también cifrado
  const QUOTES_KEY = 'cartera-fifo/precios'; // últimos precios recibidos, cifrados como la cartera
  const SYNC_KEY = 'cartera-fifo/synced'; // updatedAt de la última versión idéntica aquí y en GitHub
  const ITER = 600000;
  const te = new TextEncoder(), td = new TextDecoder();

  function b64(buf) {
    const u = new Uint8Array(buf); let s = '';
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  }
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  async function deriveKey(password, salt, iter) {
    const base = await crypto.subtle.importKey('raw', te.encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations: iter || ITER, hash: 'SHA-256' },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }

  /** Sesión abierta: guarda la clave en memoria (nunca la contraseña). */
  class Session {
    constructor(key, salt, iter) { this.key = key; this.salt = salt; this.iter = iter; }

    static async create(password) {
      const salt = crypto.getRandomValues(new Uint8Array(16));
      return new Session(await deriveKey(password, salt, ITER), salt, ITER);
    }

    static async open(vault, password) {
      const salt = unb64(vault.salt);
      const iter = (vault.kdf && vault.kdf.iter) || ITER;
      const s = new Session(await deriveKey(password, salt, iter), salt, iter);
      const data = await s.decrypt(vault); // lanza si la contraseña no es correcta
      return { session: s, data };
    }

    async encrypt(obj) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, this.key, te.encode(JSON.stringify(obj)));
      return {
        app: 'cartera-fifo', v: 1,
        kdf: { name: 'PBKDF2', hash: 'SHA-256', iter: this.iter },
        salt: b64(this.salt), iv: b64(iv), ct: b64(ct),
        updatedAt: new Date().toISOString(),
      };
    }

    async decrypt(vault) {
      try {
        const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(vault.iv) }, this.key, unb64(vault.ct));
        return JSON.parse(td.decode(pt));
      } catch (e) {
        throw new Error('Contraseña incorrecta o fichero dañado');
      }
    }
  }

  function addDays(iso, n) {
    const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }

  function isVault(o) { return o && o.app === 'cartera-fifo' && o.ct && o.iv && o.salt; }

  const Store = {
    load() { try { const s = localStorage.getItem(STORAGE_KEY); return s ? JSON.parse(s) : null; } catch (e) { return null; } },
    save(vault) { localStorage.setItem(STORAGE_KEY, JSON.stringify(vault)); },
    clear() { localStorage.removeItem(STORAGE_KEY); localStorage.removeItem(SYNC_KEY); localStorage.removeItem(QUOTES_KEY); localStorage.removeItem(HIST_KEY); },
    quotes() { try { return JSON.parse(localStorage.getItem(QUOTES_KEY)); } catch (e) { return null; } },
    saveQuotes(v) { try { localStorage.setItem(QUOTES_KEY, JSON.stringify(v)); } catch (e) { /* sin espacio: se volverán a pedir */ } },
    hist() { try { return JSON.parse(localStorage.getItem(HIST_KEY)); } catch (e) { return null; } },
    saveHist(v) { try { localStorage.setItem(HIST_KEY, JSON.stringify(v)); } catch (e) { /* sin espacio: se volverá a pedir */ } },
    synced() { return localStorage.getItem(SYNC_KEY); },
    setSynced(at) { if (at) localStorage.setItem(SYNC_KEY, at); else localStorage.removeItem(SYNC_KEY); },
  };

  /*
   * Acceso solo con contraseña: `acceso.json` se publica junto a la app y contiene, CIFRADO con tu
   * contraseña, dónde está tu cartera (repositorio privado) y el token para leerla. Sin la contraseña no sirve.
   */
  const Access = {
    FILE: 'acceso.json',
    async load() {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 6000);
      try {
        const r = await fetch(this.FILE, { cache: 'no-store', signal: ctl.signal });
        if (!r.ok) return null;
        const j = await r.json();
        return isVault(j) && j.kind === 'acceso' ? j : null;
      } catch (e) { return null; } finally { clearTimeout(t); }
    },
    async build(cfg, password) {
      const s = await Session.create(password); // sal propia, distinta de la de la cartera
      const { owner, repo, path, branch, token, tokenAt } = cfg;
      return Object.assign(await s.encrypt({ owner, repo, path, branch, token, tokenAt }), { kind: 'acceso' });
    },
    async open(file, password) { return (await Session.open(file, password)).data; },
  };

  /* --------- Sincronización con un repositorio (privado) de GitHub vía API --------- */
  const GitHub = {
    base: 'https://api.github.com',
    url(cfg) {
      const path = (cfg.path || 'cartera.vault.json').split('/').map(encodeURIComponent).join('/');
      return `${this.base}/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${path}`;
    },
    headers(cfg) {
      return { Authorization: `Bearer ${cfg.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    },
    async get(cfg) {
      const r = await fetch(this.url(cfg) + (cfg.branch ? `?ref=${encodeURIComponent(cfg.branch)}` : ''), { headers: this.headers(cfg), cache: 'no-store' });
      if (r.status === 404) return null;
      if (!r.ok) throw await GitHub.fail(r);
      const j = await r.json();
      if (!j.content) { // más de 1 MB: GitHub no manda el contenido aquí y hay que pedirlo aparte
        const big = await fetch(this.url(cfg) + (cfg.branch ? `?ref=${encodeURIComponent(cfg.branch)}` : ''), { headers: { ...this.headers(cfg), Accept: 'application/vnd.github.raw+json' }, cache: 'no-store' });
        if (!big.ok) throw await GitHub.fail(big);
        return { sha: j.sha, vault: await big.json() };
      }
      const text = td.decode(unb64(j.content.replace(/\n/g, '')));
      return { sha: j.sha, vault: JSON.parse(text) };
    },
    async put(cfg, vault, sha, what) {
      const body = {
        message: `${what || 'Cartera actualizada'} ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`,
        content: b64(te.encode(JSON.stringify(vault))),
      };
      if (sha) body.sha = sha;
      if (cfg.branch) body.branch = cfg.branch;
      const r = await fetch(this.url(cfg), { method: 'PUT', headers: { ...this.headers(cfg), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!r.ok) throw await GitHub.fail(r);
      return (await r.json()).content.sha;
    },
    /** Pide al repositorio que ejecute una de sus tareas (basta el permiso «Contents» de la llave). */
    async dispatch(cfg, type) {
      const r = await fetch(`${this.base}/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/dispatches`,
        { method: 'POST', headers: { ...this.headers(cfg), 'Content-Type': 'application/json' }, body: JSON.stringify({ event_type: type }) });
      if (!r.ok) throw await GitHub.fail(r);
    },
    async fail(r) { const e = new Error(await GitHub.err(r)); e.status = r.status; return e; },
    async err(r) {
      let m = `GitHub respondió ${r.status}`;
      try { const j = await r.json(); if (j.message) m += `: ${j.message}`; } catch (e) { /* sin cuerpo */ }
      if (r.status === 401) m += ' (la llave no vale o ha caducado: mira en Ajustes cómo renovarla)';
      if (r.status === 404) m += ' (repositorio no encontrado o el token no tiene acceso)';
      if (r.status === 409) m += ' (conflicto: alguien subió una versión más nueva; descarga primero)';
      return m;
    },
  };

  /* --------- Tipos de cambio oficiales del BCE (Frankfurter, gratuito y sin clave) --------- */
  const FX = {
    /** Devuelve unidades de `cur` por 1 € en la fecha dada (o la última disponible). */
    async rate(cur, date) {
      if (!cur || cur === 'EUR') return { rate: 1, date: date };
      const day = date || 'latest';
      const urls = [
        `https://api.frankfurter.dev/v1/${day}?base=EUR&symbols=${cur}`,
        `https://api.frankfurter.app/${day}?from=EUR&to=${cur}`,
      ];
      let last;
      for (const u of urls) {
        try {
          const r = await fetch(u);
          if (!r.ok) { last = new Error(`Sin tipo de cambio para ${cur} (${r.status})`); continue; }
          const j = await r.json();
          if (j.rates && j.rates[cur]) return { rate: j.rates[cur], date: j.date };
        } catch (e) { last = e; }
      }
      throw last || new Error('No se pudo obtener el tipo de cambio');
    },
    /** Serie diaria {fecha: tipo} entre dos fechas (para rellenar importaciones). */
    async series(cur, start, end) {
      const s = addDays(start, -7); // por si la primera fecha cae en festivo
      const urls = [
        `https://api.frankfurter.dev/v1/${s}..${end}?base=EUR&symbols=${cur}`,
        `https://api.frankfurter.app/${s}..${end}?from=EUR&to=${cur}`,
      ];
      for (const u of urls) {
        try {
          const r = await fetch(u);
          if (!r.ok) continue;
          const j = await r.json();
          const out = {};
          for (const [d, v] of Object.entries(j.rates || {})) out[d] = v[cur];
          return out;
        } catch (e) { /* probar siguiente */ }
      }
      throw new Error(`No se pudo descargar la serie de ${cur}`);
    },
    /** Tipo del día o del último día hábil anterior. */
    pick(series, date) {
      const days = Object.keys(series).sort();
      let best = null;
      for (const d of days) { if (d <= date) best = d; else break; }
      return best ? series[best] : null;
    },
  };

  root.Vault = { Session, Store, Access, GitHub, FX, isVault, STORAGE_KEY };
})(window);
