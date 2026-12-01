# Aprendizajes

Notas para el próximo video. Se actualiza al terminar cada uno.

## Entorno (nube de Claude Code)

- YouTube está bloqueado por la red: `yt-dlp` no puede bajar referencias. Para estudiar un estilo, pasar capturas.
- HyperFrames funciona sin GPU: ~1.5 s de render por segundo de video en calidad borrador (3:38 ≈ 5 min).
- Voz sintética local con Kokoro (`kokoro-onnx`): voces en español `ef_dora` (mujer), `em_alex`, `em_santa` (hombres). Generar una pista por línea para controlar los tiempos.
- Los archivos de render (`renders/`) no van a git: son grandes. Lo que sí va: guion, brief, scripts y voz.

## Preferencias de quien dirige

- Historias propias, mezclando sensaciones de películas que le gustan (no personajes copiados).
- Le gustan los sacrificios y los finales emotivos.
- Video largo horizontal para YouTube, no solo Shorts.
- Narrador: voz **Alex**. Apertura que adelanta el sacrificio. Paleta **selva bioluminiscente**.
- Siluetas "a veces": en los momentos de decisión y pérdida.

## Reglas técnicas

- Personajes oscuros sobre fondo oscuro desaparecen: en escenas a color, siempre luz de borde.
- No animar `letterSpacing` (tiembla al renderizar): animar opacidad, escala y posición.
- Trazos que se "dibujan": `stroke-dasharray: 1 1.2` y `stroke-dashoffset: 1.1` con `pathLength="1"`, si no queda un punto visible.
- Revisar con `hyperframes snapshot` una imagen por escena antes de renderizar todo.

## Lo que pidió tras el borrador 1

- **Sin silencios largos.** Pausas entre frases de 0.3 s, "(pausa)" de máximo 0.9 s, colas de escena de 0.5 s. El video pasó de 3:38 a 3:04 sin cortar texto.
- **Mejores dibujos.** Funcionó: extremidades con grosor que se afina, ropa y pelo; helechos, hongos, corteza y niebla en la selva; rayos de luz en las siluetas.
- **Música y efectos.** La red bloquea bibliotecas de sonido: se sintetiza todo con código (`tools/sonido.py`). Sin problemas de licencia.

## Reglas de dibujo aprendidas

- Un contorno de frente con pelo pegado a la cabeza parece un casco: para primeros planos, usar **perfil** (nariz, labios, barbilla).
- Una cola en V vertical hace que cualquier criatura parezca pez: para ballenas, cola fina y horizontal y cuerpo largo.
- Mechones cortos todos iguales parecen un erizo: variar longitudes y peinarlos hacia un lado.
- La música debe bajar ~8–9 dB bajo la voz (ducking automático por los tiempos de cada frase).
