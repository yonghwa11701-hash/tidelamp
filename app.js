'use strict';
const $ = id => document.getElementById(id), audio = $('audio');
// Saved settings and ratings. Anything missing or damaged falls back to its default, so a bad entry can't stop the app.
function tidy(text) {
  let raw; try { raw = JSON.parse(text); } catch {}
  const map = x => x && typeof x === 'object' && !Array.isArray(x) ? x : {};
  raw = map(raw);
  const pick = (k, allowed, other) => allowed.includes(raw[k]) ? raw[k] : other;
  const level = (k, other) => raw[k] >= 0 && raw[k] <= 100 && typeof raw[k] === 'number' ? raw[k] : other;
  const names = mode => Object.keys(SESSIONS).filter(k => SESSIONS[k].mode === mode);
  const each = (k, clean) => Object.fromEntries(Object.keys(SESSIONS).map(s => [s, clean(map(raw[k])[s])]).filter(([, v]) => v !== undefined));
  const count = n => Number.isInteger(n) && n >= 0 ? n : 0;
  return {
    mode: pick('mode', ['sleep', 'focus'], 'sleep'), sleep: pick('sleep', names('sleep'), 'unwind'), focus: pick('focus', names('focus'), 'short'),
    sound: pick('sound', TideSynth.SOUNDS, 'sea'), breath: pick('breath', Object.keys(TideLines.BREATH), 'slow'), rounds: pick('rounds', [1, 2, 3, 4], 1),
    noise: level('noise', 50), studyNoise: level('studyNoise', 0), tone: level('tone', 0), voice: level('voice', 80), test: raw.test === true,
    len: each('len', n => n), turn: each('turn', count),
    trials: each('trials', a => Array.isArray(a) ? a.filter(r => typeof r?.beat === 'boolean' && [1, 2, 3, 4, 5].includes(r.score)) : undefined),
    pending: each('pending', p => typeof p?.beat === 'boolean' && typeof p.at === 'number' ? p : undefined),
    skips: each('skips', s => s ? { beat: count(s.beat), plain: count(s.plain) } : undefined),
    past: each('past', a => Array.isArray(a) ? a : undefined)
  };
}
const read = () => { try { return localStorage.getItem('tidelamp'); } catch { return null; } };
const prefs = tidy(read());
// Plays with the ringer switch off, and avoids iPhone sound loss after switching apps (same bug report as unfreeze).
if (navigator.audioSession) try { navigator.audioSession.type = 'playback'; } catch {}
// Another tab may have saved since this one last did, so only what changed here is written over its copy.
let base = {};
const mark = () => { base = JSON.parse(JSON.stringify(prefs)); };
mark();
function save() {
  const text = read(), out = text ? tidy(text) : prefs;
  for (const k in prefs) if (JSON.stringify(prefs[k]) !== JSON.stringify(base[k])) out[k] = prefs[k];
  try { localStorage.setItem('tidelamp', JSON.stringify(out)); mark(); } catch {} // if storage is full, the next save tries these changes again
}
function take(from) { // use another tab's values, except where this tab has changes it could not save
  for (const k in from) if (JSON.stringify(prefs[k]) === JSON.stringify(base[k])) { prefs[k] = from[k]; base[k] = JSON.parse(JSON.stringify(from[k])); }
}
function sync() { // take on settings saved by another tab, but stay on the session chosen here
  const text = read(); if (!text) return;
  const { mode, sleep, focus, ...rest } = tidy(text);
  take(rest);
}

let plan, state = 'idle'; // idle | preparing | playing | paused
// Kept from page load, so an update that arrives mid-session can't swap in different sound code.
let synthUrl = 'synth.js';
fetch(synthUrl).then(r => r.ok ? r.blob() : null).then(b => { if (b) synthUrl = URL.createObjectURL(b); }).catch(() => {});
let want = false;      // what the person last asked for: sound on or off. Taps during a swap only change this.
let run = 0, swapId = 0, swapping = false, moved = false, starting = false, worker = null, remixTimer = 0, loop = 0;
let url = '', clips = null, position = 0, lastT = 0, heard = 0, testing = false, armBeat = true, logged = false, round = 1;

