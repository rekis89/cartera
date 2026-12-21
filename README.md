# Cartera FIFO

Inventario de tus inversiones en bolsa con **cálculo FIFO** y **estimación de la Renta española** (base del ahorro).
Es una web estática: sin servidor, sin base de datos, sin cuotas. Tus datos se guardan **cifrados (AES-256)** con tu contraseña.

## Qué hace

- **Posiciones**: acciones vivas, coste medio FIFO, valor de mercado, plusvalía latente y peso de cada posición.
- **Lotes FIFO**: ves de qué compra sale cada venta y qué lotes te quedan.
- **Fiscalidad por año**: ganancias/pérdidas computables, dividendos, retenciones, compensación del 25 %, pérdidas pendientes de años anteriores (4 años), cuota estimada con los tramos de cada año (hasta el 30 % desde 2025) y exportación CSV para la Renta.
- **Regla de los dos meses**: si vendes con pérdidas y recompras el mismo valor en ±2 meses, la pérdida se difiere y se suma al coste de las acciones recompradas.
- **Divisas**: cada operación guarda su tipo de cambio; el botón **BCE** trae el tipo oficial de esa fecha (gratis, sin clave).
- **Simulador**: «¿Cuánto pagaría si vendo?» antes de vender.
- **Splits / contrasplits**, comisiones e impuestos (Tasa Tobin, FTT…) que suman al coste o restan de la venta.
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

El repositorio de la **app** puede ser público: solo contiene el código. **Tus datos nunca están ahí.**
(GitHub Pages en repos privados requiere plan de pago; por eso los datos van aparte, ver abajo.)

## Dónde viven tus datos

| Opción | Cómo | Para qué |
|---|---|---|
| Navegador (por defecto) | Cifrados en el almacenamiento local del navegador | Uso diario en un dispositivo |
| Copia de seguridad | Ajustes → «Descargar copia cifrada» (.json) | Guárdala en tu nube o un USB. Hazla a menudo |
| GitHub (opcional) | Un repositorio **privado** aparte con el fichero cifrado | Usarla en el móvil y el ordenador con los mismos datos |

### Configurar la sincronización con GitHub (opcional)

1. Crea un repositorio **privado** vacío, p. ej. `mis-datos-cartera` (marca «Add a README» para que tenga rama `main`).
2. Crea un token: **GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**
   - *Repository access*: **Only select repositories** → `mis-datos-cartera`
   - *Permissions → Repository permissions → Contents*: **Read and write**
   - Pon caducidad (p. ej. 1 año) y apúntate de renovarlo.
3. En la app: **Ajustes → Sincronizar con GitHub**, rellena usuario, repositorio y token → «Guardar y subir».
4. En otro dispositivo: pantalla inicial → **«Desde GitHub»** con los mismos datos y tu contraseña.

Lo que se sube es el mismo fichero cifrado de la copia de seguridad. El token también va dentro, cifrado.

## Seguridad

- Cifrado AES-256-GCM; la clave se deriva de tu contraseña con PBKDF2-SHA256 (600.000 iteraciones). Todo ocurre en tu navegador.
- **Si olvidas la contraseña no hay forma de recuperar los datos.** Usa una que recuerdes o guárdala en tu gestor de contraseñas.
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
| `js/charts.js` | Gráficos SVG |
| `js/app.js` | Interfaz |
| `css/styles.css` | Estilos y temas |
| `tests.html` | Pruebas: ábrelo tras cualquier cambio en el motor |
