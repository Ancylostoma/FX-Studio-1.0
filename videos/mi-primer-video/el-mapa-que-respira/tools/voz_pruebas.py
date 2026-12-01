"""Genera 4 versiones del mismo fragmento con la voz de Alex para comparar de oído.

A · actual              velocidad 0.92, pausa entre oraciones 0.45 s, sin procesar
B · fluida              velocidad 1.0, pausas cortas, lectura continua + procesado de estudio
C · fluida + puntuación  B, pero uniendo frases cortas con comas y puntos suspensivos
D · cálida              C con la voz mezclada 75 % Alex / 25 % Santa (más grave y cálida)

Procesado de estudio: graves cálidos, menos agudos ásperos, de-esser, compresión suave
y una sala muy corta para que la voz no suene "pegada" sobre la música.
Salida: ../voz/pruebas/*.mp3
"""
import subprocess
from pathlib import Path

import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro

RAIZ = Path(__file__).resolve().parent.parent
OUT = RAIZ.parent / "voz/pruebas"
CACHE = Path.home() / ".cache/hyperframes/tts"

ORIGINAL = ("Hace dieciséis años, una nave cayó entre esas ramas. Nadie sobrevivió. Nadie, excepto un bebé. "
            "Del otro lado no había oro. No había cura. Había un chico. "
            "Una gota. Luego otra. Y por primera vez en semanas, la selva volvió a cantar.")
FLUIDO = ("Hace dieciséis años, una nave cayó entre esas ramas. Nadie sobrevivió… nadie, excepto un bebé. "
          "Del otro lado no había oro, no había cura… había un chico. "
          "Una gota, luego otra… y por primera vez en semanas, la selva volvió a cantar.")

PROCESADO = ("highpass=f=70,equalizer=f=170:t=q:w=1:g=2.5,equalizer=f=3300:t=q:w=1.2:g=-2.5,"
             "deesser=i=0.35,acompressor=threshold=-21dB:ratio=2.4:attack=8:release=160:makeup=2,"
             "aecho=0.9:0.7:23|41:0.07|0.04,alimiter=limit=0.89")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    tts = Kokoro(str(CACHE / "models/kokoro-v1.0.onnx"), str(CACHE / "voices/voices-v1.0.bin"))
    alex = tts.get_voice_style("em_alex")
    santa = tts.get_voice_style("em_santa")
    mezcla = alex * .75 + santa * .25
    versiones = {
        "A_actual": dict(texto=ORIGINAL, voz="em_alex", speed=.92, sentence_pause=.45, procesar=False),
        "B_fluida": dict(texto=ORIGINAL, voz="em_alex", speed=1.0, sentence_pause=.22, procesar=True),
        "C_fluida_puntuacion": dict(texto=FLUIDO, voz="em_alex", speed=1.0, sentence_pause=.22, procesar=True),
        "D_calida": dict(texto=FLUIDO, voz=mezcla, speed=.98, sentence_pause=.22, procesar=True),
    }
    for nombre, v in versiones.items():
        audio, sr = tts.create(v["texto"], voice=v["voz"], speed=v["speed"], lang="es",
                               sentence_pause=v["sentence_pause"], clause_pause=.08)
        wav = OUT / f"{nombre}.wav"
        sf.write(wav, audio, sr)
        filtros = PROCESADO if v["procesar"] else "anull"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(wav), "-af", filtros, "-codec:a", "libmp3lame", "-q:a", "3",
                        str(OUT / f"{nombre}.mp3")], check=True)
        wav.unlink()
        print(f"{nombre}: {len(audio) / sr:.1f}s")


if __name__ == "__main__":
    main()
