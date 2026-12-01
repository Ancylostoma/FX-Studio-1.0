# Brief — El mapa que respira

Receta completa para construir el video sin preguntar nada. La historia y el texto exacto de la narración están en `guion.md`; este documento dice **cómo se ve, cómo se mueve y cómo suena**.

## Entrega

| | |
|---|---|
| Plataforma | YouTube, video normal (no Short) |
| Formato | Horizontal 1920×1080, 30 fps, MP4 H.264 + AAC |
| Duración | ~3:30 (manda la narración, no se rellena) |
| Apertura | **A** — "Para salvar a su familia, Lira tuvo que dar su brazo…" |
| Proyecto | `el-mapa-que-respira/` (HyperFrames). `tools/voz.py` genera la voz, `tools/build.py` genera `index.html` a partir de la voz y las escenas |

## Voz

- Narrador: Kokoro `em_alex`, español, velocidad 0.92, pausa entre oraciones 0.45 s. Una pista por línea del guion (`voz/eNN_k.wav`), con la duración real medida.
- Kael **no habla**: sus dos frases son texto en pantalla (Cormorant Garamond itálica, centrado en el tercio inferior, aparece palabra a palabra, permanece ≥3 s).
- La voz manda el tiempo: cada escena dura lo que dura su narración + 0.8 s de entrada + ~1.2 s de respiro al final. `(pausa)` en el guion = 1.6 s de silencio.

## Look: selva bioluminiscente

Noche permanente. Toda la luz sale de los seres vivos: si algo brilla, está vivo. Por eso la Ceniza no "oscurece": **apaga el brillo y vuelve gris**.

| Uso | Color |
|---|---|
| Cielo/fondo profundo | `#030914` → `#0a2230` |
| Troncos lejanos / cercanos | `#0b2a2e` / `#06161a` |
| Bioluminiscencia principal | turquesa `#3ef2d0`, cian `#5fd4ff` |
| Bioluminiscencia secundaria | violeta `#9b5cff`, magenta `#e36bff` |
| Tatuaje-mapa | cian casi blanco `#c8fff6` con halo `#3ef2d0` |
| Ceniza Callada | `#8a8f96`, `#c9ccd1`; cristal `#e4edf3` translúcido |
| Sangre | rojo `#ff3b4f` — **único rojo de toda la película** |
| Silueta | negro azulado `#020408` sobre contraluz turquesa→violeta |

Tipografía: títulos en **Cinzel** (mayúsculas, espaciado amplio, halo suave). Texto de Kael en **Cormorant Garamond** itálica. Fuentes locales en `assets/fonts/`.

## Tres modos de escena

- **[COLOR]** — selva en capas con parallax (troncos, lianas con puntos de luz, esporas flotando), Vélidos con anillos de canto visibles (ondas que se expanden). Personajes en tono oscuro con borde de luz.
- **[SILUETA]** — teatro de sombras: un solo fondo de contraluz intenso, figuras negras recortadas, casi sin detalle. Se usa en los momentos de decisión y pérdida. Lo único que brilla sobre la silueta es el tatuaje.
- **[GRIS]** — la escena a color pierde saturación hasta gris; los anillos de canto se detienen; esporas grises caen.

## Personajes (siluetas estilizadas)

- **Lira:** delgada, pelo largo suelto que se mueve, descalza. Tatuaje en el brazo derecho: líneas que se ramifican como ríos, con nodos que laten. Tras la Parte I, **no tiene brazo derecho** en ninguna escena.
- **Kael:** misma altura, pelo corto despeinado, chaqueta de cuello alto. Tatuaje en el pecho: la misma red, completa, con el centro sobre el corazón.
- **Vélidos:** ballenas-medusa: campana alargada translúcida, tentáculos largos que ondulan. Se mueven lento. Cantan con anillos de luz.

## Movimiento