const id = () => prefs[prefs.mode], session = () => SESSIONS[id()];
const minutes = () => { const s = session(), l = prefs.len[id()]; return s.lengths.includes(l) ? l : s.lengths[0]; };
const rated = () => prefs.trials[id()] || [];
const rounds = () => prefs.mode === 'focus' ? prefs.rounds : 1;
const noiseKey = () => prefs.mode === 'focus' ? 'studyNoise' : 'noise';
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const makePlan = version => session().build(minutes(), { breath: prefs.breath, version });
const clock = s => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const press = (sel, test) => document.querySelectorAll(sel).forEach(b => b.setAttribute('aria-pressed', test(b)));

// ---------- drawing ----------
const height = t => 128 - 112 * TideSynth.at(plan.shape, t);
function drawCurve() {
  let d = 'M0 150';
  for (let x = 0; x <= 400; x += 2) d += `L${x} ${height(x / 400 * plan.duration).toFixed(1)}`;
  d += 'L400 150Z';
  $('area').setAttribute('d', d); $('areaPlayed').setAttribute('d', d);
}
function drawTime(t) {
  const w = $('curve').clientWidth, f = Math.min(1, t / plan.duration), x = (20 + (w - 40) * f) / w; // dot stays 20px clear of each edge
  $('playedRect').setAttribute('width', state === 'idle' ? 0 : 400 * x);
  $('dot').style.left = x * w + 'px';
  $('dot').style.top = height(x * plan.duration) + 'px';
  $('clock').textContent = clock(plan.duration - t);
  $('seek').value = t;
  $('seek').setAttribute('aria-valuetext', clock(plan.duration - t) + ' left');
  $('stage').textContent = { idle: 'Ready', preparing: 'Preparing sound…', paused: 'Paused' }[state] || (worker && 'Updating sound…') || plan.stages.filter(s => s[0] <= t).pop()[1] + (rounds() > 1 ? `, ${round} of ${rounds()}` : '');
  if (state === 'idle' || state === 'preparing') return;
  const b = plan.breath, cue = plan.cues.filter(c => c.t <= t && t < c.t + 14).pop();
  const breathing = b && t >= b.from && t < b.to;
  $('caption').textContent = breathing ? ((t - b.from) % (b.in + b.out) < b.in ? 'Breathe in' : 'Breathe out') : cue ? cue.text : '';
}
function frame() { // the dot grows and shrinks with the breathing tone
  cancelAnimationFrame(loop);
  if (state !== 'playing' || calm.matches) { $('dot').style.transform = ''; return; }
  $('dot').style.transform = `scale(${1 + 1.6 * TideSynth.breathLevel(plan.breath, audio.currentTime)})`;
  loop = requestAnimationFrame(frame);
}
function button(text, pressed, click) {
  const b = document.createElement('button');
  b.textContent = text; if (pressed !== null) b.setAttribute('aria-pressed', pressed);
  b.onclick = click; return b;
}
function draw() {
  document.documentElement.dataset.mode = prefs.mode;
  document.querySelector('meta[name=theme-color]').content = prefs.mode === 'sleep' ? '#12323a' : '#e6eee4';
  const idle = state === 'idle', focused = document.activeElement, group = focused?.closest('#cards, #lengths');
  const choose = change => () => { change(); $('caption').textContent = ''; save(); draw(); };
  if (idle) {
    plan = makePlan(0);
    $('seek').max = plan.duration;
    $('cards').replaceChildren(...Object.entries(SESSIONS).filter(([, s]) => s.mode === prefs.mode).map(([key, s]) => {
      const b = button('', key === id(), choose(() => { prefs[prefs.mode] = key; }));
      const n = document.createElement('strong'); n.textContent = s.name; b.append(n, s.blurb);
      return b;
    }));
    const study = prefs.mode === 'focus';
    $('lengths').setAttribute('aria-label', study ? 'Repeats' : 'Length');
    $('lengths').replaceChildren(...study
      ? [1, 2, 3, 4].map(n => button(n === 1 ? 'Once' : '× ' + n, n === prefs.rounds, choose(() => { prefs.rounds = n; })))
      : session().lengths.map(n => button(n + ' min', n === minutes(), choose(() => { prefs.len[id()] = n; }))));
    drawCurve();
  }
  $('picker').hidden = document.querySelector('header .switch').hidden = !idle;
  $('caption').classList.toggle('idle', idle);
  $('stop').hidden = idle; $('breathRow').hidden = !idle;
  press('[data-breath]', b => b.dataset.breath === prefs.breath);
  $('seek').disabled = !(state === 'playing' || state === 'paused');
  $('play').setAttribute('aria-disabled', state === 'preparing');
  $('play').textContent = idle ? 'Start' : state === 'preparing' ? 'Preparing…' : want ? 'Pause' : 'Resume';
  const said = { idle: '', preparing: 'Preparing sound', playing: 'Playing', paused: 'Paused' }[state];
  if ($('status').textContent !== said && !(idle && finished)) $('status').textContent = said;
  press('[data-set-mode]', b => b.dataset.setMode === prefs.mode);
  press('[data-sound]', b => b.dataset.sound === prefs.sound);
  $('noise').value = prefs[noiseKey()];
  for (const k of ['tone', 'voice']) $(k).value = prefs[k];
  drawTest(idle);
  drawTime(idle ? 0 : position);
  // If the focused button was replaced or hidden, move keyboard and VoiceOver focus to its successor.
  if (focused && focused !== document.body && !focused.getClientRects().length) (group?.querySelector('[aria-pressed=true]') || $('play')).focus({ preventScroll: true });
}

