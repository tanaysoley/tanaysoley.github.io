// Surang: page wiring. Settings, microphone and pitch, tanpura, the stage
// file, and the start / settings / result screens around the game canvas.
// Pitch detection, swar names and the tanpura are shared with Sur.

import { WESTERN, saFrequency, swarHTML, mod12, tanpuraFirstString } from '../../sur/js/music.js';
import { PitchDetector } from '../../sur/js/pitch.js';
import { Tanpura, NotePlayer } from '../../sur/js/audio.js';
import { parseStages } from './notation.js';
import { loadTheme } from './sprites.js';
import { Surang } from './game.js';

const WIDTHS = [
  { id: 'wide', label: 'Wide', cents: 40 },
  { id: 'medium', label: 'Medium', cents: 25 },
  { id: 'narrow', label: 'Narrow', cents: 15 },
];
const TEMPOS = [
  { id: 'slow', label: 'Slow', bpm: 60 },
  { id: 'medium', label: 'Medium', bpm: 80 },
  { id: 'fast', label: 'Fast', bpm: 110 },
];

const DEFAULTS = {
  saName: 'C#', saOct: 3,
  width: 'medium', tempo: 'medium',
  script: 'dev',
  gateDb: -50,
  tanpura: false, tanpuraVol: 0.5,
  stage: 0,
};
const STORE = 'surang.settings.v1';
const DEFAULT_THEME = 'lagoon'; // ?theme=<name> picks another; ?theme=placeholder for the code-drawn art
const S = (() => {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORE) || '{}') }; } catch { return { ...DEFAULTS }; }
})();
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(S)); } catch { /* private mode */ } };

const $ = (id) => document.getElementById(id);
const FONT = '"Noto Sans Devanagari", "Inter", system-ui, sans-serif';
const params = new URLSearchParams(location.search);

let saFreq = saFrequency(S.saName, S.saOct);
const noteFreq = (n) => saFreq * Math.pow(2, n / 12);

// ---------------------------------------------------------------------------
// Audio and pitch
// ---------------------------------------------------------------------------

let ctx = null;
let detector = null;
let tanpura = null;
let notePlayer = null;
let usedSwars = new Set([0, 7]);

function ensureAudio() {
  if (ctx) return;
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  detector = new PitchDetector(ctx);
  tanpura = new Tanpura(ctx);
  tanpura.setVolume(S.tanpuraVol);
  tanpura.setTuning(saFreq, tanpuraFirstString(usedSwars));
  notePlayer = new NotePlayer(ctx);
}

const pitch = { voiced: false, semis: null, lastVoiced: 0, hist: [] };
function updatePitch(now) {
  if (!detector || !detector.source) return;
  const r = detector.read(S.gateDb);
  if (r.freq) {
    pitch.hist.push(12 * Math.log2(r.freq / saFreq));
    if (pitch.hist.length > 5) pitch.hist.shift();
    const sorted = [...pitch.hist].sort((a, b) => a - b);
    pitch.semis = sorted[sorted.length >> 1];
    pitch.voiced = true;
    pitch.lastVoiced = now;
  } else if (now - pitch.lastVoiced > 250) { // bridge the detector's short dropouts
    pitch.voiced = false;
    pitch.hist.length = 0;
  }
}

function playNote(n, dur) {
  ensureAudio();
  if (ctx.state === 'suspended') ctx.resume();
  notePlayer.play(noteFreq(n), dur);
}

// ---------------------------------------------------------------------------
// Game
// ---------------------------------------------------------------------------

const game = new Surang({
  canvas: $('game'),
  script: () => S.script,
  font: FONT,
  playNote,
  tol: () => WIDTHS.find((w) => w.id === S.width).cents / 100,
  beat: () => 60 / TEMPOS.find((t) => t.id === S.tempo).bpm,
  onStage: (i) => { S.stage = i; save(); },
  onFinish: showResult,
  topInset: () => 48, // room for the title
});
window.surang = { game, settings: S, simulate: (f) => detector && detector.simulate(f) };

let stages = [];
let started = false;

async function loadStages() {
  let text = '';
  try {
    const res = await fetch('stages.txt', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`${res.status}`);
    text = await res.text();
  } catch (e) {
    showStageErrors([`Couldn't load stages.txt (${e.message}).`]);
    return;
  }
  const parsed = parseStages(text);
  stages = parsed.stages;
  showStageErrors(parsed.errors);
  if (!stages.length) return;
  usedSwars = new Set(stages.flatMap((s) => s.items.filter((i) => i.n !== null).map((i) => mod12(i.n))));
  if (tanpura) tanpura.setTuning(saFreq, tanpuraFirstString(usedSwars));
  game.load(stages.map((s) => ({ items: s.items })));
  game.cur = Math.min(S.stage, stages.length - 1);
  game.respawn();
  renderStageList();
}

