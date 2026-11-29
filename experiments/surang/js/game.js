// Surang (सुरंग, "tunnel"): a side-scrolling pitch game. The ball moves
// forward only while you sing, and its height is your pitch. Each stage is a
// tunnel shaped like a short phrase from stages.txt: a passage at each swar's
// height, as long as the swar is held, joined by vertical shafts. Touch a
// wall, or go quiet inside a tunnel (the ball drops to the floor), and you go
// back to the start of the stage. Pads between stages are where you breathe;
// a silence (x) inside a stage is a gap the ball rolls across on its own.
//
// World units: x = seconds, y = semitones from madhya Sa (up).

import { mod12, drawSwar } from '../../sur/js/music.js';

const PAD_LEN = 1.0;        // seconds of singing to cross a pad
const JOINT = 0.55;         // width of a vertical shaft, in beats...
const JOINT_MAX_FRAC = 0.8; // ...but at most this fraction of the shorter swar
const TOOTH_MIN = 0.5;      // seconds; thinner rock between two shafts is opened up
// Going quiet: the ball sinks with an acceleration that grows from zero, so
// it drifts off its line gently and then falls (y = SINK·t³/6: 0.02 semitones
// after 0.3 s, 0.11 after 0.5 s, 0.31 after 0.7 s).
const SINK = 5.5;           // semitones / s³
const FALL_MAX = 30;        // semitones / s, top falling speed
const FOLLOW = 0.05;        // ball → pitch smoothing time constant, seconds
const RETURN = 0.15;        // ...slower just after the voice comes back, easing to FOLLOW
const RETURN_TIME = 0.3;    // seconds that slower return lasts
const SPEED_UP = 0.12;      // seconds from standing to full forward speed
const SLOW_DOWN = 0.2;      // seconds from full speed to standing (a short glide)
const FAIL_TIME = 0.8;
const GUTTER = 30;          // px, lane labels on the left
const PPS_MIN = 55;         // px per second, when a stage must scroll
const PPS_MAX = 120;
const MIN_SPAN = 10;        // semitones the view always shows
const ROCK_TOP = 1.4;       // semitones of rock above the highest passage
const PAD_DROP = 1.1;       // pad surface, semitones below a stage's lowest swar
const FAR = 1000;           // seconds / semitones: "off past the edge of the level"

const inside = (rects, x, y) => rects.some((r) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1);
const ptKey = (x, y) => `${x.toFixed(6)}|${y.toFixed(6)}`;

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------

function subtract(intervals, a, b) {
  const out = [];
  for (const [s, e] of intervals) {
    if (b <= s || a >= e) { out.push([s, e]); continue; }
    if (a > s) out.push([s, a]);
    if (b < e) out.push([b, e]);
  }
  return out;
}

/**
 * Outline of a union of rectangles, as wall segments with the side the rock
 * is on: { o: 'h'|'v', c, a, b, out }. 'h' is the line y = c from x = a..b,
 * out = +1 means rock at +y; 'v' is x = c from y = a..b, out = +1 means rock
 * at +x. `open` rects count as open space but get no walls (tunnel mouths).
 */
function outline(rects, open) {
  const all = rects.concat(open);
  const E = 1e-7;
  const groups = new Map();
  const add = (o, c, out, iv) => {
    const key = `${o}|${c.toFixed(6)}|${out}`;
    if (!groups.has(key)) groups.set(key, { o, c, out, iv: [] });
    groups.get(key).iv.push(...iv);
  };
  for (const r of rects) {
    let iv = [[r.x0, r.x1]];
    for (const q of all) if (q !== r && q.y0 <= r.y1 + E && q.y1 > r.y1 + E) iv = subtract(iv, q.x0, q.x1);
    add('h', r.y1, 1, iv);
    iv = [[r.x0, r.x1]];
    for (const q of all) if (q !== r && q.y1 >= r.y0 - E && q.y0 < r.y0 - E) iv = subtract(iv, q.x0, q.x1);
    add('h', r.y0, -1, iv);
    iv = [[r.y0, r.y1]];
    for (const q of all) if (q !== r && q.x1 >= r.x0 - E && q.x0 < r.x0 - E) iv = subtract(iv, q.y0, q.y1);
    add('v', r.x0, -1, iv);
    iv = [[r.y0, r.y1]];
    for (const q of all) if (q !== r && q.x0 <= r.x1 + E && q.x1 > r.x1 + E) iv = subtract(iv, q.y0, q.y1);
    add('v', r.x1, 1, iv);
  }
  const segs = [];
  for (const g of groups.values()) {
    const iv = g.iv.filter(([s, e]) => e - s > 1e-6).sort((p, q) => p[0] - q[0]);
    let cur = null;
    for (const [s, e] of iv) {
      if (cur && s <= cur[1] + 1e-6) cur[1] = Math.max(cur[1], e);
      else { if (cur) segs.push({ o: g.o, c: g.c, out: g.out, a: cur[0], b: cur[1] }); cur = [s, e]; }
    }
    if (cur) segs.push({ o: g.o, c: g.c, out: g.out, a: cur[0], b: cur[1] });
  }
  return segs;
}

