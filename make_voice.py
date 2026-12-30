"""Records the spoken guide from sessions.js with the open Kokoro-82M voice model (Apache 2.0), on this computer.

uv run --python 3.12 --with kokoro-onnx --with soundfile make_voice.py MODEL.onnx VOICES.bin
Needs node and ffmpeg. Run again after changing any spoken line.
"""
import json, os, re, subprocess, sys
import numpy as np, soundfile as sf
from kokoro_onnx import Kokoro
JS = "const S=require('./sessions.js');console.log(JSON.stringify(Object.fromEntries(Object.entries(S).map(([k,s])=>[k,{mode:s.mode,lines:s.build(s.lengths[0]).cues.map(c=>c[1])}]))))"
plan = json.loads(subprocess.check_output(["node", "-e", JS]))
tts, index = Kokoro(sys.argv[1], sys.argv[2]), {}
os.makedirs("voice", exist_ok=True)
for name, s in plan.items():
    sleep = s["mode"] == "sleep"
    for i, line in enumerate(s["lines"]):
        out = []
        for sentence in re.findall(r"[^.]+\.", line):
            x, rate = tts.create(sentence.strip(), voice="bf_emma", speed=0.82 if sleep else 0.95, lang="en-gb")
            out += [x, np.zeros(int(rate * (0.7 if sleep else 0.35)), dtype=np.float32)]
        x = np.concatenate(out[:-1]); x = x / np.abs(x).max() * 0.6
        sf.write("voice/tmp.wav", x, rate)
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", "voice/tmp.wav", "-ac", "1", "-b:a", "56k", f"voice/{name}-{i}.mp3"], check=True)
        index[f"{name}-{i}"] = {"text": line, "seconds": round(len(x) / rate, 2)}
os.remove("voice/tmp.wav")
json.dump(index, open("voice/index.json", "w"), indent=1)
print(len(index), "clips", round(sum(v["seconds"] for v in index.values())), "seconds")
