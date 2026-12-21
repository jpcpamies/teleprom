<p align="center">
  <img src="docs/icon.png" width="160" alt="Icono de TeleProm">
</p>

<h1 align="center">TeleProm</h1>

<p align="center">
  Un teleprompter que funciona como un karaoke.<br>
  El guion es una partitura: dice qué leer, y también cómo decirlo.
</p>

<p align="center">
  <a href="../../releases/latest"><b>⬇︎ Descargar la última versión</b></a>
</p>

---

## Qué es

TeleProm es una app de Mac para grabar vídeo leyendo un guion sin que parezca leído. Muestra el texto con su **musicalidad**: dónde sube y baja la voz, qué palabra se apoya, dónde se respira y con qué emoción se dice cada parte. Y mueve el texto de tres maneras: siguiendo tu voz, marcándote el ritmo como un karaoke o a velocidad fija.

Idea de Jordi Querol y Jordi Pàmies. La técnica de musicalidad del texto es de Jordi Querol.

<p align="center">
  <img src="docs/teleprompter.png" width="760" alt="Teleprompter con un guion marcado">
</p>

## Biblioteca

<p align="center">
  <img src="docs/biblioteca.png" width="760" alt="Biblioteca de guiones">
</p>

- **Carpetas**: añade una o varias carpetas donde guardas los guiones. TeleProm las lee; nunca modifica ni mueve tus archivos.
- **Textos sueltos**: con el botón **+** (o ⌘N) pegas o escribes un texto cualquiera. Se guarda en «Mis textos», dentro de la app.
- **Formatos**: HTML, Markdown, texto, Word (`.docx`, `.doc`), RTF y PDF. Los chips bajo el buscador filtran por formato.
- **Categorías**: créalas, mueve los guiones con el botón derecho o arrastrándolos, pliégalas y reordénalas. Sin categorías, se ven todos los guiones juntos.
- **Etiquetas** y **Completados**: etiqueta un guion y márcalo como completado cuando ya lo hayas grabado.
- **Buscador**: ⌘F o `/`.

Las categorías, etiquetas y ajustes se guardan en `~/Library/Application Support/TeleProm/library.json` (con una copia de seguridad en cada arranque).

## Teleprompter

Todo se controla desde el dock inferior, que aparece al bajar el cursor y se esconde al grabar.

<p align="center">
  <img src="docs/dock.png" width="760" alt="Dock del teleprompter">
</p>

| Bloque | Opciones |
| --- | --- |
| Movimiento | **Voz**: el texto avanza cuando lo dices y te espera si improvisas. **Karaoke**: la app marca el ritmo palabra a palabra, más lento en las palabras apoyadas y en las emociones calmadas. **Fija**: velocidad constante en líneas por minuto, con pasos de 0,1. |
| Al leer | **Marcar palabras** ilumina lo ya dicho (voz y karaoke). **Melodía**: las palabras suben y bajan con la voz; apagada, las líneas van rectas y conservan flechas y pausas. **Marcas** muestra u oculta flechas, pausas y emociones. |
| Tamaño | De 20 a 100 %. Al 100 % la línea más larga ocupa todo el ancho de la ventana. En un guion con musicalidad los saltos de línea no cambian nunca. |
| Línea de lectura | Arriba, en medio o abajo. |
| Alineación | Izquierda, centro o derecha, cuando el texto no ocupa todo el ancho. |
| Color | Contraste (negro), Pastel (lila claro) y Papel (blanco cálido). |
| Metrónomo | Pulso visual abajo a la derecha, con clic opcional. |
| Pantalla | Espejo y pantalla completa. |

Los valores de partida se eligen en **Ajustes** (los tres puntos, arriba a la derecha). Lo que cambies en el dock vale para esa sesión; desde el menú del teleprompter puedes guardarlo como predeterminado.

Atajos: `Espacio` reproducir o pausar · `↑ ↓` ritmo · `← →` línea anterior o siguiente · `+ −` tamaño · `1 2 3` voz, karaoke, fija · `H` marcar palabras · `M` metrónomo · `F` pantalla completa · `R` reiniciar · `Esc` salir de la pantalla completa o volver a la biblioteca.

## Guiones con musicalidad

| Marca | Significado |
| --- | --- |
| ▲ | la voz sube |
| ▼ | la voz baja y cierra |
| ► | sostener |
| ▲▲ | pico, más energía |
| **negrita** | palabra que se apoya |
| `/` `//` `///` | pausa corta, larga, cambio de párrafo |
| `◆ EMOCIÓN ●●○ · nota ◆` | emoción e intensidad de la sección |

TeleProm entiende estas marcas en HTML, Markdown, texto (con las palabras apoyadas en MAYÚSCULAS), Word y RTF. Un texto sin marcas también se puede leer: se muestra tal cual.

### Adaptar un guion con Claude, de un toque