- Lento y flotante. Nada entra de golpe salvo el corte del brazo (Esc 8) y la entrada de Kael (Esc 9).
- Cada escena: empuje de cámara suave (escala 1 → 1.05) y parallax horizontal entre capas.
- Transiciones: fundido cruzado de 0.8 s entre escenas. Excepciones: Esc 8 corta a negro + destello blanco; Esc 18 termina en blanco total que se abre al amanecer de Esc 19.
- Esc 4: la música se corta y hay 2 s de silencio total antes de "Un día, la selva dejó de cantar".

## Sonido (paso 6)

Música ambiental suave (pads, sin percusión épica), efectos en: canto de Vélidos (Esc 1, 3, 6, 13, 19), silencio súbito (Esc 4), cristal roto (Esc 8), latido (Esc 16, 20). La voz siempre por encima. Fuente y licencia de cada sonido en `sonidos.md`.

## Plan escena por escena

| Esc | Modo | Qué se ve | Momento clave |
|---|---|---|---|
| 0 | SILUETA | Lira con el brazo extendido sobre contraluz; el tatuaje se enciende de hombro a mano | Título "EL MAPA QUE RESPIRA" al final |
| 1 | COLOR | Plano bajo de troncos infinitos; Vélidos cruzan arriba cantando | Parallax amplio |
| 2 | COLOR | Nave estrellada cubierta de musgo luminoso, cápsula abierta | Un Vélido baja hacia la cápsula |
| 3 | COLOR | Lira salta entre ramas, un Vélido la sostiene; primer plano del tatuaje | El tatuaje cambia de forma |
| 4 | COLOR→GRIS | Selva viva → silencio → mancha gris avanza | Anillos de canto se congelan |
| 5 | SILUETA | Los dos Vélidos que la criaron se vuelven de cristal | Sus anillos se apagan uno a uno |
| 6 | COLOR | El Vélido viejo toca el brazo; el tatuaje traza un camino hacia arriba | El camino sube fuera de cuadro |
| 7 | SILUETA | Cima del árbol, grieta cerrada en el cielo | Grieta late |
| 8 | SILUETA | Lira levanta el cuchillo → negro → cristal roto → blanco | La grieta se abre |
| 9 | COLOR | Grieta abierta, luz azul fría; una figura cae | Entrada rápida |
| 10 | COLOR | Kael de pie, tatuaje del pecho completo | El tatuaje de Kael se enciende |
| 11 | GRIS | Ciudad de cristal gris del mundo de Kael | Todo quieto, solo ceniza cayendo |
| 12 | COLOR | Kael frente a los Vélidos enfermos; corte en la palma | Texto: "Déjame intentarlo." |
| 13 | GRIS→COLOR | Gotas rojas sobre cristal → el color vuelve en ondas circulares | Vuelve un anillo de canto |
| 14 | SILUETA | La grieta sigue abierta, copos grises la cruzan | Amenaza |
| 15 | COLOR→GRIS | Tormenta de ceniza sobre la selva | Saturación se va |
| 16 | SILUETA | Los dos frente a la grieta; el pecho de Kael late | Latido visual |
| 17 | SILUETA | Kael toma la mano izquierda de Lira | Texto: "Yo ya perdí un mundo. No voy a ver caer otro." |
| 18 | SILUETA→BLANCO | Kael camina a la luz y se deshace en las líneas del mapa | Blanco total |
| 19 | COLOR | Amanecer bioluminiscente, Vélidos cantan | Color máximo de toda la película |
| 20 | COLOR | Hombro de Lira; nace un tatuaje con forma de corazón que late | Silencio, un latido, título final |

## Reglas de calidad

- Nada importante en el 10 % inferior derecho (botones/controles del reproductor).
- Texto en pantalla ≥ 48 px, contraste alto, nunca sobre zonas brillantes.
- Nada de `Math.random()` en el navegador: las posiciones "aleatorias" se fijan al generar el HTML.
- Revisar con `npx hyperframes snapshot` cada escena antes de renderizar entero.
