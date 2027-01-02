# Cartera FIFO

Inventario de tus inversiones en bolsa con **cálculo FIFO** y **estimación de la Renta española** (base del ahorro).
Es una web estática: sin servidor, sin base de datos, sin cuotas. Tus datos se guardan **cifrados (AES-256)** con tu contraseña.

## Qué hace

- **Posiciones**: acciones vivas, coste medio FIFO, valor de mercado, plusvalía latente y peso de cada posición.
- **Lotes FIFO**: ves de qué compra sale cada venta y qué lotes te quedan.
- **Fiscalidad por año**: ganancias/pérdidas computables, dividendos, retenciones, compensación del 25 %, pérdidas pendientes de años anteriores (4 años), cuota estimada con los tramos de cada año (hasta el 30 % desde 2025) y exportación CSV para la Renta.
- **Regla de los dos meses**: si vendes con pérdidas y recompras el mismo valor en ±2 meses, la pérdida se difiere y se suma al coste de las acciones recompradas.
- **Divisas**: cada operación guarda su tipo de cambio; el botón **BCE** trae el tipo oficial de esa fecha (gratis, sin clave).
- **Simulador de venta** (Posiciones → «Simular una venta», o en la ficha de cada activo): cuánto cobrarías y ganarías, cómo cambia la Renta, las pérdidas guardadas que gastas o sumas, la regla de los dos meses, de qué compras sale (FIFO) y qué pasaría esperando al año siguiente. No guarda nada (`FIFO.trySale`).
- **Splits / contrasplits**, comisiones e impuestos (Tasa Tobin, FTT…) que suman al coste o restan de la venta.
- **Gastos de la cuenta común**: carga los movimientos del banco, mira en qué se va el dinero y pregunta lo que quieras.
- **Lista de seguimiento** con precio objetivo y notas para valores que aún no tienes.
- **Importar CSV** desde tu Excel (entiende cabeceras en español, coma decimal y fechas dd/mm/aaaa). Si falta el tipo de cambio, lo rellena con el del BCE.
- Modo privado (difumina importes), tema claro/oscuro, funciona en el móvil, bloqueo automático.

## Probarla en tu ordenador

Abre `index.html` con doble clic, o mejor, desde una terminal en esta carpeta:

```powershell
python -m http.server 8000
```

y entra en http://localhost:8000. Pulsa **«Probar con datos de ejemplo»** para verla con datos ficticios (no se guarda nada).
`tests.html` ejecuta las pruebas del motor FIFO y fiscal.

## Publicarla gratis en GitHub Pages

1. Crea un repositorio en GitHub (p. ej. `cartera`) y sube estos ficheros (`index.html`, `css/`, `js/`, `README.md`, `tests.html`).
2. En el repositorio: **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main` / `(root)` → Save**.
3. En un minuto estará en `https://TU-USUARIO.github.io/cartera/`.

El repositorio de la **app** puede ser público: solo contiene el código. **Tus datos nunca están ahí** (como mucho `acceso.json`, la llave cifrada que se explica abajo).
(GitHub Pages en repos privados requiere plan de pago; por eso los datos van aparte, ver abajo.)

## Instalarla en el móvil

En iPhone, con Safari: Compartir → Añadir a pantalla de inicio. En Android, con Chrome: menú → Añadir a pantalla de inicio (o Instalar aplicación). Se abre a pantalla completa y, si ese dispositivo ya se ha abierto alguna vez con conexión, también sin internet, con los últimos datos y precios guardados. `sw.js` guarda solo los ficheros del programa y con conexión usa siempre la última versión; si añades un fichero nuevo a la web, apúntalo en su lista `FILES`.

## Dónde viven tus datos

| Opción | Cómo | Para qué |
|---|---|---|
| Navegador (por defecto) | Cifrados en el almacenamiento local del navegador | Uso diario en un dispositivo |
| Copia de seguridad | Ajustes → «Descargar copia cifrada» (.json) | Guárdala en tu nube o un USB. Hazla a menudo |
| Cartera online (GitHub) | Un repositorio **privado** aparte con el fichero cifrado | Usarla en el móvil y el ordenador con los mismos datos |

### Cartera online: abrirla en cualquier dispositivo solo con la contraseña

Se configura una vez, desde el dispositivo donde ya tienes tus datos:

1. Crea en GitHub un repositorio **privado**, p. ej. `cartera-datos` (marca «Add a README» para que tenga rama `main`).
2. En la app: **Ajustes → Cartera online → «Crear la llave en GitHub»**.
   - *Repository access*: **Only select repositories** → solo `cartera-datos`. Nunca el repositorio de la web.
   - *Permissions → Contents*: **Read and write**.
