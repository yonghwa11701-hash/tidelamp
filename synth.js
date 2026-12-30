// Turns a session plan into one stereo WAV: background, breathing tone, bells, recorded voice, optional tones.
// Everything is in a single plain audio track because iPhones suspend live web audio and built-in speech on lock.
// Runs as a Web Worker in the app and as a module in tests.
(function (root) {
  const CLIP_RATE = 16000; // voice clips arrive at this rate
  // Best quality that keeps every track under 120 MB. Tones need two channels; long sessions without them use one.
  function format(seconds, tones) {
    if (seconds <= 1800) return { rate: 16000, channels: 2 };
    if (!tones) return { rate: 16000, channels: 1 };
    return { rate: seconds <= 2700 ? 11025 : 8000, channels: 2 };
  }
  function resample(x, rate) { // windowed sinc, so lower rates don't add hiss to the voice
    if (rate === CLIP_RATE) return x;
    const step = CLIP_RATE / rate, out = new Float32Array(Math.floor(x.length / step)), W = 16, f = 0.92 / step;
    for (let i = 0; i < out.length; i++) {
      const c = i * step; let sum = 0;
      for (let k = Math.max(0, Math.ceil(c - W)); k <= Math.min(x.length - 1, c + W); k++) {
        const u = k - c, s = u ? Math.sin(Math.PI * f * u) / (Math.PI * u) : f;
        sum += x[k] * s * (0.5 + 0.5 * Math.cos(Math.PI * u / W));
      }
      out[i] = sum;
    }
    return out;
  }
  function at(points, t) {
    for (let i = 1; i < points.length; i++) {
      const [t0, a] = points[i - 1], [t1, b] = points[i];
      if (t <= t1) return a + (b - a) * (t - t0) / (t1 - t0);
    }
    return points[points.length - 1][1];
  }
  const DUCK = 0.2; // how far the background drops while the voice speaks
  // 0 at the start of a breath, 1 at the top of the in-breath, back to 0.
  function breathLevel(b, t) {
    if (!b || t < b.from || t >= b.to) return 0;
    const p = (t - b.from) % (b.in + b.out);
    return p < b.in ? (1 - Math.cos(Math.PI * p / b.in)) / 2 : (1 + Math.cos(Math.PI * (p - b.in) / b.out)) / 2;
  }
  function header(bytes, rate, channels) {
    const v = new DataView(new ArrayBuffer(44));
    const s = (o, x) => { for (let i = 0; i < x.length; i++) v.setUint8(o + i, x.charCodeAt(i)); };
    s(0, 'RIFF'); v.setUint32(4, 36 + bytes, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, channels, true); v.setUint32(24, rate, true);
    v.setUint32(28, rate * channels * 2, true); v.setUint16(32, channels * 2, true); v.setUint16(34, 16, true);
    s(36, 'data'); v.setUint32(40, bytes, true);
    return v.buffer;
  }
  const soft = x => { const a = Math.abs(x); return a < 0.7 ? x : Math.sign(x) * (0.7 + 0.29 * Math.tanh((a - 0.7) / 0.29)); };
  // Background sounds. Each returns a function giving [left, right] into o, sample by sample.
  const beds = {
    sea(rate, rnd, lp) { // every wave has its own length, size and side; a brighter wash follows each crest
      const kLow = lp(70), kMid = lp(900), kHi = lp(2600), chance = () => (rnd() + 1) / 2;
      let ll = 0, lr = 0, ml = 0, mr = 0, hl = 0, hr = 0, p = 0.55, len = 11, size = 0.8, pan = 0, next = [11, 0.8, 0], e = 0, w = 0, n = 0;
      return o => {
        if (n++ % 64 === 0) {
          p += 64 / rate / len;
          if (p >= 1) { p -= 1; [len, size, pan] = next; next = [8 + 8 * chance(), 0.45 + 0.55 * chance(), 0.5 * rnd()]; }
          const rise = p < 0.42 ? (1 - Math.cos(Math.PI * p / 0.42)) / 2 : (1 + Math.cos(Math.PI * (p - 0.42) / 0.58)) / 2;
          e += 0.05 * (rise * size - e); w += (e > w ? 0.03 : 0.006) * (e * e - w);
        }
        const a = rnd(), b = rnd();
        ll += kLow * (a - ll); lr += kLow * (b - lr);
        ml += kMid * (a - ml); mr += kMid * (b - mr); hl += kHi * (a - hl); hr += kHi * (b - hr);
        const low = 1.5 + 1.6 * e, wash = 0.34 * w;
        o[0] = ll * low + (hl - ml) * wash * (1 - pan); o[1] = lr * low + (hr - mr) * wash * (1 + pan);
      };
    },
    rain(rate, rnd, lp) { // steady rain that slowly eases and thickens, with single drops close by
      const k = lp(1500), kb = lp(180), p = 14 / rate, chance = () => (rnd() + 1) / 2;
      let l = 0, r = 0, bl = 0, br = 0, n = 0, g = 1, goal = 1;
      const drops = [{ a: 0, d: 0, f: 0, x: 0 }, { a: 0, d: 0, f: 0, x: 0 }];
      return o => {
        if (n++ % rate === 0) { if (chance() < 0.12) goal = 0.7 + 0.5 * chance(); }
        g += (goal - g) / (rate * 4);
        const a = rnd(), b = rnd();
        l += k * (a - l); r += k * (b - r); bl += kb * (l - bl); br += kb * (r - br);
        o[0] = (l - 0.7 * bl) * 0.3 * g; o[1] = (r - 0.7 * br) * 0.3 * g;
        for (let c = 0; c < 2; c++) {
          const q = drops[c];
          if (q.a < 0.002 && chance() < p * g) { const z = chance(); q.a = 0.02 + 0.12 * z * z * z; q.d = Math.exp(-1 / (rate * (0.004 + 0.008 * chance()))); q.f = 6.2832 * (900 + 1900 * chance()) / rate; q.x = 0; }
          if (q.a >= 0.002) { o[c] += q.a * Math.sin(q.x); q.x += q.f; q.a *= q.d; }
        }
      };
    },
    brown(rate, rnd, lp) { // even and deep
      const k = lp(35), k2 = lp(500); let l = 0, r = 0, x = 0, y = 0;
      return o => { const a = rnd(), b = rnd(); l += k * (a - l); r += k * (b - r); x += k2 * (l - x); y += k2 * (r - y); o[0] = x * 2.9; o[1] = y * 2.9; };
    }
  };
  const LEVEL = { sea: 0.85, rain: 1.35, brown: 0.9 };
  // mix: { tone, noise, voice: 0..1, sound: 'sea' | 'rain' | 'brown', beat: bool }. clips: Float32Array per cue at CLIP_RATE.
  // beat false with tone > 0 plays the same tone in both ears: the comparison half of the blind test.
  function render(plan, carrier, mix, clips) {
    const tone = plan.beats ? mix.tone * 0.22 : 0, { rate, channels } = format(plan.duration, tone > 0);
    const total = Math.round(plan.duration * rate), parts = [header(total * channels * 2, rate, channels)];
    const TAU = Math.PI * 2, block = rate * 10, b = plan.breath;
    let seed = 20261230; // fixed, so changing the mix mid-session keeps the same underlying sound
    const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 2147483648 - 1; };
    const lp = hz => 1 - Math.exp(-TAU * hz / rate), kDuck = lp(1);
    const name = beds[mix.sound] ? mix.sound : 'sea', bed = beds[name](rate, rnd, lp), o = [0, 0];
    const wide = Math.sqrt(rate / 8000) * LEVEL[name] * mix.noise; // same loudness at every rate
    const speech = (clips || []).map((c, i) => { const a = Math.round(plan.cues[i].t * rate), x = resample(c, rate); return { a, z: a + x.length, c: x }; });
    let pl = 0, pr = 0, beat = 0, duck = 1, s = 0;
    for (let start = 0; start < total; start += block) {
      const n = Math.min(block, total - start), out = new Int16Array(n * channels);
      for (let i = 0; i < n; i++) {
        const k = start + i, t = k / rate;
        while (s < speech.length && k >= speech[s].z) s++;
        const talking = mix.voice > 0 && s < speech.length && k >= speech[s].a;
        duck += kDuck * ((talking ? DUCK : 1) - duck);
        const g = Math.min(1, t / 5, (plan.duration - t) / plan.fadeOut), env = g * g;
        bed(o);
        const level = wide * env * duck;
        let l = o[0] * level, r = o[1] * level, mid = 0;
        if (tone) {
          if (i % 80 === 0) beat = mix.beat ? at(plan.beats, t) : 0;
          pl += TAU * (carrier - beat / 2) / rate; if (pl > TAU) pl -= TAU;
          pr += TAU * (carrier + beat / 2) / rate; if (pr > TAU) pr -= TAU;
          l += Math.sin(pl) * tone * env; r += Math.sin(pr) * tone * env;
        }
        if (b && t >= b.from && t < b.to) {
          const v = breathLevel(b, t);
          mid += v * v * 0.1 * (Math.sin(TAU * 294 * t) + 0.6 * Math.sin(TAU * 440 * t));
        }
        for (const c of plan.chimes) {
          const a = t - c;
          if (a >= 0 && a < 6) mid += Math.min(1, a / 0.02) * Math.exp(-a * 1.1) * 0.13 *
            (Math.sin(TAU * 440 * a) + 0.5 * Math.sin(TAU * 660 * a) + 0.2 * Math.sin(TAU * 1108 * a));
        }
        if (talking) mid += speech[s].c[k - speech[s].a] * mix.voice * 1.4;
        if (channels === 1) out[i] = soft(l + mid) * 32767;
        else { out[2 * i] = soft(l + mid) * 32767; out[2 * i + 1] = soft(r + mid) * 32767; }
      }
      parts.push(out.buffer);
    }
    return parts;
  }
  root.TideSynth = { render, at, breathLevel, format, resample, DUCK, LEVEL, CLIP_RATE, SOUNDS: Object.keys(beds) };
  if (typeof module !== 'undefined') module.exports = root.TideSynth;
  else if (typeof WorkerGlobalScope !== 'undefined') root.onmessage = e => {
    const { plan, carrier, mix, clips } = e.data;
    root.postMessage({ blob: new Blob(render(plan, carrier, mix, clips), { type: 'audio/wav' }) });
  };
})(typeof self !== 'undefined' ? self : globalThis);
