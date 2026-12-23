"""Descarga de Yahoo Finance el último precio de los activos de precios/activos.json.

Uso: python actualizar.py activos.json anterior.json salida.json
Solo usa la biblioteca estándar. Si un activo falla, conserva su precio anterior (con su fecha).
Cada precio lleva: p (precio), f (su día), t (hora), m (divisa), n (nombre) y, si se conocen, a y af: el precio anterior y su día.
"""
import datetime as dt
import json
import math
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

try:
    import gestoras  # opcional: precios de la propia gestora del fondo, más recientes que los de Yahoo
except ImportError:
    gestoras = None

HOSTS = ("query1.finance.yahoo.com", "query2.finance.yahoo.com")
CENTIMOS = {"GBp": "GBP", "GBX": "GBP", "ZAc": "ZAR", "ILA": "ILS"}  # bolsas que cotizan en céntimos


def leer(ruta):
    try:
        with open(ruta, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def interpretar(datos):
    """El precio, con «dias»: {día: cierre, o None si a Yahoo le falta} y «previo»: el cierre anterior a lo pedido."""
    todo = datos["chart"]["result"][0]
    meta = todo["meta"]
    precio, divisa, k = float(meta["regularMarketPrice"]), meta["currency"], 1
    if not math.isfinite(precio) or precio <= 0:
        raise ValueError("precio no válido")
    if divisa in CENTIMOS:
        divisa, k = CENTIMOS[divisa], 100
    dia = lambda t: dt.datetime.fromtimestamp(t + meta.get("gmtoffset", 0), dt.timezone.utc).date().isoformat()
    cierres = ((todo.get("indicators") or {}).get("quote") or [{}])[0].get("close") or []
    dias = {dia(t): c / k if c and c > 0 else None for t, c in zip(todo.get("timestamp") or [], cierres)}
    previo = meta.get("chartPreviousClose")
    return {"p": round(precio / k, 8), "f": dia(meta["regularMarketTime"]), "t": meta["regularMarketTime"], "m": divisa,
            "n": meta.get("longName") or meta.get("shortName") or "", "dias": dias, "previo": previo / k if previo else None}


def consultar(codigo, rango="10d", esperas=(0, 3, 10)):
    fallo = None
    for i, espera in enumerate(esperas):
        time.sleep(espera)
        url = f"https://{HOSTS[i % 2]}/v8/finance/chart/{urllib.parse.quote(codigo, safe='')}?range={rango}&interval=1d"
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=20) as r:
                return interpretar(json.load(r))
        except Exception as e:  # noqa: BLE001 - cualquier fallo se reintenta y se informa
            fallo = e
            if getattr(e, "code", None) == 404:
                break
    raise RuntimeError(f"{codigo}: {fallo}")


def el_mejor(codigo):
    """El precio más reciente entre Yahoo y, si está configurada, la gestora. Basta con que responda uno."""
    propio = None
    if gestoras and codigo in gestoras.FONDOS:
        try:
            propio = gestoras.consultar(codigo)
        except Exception as e:  # noqa: BLE001 - si la gestora falla, queda Yahoo
            print(f"::warning::{codigo}: la gestora no responde ({e})")
    try:
        yahoo = consultar(codigo)
    except RuntimeError:
        if propio:
            return propio
        raise
    if not propio or propio["f"] <= yahoo["f"]:
        return yahoo
    propio["dias"] = {**yahoo["dias"], yahoo["f"]: yahoo["p"]}
    if propio["m"] != yahoo["m"] or not 0.75 < propio["p"] / yahoo["p"] < 1.33:
        print(f"::warning::{codigo}: el precio de la gestora no cuadra con el de Yahoo y no se usa")
        return yahoo
    return propio


def dia_anterior(codigo, q, guardado):
    """(precio, día) del último valor anterior al de q, para saber cuánto ha cambiado. None si no se conoce."""
    antes = {d: p for d, p in q.get("dias", {}).items() if d < q["f"]}
    vistos = {d: p for d, p in antes.items() if p}
    fondo = codigo.startswith("0P")  # los fondos tienen un solo valor al día: el que se guardó otro día también sirve
    if fondo and guardado and guardado["m"] == q["m"]:
        for d, p in ((guardado["f"], guardado["p"]), (guardado.get("af"), guardado.get("a"))):
            if d and p and d < q["f"]:
                vistos.setdefault(d, p)
    ultimo = max(vistos, default=None)
    if not fondo and antes and max(antes) != ultimo:  # a Yahoo le falta ese cierre en la lista diaria, pero lo da aparte
        try:
            hoy = consultar(codigo, "1d", (0, 3))
        except RuntimeError as e:
            print("::warning::cierre anterior de " + str(e))
            return None
        if not hoy["previo"] or hoy["f"] != q["f"]:
            return None
        if not ultimo or abs(hoy["previo"] / vistos[ultimo] - 1) > 1e-5:
            return hoy["previo"], max(antes)
    return (vistos[ultimo], ultimo) if ultimo else None


def completo(codigo, guardado):
    q = el_mejor(codigo)
    if guardado and guardado["m"] == q["m"] and guardado["f"] > q["f"]:
        if guardado.get("a"):
            return guardado  # nunca se vuelve a un precio más antiguo
        q = {**guardado, "dias": {**q.get("dias", {}), q["f"]: q["p"]}}
    antes = dia_anterior(codigo, q, guardado)
    q = {k: v for k, v in q.items() if k not in ("dias", "previo")}
    if antes:
        q["a"], q["af"] = round(antes[0], 8), antes[1]
    return q


def main(activos, anterior, salida):
    codigos = sorted({c.strip() for c in leer(activos).values() if isinstance(c, str) and c.strip()})
    previos = leer(anterior).get("precios", {})
    precios, errores = {}, []
    with ThreadPoolExecutor(4) as grupo:
        pedidos = {c: grupo.submit(completo, c, previos.get(c)) for c in codigos}
    for c, pedido in pedidos.items():
        try:
            precios[c] = pedido.result()
        except RuntimeError as e:
            errores.append(c)
            print("::warning::" + str(e))
            if c in previos:
                precios[c] = previos[c]
    print(f"{len(codigos) - len(errores)} de {len(codigos)} precios actualizados")
    if codigos and len(errores) == len(codigos):
        return 1  # Yahoo no responde: no se toca lo publicado y GitHub avisa por correo
    ahora = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    with open(salida, "w", encoding="utf-8") as f:
        json.dump({"generado": ahora, "precios": precios, "errores": errores}, f, ensure_ascii=False, indent=1)
    return 0


if __name__ == "__main__":
    sys.exit(main(*sys.argv[1:4]))
