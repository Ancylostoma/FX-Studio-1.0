"""Lee ../guion.md, genera una pista de voz por cada línea del narrador
(voz Alex, Kokoro em_alex) y escribe voz/lineas.json con escena, texto,
pausas marcadas y duración real de cada archivo.

Uso: python3 tools/voz.py            (solo genera las líneas que faltan)
     python3 tools/voz.py --todo     (las regenera todas)
"""
import json, re, sys
from pathlib import Path

import soundfile as sf
from kokoro_onnx import Kokoro

RAIZ = Path(__file__).resolve().parent.parent
GUION = RAIZ.parent / "guion.md"
SALIDA = RAIZ / "voz"
CACHE = Path.home() / ".cache/hyperframes/tts"
VOZ, VELOCIDAD = "em_alex", 0.92


def leer_guion():
    texto = GUION.read_text(encoding="utf-8").split("## Tres aperturas")[0]
    escenas, actual = [], None
    for linea in texto.splitlines():
        m = re.match(r"\*\*Esc (\d+) · \[([^\]]+)\]\*\*\s*(.*)", linea)
        if m:
            actual = {"esc": int(m.group(1)), "modo": m.group(2), "descripcion": m.group(3), "lineas": []}
            escenas.append(actual)
            continue
        if actual is None:
            continue
        if linea.startswith("**N:**"):
            actual["lineas"].append({"tipo": "narrador", "texto": linea[6:].strip(), "pausa_antes": 0.0})
        elif linea.startswith("**KAEL**"):
            actual["lineas"].append({"tipo": "kael", "texto": linea.split(":", 1)[1].strip()})
    # Marca la pausa delante de la línea de narrador que sigue a un "(pausa)"
    bloques = texto.split("**Esc ")
    for e, bloque in zip(escenas, bloques[1:]):
        trozos = bloque.split("*(pausa)*")
        if len(trozos) > 1:
            n_antes = sum(t.count("**N:**") for t in trozos[:-1])
            if n_antes < len(e["lineas"]):
                e["lineas"][n_antes]["pausa_antes"] = 1.6
    return escenas


def main():
    rehacer = "--todo" in sys.argv
    escenas = leer_guion()
    tts = Kokoro(str(CACHE / "models/kokoro-v1.0.onnx"), str(CACHE / "voices/voices-v1.0.bin"))
    SALIDA.mkdir(exist_ok=True)
    for e in escenas:
        k = 0
        for ln in e["lineas"]:
            if ln["tipo"] != "narrador":
                continue
            archivo = SALIDA / f"e{e['esc']:02d}_{k}.wav"
            ln["archivo"] = f"voz/{archivo.name}"
            if rehacer or not archivo.exists():
                audio, sr = tts.create(ln["texto"], voice=VOZ, speed=VELOCIDAD, lang="es", sentence_pause=0.45)
                sf.write(archivo, audio, sr)
            info = sf.info(archivo)
            ln["duracion"] = round(info.frames / info.samplerate, 3)
            k += 1
    (SALIDA / "lineas.json").write_text(json.dumps(escenas, ensure_ascii=False, indent=1), encoding="utf-8")
    total = sum(ln.get("duracion", 0) for e in escenas for ln in e["lineas"])
    print(f"{len(escenas)} escenas, {sum(len(e['lineas']) for e in escenas)} líneas, voz total {total:.1f}s")


if __name__ == "__main__":
    main()
