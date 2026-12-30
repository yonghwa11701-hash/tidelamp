"""Records the spoken guide from sessions.js with the open Kokoro-82M voice model (Apache 2.0), on this computer.

uv run --python 3.12 --with kokoro-onnx --with soundfile make_voice.py MODEL.onnx VOICES.bin
Needs node and ffmpeg. Only records lines that are new or changed.
"""
import json, os, re, subprocess, sys
from concurrent.futures import ProcessPoolExecutor

tts = None
# How far to slow the speech, and seconds between sentences. Sleep comes to about 130 words a minute, study to about 150.
PACE = {True: [0.74, 1.0], False: [0.79, 0.6]}

def load(model, voices):
    global tts
    from kokoro_onnx import Kokoro
    tts = Kokoro(model, voices)

def extra_sound(x, rate):
    """Milliseconds of stray voice after the last word: a separate burst following a near-silent dip."""
    import numpy as np
    h = rate // 100
    e = np.array([np.sqrt((x[i:i + h] ** 2).mean()) for i in range(0, len(x) - h + 1, h)]) / np.abs(x).max()
    tail = e[:np.where(e > 0.012)[0][-1] + 1][-45:]
    dips = np.where(tail < 0.02)[0]
    return int((tail[dips[-1] + 1:] > 0.03).sum() * 10) if len(dips) else 0

def record(line):
    import numpy as np, soundfile as sf
    # The model adds stray sounds when asked to speak slowly, so speak at normal speed and slow the audio afterwards.
    target, pause = PACE[line["sleep"]]
    name, tmp, parts, worst = line["name"], f"voice/{line['name']}.tmp.wav", [], 0
    for sentence in re.findall(r"[^.?]+[.?]", line["text"]):
        best = None
        for speed in (0.95, 1.0, 0.92, 1.05, 0.98):
            x, rate = tts.create(sentence.strip(), voice="bf_emma", speed=speed, lang="en-gb")
            if best is None or extra_sound(x, rate) < best[0]: best = (extra_sound(x, rate), x, speed)
            if best[0] < 60: break
        extra, x, speed = best; worst = max(worst, extra)
        n = min(len(x), rate // 40); x = x.copy(); x[-n:] *= np.linspace(1, 0, n)
        sf.write(tmp, x, rate)
        raw = subprocess.check_output(["ffmpeg", "-loglevel", "error", "-i", tmp, "-af", f"atempo={target / speed:.4f}", "-ar", str(rate), "-f", "f32le", "-"])
        parts += [np.frombuffer(raw, np.float32), np.zeros(int(rate * pause), dtype=np.float32)]
    x = np.concatenate(parts[:-1]); x = x / np.abs(x).max() * 0.6
    sf.write(tmp, x, rate)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", tmp, "-ac", "1", "-b:a", "56k", f"voice/{name}.mp3"], check=True)
    os.remove(tmp)
    if worst >= 60: print(f"listen to {name}: {worst} ms of extra sound", flush=True)
    return name, {"text": line["text"], "seconds": round(len(x) / rate, 2), "pace": PACE[line["sleep"]]}

if __name__ == "__main__":
    lines = json.loads(subprocess.check_output(["node", "-e", "console.log(JSON.stringify(require('./sessions.js').all()))"]))
    os.makedirs("voice", exist_ok=True)
    old = json.load(open("voice/index.json")) if os.path.exists("voice/index.json") else {}
    have = lambda x: [old.get(x["name"], {}).get(k) for k in ("text", "pace")] == [x["text"], PACE[x["sleep"]]] and os.path.exists(f"voice/{x['name']}.mp3")
    index = {x["name"]: old[x["name"]] for x in lines if have(x)}
    todo = [x for x in lines if not have(x)]
    with ProcessPoolExecutor(3, initializer=load, initargs=sys.argv[1:3]) as pool:
        index.update(pool.map(record, todo))
    names = [x["name"] for x in lines]
    for f in os.listdir("voice"):
        if f.endswith(".mp3") and f[:-4] not in names: os.remove(f"voice/{f}")
    json.dump({n: index[n] for n in names}, open("voice/index.json", "w"), indent=1)
    print(len(todo), "recorded,", len(names), "in total")