/** Corners of the outline, with their type and the quadrant the rock square sits in. */
function corners(segs, rects) {
  const pts = new Map();
  for (const s of segs) {
    const ends = s.o === 'h' ? [[s.a, s.c], [s.b, s.c]] : [[s.c, s.a], [s.c, s.b]];
    for (const [x, y] of ends) pts.set(ptKey(x, y), [x, y]);
  }
  const out = new Map();
  const e = 1e-5;
  for (const [key, [x, y]] of pts) {
    const q = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([sx, sy]) => ({ sx, sy, open: inside(rects, x + sx * e, y + sy * e) }));
    const n = q.filter((d) => d.open).length;
    if (n === 1) {
      const p = q.find((d) => d.open);
      out.set(key, { x, y, type: 'in', sx: -p.sx, sy: -p.sy });
    } else if (n === 3) {
      const r = q.find((d) => !d.open);
      out.set(key, { x, y, type: 'out', sx: r.sx, sy: r.sy });
    }
  }
  return out;
}

/** One tunnel: passages for each swar plus the shafts between them. */
function buildTunnel(notes, t0, beat, tol) {
  let t = t0;
  const segs = notes.map((it) => {
    const s = { n: it.n, s: t, e: t + it.beats * beat };
    t = s.e;
    return s;
  });
  const rects = segs.map((s) => ({ x0: s.s, x1: s.e, y0: s.n - tol, y1: s.n + tol }));
  const joints = [];
  const seams = [];
  for (let i = 0; i < segs.length - 1; i++) {
    const a = segs[i];
    const b = segs[i + 1];
    if (a.n === b.n) { seams.push({ x: a.e, n: a.n }); joints.push(null); continue; }
    const J = Math.min(JOINT * beat, JOINT_MAX_FRAC * Math.min(a.e - a.s, b.e - b.s));
    const j = { x0: a.e - J / 2, x1: a.e + J / 2, y0: Math.min(a.n, b.n) - tol, y1: Math.max(a.n, b.n) + tol };
    joints.push(j);
    rects.push(j);
  }
  // A short peak or valley leaves a sliver of rock between the shaft in and
  // the shaft out. Open it up rather than draw a needle.
  for (let k = 1; k < segs.length - 1; k++) {
    const jl = joints[k - 1];
    const jr = joints[k];
    if (!jl || !jr || jr.x0 - jl.x1 >= TOOTH_MIN) continue;
    const y0 = Math.max(jl.y0, jr.y0);
    const y1 = Math.min(jl.y1, jr.y1);
    if (y1 > y0) rects.push({ x0: jl.x1, x1: jr.x0, y0, y1 });
  }
  return { t0, t1: t, segs, rects, seams };
}

// ---------------------------------------------------------------------------

export class Surang {
  /**
   * opts: canvas, script(), font, playNote(n, dur), tol() in semitones,
   *       beat() in seconds, onStage(i), onFinish(stats)
   */
  constructor(opts) {
    this.o = opts;
    this.canvas = opts.canvas;
    this.g = this.canvas.getContext('2d');
    this.state = 'idle'; // idle | playing | paused | done
    this.theme = null;
    this.cam = { left: 0, pps: 80, ppsemi: 30, top: 13, ox: GUTTER + 6, oy: 0, init: false };
    this.trail = [];
    this.sparks = [];
    this.geoCache = new Map();
    this.size = { w: 0, h: 0, dpr: 1 };
    this.cur = 0;
    this.canvas.addEventListener('pointerdown', (e) => this.onTap(e));
  }

  setTheme(theme) { this.theme = theme; this.patterns = null; }

  // -------------------------------------------------------------------- level

  /** stages: parsed stages ({ items: [{ n, beats }] }) from stages.txt. */
  load(stages) {
    this.source = stages;
    this.build();
  }