// ---------- blind test ----------
const HOUR = 3600e3;
const due = () => Object.keys(prefs.pending).find(k => Date.now() - prefs.pending[k].at >= (SESSIONS[k].askAfterHours || 0) * HOUR);
function skipped(key, beat) { const s = prefs.skips[key] ||= { beat: 0, plain: 0 }; s[beat ? 'beat' : 'plain']++; }
// Called while playing, because people fall asleep and never press End.
function logListening(t) {
  if (t > lastT) heard += t - lastT;
  lastT = t;
  if (logged || heard < 300) return;
  logged = true;
  const old = prefs.pending[id()]; // never rated, and no longer the last session, so it can't be rated now
  if (old) { skipped(id(), old.beat); delete prefs.pending[id()]; }
  if (testing) prefs.pending[id()] = { beat: armBeat, at: Date.now() };
  if (old || testing) save();
}
function testText(r) {
  const s = prefs.skips[id()] || { beat: 0, plain: 0 }, nth = (prefs.past[id()] || []).length + 1;
  const name = session().name + (nth > 1 ? `, test ${nth}` : '');
  if (!prefs.test) return 'Find out if the tones help you, over 24 sessions, without knowing which ones have the beat.';
  if (r) return `${name}: ` + { helps: 'sessions with the beat scored higher', hurts: 'sessions with the beat scored lower', unclear: 'no clear difference with the beat, though a small one could be missed' }[r.verdict]
    + ` (${Math.abs(r.diff).toFixed(1)} points out of 5, p ${r.p < 0.001 ? '< 0.001' : '= ' + r.p.toFixed(3)}). `
    + (s.beat + s.plain ? `Not rated: ${s.beat} with the beat, ${s.plain} without. ` : '')
    + (r.verdict === 'helps' ? 'Tones are now on for this session.' : 'Tones are now off for this session.');
  const installed = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  return `${name}: ${rated().length} of ${2 * TideTrial.PER_ARM} rated. Wear headphones, and keep the length, breathing and sound the same each time. You’ll only find out which sessions had the beat at the end.`
    + (installed ? '' : ' Add Tidelamp to your Home Screen first, because a browser may delete your ratings after a week.');
}
function drawTest(idle) {
  const sleep = prefs.mode === 'sleep', r = TideTrial.result(rated()), ask = idle && due();
  $('toneRow').hidden = !sleep || prefs.test;
  $('testBox').hidden = !sleep;
  $('test').checked = prefs.test; $('test').disabled = !idle;
  $('restart').hidden = !r || !idle || !prefs.test;
  $('testNote').textContent = testText(r);
  $('rate').hidden = !ask;
  if (!ask) return;
  $('question').textContent = SESSIONS[ask].question;
  $('scores').replaceChildren(...[1, 2, 3, 4, 5].map(n => {
    const b = button(n, null, () => {
      (prefs.trials[ask] ||= []).push({ beat: prefs.pending[ask].beat, score: n });
      delete prefs.pending[ask]; save(); draw();
    });
    b.setAttribute('aria-label', n + ({ 1: ', not at all', 5: ', very' }[n] || ''));
    return b;
  }));
  $('skip').onclick = () => { skipped(ask, prefs.pending[ask].beat); delete prefs.pending[ask]; save(); draw(); };
}

