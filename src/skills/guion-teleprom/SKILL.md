---
name: guion-teleprom
description: Convierte un guion ya escrito en un guion con musicalidad para la app TeleProm (emoción por secciones, flechas ▲▼►▲▲ de voz que sube o baja, palabra que se apoya, pausas), sin cambiar ni una palabra del texto, y lo entrega en HTML listo para el teleprompter. Úsalo con «ponle musicalidad a este guion», «prepáralo para TeleProm», «pásalo al teleprompter» o «hazme el guion para grabar».
---

# Guion con musicalidad para TeleProm

Un guion plano se lee plano. Este skill lo convierte en una partitura: dónde sube la voz, dónde baja, qué palabra se apoya y cuánto se respira. La técnica es de Jordi Querol (2026-12-18). La app TeleProm lee el resultado y lo mueve con la voz, a ritmo de karaoke o a velocidad fija.

## Regla de oro

El texto no se reescribe. Ni una coma. Este skill solo decide cómo suena y cómo se ve. Si el texto necesita cambios, se avisa a la persona y eso es otro trabajo.

## Paso 0 · La emoción (antes de marcar nada)

Pregunta, en una sola vez: 1) para qué es la pieza, 2) quién la escucha, 3) qué quieres que sienta al terminar. Si el motivo y la intención ya se entienden, no preguntes a ciegas: propón un arco emocional por secciones y pide un sí o un cambio. Nunca asumas la emoción en silencio, y di en qué te basas (propósito, público, momento de la pieza).

Emociones disponibles: CURIOSIDAD, CERCANÍA, CONVICCIÓN, CLARIDAD, COMPLICIDAD, CALIDEZ, ILUSIÓN, EMPATÍA, URGENCIA, SERENIDAD. TeleProm le da a cada una su color y ajusta el ritmo del karaoke: la convicción va firme y con pausas largas; la claridad y la ilusión, ágiles; la calidez y la serenidad, lentas.

Cada sección lleva encima una línea `## EMOCIÓN 1-3 | indicación de ritmo y gesto` (intensidad 1 suave, 2 media, 3 fuerte). Vale hasta la siguiente línea `##`. La emoción solo cambia entre párrafos.

## Paso 1 · Partir en líneas

Una frase o trozo de frase por línea, como se diría de una vez sin coger aire: entre 3 y 10 palabras. Se corta en las comas, los puntos y antes de «y», «pero», «que» cuando la frase es larga. Una línea en blanco separa párrafos. No se cambia ninguna palabra, ni el orden, ni la puntuación.

## Paso 2 · Marcar (archivo intermedio `.md`)

Cada línea: `<flecha> <barras> texto con *palabra apoyada*`.

```
## CERCANÍA 2 | calma, sonriendo, de tú a tú
► // Para quien *no me conozca*:
▼ // soy *Jordi Pàmies*.

▲ / Llevo *quince años* acompañando a personas y empresas
▼ // en su *transformación digital*.
```

El código:

- `▲` la voz sube: suspense, lista, frase que continúa.
- `▼` la voz baja y cierra.
- `►` sostener, sin bajar del todo: dos puntos, anticipo, frase puente.
- `▲▲` pico, más energía: el giro, la promesa, la despedida.
- `*palabra*` la palabra o dos que se apoyan. Una o dos por línea; nunca artículos ni preposiciones.
- Pausa al final de la línea: `/` corta, `//` larga. La última línea de cada párrafo respira más: el script le pone la pausa de cambio de párrafo.

Criterios para las flechas:

- Punto final que cierra idea: `▼ //`.
- Coma o línea que sigue: `▲ /`. En las enumeraciones, todas `▲ /` y la última `▼ //`.
- Pregunta: `▲ //`. Dos puntos: `► //`.
- Como mucho un `▲▲` cada 8 o 10 líneas, solo donde de verdad se levantaría la voz.
- La emoción guía las flechas: la convicción baja firme; el entusiasmo sube más; la calidez va lenta. Voz cálida primero, directa después. Ante la duda, `▼` o `▲` normales: no exageres.

## Paso 3 · Generar el HTML

Guarda el original tal cual en `ORIGINAL.txt`, el marcado en `MARCADO.md`, y ejecuta el script de esta carpeta:

```
python3 teleprom.py MARCADO.md ORIGINAL.txt -o "AAAA-MM-DD - Título del guion.html" --titulo "Título del guion"
```

El script comprueba palabra por palabra que el texto es idéntico al original. Si no lo es, no escribe nada y dice dónde está la diferencia: corrige el marcado, nunca el original.

Si no puedes ejecutar el script, escribe el HTML a mano con esta forma exacta (es todo lo que TeleProm necesita):

```html
<!doctype html>
<html lang="es">
<head><meta charset="utf-8"><title>Título del guion</title></head>
<body>
<section data-emotion="cercania" data-intensity="2" data-note="calma, sonriendo, de tú a tú">
  <p data-arrow="hold" data-pause="2">Para quien <b>no me conozca</b>:</p>
  <p data-arrow="down" data-pause="3">soy <b>Jordi Pàmies</b>.</p>
</section>
</body>
</html>
```

- `data-emotion`: el nombre en minúsculas y sin acentos (`cercania`, `conviccion`, `ilusion`, `empatia`…).
- `data-arrow`: `up` (▲), `down` (▼), `hold` (►), `peak` (▲▲).
- `data-pause`: `1` corta, `2` larga, `3` final de párrafo.
- `<b>`: la palabra que se apoya.

TeleProm también abre el `.md` marcado directamente, y cualquier TXT, PDF o Word sin marcas; pero el HTML es el formato de producción.

## Cierre

Di: dónde está el HTML (ruta completa), cuántas secciones y líneas tiene, que el texto es idéntico al original (comprobado por el script, o «sin comprobar» si no se pudo ejecutar) y qué emoción lleva cada sección. Recuerda guardarlo en una de las carpetas de guiones de TeleProm.