  build() {
    const beat = this.o.beat();
    const tol = this.o.tol();
    const stages = [];
    let x = 0;
    let prevLo = null;
    for (const src of this.source) {
      const notes = src.items.filter((it) => it.n !== null).map((it) => it.n);
      const lo = Math.min(...notes);
      const hi = Math.max(...notes);
      const padY = Math.min(lo, prevLo ?? lo) - PAD_DROP;
      const padStart = x;
      const tunnels = [];
      const pads = [{ a: padStart, b: padStart + PAD_LEN, y: padY, start: true }];
      let t = padStart + PAD_LEN;
      let run = [];
      const flush = () => {
        if (!run.length) return;
        const tn = buildTunnel(run, t, beat, tol);
        tunnels.push(tn);
        t = tn.t1;
        run = [];
      };
      for (const it of src.items) {
        if (it.n === null) {
          flush();
          const gap = it.beats * beat;
          pads.push({ a: t, b: t + gap, y: lo - PAD_DROP, start: false });
          t += gap;
        } else {
          run.push(it);
        }
      }
      flush();
      stages.push({ src, notes, lo, hi, padY, gapY: lo - PAD_DROP, padStart, tunnels, pads, end: t });
      x = t;
      prevLo = lo;
    }
    const last = stages[stages.length - 1];
    const levelLo = Math.min(...stages.map((s) => s.lo));
    const levelHi = Math.max(...stages.map((s) => s.hi));
    const used = new Set(stages.flatMap((s) => s.notes.map(mod12)));
    const lanes = [];
    for (let n = levelLo; n <= levelHi; n++) if (used.has(mod12(n))) lanes.push(n);
    this.L = { stages, end: x, finalPad: { a: x, b: x + PAD_LEN * 2, y: last.lo - PAD_DROP }, lanes, tol, beat };
    this.geoCache.clear();
    this.cur = Math.min(this.cur, stages.length - 1);
  }

  get stageCount() { return this.L ? this.L.stages.length : 0; }

  start(stageIdx) {
    this.build();
    this.cur = Math.max(0, Math.min(stageIdx, this.L.stages.length - 1));
    this.firstStage = this.cur;
    this.resets = this.L.stages.map(() => 0);
    this.elapsed = 0;
    this.done = false;
    this.respawn();
    this.cam.init = false;
    this.state = 'playing';
    this.o.onStage && this.o.onStage(this.cur);
  }

  pause() { if (this.state === 'playing') this.state = 'paused'; }
  resume() { if (this.state === 'paused') this.state = 'playing'; }

  respawn() {
    const st = this.L.stages[this.cur];
    this.ball = { x: st.padStart + 0.2, y: st.padY + 0.4, vy: 0, quiet: 1, sung: 0, speed: 0, mode: 'live', failT: 0, moving: false };
    this.trail = [];
    this.flash = null;
  }

  /** Where the ball is: in a tunnel, before one (with the tunnel), or past them all. */
  locate(st, x) {
    for (let i = 0; i < st.tunnels.length; i++) {
      const tn = st.tunnels[i];
      if (x >= tn.t0 && x <= tn.t1) return { tunnel: tn, i, inside: true };
      if (x < tn.t0) return { tunnel: tn, i, inside: false, gap: i > 0 };
    }
    return { tunnel: null, inside: false };
  }

  floorAt(x) {
    const st = this.L.stages[this.cur];
    if (this.done) return this.L.finalPad.y;
    const pad = st.pads.find((p) => x >= p.a - 0.5 && x <= p.b + 0.5);
    return pad ? pad.y : st.padY;
  }

  // ---------------------------------------------------------------- per frame

  resize() {
    const c = this.canvas;
    const w = c.clientWidth;
    const h = c.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (w !== this.size.w || h !== this.size.h || dpr !== this.size.dpr) {
      this.size = { w, h, dpr };
      c.width = Math.max(1, Math.round(w * dpr));
      c.height = Math.max(1, Math.round(h * dpr));
      this.geoCache.clear();
    }
  }

  tick(now, dtMs, pitch) {
    this.resize();
    if (!this.theme || !this.L || !this.size.w) return;
    const dt = Math.min(0.05, dtMs / 1000);
    if (this.state === 'playing') this.step(dt, pitch);
    if (!this.ball) this.respawn();
    this.updateCamera(dt);
    this.render(dt);
  }

  get rPx() { return Math.max(8, Math.min(14, this.cam.ppsemi * 0.3)); }