function showStageErrors(errors) {
  const el = $('stageErr');
  el.hidden = !errors.length;
  el.innerHTML = errors.map((e) => `stages.txt ${e}`).join('<br>');
  if (errors.length) console.warn('stages.txt:', errors);
}

// ---------------------------------------------------------------------------
// Screens
// ---------------------------------------------------------------------------

async function start() {
  const err = $('startErr');
  err.hidden = true;
  ensureAudio();
  if (ctx.state === 'suspended') await ctx.resume();
  try {
    if (params.has('sim')) detector.simulate(null);
    else await detector.startMic();
  } catch (e) {
    err.textContent = e && e.name === 'NotAllowedError'
      ? 'The microphone is blocked. Allow it in your browser’s site settings, then tap again.'
      : `Couldn't open the microphone (${e && e.message ? e.message : e}).`;
    err.hidden = false;
    return;
  }
  if (matchMedia('(pointer: coarse)').matches && document.documentElement.requestFullscreen) {
    document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
  }
  if (S.tanpura) tanpura.start();
  $('start').hidden = true;
  started = true;
  if (stages.length) game.start(S.stage);
}
$('startBtn').addEventListener('click', start);

function openSettings() {
  game.pause();
  syncSettings();
  renderStageList();
  $('settings').hidden = false;
  $('settings').scrollTop = 0;
}
function closeSettings() {
  $('settings').hidden = true;
  if (started) game.resume();
}
$('gear').addEventListener('click', openSettings);
$('closeSettings').addEventListener('click', closeSettings);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!$('settings').hidden) closeSettings();
    else openSettings();
  }
});
document.addEventListener('visibilitychange', () => { if (document.hidden) game.pause(); else if ($('settings').hidden && $('result').hidden) game.resume(); });

function showResult({ stages: played, resets }) {
  const total = resets.reduce((a, b) => a + b, 0);
  const clean = resets.filter((r) => r === 0).length;
  const worst = played.map((st, i) => ({ st, r: resets[i] })).filter((d) => d.r > 0).sort((a, b) => b.r - a.r).slice(0, 3);
  $('resultBody').innerHTML = `
    <h2>All tunnels cleared</h2>
    <div class="stats">
      <div><b>${played.length}</b><span>stages</span></div>
      <div><b>${clean}</b><span>first try</span></div>
      <div><b>${total}</b><span>restarts</span></div>
    </div>
    ${worst.length ? `<div class="worst">${worst.map((d) => `<div><span>${stageHTML(d.st.src.items)}</span><span class="muted">${d.r}×</span></div>`).join('')}</div>` : ''}`;
  $('result').hidden = false;
}
$('again').addEventListener('click', () => {
  $('result').hidden = true;
  game.start(game.firstStage || 0);
});
$('resultSettings').addEventListener('click', () => {
  $('result').hidden = true;
  openSettings();
});

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

const FRACTIONS = { '1/2': '½', '1/3': '⅓', '2/3': '⅔', '1/4': '¼', '3/4': '¾', '1/8': '⅛' };

/** A non-whole length as a small fraction: ½, 1½, 5/3 ... */
function fmtFraction(b) {
  for (const den of [2, 3, 4, 6, 8]) {
    const num = Math.round(b * den);
    if (Math.abs(b * den - num) > 1e-9) continue;
    const whole = Math.floor(num / den);
    const rest = `${num % den}/${den}`;
    const f = FRACTIONS[rest];
    if (f) return whole ? `${whole}${f}` : f;
    return `${num}/${den}`;
  }
  return b.toFixed(2);
}

/**
 * A stage as notation: held beats as avagraha (ऽ, or - in Roman letters),
 * fractions of a beat as a small fraction, silence as a muted x.
 */
function stageHTML(items) {
  const hold = S.script === 'rom' ? '-' : 'ऽ';
  return items.map((it) => {
    const whole = Math.abs(it.beats - Math.round(it.beats)) < 1e-9;
    let len = '';
    if (whole && it.beats > 1) len = ` <span class="hold">${Array(Math.round(it.beats) - 1).fill(hold).join(' ')}</span>`;
    else if (!whole) len = `<span class="beats">${fmtFraction(it.beats)}</span>`;
    if (it.n === null) return `<span class="rest">x${whole && it.beats > 1 ? `<span class="beats">${Math.round(it.beats)}</span>` : len}</span>`;
    return `${swarHTML(it.n, S.script)}${len}`;
  }).join(' ');
}

