# Sonidos — El mapa que respira

**Fuente de todos los sonidos:** síntesis propia con código (`el-mapa-que-respira/tools/sonido.py`): osciladores, ruido filtrado y reverberación generada. No se usó ninguna grabación, muestra ni pista de terceros.

**Licencia:** obra original de este proyecto. Se puede usar en videos monetizados sin atribución ni pago. Para regenerarla: `python3 tools/build.py && python3 tools/sonido.py`.

**Voz:** narrador sintético Kokoro-82M (voz `em_alex`), modelo de código abierto con licencia Apache 2.0, ejecutado localmente con `tools/voz.py`.

## Música (por secciones)

| Sección | Escenas | Qué suena |
|---|---|---|
| A · Selva viva | 0–4 | Pad cálido en Re menor (Dm9, B♭maj7, Fmaj7, C) + campanas pentatónicas. **Se corta en seco** antes de "la selva dejó de cantar". |
| B · La Ceniza | 4–8 | Dron grave (Re1 + La1) y un racimo disonante que crece; viento. En la escena 6 entra un pad esperanzado cuando los Vélidos leen el mapa. |
| C · El corte | 8 | Subida de tensión → negro → silencio → vidrio roto + golpe grave + acorde luminoso al abrirse la grieta. |
| D · Misterio | 9–13 | Pad frío y agudo con campanas lejanas. |
| E · El color vuelve | 13–14 | Re mayor que se abre (D, G, A) con campanas. |
| F · Tormenta | 14–16 | Pulso grave, racimo disonante, viento de tormenta. |
| G · Despedida | 16–18 | Pad tierno (Dm, B♭, Gm, A) + coro sintético que crece hasta el blanco. |
| H · Amanecer | 19–20 | Re mayor luminoso, campanas, acorde final largo bajo el título. |

## Efectos

| Efecto | Dónde |
|---|---|
| Canto de Vélido (glissandos tipo ballena) | Escenas 1, 2, 3, 6, 13, 19 |
| Brillo del tatuaje (tintineo suave) | Escenas 0, 3, 6, 10, 20 |
| Cristalización (tintineos agudos) | Escenas 4, 5, 11 |
| Zumbido de la grieta | Escenas 7, 14 |
| Cuchillo (soplo rápido), vidrio roto, golpe grave | Escena 8 |
| Caída de Kael (soplo descendente + golpe) | Escena 9 |
| Gotas de sangre | Escenas 12, 13 |
| Latidos | Escenas 16, 20 |
| Estallido del mapa y soplo al blanco | Escena 18 |

## Mezcla

- La música baja ~8 dB automáticamente cuando habla el narrador (la voz queda ~9 dB por encima).
- Único silencio intencional: ~2 s tras el corte de la música en la escena 4.
