"""Guarda el precio de cierre de cada día (en euros) de los activos de precios/activos.json y de un fondo mundial para comparar.

Uso: python historial.py activos.json precios.json anterior.json salida.json
Solo usa la biblioteca estándar. Se descarga entero cada vez; si un activo falla, conserva lo que ya había.
Salida: {"generado", "indice": código, "nombre", "dias": [fechas], "series": {código: [precio o null por día]}}
"""
import bisect
import datetime as dt
import json
import statistics
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from actualizar import CENTIMOS, HOSTS, leer

DESDE = "2025-01-01"  # primer día que interesa: ponlo antes de tu primera operación
INDICE, NOMBRE = "VWCE.DE", "Vanguard FTSE All-World"  # el mundo entero, en euros y con los dividendos reinvertidos
DETALLE = 3 * 365  # más atrás de estos días basta un precio por semana, para que el fichero no crezca sin fin


def descargar(codigo, esperas=(0, 3, 10)):
    """({fecha: cierre}, divisa). Yahoo ya da los cierres corregidos por splits."""
    inicio = int(dt.datetime.fromisoformat(DESDE + "T00:00:00+00:00").timestamp()) - 10 * 86400
    fallo = None
    for i, espera in enumerate(esperas):
        time.sleep(espera)
        url = (f"https://{HOSTS[i % 2]}/v8/finance/chart/{urllib.parse.quote(codigo, safe='')}"
               f"?period1={inicio}&period2={int(time.time())}&interval=1d")
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=20) as r:
                datos = json.load(r)["chart"]["result"][0]
            meta, cierres = datos["meta"], datos["indicators"]["quote"][0].get("close") or []
            divisa, k = meta["currency"], 1
            if divisa in CENTIMOS:
                divisa, k = CENTIMOS[divisa], 100
            dia = lambda t: dt.datetime.fromtimestamp(t + meta.get("gmtoffset", 0), dt.timezone.utc).date().isoformat()
            serie = {dia(t): c / k for t, c in zip(datos.get("timestamp") or [], cierres) if c and c > 0}
            if not serie:
                raise ValueError("sin precios")
            return serie, divisa
        except Exception as e:  # noqa: BLE001 - cualquier fallo se reintenta y se informa
            fallo = e
            if getattr(e, "code", None) == 404:
                break
    raise RuntimeError(f"{codigo}: {fallo}")


def en_euros(serie, cambio):
    """Divide cada precio por el cambio de ese día (o el último anterior)."""
    dias = sorted(cambio)
    return {d: p / cambio[dias[max(0, bisect.bisect_right(dias, d) - 1)]] for d, p in serie.items()}


def unir(vieja, nueva):
    """Lo recién descargado manda; de lo anterior queda lo que ya no venga, salvo que haya cambiado la escala (un split)."""
    comunes = [nueva[d] / vieja[d] for d in nueva if vieja.get(d)]
    if comunes and abs(statistics.median(comunes) - 1) > 0.02:
        return nueva
    return {**vieja, **nueva}


def aligerar(serie, hoy):
    limite = (hoy - dt.timedelta(days=DETALLE)).isoformat()
    semanas = {}
    for d in sorted(serie):
        semanas[d if d >= limite else dt.date.fromisoformat(d).isocalendar()[:2]] = d  # se queda el último de cada semana
    return {d: serie[d] for d in semanas.values()}


def main(activos, precios, anterior, salida):
    codigos = sorted({c.strip() for c in leer(activos).values() if isinstance(c, str) and c.strip()} | {INDICE})
    previo, ultimos = leer(anterior), leer(precios).get("precios", {})
    previas = {c: {d: p for d, p in zip(previo["dias"], v) if p} for c, v in previo.get("series", {}).items()}
    with ThreadPoolExecutor(4) as grupo:
        pedidos = {c: grupo.submit(descargar, c) for c in codigos}
    bajadas, series = {}, {}
    for c, pedido in pedidos.items():
        try:
            bajadas[c] = pedido.result()
        except RuntimeError as e:
            print("::warning::historial " + str(e))
    cambios = {"EUR": None}
    for divisa in {m for _, m in bajadas.values()} | {q["m"] for q in ultimos.values()}:
        if divisa not in cambios:
            try:
                cambios[divisa] = descargar(f"EUR{divisa}=X")[0]
            except RuntimeError as e:
                print("::warning::cambio " + str(e))
    euros = lambda serie, m: serie if m == "EUR" else en_euros(serie, cambios[m])
    for c in codigos:
        serie = previas.get(c, {})
        if c in bajadas and bajadas[c][1] in cambios:
            serie = unir(serie, euros(*bajadas[c]))
        q = ultimos.get(c)
        if q and q["m"] in cambios and q["f"] not in serie:  # la gestora publica el valor de los fondos antes que Yahoo
            serie = {**serie, **euros({q["f"]: q["p"]}, q["m"])}
        if serie:
            series[c] = aligerar(serie, dt.date.today())
    if not bajadas:
        return 1  # Yahoo no responde: se queda el historial anterior
    dias = sorted({d for s in series.values() for d in s if d >= DESDE})
    with open(salida, "w", encoding="utf-8") as f:
        json.dump({
            "generado": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "indice": INDICE, "nombre": NOMBRE, "dias": dias,
            "series": {c: [float(f"{s[d]:.6g}") if d in s else None for d in dias] for c, s in series.items()},
        }, f, ensure_ascii=False, separators=(",", ":"))
    print(f"historial de {len(bajadas)} de {len(codigos)} activos, {len(dias)} días")
    return 0


if __name__ == "__main__":
    sys.exit(main(*sys.argv[1:5]))