Abre un guion sin marcas (texto, Markdown, Word, RTF, PDF o un texto pegado con **+**) y pulsa **Adaptar**, arriba a la derecha del teleprompter. También está en la biblioteca: botón derecho sobre el guion › **Adaptar con Claude**. Claude aplica el skill `guion-teleprom`: decide la emoción de cada sección, dónde sube y baja la voz, las pausas y las palabras que se apoyan.

- **El texto no cambia.** TeleProm coloca las marcas de Claude sobre las palabras originales y, si el texto de Claude no coincide letra por letra con el tuyo, no guarda nada.
- **El original no se toca.** La versión adaptada se guarda como un archivo nuevo junto al original (`Nombre - TeleProm.html`) y se abre en el teleprompter.
- **Sin claves.** TeleProm usa el [Claude Code](https://claude.com/claude-code) que tengas instalado en el Mac, con tu sesión y tu plan de Claude: no pide ni guarda contraseñas ni claves. Si falta Claude Code o la sesión, la app lo dice y te lleva a instalarlo o a iniciar sesión. El estado se ve en **Ajustes › Claude**.
- A Claude solo se le envía el texto del guion que adaptas.

### Crear los guiones con un asistente de IA

En **Ajustes → Skills** se descarga el skill `guion-teleprom`. Con él, un asistente (Claude u otro) convierte cualquier texto en un guion con musicalidad **sin cambiar ni una palabra**: el script que lo acompaña comprueba palabra por palabra que el texto es idéntico al original antes de escribir el HTML.

En `samples/` hay un mismo guion de ejemplo en cada formato.

## Permisos

El modo **Voz** necesita acceso al micrófono y al reconocimiento de voz. El reconocimiento se hace en el propio Mac cuando el idioma lo permite. Karaoke y velocidad fija no necesitan ningún permiso.

La primera vez que abres TeleProm, una guía de cuatro pasos te lleva por esos permisos: muestra su estado en vivo y, si alguno está desactivado, el botón **Abrir ajustes** abre directamente la lista correcta de Ajustes del Sistema, con una ilustración de qué activar. Se puede repetir desde **Ajustes › Voz y metrónomo › Revisar**.

## Requisitos

- macOS 10.15 Catalina o posterior.
- Mac con Apple silicon o Intel.
- Para «Adaptar» con Claude: [Claude Code](https://claude.com/claude-code) instalado y con la sesión iniciada. El resto de la app funciona sin él.

## Instalación

1. Descarga `TeleProm-<versión>.dmg` desde [Releases](../../releases/latest).
2. Ábrelo con doble clic: aparece una ventana con TeleProm, una flecha y la carpeta Aplicaciones.
3. Arrastra **TeleProm** sobre **Aplicaciones**.
4. Expulsa el disco «TeleProm» y abre la app desde Aplicaciones. La primera vez, macOS te avisará de que no puede verificarla (ver abajo).

### Primera apertura: aviso de macOS

La propia imagen de disco lo explica: la ventana de instalación muestra los tres pasos y el archivo **Primeros pasos** incluye un botón que abre Ajustes del Sistema en el sitio correcto.

TeleProm todavía no está firmada con un certificado de desarrollador de Apple, así que macOS la bloquea la primera vez. Para abrirla:

1. Intenta abrir TeleProm y cierra el aviso con **Aceptar**. No pulses «Trasladar a la papelera»: eso borra la app recién instalada.
2. Ve a **Ajustes del Sistema › Privacidad y seguridad**.
3. Baja hasta el mensaje sobre «TeleProm» y pulsa **Abrir igualmente**.
4. Confirma con tu contraseña. A partir de ahí se abre con normalidad.

En macOS 14 o anterior es más corto: clic derecho sobre TeleProm en Aplicaciones, **Abrir**, y otra vez **Abrir** en el aviso.

## Novedades

Consulta el [registro de cambios](CHANGELOG.md).

## Compilar

Solo hacen falta las Command Line Tools de Xcode.

```bash
scripts/build.sh
```

Compila, firma e instala `/Applications/TeleProm.app`. Para la imagen de disco universal lista para publicar (`dist/TeleProm-<versión>.dmg`):

```bash
scripts/release.sh
```

### Desarrollo

Toda la interfaz es una web local (`src/web`) dentro de un `WKWebView`; `src/main.swift` es la carcasa nativa (archivos, conversión de Word/RTF/PDF, reconocimiento de voz, llamada a `claude`). La web también se puede abrir en un navegador con datos de prueba:

```bash
python3 -m http.server 8765
```

y después `http://localhost:8765/src/web/index.html`. En el navegador, «Adaptar» lo responde un Claude simulado.

Para probar «Adaptar» en la app sin cuenta de Claude, `scripts/fake-claude` hace de `claude` (la variable `FAKE_CLAUDE` simula sesión cerrada, errores o un texto cambiado):

```bash
TELEPROM_CLAUDE_BIN="$PWD/scripts/fake-claude" /Applications/TeleProm.app/Contents/MacOS/TeleProm
```

TeleProm no es un producto de Anthropic ni está avalado por ella.