3. Pega la llave en la app y pulsa **Conectar**. Tu cartera cifrada se sube al repositorio privado.
4. Usa una contraseña de **12 caracteres o más** (Ajustes → Seguridad → Cambiar contraseña).
5. Pulsa **Crear acceso.json** y sube ese fichero a la raíz del repositorio de la **web**.

En unos minutos, cualquier dispositivo que abra la web pedirá solo la contraseña.

- Cada cambio se guarda online solo. Al volver a la app se cargan los cambios hechos en otros dispositivos.
- Si dos dispositivos cambian la cartera a la vez, la app pregunta con cuál te quedas y descarga una copia si descartas la de ese dispositivo.
- **Al cambiar la contraseña** se descarga un `acceso.json` nuevo: súbelo en lugar del anterior.
- **Cuando la llave caduque**, crea otra, pégala en Ajustes y vuelve a crear y subir `acceso.json`. En **Ajustes → Cartera online** tienes la fecha límite y los pasos, y Resumen avisa 30 días antes. Si se pasa la fecha no se pierde nada: solo deja de sincronizar.

## Precios automáticos (Yahoo Finance)

Con la cartera online, una tarea gratuita de GitHub Actions trae los precios cada día a las 7:00 y a las 19:00 (hora de España). Se configura una vez en el repositorio **privado**:

1. Copia `precios/actualizar.py` y `precios/historial.py` de este repositorio a la carpeta `precios/` del privado, y `precios/precios.yml` a `.github/workflows/precios.yml`.
2. En la app, edita cada activo y escribe su **código de Yahoo Finance** (`SAP.DE`, `SAN.MC`, `BTC-EUR`…). La app mantiene sola la lista `precios/activos.json`.

- El botón ↻ de arriba a la derecha los pide **en el momento**: lanza esa misma tarea y espera el resultado (menos de un minuto, normalmente). Usa la llave que ya tienes, sin más permisos.
- Yahoo da la mayoría de bolsas con unos 15 minutos de retraso.
- Bajo cada precio ves su fecha (la hora, si es de hoy) y si es «auto» o «manual». El automático manda siempre; el escrito a mano solo se usa en activos sin código o si no hay ninguno leído.
- En Activos, cada ficha dice cuánto ha subido o bajado el precio desde el día anterior con precio (`a` y `af` en `precios.json`). Los fondos publican con retraso, así que ahí el día puede no ser hoy.
- El código tiene que cotizar en la divisa del activo. Si no, la app avisa y no usa ese precio.
- Yahoo da el valor de los fondos con unos días de retraso. Si la gestora permite consultarlo, puedes añadir al repositorio privado un `precios/gestoras.py` con `FONDOS = {código de Yahoo: …}` y `consultar(código)`, que devuelve `{"p": precio, "f": "AAAA-MM-DD", "m": "EUR", "n": nombre, "o": gestora}`. Se usa el más reciente de los dos.
- Yahoo no es un servicio oficial para esto: si falla, se conserva el último precio con su fecha y la app avisa.
- En el repositorio privado quedan **sin cifrar** los tickers, sus códigos y los precios. Nunca las cantidades ni las operaciones.

## Evolución de la cartera

Resumen dibuja lo que valía la cartera cada día, lo que habías puesto (compras menos ventas y dividendos) y lo que tendrías con el mismo dinero, los mismos días, en un fondo mundial. Se pliega pulsando el título y se recuerda (`settings.evoFolded`).

- Los cierres los guarda la misma tarea de precios, con `precios/historial.py`, en `historial.json` de la rama `precios` del repositorio privado. En su cabecera se elige desde qué día (`DESDE`) y el fondo con el que se compara (`INDICE`).
- «¿Qué significa este porcentaje?», en la tarjeta de lo ganado, explica por qué el % de las ventas (ganado ÷ lo que costó todo lo vendido) no es la rentabilidad del dinero, que es la de Evolución.
- «¿De dónde sale esta cifra?» enseña la resta (lo que vale menos lo puesto) y, en «Todo», cuánto viene de ventas, dividendos, lo que aún tienes, lo ganado antes de cada traspaso y cada bróker (`FIFO.gainParts`).
- Los días sin cierre guardado se estiman con los precios de tus operaciones, y la tarjeta dice cuáles son.
- La rentabilidad es la ponderada por dinero (TIR): cuenta cuándo entró y salió cada euro. Va al año si el periodo dura un año o más. No incluye cuentas de fondeo ni el dinero de Money.

## Precio para ganar 0 €