function renderStageList() {
  $('stageList').innerHTML = stages.map((st, i) => `
    <button class="stage${i === game.cur ? ' current' : ''}" data-stage="${i}">
      <span class="num">${i + 1}</span><span class="line">${stageHTML(st.items)}</span>
    </button>`).join('');
  $('stageList').querySelectorAll('[data-stage]').forEach((b) => b.addEventListener('click', () => {
    S.stage = +b.dataset.stage;
    save();
    $('settings').hidden = true;
    $('result').hidden = true;
    if (started) game.start(S.stage);
    else { game.cur = S.stage; game.respawn(); }
  }));
}

function seg(el, name, list, current, label, onChange) {
  el.innerHTML = list.map((d) => `
    <label><input type="radio" name="${name}" value="${d.id}" ${d.id === current ? 'checked' : ''}><span>${label(d)}</span></label>`).join('');
  el.querySelectorAll('input').forEach((r) => r.addEventListener('change', () => onChange(r.value)));
}

/** Width or tempo changed: rebuild and restart the current stage. */
function relayout() {
  save();
  if (!stages.length) return;
  if (started) game.start(game.cur);
  else { game.build(); game.respawn(); }
}

function syncSettings() {
  $('saName').innerHTML = WESTERN.map((n) => `<option ${n === S.saName ? 'selected' : ''}>${n}</option>`).join('');
  $('saOct').innerHTML = [2, 3, 4, 5].map((o) => `<option value="${o}" ${o === S.saOct ? 'selected' : ''}>octave ${o}</option>`).join('');
  $('saHz').textContent = `${saFreq.toFixed(1)} Hz`;
  seg($('widthSeg'), 'width', WIDTHS, S.width, (d) => `${d.label} <small>±${d.cents}¢</small>`, (v) => { S.width = v; relayout(); });
  seg($('tempoSeg'), 'tempo', TEMPOS, S.tempo, (d) => `${d.label} <small>${d.bpm} bpm</small>`, (v) => { S.tempo = v; relayout(); });
  seg($('scriptSeg'), 'script', [{ id: 'dev', label: 'सा रे ग' }, { id: 'rom', label: 'Sa Re Ga' }], S.script, (d) => d.label, (v) => {
    S.script = v;
    save();
    document.documentElement.lang = v === 'dev' ? 'hi' : 'en';
    renderStageList();
  });
  $('tanpura').checked = S.tanpura;
  $('tanpuraVol').value = S.tanpuraVol;
  $('gate').value = S.gateDb;
  $('gateVal').textContent = `${S.gateDb} dB`;
}

function setSa() {
  S.saName = $('saName').value;
  S.saOct = +$('saOct').value;
  saFreq = saFrequency(S.saName, S.saOct);
  pitch.hist.length = 0;
  if (tanpura) tanpura.setTuning(saFreq, tanpuraFirstString(usedSwars));
  $('saHz').textContent = `${saFreq.toFixed(1)} Hz`;
  save();
}
$('saName').addEventListener('change', setSa);
$('saOct').addEventListener('change', setSa);
$('tanpura').addEventListener('change', (e) => {
  S.tanpura = e.target.checked;
  save();
  if (!started) return;
  if (S.tanpura) tanpura.start(); else tanpura.stop();
});
$('tanpuraVol').addEventListener('input', (e) => {
  S.tanpuraVol = +e.target.value;
  save();
  if (tanpura) tanpura.setVolume(S.tanpuraVol);
});
$('gate').addEventListener('input', (e) => {
  S.gateDb = +e.target.value;
  $('gateVal').textContent = `${S.gateDb} dB`;
  save();
});

// ---------------------------------------------------------------------------

document.documentElement.lang = S.script === 'dev' ? 'hi' : 'en';

let last = performance.now();
function frame(now) {
  const dt = Math.min(100, Math.max(0, now - last));
  last = now;
  updatePitch(now);
  game.tick(now, dt, pitch);
  requestAnimationFrame(frame);
}

loadTheme(params.get('theme') || DEFAULT_THEME).then((theme) => {
  game.setTheme(theme);
  return loadStages();
}).then(() => requestAnimationFrame(frame));