  step(dt, pitch) {
    const b = this.ball;
    const L = this.L;
    const st = L.stages[this.cur];
    this.elapsed += dt;
    const rs = this.rPx / this.cam.ppsemi;
    const rx = this.rPx / this.cam.pps;

    if (b.mode === 'fail') {
      b.failT += dt;
      if (b.failT >= FAIL_TIME) {
        this.resets[this.cur]++;
        this.respawn();
      }
      return;
    }

    const voiced = pitch.voiced && pitch.semis != null;
    const loc = this.done ? { tunnel: null, inside: false } : this.locate(st, b.x);
    const floor = this.floorAt(b.x) + rs;
    const topY = this.cam.top - rs;
    b.moving = false;

    if (voiced) {
      b.quiet = 0;
      b.vy = 0;
      b.sung += dt;
      // Just after a silence the ball rises back to the voice a little slower,
      // so a short drop doesn't snap back up.
      const tc = FOLLOW + (RETURN - FOLLOW) * Math.max(0, 1 - b.sung / RETURN_TIME);
      const target = Math.min(topY, Math.max(loc.inside ? -1e9 : floor, pitch.semis));
      b.y += (target - b.y) * (1 - Math.exp(-dt / tc));
    } else {
      if (b.quiet === 0) b.sung = 0;
      b.quiet += dt;
      b.vy = Math.max(-FALL_MAX, b.vy - SINK * b.quiet * dt);
      b.y += b.vy * dt;
      if (!loc.inside && b.y <= floor) { b.y = floor; b.vy = 0; }
    }

    // Forward: while singing, or on its own across a silence (x) gap. The
    // speed eases up and down rather than switching on and off.
    const go = voiced || loc.gap;
    b.speed = go ? Math.min(1, b.speed + dt / SPEED_UP) : Math.max(0, b.speed - dt / SLOW_DOWN);
    if (b.speed > 0) {
      let nx = b.x + b.speed * dt;
      // Wait at a tunnel mouth until the first swar is in tune.
      if (!loc.inside && loc.tunnel) {
        const gate = loc.tunnel.t0 - 2 * rx;
        if (nx > gate && Math.abs(b.y - loc.tunnel.segs[0].n) > L.tol) {
          nx = Math.max(b.x, gate);
          b.speed = 0;
        }
      }
      if (this.done) nx = Math.min(nx, L.finalPad.b - 0.3);
      b.moving = voiced && nx > b.x;
      if (nx > b.x) this.trail.push({ x: nx, y: b.y });
      b.x = nx;
    }
    while (this.trail.length && this.trail[0].x < b.x - 3) this.trail.shift();

    if (!this.done) {
      const now = this.locate(st, b.x);
      if (now.inside && !inside(now.tunnel.rects, b.x, b.y)) {
        this.fail(this.cur);
        return;
      }
      if (b.x > st.end) {
        if (this.cur + 1 >= L.stages.length) {
          this.done = true;
          this.doneAt = this.elapsed;
        } else {
          this.cur++;
          this.o.onStage && this.o.onStage(this.cur);
        }
      }
    }
    if (this.done && this.elapsed - this.doneAt > 1.2 && this.state === 'playing') {
      this.state = 'done';
      const resets = this.resets.slice(this.firstStage);
      this.o.onFinish && this.o.onFinish({
        stages: this.L.stages.slice(this.firstStage),
        resets,
        firstStage: this.firstStage,
        time: this.elapsed,
      });
    }
  }

