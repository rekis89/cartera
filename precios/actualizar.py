"""Descarga de Yahoo Finance el último precio de los activos de precios/activos.json.

Uso: python actualizar.py activos.json anterior.json salida.json
Solo usa la biblioteca estándar. Si un activo falla, conserva su precio anterior (con su fecha).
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
    meta = datos["chart"]["result"][0]["meta"]
    precio, divisa = float(meta["regularMarketPrice"]), meta["currency"]
    if not math.isfinite(precio) or precio <= 0:
        raise ValueError("precio no válido")
    if divisa in CENTIMOS:
        precio, divisa = precio / 100, CENTIMOS[divisa]
    hora = dt.datetime.fromtimestamp(meta["regularMarketTime"] + meta.get("gmtoffset", 0), dt.timezone.utc)
    return {"p": round(precio, 8), "f": hora.date().isoformat(), "t": meta["regularMarketTime"], "m": divisa, "n": meta.get("longName") or meta.get("shortName") or ""}


def consultar(codigo, esperas=(0, 3, 10)):
    fallo = None
    for i, espera in enumerate(esperas):
        time.sleep(espera)
        url = f"https://{HOSTS[i % 2]}/v8/finance/chart/{urllib.parse.quote(codigo, safe='')}?range=5d&interval=1d"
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
    if propio["m"] != yahoo["m"] or not 0.75 < propio["p"] / yahoo["p"] < 1.33:
        print(f"::warning::{codigo}: el precio de la gestora no cuadra con el de Yahoo y no se usa")
        return yahoo
    return propio


def main(activos, anterior, salida):
    codigos = sorted({c.strip() for c in leer(activos).values() if isinstance(c, str) and c.strip()})
    previos = leer(anterior).get("precios", {})
    precios, errores = {}, []
    with ThreadPoolExecutor(4) as grupo:
        pedidos = {c: grupo.submit(el_mejor, c) for c in codigos}
    for c, pedido in pedidos.items():
        try:
            precios[c] = pedido.result()
            if c in previos and previos[c]["m"] == precios[c]["m"] and previos[c]["f"] > precios[c]["f"]:
                precios[c] = previos[c]  # nunca se vuelve a un precio más antiguo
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