En Posiciones, «Vender a 0 €» es el precio al que tendrías que vender toda la posición para no ganar ni perder. Cuenta las comisiones de compra ya pagadas y la de venta, que se deduce de tus últimas ventas (fija en acciones y ETF, porcentaje en cripto, ninguna en fondos). Puedes escribir otra en la ficha del activo: `1` (euros por venta) o `0,1%`.

## Fondos: los números del bróker y los de Hacienda

En los activos de tipo «Fondo», lo invertido, el coste medio y la ganancia latente se calculan como los suelen enseñar los brókeres: coste medio, y cada traspaso como una compra nueva por su valor de ese día. Para Hacienda un traspaso conserva el coste y las fechas originales y se vende por FIFO: eso se ve al abrir el fondo («Para Hacienda es distinto») y es lo que usan Fiscalidad, el informe y «Simular venta». Para que cuadre, apunta siempre el valor en euros del traspaso.

## Lo ganado por año

En Resumen y en Posiciones, los botones de año muestran lo ganado o perdido con las ventas hechas ese año y los dividendos cobrados, con las comisiones descontadas. Posiciones añade el detalle por activo. Es el dinero real; lo que cuenta para Hacienda, con la regla de los dos meses, está en Fiscalidad, que también tiene un botón «Todo» con cada año y el total.

## Cuentas de fondeo (prop firms)

En Operaciones, «Cuentas de fondeo» guarda los pagos de empresas de trading, las cuotas de las pruebas y sus devoluciones (`props` en los datos). No son parte de la cartera. En Fiscalidad se calculan aparte: rendimiento de actividad económica en la base general (consulta vinculante V1722-23), en estimación directa simplificada, con el 5 % de difícil justificación (máximo 2.000 €). El impuesto es lo que suben sobre la base liquidable general que ya haya, que se escribe en la misma tarjeta. La escala es orientativa (`GENERAL` en `js/fifo.js`): cada comunidad tiene la suya. El CSV de operaciones no los incluye; la copia de seguridad cifrada, sí.

## Money: tu dinero mes a mes

Cada apunte es una foto de cuánto dinero tienes en cada banco en una fecha. «Añadir mes» trae las cuentas del último apunte para que solo cambies los importes. Se ve el total, el cambio desde el apunte anterior, lo disponible y lo invertido, y los intereses estimados de un año (TIN × meses / 12, menos el 19 % de retención). La rentabilidad esperada de las filas de tipo «Inversión» se cuenta aparte, porque no está asegurada. «Traer de Excel» lee una tabla pegada o un CSV con las columnas Banco, Fecha, Tipo, Estado, TIN, Meses y Dinero. Va cifrado con el resto de la cartera y no afecta a Fiscalidad.

## Gastos: la cuenta común y tus bancos

En Gastos cargas los movimientos que descargas del banco y la web los clasifica: en qué se va, dónde, mes a mes, domiciliaciones, quién pone el dinero e ideas de ahorro.

- **Añadir ficheros** admite varios a la vez: movimientos de la cuenta (PDF o CSV), de la tarjeta (CSV) y tu lista de categorías (CSV con `Texto;Categoría;Nombre`). Lo que ya esté no se repite, aunque las fechas se pisen. El PDF se lee en tu navegador (`js/pdftext.js`), no se sube a ningún sitio.
- **Cada movimiento es de un banco**, y cada banco es compartido (la cuenta común) o tuyo. Al subir un fichero la web propone el banco y tú lo confirmas; en «Bancos» se cambia el nombre, de quién es, o se quita. Arriba eliges qué ver: «Compartido», «Míos» o «Todo».
- **Nada se cuenta dos veces** (`link` y `view` en `js/gastos.js`): lo que sale de un banco tuyo y entra en la común con el mismo importe y pocos días de diferencia es «Lo que pongo en la común», no un gasto. Entre bancos tuyos es un traspaso, y lo que va a un bróker, «Inversiones». Si alguno no se empareja solo, pulsa el movimiento y cámbiale la categoría.
- **El recibo mensual de la tarjeta no se suma** si tienes sus compras: es el mismo dinero. Los recibos anteriores al primer movimiento de la tarjeta salen como «Tarjeta sin detalle».
- Las devoluciones restan. Lo cobrado y devuelto entero en 60 días se anula solo. La compra de una vivienda y el dinero que entra y sale con el mismo concepto van aparte, sin contar como gasto.
- **Preguntas**: el buscador entiende tiendas, categorías, meses, años y comparaciones con reglas fijas (`Gastos.ask`). No es una inteligencia artificial, funciona sin conexión y, si no entiende algo, lo dice.
- Pulsa un movimiento para cambiar su categoría, solo en ese o en todos los de la misma tienda. En «Categorías» puedes crear las tuyas y clasificar de golpe lo que quede suelto. La lista de movimientos se descarga en CSV.
- Los movimientos se guardan con el resto de la cartera, cifrados, y entran en la copia de seguridad.