// ---------- playback ----------
const silence = (() => { // a short silent track, started inside the tap so iPhones allow playback a moment later
  const b = new Uint8Array(44 + 8000).fill(128), v = new DataView(b.buffer);
  const s = (o, x) => [...x].forEach((c, i) => { b[o + i] = c.charCodeAt(0); });
  s(0, 'RIFF'); v.setUint32(4, 8036, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true);
  v.setUint16(34, 8, true); s(36, 'data'); v.setUint32(40, 8000, true);
  return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
})();
async function loadClips() {
  const ctx = new OfflineAudioContext(1, 1, TideSynth.CLIP_RATE); // decodes only; never plays
  return Promise.all(plan.cues.map(async c => {
    const r = await fetch(`voice/${c.clip}.mp3`);
    if (!r.ok) throw new Error('voice');
    return (await ctx.decodeAudioData(await r.arrayBuffer())).getChannelData(0);
  }));
}
function render() { // a newer request always replaces one still running
  clearTimeout(remixTimer);
  if (worker) worker.terminate();
  // While the test is switched on, a finished test decides. Switch it off to use the slider.
  const r = prefs.mode === 'sleep' && prefs.test && TideTrial.result(rated());
  const tone = testing ? 40 : r ? (r.verdict === 'helps' ? 40 : 0) : prefs.tone;
  const w = worker = new Worker(synthUrl);
  w.onerror = () => {
    if (worker !== w) return;
    if (!url) { fail('The sound could not be made. Close other apps and try a shorter session.'); return; }
    w.terminate(); worker = null; // the track that is playing carries on
    showError(KEPT);
    draw();
  };
  w.onmessage = e => { w.terminate(); if (worker === w) { worker = null; $('error').hidden = true; swap(e.data.blob); } };
  w.postMessage({ plan, carrier: session().carrier, clips,
    mix: { tone: tone / 100, noise: prefs[noiseKey()] / 100, voice: prefs.voice / 100, sound: prefs.sound, beat: testing ? armBeat : true } });
}
const KEPT = 'That change could not be made, so the sound stays as it was. Close other apps and try again.';
const showError = msg => { $('error').textContent = msg; $('error').hidden = false; };
let giveUp = () => {}; // stops waiting for a track that has been replaced, or whose session has ended
const open = src => new Promise((ok, no) => {
  giveUp(); giveUp = () => no(new Error('replaced'));
  audio.onloadedmetadata = ok; audio.onerror = () => no(new Error('sound')); audio.src = src;
});
async function swap(blob) { // put a finished track in place of the current one, at the same position
  if (state === 'idle') return;
  const mine = ++swapId, old = url, next = URL.createObjectURL(blob);
  let kept = false;
  swapping = true; starting = false; audio.loop = round < rounds();
  try { await open(next); url = next; if (old) URL.revokeObjectURL(old); }
  catch { // the old track is only let go once the new one has loaded, so it can be put back
    URL.revokeObjectURL(next);
    if (mine === swapId && old) try { await open(old); kept = true; } catch {}
    if (mine === swapId && !kept) { fail('This phone could not play the sound. Try a shorter session.'); return; }
  }
  if (mine !== swapId) return; // ended, or replaced by a newer track
  audio.onerror = lost;
  if (kept) showError(KEPT);
  if (position) audio.currentTime = position;
  if (want) {
    starting = true;
    try { await playSoon(); } catch { if (mine === swapId && !audio.error) want = false; }
    if (mine !== swapId) return;
  }
  settle();
}
let lostAt = -Infinity;
async function lost() { // the phone dropped the track: load the same one again and carry on
  if (state === 'idle' || swapping || !url) return;
  const mine = swapId, again = performance.now() - lostAt < 10000; lostAt = performance.now();
  try {
    if (again) throw new Error('keeps failing');
    const blob = await (await fetch(url)).blob();
    if (mine === swapId && !swapping) swap(blob);
  } catch { if (mine === swapId) fail('The sound stopped and could not be restarted. Close other apps, then start again.'); }
}
// play() can stay unanswered on a phone, so stop waiting after 3 seconds.
const playSoon = () => Promise.race([audio.play(), new Promise(r => setTimeout(r, 3000))]);
function tryPlay() { // if the phone refuses, show Resume so that one tap tries again
  audio.play().catch(() => { if (!swapping && audio.paused && state !== 'idle') { want = false; state = 'paused'; draw(); } });
}
function settle() { // after a swap or restart, act on anything asked for in the meantime
  swapping = starting = false;
  if (audio.error) { lost(); return; } // it failed while starting, when lost() was not listening
  if (moved) { audio.currentTime = position; moved = false; }
  if (audio.ended) { finish(); return; }
  state = want ? 'playing' : 'paused';
  if (!want) audio.pause(); else if (audio.paused) tryPlay();
  draw(); frame();
}
function setWant(on) {
  if (state === 'idle') return;
  want = on;
  if (state === 'preparing') { draw(); return; } // swap() acts on it when it finishes
  if (!on) audio.pause();
  if (swapping) { draw(); return; } // settle() does the rest
  if (on && !audio.loop && position >= plan.duration - 0.5) finish(); else if (on) tryPlay();
}
// After switching apps, an iPhone can leave a track "playing" with its clock stopped and send no event
// (https://bugs.webkit.org/show_bug.cgi?id=323022). Pausing and playing again frees it.
async function unfreeze() {
  const before = audio.currentTime, mine = swapId;
  await new Promise(r => setTimeout(r, 1500));
  if (state !== 'playing' || !want || swapping || mine !== swapId || audio.paused || audio.currentTime !== before) return;
  swapping = true; // keeps the pause handler from treating this as the person pausing
  audio.pause(); starting = true;
  try { await playSoon(); } catch { if (mine === swapId && !audio.error) want = false; }
  if (mine === swapId) settle();
}
function fail(msg) { end(); showError(msg); }
async function start() {
  const mine = ++run;
  $('error').hidden = true; $('caption').textContent = '';
  state = 'preparing'; want = true; finished = false; heard = lastT = position = 0; logged = false; clips = null; round = 1;
  testing = prefs.mode === 'sleep' && prefs.test && !TideTrial.result(rated());
  armBeat = testing ? TideTrial.nextArm(rated()) : true;
  const turn = prefs.turn[id()] || 0;
  plan = makePlan(testing ? 0 : turn % TideLines.VERSIONS); // the blind test keeps the words the same
  prefs.turn[id()] = turn + 1; save();
  audio.src = silence; audio.loop = true; audio.play().catch(() => {});
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({
    title: session().name, artist: 'Tidelamp', artwork: [{ src: 'icon-512.png', sizes: '512x512', type: 'image/png' }]
  });
  draw(); scrollTo(0, 0);
  let c;
  try { c = await loadClips(); } catch { if (run === mine) fail('The voice files did not load. Connect to the internet once, then try again.'); return; }
  if (run !== mine) return;
  clips = c; render();
}
function end() {
  state = 'idle'; want = swapping = moved = starting = false; run++; swapId++; giveUp(); lostAt = -Infinity;
  clearTimeout(remixTimer);
  if (worker) { worker.terminate(); worker = null; }
  audio.pause(); audio.removeAttribute('src'); audio.load();
  if (url) { URL.revokeObjectURL(url); url = ''; }
  clips = null; position = 0; $('caption').textContent = '';
  if (stale) { location.reload(); return; }
  sync(); draw();
}
let finished = false, stale = false;
$('play').onclick = () => { if (state === 'idle') start(); else if (state !== 'preparing') setWant(!want); };
$('stop').onclick = end;
// These also fire for the lock screen, headphones and phone calls.
audio.onplay = () => { if (state === 'paused' && !swapping) { want = true; state = 'playing'; draw(); frame(); } };
audio.onpause = () => {
  if (state === 'idle' || (swapping && !starting) || audio.ended || !audio.paused) return; // loading a track also pauses it
  want = false;
  if (state === 'playing' && !swapping) { state = 'paused'; draw(); }
};
audio.onended = () => { if (state === 'playing' && !swapping) finish(); };
function finish() {
  logListening(plan.duration); finished = true; end();
  $('caption').textContent = $('status').textContent = 'Session finished.';
}
audio.onseeking = () => { if (state !== 'preparing' && !swapping) lastT = audio.currentTime; };
audio.ontimeupdate = () => {
  if (state !== 'playing' || swapping) return;
  if (audio.loop && audio.currentTime < position - 60) { round++; audio.loop = round < rounds(); }
  position = audio.currentTime; logListening(position); drawTime(position);
};
// Every move goes through here, so the only other jump back is the track repeating.
function seekTo(t) {
  if (state !== 'playing' && state !== 'paused') return;
  position = lastT = Math.max(0, Math.min(plan.duration, t));
  if (swapping) moved = true; else audio.currentTime = position;
  drawTime(position);
}
$('seek').oninput = e => seekTo(+e.target.value);
if ('mediaSession' in navigator) {
  navigator.mediaSession.setActionHandler('play', () => setWant(true));
  navigator.mediaSession.setActionHandler('pause', () => setWant(false));
  try { navigator.mediaSession.setActionHandler('seekto', e => seekTo(e.seekTime)); } catch {} // older phones have no such control
}

