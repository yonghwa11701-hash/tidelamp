// Turns a session plan into one stereo WAV: background, breathing tone, bells, recorded voice, optional tones.
// Everything is in a single plain audio track because iPhones suspend live web audio and built-in speech on lock.
// Runs as a Web Worker in the app and as a module in tests.
(function (root) {
  // Highest quality that keeps the longest track near 115 MB.
  const rateFor = seconds => seconds <= 1800 ? 16000 : seconds <= 2700 ? 11025 : 8000;
  function at(points, t) {
    for (let i = 1; i < points.length; i++) {
      const [t0, a] = points[i - 1], [t1, b] = points[i];
      if (t <= t1) return a + (b - a) * (t - t0) / (t1 - t0);
    }
    return points[points.length - 1][1];
  }
  const DUCK = 0.3; // how far the background drops while the voice speaks
  // 0 at the start of a breath, 1 at the top of the in-breath, back to 0.
  function breathLevel(b, t) {
    if (!b || t < b.from || t >= b.to) return 0;
    const p = (t - b.from) % (b.in + b.out);
    return p < b.in ? (1 - Math.cos(Math.PI * p / b.in)) / 2 : (1 + Math.cos(Math.PI * (p - b.in) / b.out)) / 2;
  }
  function header(bytes, rate) {
    const v = new DataView(new ArrayBuffer(44));
    const s = (o, x) => { for (let i = 0; i < x.length; i++) v.setUint8(o + i, x.charCodeAt(i)); };
    s(0, 'RIFF'); v.setUint32(4, 36 + bytes, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, rate, true);
    v.setUint32(28, rate * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true);
    s(36, 'data'); v.setUint32(40, bytes, true);
    return v.buffer;
  }
  const soft = x => { const a = Math.abs(x); return a < 0.7 ? x : Math.sign(x) * (0.7 + 0.29 * Math.tanh((a - 0.7) / 0.29)); };
  // mix: { tone, noise, voice: 0..1, sound: 'sea' | 'rain', beat: bool }. clips: Float32Array per cue, at rateFor(duration).
  // beat false with tone > 0 plays the same tone in both ears: the comparison half of the blind test.
  function render(plan, carrier, mix, clips) {
    const rate = rateFor(plan.duration), total = Math.round(plan.duration * rate), parts = [header(total * 4, rate)];
    const TAU = Math.PI * 2, block = rate * 10, b = plan.breath;
    let seed = 20261230; // fixed, so changing the mix mid-session keeps the same underlying sound
    const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 2147483648 - 1; };
    const lp = hz => 1 - Math.exp(-TAU * hz / rate), kSea = lp(60), kRain = lp(550);
    const gSea = 1.9 * Math.sqrt(rate / 8000), gRain = 0.42 * Math.sqrt(rate / 8000), kDuck = lp(1);
    const tone = plan.beats ? mix.tone * 0.22 : 0, sea = mix.sound === 'sea';
    const speech = (clips || []).map((c, i) => c && { a: Math.round(plan.cues[i][0] * rate), z: Math.round(plan.cues[i][0] * rate) + c.length, c }).filter(Boolean);
    let pl = 0, pr = 0, nlS = 0, nrS = 0, beat = 0, duck = 1, s = 0;
    for (let start = 0; start < total; start += block) {
      const n = Math.min(block, total - start), out = new Int16Array(n * 2);
      for (let i = 0; i < n; i++) {
        const k = start + i, t = k / rate;
        while (s < speech.length && k >= speech[s].z) s++;
        const talking = mix.voice > 0 && s < speech.length && k >= speech[s].a;
        duck += kDuck * ((talking ? DUCK : 1) - duck);
        const wl = rnd(), wr = rnd(), kn = sea ? kSea : kRain;
        nlS += kn * (wl - nlS); nrS += kn * (wr - nrS);
        const g = Math.min(1, t / 5, (plan.duration - t) / plan.fadeOut), env = g * g;
        const swell = sea ? gSea * (0.6 + 0.28 * Math.sin(TAU * t / 11) + 0.12 * Math.sin(TAU * t / 17.3)) : gRain;
        const bed = mix.noise * swell * env * duck;
        let l = nlS * bed, r = nrS * bed, mid = 0;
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
        out[2 * i] = soft(l + mid) * 32767; out[2 * i + 1] = soft(r + mid) * 32767;
      }
      parts.push(out.buffer);
    }
    return parts;
  }
  root.TideSynth = { render, at, breathLevel, rateFor, DUCK };
  if (typeof module !== 'undefined') module.exports = root.TideSynth;
  else if (typeof WorkerGlobalScope !== 'undefined') root.onmessage = e => {
    const { plan, carrier, mix, clips } = e.data;
    root.postMessage({ blob: new Blob(render(plan, carrier, mix, clips), { type: 'audio/wav' }) });
  };
})(typeof self !== 'undefined' ? self : globalThis);