## Pesos deseados

En Resumen, «Lo que tienes y lo que quieres» compara el reparto de tus inversiones (renta fija, renta variable, metales preciosos y cripto) con los pesos que pongas en Ajustes. Cada activo va a un grupo por su tipo y su nombre (los ETC van a «Metales preciosos», salvo que el nombre diga otra materia prima, como petróleo, gas o cobre, que van a renta variable); puedes cambiarlo en su ficha («Editar activo») o en Ajustes. Los euros que sobran o faltan se calculan con el valor total de hoy, sin contar el dinero de Money.

En Ajustes puedes añadir hasta cuatro grupos propios (`settings.groups`). El peso de un grupo nuevo sale de los demás en proporción a lo que tenía cada uno, y vuelve a ellos si lo borras (`Plan.rebalance`). Al cambiar un peso, los que no has tocado se reajustan para sumar 100 %. Los activos van a un grupo propio solo si los pones tú.

Debajo, la **calculadora de aportaciones** reparte el dinero que vayas a meter entre los grupos que se quedarían cortos, en proporción a lo que le falta a cada uno, sin vender nada. Recuerda la última cantidad (`settings.monthly`). Es solo la cuenta: no incluye comisiones ni compras mínimas.

Los **avisos para aportar** (Resumen, y columna «Aviso» de Posiciones) dicen si toca lo normal, x2, x3 o x4 según la caída desde el máximo de 12 meses: 10/15/20 % en lo tranquilo, 20/30/40 % en lo que se mueve más (volatilidad anual desde el 25 %) y 30/45/60 % desde el 45 %. Acciones sueltas y criptos no pasan de x2. Si el grupo pesa 5 puntos o una cuarta parte más de lo que quieres, «No aportes». Las reglas están en `js/plan.js` (`FALLS`, `pace`, `dip`, `tooHeavy`).

**Tu meta mes a mes (DCA)**: escribes cuánto quieres tener invertido y para qué día, y dice el tiempo que queda y cuánto aportar cada mes (`settings.goal`, `Plan.toGoal`). Parte del capital invertido de hoy (el coste de lo que tienes), sin suponer ninguna rentabilidad. Cuenta una aportación por mes natural, desde este mes (o el siguiente, si marcas que ya has aportado) hasta el mes del día anterior a la fecha.

## Cambiar el nombre de un bróker

En Ajustes → Brókeres, «Cambiar» pone otro nombre en sus activos y operaciones. Si te cambiaste de plataforma, escribe la de antes y el primer día en la nueva: las operaciones anteriores quedan con la de antes, igual que los activos con los que no hayas vuelto a operar desde entonces.

Lo ganado se reparte por el bróker de cada venta, así que un mismo activo puede tener una parte en cada uno (`FIFO.opBrokers`). Solo se separa si en cada bróker se vendió lo que se había comprado en él; si moviste monedas de uno a otro sin vender, todo cuenta en el bróker del activo. Para Hacienda no cambia nada: el FIFO junta todas tus cuentas.

## Qué brókeres cuentan en la ganancia general

En Ajustes, «Ganancia general: qué brókeres cuentan» enseña lo ganado o perdido en cada bróker desde el principio y deja quitar los que no quieras sumar (`settings.offBrokers`). Cambia las cifras generales de Resumen (valor, invertido, comisiones, evolución y ganado por año), con un aviso de lo que falta. No cambia los pesos, la calculadora de aportaciones, los avisos ni las demás pestañas: Hacienda cuenta todas tus cuentas juntas. Un bróker nuevo cuenta mientras no lo quites.

## Informe para la Renta

En Fiscalidad, «Informe para la Renta» ordena las ventas y los dividendos del año como los pide el modelo 100, con el importe de cada casilla y un anexo con cada venta. Se puede guardar en PDF. Las casillas son las de la Renta 2025 (Orden HAC/277/2026, BOE de 27/03/2026) y están en `viewRenta`, en `js/app.js`: si Hacienda las cambia, hay que actualizarlas ahí.

## Seguridad

