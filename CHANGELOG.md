# Registro de cambios

## 0.1.6 — 2026-12-27

- Icono nuevo: un guion de cristal que avanza sobre el borde de un planeta. Su dibujo acompaña al nombre en la biblioteca.
- Un guion adaptado con Claude queda adaptado: la biblioteca muestra su versión adaptada en lugar del original, y abrirlo de nuevo la abre directamente, sin volver a pulsar «Adaptar». Si se borra la versión adaptada, el original vuelve tal cual.
- La versión adaptada se guarda en la carpeta «Adaptados con Claude», dentro de la carpeta de guiones del original; un texto pegado con «+» se adapta en la primera carpeta de guiones añadida. Las adaptaciones hechas con la 0.1.4 («Nombre - TeleProm.html») se enlazan solas con su original.
- Marca «Musicalidad» en la biblioteca para cada guion con marcas, también los HTML que ya las tenían, y un filtro «Musicalidad» junto a los formatos.
- Ajustes cambia de sección sin destellos: la ventana se queda quieta y solo cambia el contenido. Lo mismo al pasar de paso en la guía de bienvenida.
- Al abrir TeleProm desde Aplicaciones, el disco de instalación se expulsa solo.
- Modo oscuro: la biblioteca, los ajustes y la guía de bienvenida siguen el aspecto del Mac, también si cambia con la app abierta. El teleprompter conserva sus tres modos de color, que eliges tú.
- Menús más limpios: sin iconos y con todo el texto alineado a la izquierda. El menú TeleProm dice qué versión tienes.

## 0.1.5 — 2026-12-21

- Actualizaciones automáticas: TeleProm busca una versión nueva al abrirse y una vez al día, y la instala con un clic (la descarga, sustituye la app y la vuelve a abrir). También desde TeleProm › Buscar actualizaciones… y Ajustes › Acerca de. Si estás leyendo un guion, el aviso espera a que lo cierres.
- Esta versión hay que instalarla a mano una última vez; las siguientes llegarán solas.
- La ventana se puede arrastrar desde la franja superior (también a otra pantalla), y un doble clic ahí la amplía como en cualquier app de Mac.

## 0.1.4 — 2026-12-21

- Botón «+» en la biblioteca: además de añadir carpetas, permite pegar o escribir un texto cualquiera (también con Archivo › Nuevo texto, ⌘N). Se guarda en «Mis textos», dentro de la app, y se puede mover a la papelera desde su menú.
- «Adaptar» con Claude: en un guion sin marcas (texto, Markdown, Word, RTF, PDF o un texto pegado), un botón en el teleprompter y la opción «Adaptar con Claude» del botón derecho le ponen la musicalidad de un toque, con el skill `guion-teleprom`: emoción por secciones, flechas de voz, pausas y palabras apoyadas.
- El texto adaptado es idéntico al original: la app coloca las marcas de Claude sobre las palabras originales y no guarda nada si el texto no coincide letra por letra. La versión adaptada se guarda como un HTML nuevo junto al original, que no se modifica, y se abre en el teleprompter.
- La conexión usa el Claude Code instalado en el Mac, con la sesión del usuario: TeleProm no pide ni guarda ninguna clave. Ajustes › Claude muestra el estado de la conexión; si falta Claude Code o la sesión, la app lo dice y ofrece instalarlo o iniciar sesión.

## 0.1.3 — 2026-12-21

- Tamaño del texto de 20 a 100 %: al 100 % la línea más larga ocupa todo el ancho de la ventana, y cada valor por debajo se mantiene tal cual.
- Alineación del texto a la izquierda, al centro o a la derecha cuando no ocupa todo el ancho.
- Dock más amplio y ordenado por secciones: movimiento, al leer, texto, aspecto y metrónomo.
- «Melodía» y «Marcas» pasan al dock: con Melodía apagada las líneas van rectas y conservan flechas y pausas.
- El tema intermedio es ahora un pastel lila claro, distinto del oscuro y del blanco.
- Arreglado el menú de los tres puntos, que salía descolocado.
- En pantalla completa, Esc sale de la pantalla completa.
- La imagen de disco explica el aviso de macOS de la primera apertura: tres pasos dibujados en la ventana y un archivo «Primeros pasos» con un botón que abre Ajustes del Sistema.

## 0.1.2 — 2026-12-21

- Guía de primera apertura: explica los permisos de micrófono y de reconocimiento de voz, muestra su estado en vivo y abre directamente la lista correcta de Ajustes del Sistema, con una ilustración de qué activar.
- Si se deniega un permiso al usar el modo Voz, la guía se abre en ese paso. Los permisos también se revisan desde Ajustes › Voz y metrónomo.
- Aviso con acceso directo a Ajustes cuando macOS no deja leer una carpeta de guiones.
- Compatible desde macOS 10.15 Catalina.
- La barra lateral muestra solo el nombre, sin el logo.

## 0.1.1 — 2026-12-21

- Compatible desde macOS 11.3 Big Sur (antes pedía macOS 13).
- La descarga es ahora una imagen de disco (`.dmg`) con la ventana de arrastrar TeleProm a Aplicaciones.
- Compilar la app ya no deja copias que aparecían repetidas en Launchpad y Spotlight.

## 0.1.0 — 2026-12-21

Primera versión.

- Biblioteca: carpetas de guiones, buscador, filtro por formato, categorías (plegar, reordenar, arrastrar), etiquetas y «Completados».
- Lee HTML, Markdown, texto, Word, RTF y PDF. Entiende los guiones con musicalidad (emoción, flechas de voz, palabras apoyadas y pausas) en HTML, Markdown marcado, TXT seguro, Word y RTF.
- Teleprompter con tres formas de mover el texto: voz, karaoke y velocidad fija.
- Marcado de palabras, línea de lectura arriba, en medio o abajo, tamaño del texto sin cambiar los saltos de línea, tres temas de color, metrónomo, espejo, cuenta atrás y pantalla completa.
- Dock inferior que aparece al acercar el cursor; predeterminados en Ajustes y cambios en vivo.
- Skill `guion-teleprom` descargable desde Ajustes para crear los guiones con un asistente de IA.
