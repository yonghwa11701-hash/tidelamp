// Run: node test.js [session | sound | trial]   One process per name, side by side, is fastest. Needs ffmpeg.
const assert = require('assert'), { execFileSync } = require('child_process');
const L = require('./sessions.js'), S = L.SESSIONS, X = require('./synth.js'), T = require('./trial.js'), V = require('./voice/index.json'), { render, at, format, DUCK } = X;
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
const load = c => { const b = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', `voice/${c.clip}.mp3`, '-ac', '1', '-ar', X.CLIP_RATE, '-f', 'f32le', '-']); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const channel = (buf, c, n) => { const x = new Int16Array(buf), y = new Float64Array(x.length / n); for (let i = 0; i < y.length; i++) y[i] = x[i * n + c]; return y; };
const rms = x => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
for (const [id, s] of Object.entries(S)) if (!only || only === id) for (const min of s.lengths) {
  // every wording with every breathing choice: recordings current, nothing overlaps
  for (let version = 0; version < L.VERSIONS; version++) for (const breath of Object.keys(L.BREATH)) {
    const p = s.build(min, { version, breath }), b = p.breath, tag = `${id} ${min} ${breath} ${version}`;
    assert.equal(!!b, breath !== 'off');
    p.cues.forEach((c, i) => {
      const v = V[c.clip]; assert.equal(v?.text, c.text, `${c.clip}: recording is out of date, run make_voice.py`);
      const stop = Math.min(p.cues[i + 1]?.t ?? p.duration, b && c.t < b.from ? b.from : Infinity);
      assert(c.t + v.seconds + 0.8 <= stop, `${tag}: "${c.text}" (${v.seconds}s at ${c.t}) runs into what follows at ${stop}`);
      assert(!b || c.t < b.from || c.t >= b.to, `${tag}: talks over the breathing`);
      for (const q of p.chimes) assert(c.t + v.seconds < q || c.t >= q + 3, `${tag}: talks over the bell`);
    });
    if (b) assert.equal((b.to - b.from) % (b.in + b.out), 0, `${tag}: breathing stops mid-breath`);
    for (const k of ['shape', 'beats']) p[k]?.forEach((q, i) => assert(!i || q[0] > p[k][i - 1][0], `${tag}: ${k} out of order`));
    p.stages.forEach((q, i) => assert(!i || q[0] > p.stages[i - 1][0], `${tag}: stages out of order`));
  }
  const p = s.build(min, { version: 1 }), clips = p.cues.map(load), tones = p.beats ? [0, 1] : [0];
  let info = '';
  for (const tone of tones) {
    const { rate, channels } = format(p.duration, tone > 0), sound = tone ? 'rain' : 'sea';
    const parts = render(p, s.carrier, { tone, noise: 1, voice: 1, sound, beat: true }, clips);
    const bytes = parts.reduce((n, b) => n + b.byteLength, 0); assert.equal(bytes, 44 + p.duration * rate * channels * 2); assert(bytes < 120e6);
    let max = 0; for (const b of parts.slice(1)) for (const v of new Int16Array(b)) if (Math.abs(v) > max) max = Math.abs(v);
    assert(max < 32700, 'clips'); assert(Math.abs(new Int16Array(parts.at(-1)).at(-1)) < 50, 'ends abruptly');
    info += ` | ${rate / 1000} kHz x${channels} ${(bytes / 1e6).toFixed(0)} MB peak ${(max / 32767).toFixed(2)}`;
  }
  const k = Math.floor(p.duration / 20), mid = k * 10 + 5;
  if (p.beats) for (const beat of [true, false]) {
    const { rate } = format(p.duration, true), part = render({ ...p, chimes: [], duration: p.duration }, s.carrier, { tone: 1, noise: 0, voice: 0, sound: 'brown', beat }, [])[k + 1];
    const got = peakHz(channel(part, 1, 2), rate, s.carrier) - peakHz(channel(part, 0, 2), rate, s.carrier), want = beat ? at(p.beats, mid) : 0;
    assert(Math.abs(got - want) < 0.15, `beat ${got}, want ${want}`); info += beat ? ` | beat ${got.toFixed(2)}` : ` comparison ${got.toFixed(2)}`;
  }
  console.log(`ok ${id} ${min} min${info}`);
}
if (!only || only === 'sound') {
  const base = { duration: 120, fadeOut: 5, chimes: [], breath: null, cues: [{ t: 40 }] }, voice = [load({ clip: 'drift-2b' })], loud = {};
  for (const sound of X.SOUNDS) {
    const go = mix => render(base, 0, { tone: 0, beat: true, sound, ...mix }, voice);
    const quiet = go({ noise: 0.5, voice: 0 }).slice(3, 11).map(b => channel(b, 0, 2)); loud[sound] = rms(quiet.flatMap(x => [...x]));
    const said = rms(channel(go({ noise: 0, voice: 0.8 })[5], 0, 2).slice(0, 80000)), bed = rms(quiet[2].slice(0, 80000)) * DUCK, db = 20 * Math.log10(said / bed);
    assert(db > 10, `${sound}: voice only ${db.toFixed(1)} dB above`); console.log(`ok ${sound}: level ${(loud[sound] / 32767).toFixed(3)}, voice +${db.toFixed(0)} dB`);
  }
  assert(Math.max(...Object.values(loud)) / Math.min(...Object.values(loud)) < 1.5, 'background sounds differ too much in level');
  const hz = f => Float32Array.from({ length: 16000 }, (_, i) => Math.sin(2 * Math.PI * f * i / 16000)), mids = x => x.slice(500, -500);
  assert(Math.abs(rms(mids(X.resample(hz(1000), 11025))) - 0.707) < 0.02); assert(rms(mids(X.resample(hz(7500), 11025))) < 0.03); console.log('ok voice resampling');
}
if (!only || only === 'trial') {
  for (let n = 0; n < 500; n++) { const r = []; while (r.length < 2 * T.PER_ARM) r.push({ beat: T.nextArm(r), score: 3 }); assert.equal(r.filter(x => x.beat).length, T.PER_ARM); }
  const mk = (a, b) => [...a.map(score => ({ beat: true, score })), ...b.map(score => ({ beat: false, score }))];
  assert.equal(T.result(mk([5, 5], [1, 1])), null); const ones = n => Array(n).fill(1);
  assert.equal(T.result(mk(ones(12), ones(5))), null); assert.equal(T.result(mk(ones(5), ones(12))), null);
  assert.equal(T.nextArm([], () => 0.49), true); assert.equal(T.nextArm([], () => 0.5), false); // 12 of 24 places left are "beat"
  assert.equal(T.nextArm(mk(ones(9), []), () => 0.19), true); assert.equal(T.nextArm(mk(ones(9), []), () => 0.21), false); // 3 of 15
  // three high scores, all in one arm: p = 2 * C(21,9) / C(24,12), worked out by hand
  const three = T.result(mk([5, 5, 5, ...ones(9)], ones(12))); assert(Math.abs(three.p - 2 * 293930 / 2704156) < 1e-9); assert.equal(three.diff, 1);
  const big = T.result(mk(Array(12).fill(5), Array(12).fill(1))); assert.equal(big.verdict, 'helps'); assert(Math.abs(big.p - 2 / 2704156) < 1e-9);
  assert.equal(T.result(mk(Array(12).fill(1), Array(12).fill(5))).verdict, 'hurts');
  assert.equal(T.result(mk(Array(12).fill(3), Array(12).fill(3))).verdict, 'unclear');
  // chance of a wrong "helps/hurts" when tones do nothing, and of finding a one-point effect
  let wrong = 0, found = 0; const N = 2000, clamp = x => Math.max(1, Math.min(5, Math.round(x))), g = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(6.2832 * Math.random());
  for (let i = 0; i < N; i++) { const arm = u => Array.from({ length: T.PER_ARM }, () => clamp(u + g())); if (T.result(mk(arm(3), arm(3))).verdict !== 'unclear') wrong++; if (T.result(mk(arm(3.5), arm(2.5))).verdict === 'helps') found++; }
  assert(wrong / N < 0.065); console.log(`ok trial  false alarms ${(100 * wrong / N).toFixed(0)}%  finds a 1-point difference ${(100 * found / N).toFixed(0)}% of the time`);
}