// ---------- settings ----------
document.querySelectorAll('[data-set-mode]').forEach(b => { b.onclick = () => { prefs.mode = b.dataset.setMode; $('caption').textContent = ''; save(); draw(); }; });
const remix = () => { // wait for the slider to settle, then rebuild the track once
  save(); clearTimeout(remixTimer);
  if (state !== 'idle' && clips) remixTimer = setTimeout(render, 400);
};
document.querySelectorAll('[data-sound]').forEach(b => { b.onclick = () => { prefs.sound = b.dataset.sound; if (!prefs[noiseKey()]) $('noise').value = prefs[noiseKey()] = 50; remix(); press('[data-sound]', x => x === b); }; });
document.querySelectorAll('[data-breath]').forEach(b => { b.onclick = () => { prefs.breath = b.dataset.breath; save(); draw(); }; });
for (const k of ['noise', 'tone', 'voice']) $(k).onchange = e => { prefs[k === 'noise' ? noiseKey() : k] = +e.target.value; remix(); };
$('test').onchange = e => { prefs.test = e.target.checked; save(); draw(); };
$('restart').onclick = () => { // earlier results are kept and counted
  const k = id(), r = TideTrial.result(rated());
  (prefs.past[k] ||= []).push({ ...r, skips: prefs.skips[k] });
  delete prefs.trials[k]; delete prefs.skips[k]; delete prefs.pending[k]; save(); draw();
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (state === 'idle') drawTest(true); else unfreeze();
});
addEventListener('storage', e => { // another open tab saved something: keep its ratings
  if (e.key !== 'tidelamp') return;
  if (state === 'idle') { sync(); draw(); return; }
  const { trials, pending, skips, past, turn } = tidy(e.newValue); // the rest waits until this session ends
  take({ trials, pending, skips, past, turn }); drawTest(false);
});
addEventListener('resize', () => drawTime(position));
draw();
if ('serviceWorker' in navigator && isSecureContext) {
  let updating = !!navigator.serviceWorker.controller; // false on the first visit, when the first change is only the install
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!updating) { updating = true; return; }
    stale = true; if (state === 'idle') location.reload(); // a new version is ready: use it as soon as nothing is playing
  });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
}