  fail(si) {
    const b = this.ball;
    b.mode = 'fail';
    b.failT = 0;
    const geo = this.terrain(si);
    const bx = this.X(b.x);
    const by = this.Y(b.y);
    let best = null;
    let bestD = Infinity;
    for (const s of geo.segs) {
      let d;
      if (s.o === 'h') {
        const cx = Math.max(this.X(s.a), Math.min(this.X(s.b), bx));
        d = Math.hypot(cx - bx, this.Y(s.c) - by);
      } else {
        const cy = Math.max(this.Y(s.b), Math.min(this.Y(s.a), by));
        d = Math.hypot(this.X(s.c) - bx, cy - by);
      }
      if (d < bestD) { bestD = d; best = s; }
    }
    this.flash = best ? { seg: best, si } : null;
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 60 + Math.random() * 140;
      this.sparks.push({ x: bx, y: by, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, life: 0.6 + Math.random() * 0.3, t: 0 });
    }
  }

  // ------------------------------------------------------------------- camera

  updateCamera(dt) {
    const { w, h } = this.size;
    const L = this.L;
    const cam = this.cam;
    const st = L.stages[this.cur];

    // Vertical: fit this stage, from a strip of ground below its pads to the
    // top of its rock, never less than MIN_SPAN; spare room goes to the sky.
    let bottom = Math.min(st.padY, st.gapY) - 1.2;
    let top = st.hi + L.tol + ROCK_TOP + 0.8;
    if (top - bottom < MIN_SPAN) {
      const extra = MIN_SPAN - (top - bottom);
      top += extra * 0.85;
      bottom -= extra * 0.15;
    }
    const topPad = 8 + (this.o.topInset ? this.o.topInset() : 0);
    const ppsemi = (h - topPad - 8) / (top - bottom);

    // Horizontal: show the whole stage if it fits, else follow the ball.
    const view = w - cam.ox - 8;
    const startX = st.padStart;
    const endX = this.done ? L.finalPad.b : st.end + 0.35;
    const fit = view / (endX - startX);
    let pps;
    let left;
    if (fit >= PPS_MIN) {
      pps = Math.min(fit, PPS_MAX);
      left = startX;
    } else {
      pps = PPS_MIN;
      const bx = this.ball ? this.ball.x : startX;
      left = Math.max(startX, Math.min(endX - view / pps, bx - (view * 0.3) / pps));
    }
    // The scenery stands on this stage's ground.
    const ground = this.done ? L.finalPad.y : Math.min(st.padY, st.gapY);
    cam.oy = topPad;
    if (!cam.init) {
      Object.assign(cam, { pps, left, top, ppsemi, ground, init: true });
    } else {
      const k = 1 - Math.exp(-dt / 0.3);
      cam.pps += (pps - cam.pps) * k;
      cam.left += (left - cam.left) * k;
      cam.top += (top - cam.top) * k;
      cam.ppsemi += (ppsemi - cam.ppsemi) * k;
      cam.ground += (ground - cam.ground) * k;
    }
  }

  X(x) { return this.cam.ox + (x - this.cam.left) * this.cam.pps; }
  Y(y) { return this.cam.oy + (this.cam.top - y) * this.cam.ppsemi; }

  /**
   * Drawn shape of one stage. Each tunnel is a block of rock standing on the
   * ground, its passages grown by the ball's radius; the pads are the ground's
   * surface between the blocks. Built as the open space above it all, so the
   * outline gives every wall: passages, block tops, cliff faces, pad tops.
   */
  terrain(si) {
    const rx = this.rPx / this.cam.pps;
    const ry = this.rPx / this.cam.ppsemi;
    const key = `${si}|${rx.toFixed(4)}|${ry.toFixed(4)}`;
    const hit = this.geoCache.get(key);
    if (hit) return hit;
    const L = this.L;
    const st = L.stages[si];
    const blocks = (s) => s.tunnels.map((tn) => {
      const x0 = tn.t0 - rx;
      const x1 = tn.t1 + rx;
      const top = Math.max(...tn.segs.map((g) => g.n)) + L.tol + ROCK_TOP;
      const passages = tn.rects.map((r) => ({ x0: r.x0 - rx, x1: r.x1 + rx, y0: r.y0 - ry, y1: r.y1 + ry }));
      return { tn, x0, x1, top, passages, sky: { x0, x1, y0: top, y1: FAR } };
    });
    // A pad's ground reaches the cliff faces on either side.
    const ground = (p, first, last) => ({
      x0: first ? -FAR : p.a + rx,
      x1: last ? FAR : p.b - rx,
      top: p.y,
      sky: { x0: first ? -FAR : p.a + rx, x1: last ? FAR : p.b - rx, y0: p.y, y1: FAR },
    });
    const isLast = si === L.stages.length - 1;
    const own = blocks(st);
    const pads = st.pads.map((p, i) => ground(p, si === 0 && i === 0, false));
    if (isLast) pads.push(ground(L.finalPad, false, true));
    // Neighbours count as open space, without walls of their own here.
    const open = [];
    if (si > 0) {
      const prev = blocks(L.stages[si - 1]).pop();
      open.push(prev.sky, ...prev.passages);
    }
    if (!isLast) open.push(ground(L.stages[si + 1].pads[0], false, false).sky);
    const rects = [...own.flatMap((b) => [b.sky, ...b.passages]), ...pads.map((p) => p.sky)];
    const segs = outline(rects, open).filter((s) => Math.abs(s.c) < FAR / 2);
    const all = rects.concat(open);
    const geo = {
      solids: [...own, ...pads],
      passages: own.flatMap((b) => b.passages),
      seams: own.flatMap((b) => b.tn.seams),
      segs,
      corners: corners(segs, all),
      x0: pads.length ? Math.min(...pads.map((p) => p.x0)) : own[0].x0,
      x1: Math.max(...own.map((b) => b.x1), ...pads.map((p) => p.x1)),
    };
    if (this.geoCache.size > 40) this.geoCache.clear();
    this.geoCache.set(key, geo);
    return geo;
  }

  // ------------------------------------------------------------------- render

  pattern(name) {
    this.patterns = this.patterns || {};
    // The trim repeats along the wall only: wrapping it vertically would bleed
    // its passage-side lip into the row on the rock side.
    const repeat = name === 'edge' ? 'repeat-x' : 'repeat';
    if (!this.patterns[name]) this.patterns[name] = this.g.createPattern(this.theme.sprites[name], repeat);
    return this.patterns[name];
  }

  render(dt) {
    const g = this.g;
    const { w, h, dpr } = this.size;
    const { sprites: S, config: C } = this.theme;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);

    const sky = S['bg-sky'];
    const sk = Math.max(w / sky.width, h / sky.height);
    g.drawImage(sky, (w - sky.width * sk) / 2, (h - sky.height * sk) / 2, sky.width * sk, sky.height * sk);
    // The hills stand on the ground the tunnels stand on.
    const base = Math.min(h, this.Y(this.cam.ground)) + 2;
    this.parallax(S['bg-far'], 0.12, h * 0.45, base);
    this.parallax(S['bg-near'], 0.3, h * 0.25, base);

    const L = this.L;
    const first = Math.max(0, this.cur - 1);
    for (let i = first; i < Math.min(L.stages.length, first + 4); i++) this.drawStage(i);
    this.drawExit();
    this.drawLanes();
    this.drawTrail();
    this.drawBall();
    this.drawSparks(dt);
    this.drawGutter();

    if (this.ball && this.ball.mode === 'fail') {
      g.strokeStyle = C.fail;
      g.globalAlpha = Math.max(0, 1 - this.ball.failT / FAIL_TIME);
      g.lineWidth = 6;
      g.strokeRect(3, 3, w - 6, h - 6);
      g.globalAlpha = 1;
    }
  }

  /** A seamless strip of scenery whose bottom edge sits at y = base. */
  parallax(img, factor, height, base) {
    const g = this.g;
    const { w } = this.size;
    const s = height / img.height;
    const tw = img.width * s;
    const scroll = this.cam.left * this.cam.pps * factor;
    const shift = ((scroll % tw) + tw) % tw;
    // Art that doesn't tile seamlessly can be mirrored every other copy.
    const mirror = this.theme.config.parallaxMirror;
    let k = Math.floor(scroll / tw);
    for (let x = -shift; x < w; x += tw, k++) {
      if (mirror && k % 2 !== 0) {
        g.save();
        g.translate(x + tw, base - height);
        g.scale(-1, 1);
        g.drawImage(img, 0, 0, tw, height);
        g.restore();
      } else {
        g.drawImage(img, x, base - height, tw, height);
      }
    }
  }

  /** One stage: rock and ground down to the bottom of the screen, the
   *  passages carved into it, then the trim along every wall. */
  drawStage(si) {
    const g = this.g;
    const { w, h } = this.size;
    const { sprites: S, config: C } = this.theme;
    const geo = this.terrain(si);
    if (this.X(geo.x1) < 0 || this.X(geo.x0) > w) return;

    const ox = this.X(0);
    const oy = this.Y(0);
    const rock = this.pattern('rock');
    rock.setTransform(new DOMMatrix().translate(ox, oy).scale(C.tile / S.rock.width));
    g.fillStyle = rock;
    g.beginPath();
    for (const r of geo.solids) {
      const x0 = Math.max(-10, this.X(r.x0));
      const x1 = Math.min(w + 10, this.X(r.x1));
      const y0 = this.Y(r.top);
      if (x1 > x0 && y0 < h) g.rect(x0, y0, x1 - x0, h - y0);
    }
    g.fill();

    const pass = this.pattern('passage');
    pass.setTransform(new DOMMatrix().translate(ox, oy).scale(C.tile / S.passage.width));
    g.fillStyle = pass;
    g.beginPath();
    for (const r of geo.passages) g.rect(this.X(r.x0), this.Y(r.y1), (r.x1 - r.x0) * this.cam.pps, (r.y1 - r.y0) * this.cam.ppsemi);
    g.fill();

    // A seam where the same swar is sung again.
    g.strokeStyle = C.seam;
    g.lineWidth = 1.5;
    g.setLineDash([3, 4]);
    for (const s of geo.seams) {
      const sx = this.X(s.x);
      g.beginPath();
      g.moveTo(sx, this.Y(s.n + this.L.tol) - this.rPx + 3);
      g.lineTo(sx, this.Y(s.n - this.L.tol) + this.rPx - 3);
      g.stroke();
    }
    g.setLineDash([]);

    this.drawTrim(geo);

    const f = this.flash;
    if (f && f.si === si && this.ball.mode === 'fail') {
      const s = f.seg;
      g.strokeStyle = C.fail;
      g.lineWidth = 4;
      g.lineCap = 'round';
      g.globalAlpha = 1 - this.ball.failT / FAIL_TIME;
      g.beginPath();
      if (s.o === 'h') { g.moveTo(this.X(s.a), this.Y(s.c)); g.lineTo(this.X(s.b), this.Y(s.c)); }
      else { g.moveTo(this.X(s.c), this.Y(s.a)); g.lineTo(this.X(s.c), this.Y(s.b)); }
      g.stroke();
      g.globalAlpha = 1;
    }
  }

  /** Wall trim along every edge of the outline, then the corner pieces. */
  drawTrim(geo) {
    const g = this.g;
    const { w, h } = this.size;
    const { sprites: S, config: C } = this.theme;
    const E = C.edge;
    const edge = this.pattern('edge');
    edge.setTransform(new DOMMatrix().translate(0, -E).scale(E / S.edge.height));
    g.fillStyle = edge;
    for (const s of geo.segs) {
      // Off-screen walls (and the ground running off past the level's ends)
      // are clipped to the screen, in whole pattern lengths so it doesn't slide.
      let a = s.a;
      let b = s.b;
      if (s.o === 'h') {
        if (this.Y(s.c) < -E || this.Y(s.c) > h + E) continue;
        const P = (S.edge.width * E) / S.edge.height / this.cam.pps;
        const lo = this.cam.left - 1;
        const hi = this.cam.left + (w + E) / this.cam.pps + 1;
        if (a < lo) a = s.out > 0 ? s.a + Math.floor((lo - s.a) / P) * P : lo;
        if (b > hi) b = s.out > 0 ? hi : s.b - Math.floor((s.b - hi) / P) * P;
      } else {
        if (this.X(s.c) < -E || this.X(s.c) > w + E) continue;
      }
      if (b <= a) continue;
      let px; let py; let rot; let len; let startKey; let endKey;
      if (s.o === 'h') {
        const y = this.Y(s.c);
        len = (b - a) * this.cam.pps;
        if (s.out > 0) { px = this.X(a); py = y; rot = 0; startKey = ptKey(a, s.c); endKey = ptKey(b, s.c); }
        else { px = this.X(b); py = y; rot = Math.PI; startKey = ptKey(b, s.c); endKey = ptKey(a, s.c); }
      } else {
        const x = this.X(s.c);
        len = (b - a) * this.cam.ppsemi;
        if (s.out > 0) { px = x; py = this.Y(b); rot = Math.PI / 2; startKey = ptKey(s.c, b); endKey = ptKey(s.c, a); }
        else { px = x; py = this.Y(a); rot = -Math.PI / 2; startKey = ptKey(s.c, a); endKey = ptKey(s.c, b); }
      }
      const cs = geo.corners.get(startKey);
      const ce = geo.corners.get(endKey);
      const t0 = cs && cs.type === 'out' ? E : 0;
      const t1 = ce && ce.type === 'out' ? E : 0;
      if (len - t0 - t1 <= 0) continue;
      g.save();
      g.translate(px, py);
      g.rotate(rot);
      g.fillRect(t0, -E, len - t0 - t1, E);
      g.restore();
    }
    for (const c of geo.corners.values()) {
      const cx = this.X(c.x);
      const cy = this.Y(c.y);
      if (cx < -E || cx > w + E || cy < -E || cy > h + E) continue;
      const img = c.type === 'out' ? S['corner-out'] : S['corner-in'];
      const qx = c.sx;
      const qy = -c.sy; // screen y points down
      const rot = qx < 0 && qy < 0 ? 0 : qx > 0 && qy < 0 ? Math.PI / 2 : qx > 0 && qy > 0 ? Math.PI : -Math.PI / 2;
      g.save();
      g.translate(cx, cy);
      g.rotate(rot);
      g.drawImage(img, -E, -E, E, E);
      g.restore();
    }
  }

  /** The gateway at the end of the level, standing on the last ground. */
  drawExit() {
    const S = this.theme.sprites;
    const fp = this.L.finalPad;
    const ex = S.exit;
    const eh = this.cam.ppsemi * 3.2;
    const ew = eh * (ex.width / ex.height);
    const x = this.X(fp.b - 0.35);
    if (x + ew < 0 || x - ew > this.size.w) return;
    this.g.drawImage(ex, x - ew / 2, this.Y(fp.y) - eh, ew, eh);
  }

  /** Swar lanes: bands centred on each swar used, edges halfway between. */
  laneBounds() {
    const lanes = this.L.lanes;
    return lanes.map((n, i) => {
      const below = i > 0 ? (n + lanes[i - 1]) / 2 : n - (lanes.length > 1 ? (lanes[1] - n) / 2 : 1);
      const above = i < lanes.length - 1 ? (n + lanes[i + 1]) / 2 : n + (lanes.length > 1 ? (n - lanes[i - 1]) / 2 : 1);
      return { n, y0: below, y1: above };
    });
  }

  targetNotes() {
    const b = this.ball;
    const st = this.L.stages[this.cur];
    if (!b || this.done) return [];
    const loc = this.locate(st, b.x);
    if (!loc.tunnel) return [];
    if (!loc.inside) return [loc.tunnel.segs[0].n];
    const segs = loc.tunnel.segs;
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      if (b.x < s.e) {
        const next = segs[i + 1];
        // The shaft's width, as buildTunnel makes it.
        const J = next && Math.min(JOINT * this.L.beat, JOINT_MAX_FRAC * Math.min(s.e - s.s, next.e - next.s));
        return next && next.n !== s.n && b.x > s.e - J / 2 ? [s.n, next.n] : [s.n];
      }
    }
    return [segs[segs.length - 1].n];
  }

  drawLanes() {
    const g = this.g;
    const { w } = this.size;
    const C = this.theme.config;
    const targets = this.targetNotes();
    this.laneBounds().forEach((l, i) => {
      const yTop = this.Y(l.y1);
      const yBot = this.Y(l.y0);
      if (yBot < 0 || yTop > this.size.h) return;
      const t = targets.indexOf(l.n);
      if (t >= 0) {
        g.fillStyle = C.laneTarget;
        g.globalAlpha = t === 0 ? 1 : 0.5;
        g.fillRect(GUTTER, yTop, w - GUTTER, yBot - yTop);
        g.globalAlpha = 1;
      } else if (i % 2 === 0) {
        g.fillStyle = C.lane;
        g.fillRect(GUTTER, yTop, w - GUTTER, yBot - yTop);
      }
      g.fillStyle = C.laneLine;
      g.fillRect(GUTTER, Math.round(yTop), w - GUTTER, 1);
      if (i === 0) g.fillRect(GUTTER, Math.round(yBot), w - GUTTER, 1);
    });
  }

  drawGutter() {
    const g = this.g;
    const { h } = this.size;
    const C = this.theme.config;
    g.fillStyle = C.gutter;
    g.fillRect(0, 0, GUTTER, h);
    const targets = this.targetNotes();
    const script = this.o.script();
    const size = script === 'rom' ? 12 : 14;
    for (const l of this.laneBounds()) {
      const y = this.Y(l.n);
      if (y < -10 || y > h + 10) continue;
      drawSwar(g, l.n, GUTTER / 2, y + size * 0.35, size, targets[0] === l.n ? C.labelTarget : C.label, script, this.o.font);
    }
  }

  drawTrail() {
    if (this.trail.length < 2) return;
    const g = this.g;
    g.strokeStyle = this.theme.config.trail;
    g.lineWidth = 2;
    g.lineJoin = 'round';
    g.beginPath();
    this.trail.forEach((p, i) => (i ? g.lineTo(this.X(p.x), this.Y(p.y)) : g.moveTo(this.X(p.x), this.Y(p.y))));
    g.stroke();
  }

  drawBall() {
    const b = this.ball;
    if (!b) return;
    const { sprites: S, config: C } = this.theme;
    const img = b.mode === 'fail' ? S['ball-hit'] : b.moving ? S['ball-sing'] : S['ball-idle'];
    const size = (2 * this.rPx) / C.ballFill;
    this.g.drawImage(img, this.X(b.x) - size / 2, this.Y(b.y) - size / 2, size, size);
  }

  drawSparks(dt) {
    const g = this.g;
    const img = this.theme.sprites.spark;
    g.globalCompositeOperation = 'lighter';
    this.sparks = this.sparks.filter((p) => {
      p.t += dt;
      if (p.t >= p.life) return false;
      p.vy += 300 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const s = 10 * (1 - p.t / p.life) + 3;
      g.globalAlpha = 1 - p.t / p.life;
      g.drawImage(img, p.x - s / 2, p.y - s / 2, s, s);
      return true;
    });
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  }

  onTap(e) {
    if (!this.L) return;
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (x > GUTTER + 6) return;
    const semis = this.cam.top - (y - this.cam.oy) / this.cam.ppsemi;
    const lane = this.laneBounds().find((l) => semis >= l.y0 && semis <= l.y1);
    if (lane) this.o.playNote(lane.n, 1.0);
  }
}