- Cifrado AES-256-GCM; la clave se deriva de tu contraseña con PBKDF2-SHA256 (600.000 iteraciones). Todo ocurre en tu navegador.
- **Si olvidas la contraseña no hay forma de recuperar los datos.** Usa una que recuerdes o guárdala en tu gestor de contraseñas.
- `acceso.json` es público: contiene la dirección de tu repositorio privado y su llave, cifradas con tu contraseña. Alguien podría descargarlo y probar contraseñas sin límite, así que **la fuerza de tu contraseña es lo que lo protege**. Si sospechas algo, borra la llave en GitHub (Settings → Personal access tokens) y deja de servir al momento.
- Las únicas llamadas externas son: el tipo de cambio del BCE (solo se envía la fecha y la divisa) y GitHub si lo configuras.

## Formato del CSV

Descarga la plantilla en **Ajustes → Excel / CSV → Descargar plantilla**. Columnas:

| Columna | Obligatoria | Notas |
|---|---|---|
| `fecha` | sí | `dd/mm/aaaa` o `aaaa-mm-dd` |
| `ticker` | sí | Si no existe, se crea el activo |
| `tipo` | sí | `compra`, `venta`, `dividendo`, `split`, `traspaso` o `ajuste` |
| `tipo_activo` | no | `Acción`, `ETF`, `ETC`, `Fondo`, `Cripto`, `REIT/SOCIMI` u `Otro` |
| `cantidad`, `precio` | compra/venta | Precio en la divisa del activo |
| `divisa` | no | `EUR` por defecto |
| `tipo_cambio` | no | Divisa por 1 € (p. ej. 1,0850). Vacío → BCE de esa fecha |
| `comision`, `impuestos` | no | **En euros** |
| `importe` | dividendo | Bruto en la divisa del activo |
| `retencion_origen` | no | En la divisa del activo |
| `retencion_es` | no | En euros |
| `ratio` | split | 4 = split 4×1, 0,1 = contrasplit 1×10 |
| `comision_especie` | no | Comisión cobrada en unidades del propio activo (cripto) |
| `destino`, `cantidad_destino`, `fecha_destino` | traspaso | Fondo que recibe, participaciones recibidas y fecha de entrada. `cantidad` = participaciones que salen; `importe` = valor (informativo) |
| `cantidad` (ajuste) | ajuste | Negativa para restar unidades sin venta (comisión de red); positiva para sumar, con su coste en `importe` |
| `precio_actual` | no | Último precio conocido; se guarda en el activo |
| `nombre`, `isin`, `broker`, `notas` | no | |

Volver a importar el mismo fichero no duplica operaciones (se detectan por fecha, ticker, tipo, cantidad y precio).

## Supuestos del cálculo fiscal

- FIFO por valor (todas tus cuentas/brókers juntos), como exige Hacienda para valores homogéneos.
- Valor de adquisición = importe en € + comisiones + impuestos de la compra. Valor de transmisión = importe en € − comisiones − impuestos de la venta.
- Regla de los dos meses solo para valores cotizados (acciones, ETF, ETC). No se aplica a cripto ni a fondos.
- **ETC** (oro, materias primas): al ser valores de deuda, su venta es rendimiento del capital mobiliario (consulta V0267-25 de la DGT), no ganancia patrimonial. Entre los dos tipos de renta solo se compensan pérdidas hasta el 25 %.
- **Traspasos entre fondos** (art. 94 LIRPF): no tributan; las participaciones nuevas heredan el coste y las fechas originales.
- **Cripto**: cada venta o permuta (cripto→cripto) tributa. La comisión en especie de la compra forma parte del coste; las comisiones de red al mover monedas entre tus wallets se registran como `ajuste` (no son venta y el coste se reparte entre lo que queda).
- No incluye: derechos de suscripción, opciones/derivados, staking, intereses de cuentas, ni el resto de tu declaración. Es una **estimación**: contrasta con el informe fiscal de tu bróker.

## Mantenimiento

Sin dependencias ni compilación. Para cambiar algo, edita los ficheros y súbelos:

| Fichero | Contenido |
|---|---|
| `js/fifo.js` | Motor FIFO, regla de 2 meses, tramos y compensaciones (si cambian los tramos, edita `brackets()`) |
| `js/vault.js` | Cifrado, almacenamiento, GitHub y tipos de cambio BCE |
| `js/csv.js` | Importación/exportación CSV |
| `js/evolution.js` | Valor de cada día, comparación con el fondo mundial y rentabilidad |
| `js/plan.js` | Calculadora de aportaciones |
| `js/charts.js` | Gráficos SVG |
| `js/app.js` | Interfaz |
| `css/styles.css` | Estilos y temas |
| `tests.html` | Pruebas: ábrelo tras cualquier cambio en el motor |
