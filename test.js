// Run: node test.js [session | trial]   One process per name, side by side, is fastest. Needs ffmpeg.
const assert = require('assert'), { execFileSync } = require('child_process');
const S = require('./sessions.js'), { render, at, rateFor, DUCK } = require('./synth.js'), T = require('./trial.js'), V = require('./voice/index.json');
const only = process.argv[2];
const peakHz = (x, rate, mid) => { // strongest frequency within 9 Hz of mid
  let best = [0, 0];
  for (let f = mid - 9; f <= mid + 9; f += 0.05) {
    let a = 0, b = 0; const w = 2 * Math.PI * f / rate;
    for (let i = 0; i < x.length; i += 8) { a += x[i] * Math.cos(w * i); b += x[i] * Math.sin(w * i); }
    const m = a * a + b * b; if (m > best[1]) best = [f, m];
  }
  return best[0];
};
const ears = buf => { const x = new Int16Array(buf), l = [], r = []; for (let i = 0; i < x.length; i += 2) { l.push(x[i]); r.push(x[i + 1]); } return [l, r]; };
const rms = (parts, rate, a, z) => { let s = 0, n = 0; for (let k = Math.floor(a * rate); k < z * rate; k++) { const v = new Int16Array(parts[1 + Math.floor(k / rate / 10)])[2 * (k % (rate * 10))]; s += v * v; n++; } return Math.sqrt(s / n); };
for (const [id, s] of Object.entries(S)) if (!only || only === id) for (const min of s.lengths) {
  const p = s.build(min), rate = rateFor(p.duration);
  p.cues.forEach(([t, text], i) => {
    const v = V[`${id}-${i}`];
    assert.equal(v?.text, text, `${id}-${i}: recording is out of date, run make_voice.py`);
    const next = Math.min(p.cues[i + 1]?.[0] ?? p.duration, t < p.breath.from ? p.breath.from : Infinity);
    assert(t + v.seconds + 1 <= next, `${id}-${i} runs into the next line or the breathing`);
    assert(t < p.breath.from || t >= p.breath.to, `${id}-${i} talks over the breathing`);
  });
  assert.equal((p.breath.to - p.breath.from) % (p.breath.in + p.breath.out), 0, 'breathing stops mid-breath');
  const clips = p.cues.map((_, i) => { const b = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', `voice/${id}-${i}.mp3`, '-ac', '1', '-ar', rate, '-f', 'f32le', '-']); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); });
  let info = '';
  for (const sound of ['sea', 'rain']) {
    const parts = render(p, s.carrier, { tone: 1, noise: 1, voice: 1, sound, beat: true }, clips);
    const bytes = parts.reduce((n, b) => n + b.byteLength, 0); assert.equal(bytes, 44 + p.duration * rate * 4);
    let max = 0; for (const b of parts.slice(1)) for (const v of new Int16Array(b)) if (Math.abs(v) > max) max = Math.abs(v);
    assert(max < 32700, 'clips'); assert(Math.abs(new Int16Array(parts.at(-1)).at(-1)) < 50, 'ends abruptly');
    info += ` ${sound} peak ${(max / 32767).toFixed(2)}`; if (sound === 'sea') info += ` ${rate} Hz ${(bytes / 1e6).toFixed(0)} MB`;
  }
  // voice against the background at the app's default levels
  const plain = { tone: 0, noise: 0.5, voice: 0, sound: 'sea', beat: true }, a = p.cues[1][0] + 0.3, z = a + 1.5;
  const speech = rms(render(p, s.carrier, { ...plain, noise: 0, voice: 0.8 }, clips), rate, a, z), bed = rms(render(p, s.carrier, { ...plain, voice: 0 }, []), rate, a, z) * DUCK;
  const db = 20 * Math.log10(speech / bed); assert(db > 10, `voice only ${db.toFixed(1)} dB above background`); info += ` voice +${db.toFixed(0)} dB`;
  const k = Math.floor(p.duration / 20), mid = k * 10 + 5;
  if (p.beats) for (const beat of [true, false]) {
    const [l, r] = ears(render({ ...p, chimes: [] }, s.carrier, { tone: 1, noise: 0, voice: 0, sound: 'sea', beat }, [])[k + 1]);
    const got = peakHz(r, rate, s.carrier) - peakHz(l, rate, s.carrier), want = beat ? at(p.beats, mid) : 0;
    assert(Math.abs(got - want) < 0.15, `beat ${got}, want ${want}`); info += beat ? ` beat ${got.toFixed(2)}` : ` comparison ${got.toFixed(2)}`;
  } else assert.deepEqual(new Set(new Int16Array(render(p, undefined, { tone: 1, noise: 0, voice: 0, sound: 'sea', beat: true }, [])[k + 1])), new Set([0]), 'study should have no tone');
  console.log(`ok ${id} ${min} min${info}`);
}
if (!only || only === 'trial') {
  for (let n = 0; n < 500; n++) { const r = []; while (r.length < 2 * T.PER_ARM) r.push({ beat: T.nextArm(r), score: 3 }); assert.equal(r.filter(x => x.beat).length, T.PER_ARM); }
  const mk = (a, b) => [...a.map(score => ({ beat: true, score })), ...b.map(score => ({ beat: false, score }))];
  assert.equal(T.result(mk([5, 5], [1, 1])), null);
  const big = T.result(mk(Array(12).fill(5), Array(12).fill(1))); assert.equal(big.verdict, 'helps'); assert(Math.abs(big.p - 2 / 2704156) < 1e-9);
  assert.equal(T.result(mk(Array(12).fill(1), Array(12).fill(5))).verdict, 'hurts');
  assert.equal(T.result(mk(Array(12).fill(3), Array(12).fill(3))).verdict, 'unclear');
  // chance of a wrong "helps/hurts" when tones do nothing, and of finding a one-point effect
  let wrong = 0, found = 0; const N = 2000, clamp = x => Math.max(1, Math.min(5, Math.round(x))), g = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(6.2832 * Math.random());
  for (let i = 0; i < N; i++) { const arm = u => Array.from({ length: T.PER_ARM }, () => clamp(u + g())); if (T.result(mk(arm(3), arm(3))).verdict !== 'unclear') wrong++; if (T.result(mk(arm(3.5), arm(2.5))).verdict === 'helps') found++; }
  assert(wrong / N < 0.065); console.log(`ok trial  false alarms ${(100 * wrong / N).toFixed(0)}%  finds a 1-point difference ${(100 * found / N).toFixed(0)}% of the time`);
}
