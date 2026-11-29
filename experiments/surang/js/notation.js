// Stage notation for stages.txt.
//
//   s r g m p d n      Sa Re Ga Ma Pa Dha Ni (shuddh), middle octave
//   r' g' d' n'        komal Re, Ga, Dha, Ni
//   m'                 teevra Ma
//   s+ s++  s- s--     one or two octaves higher / lower (any number of + or -)
//   s2 s3              held for 2 or 3 beats (one beat is the default)
//   s/2 s/3 s/4        half, a third, a quarter of a beat
//   s3/2               any fraction works: one and a half beats
//   x x2 x/2           silence: a gap in the tunnel, 1, 2 or ½ beats long
//
// Marks can be combined in any order before the length: d'-2 is komal Dha in
// the lower octave held for 2 beats. One stage per line; blank lines and
// anything after a # are ignored.

const BASE = { s: 0, r: 2, g: 4, m: 5, p: 7, d: 9, n: 11 };
const ALTERED = { r: 1, g: 3, m: 6, d: 8, n: 10 }; // with ': komal, or teevra for m

const TOKEN = /^([srgmpdnx])(['+-]*)(\d+)?(?:\/(\d+))?$/;

/** Parse one token. Returns { n, beats } (n = null for silence) or { error }. */
export function parseToken(raw) {
  const t = raw.toLowerCase();
  const m = TOKEN.exec(t);
  if (!m) return { error: `"${raw}" isn't a swar` };
  const [, letter, marks, num, den] = m;
  const beats = (num ? +num : 1) / (den ? +den : 1);
  if (!(beats > 0)) return { error: `"${raw}" has no length` };
  const ticks = (marks.match(/'/g) || []).length;
  const up = (marks.match(/\+/g) || []).length;
  const down = (marks.match(/-/g) || []).length;
  if (letter === 'x') {
    if (marks) return { error: `"${raw}": silence can't have ' + or -` };
    return { n: null, beats };
  }
  if (ticks > 1) return { error: `"${raw}" has more than one '` };
  if (up && down) return { error: `"${raw}" is both higher and lower` };
  let n;
  if (ticks) {
    if (!(letter in ALTERED)) return { error: `"${raw}": ${letter} has no komal or teevra form` };
    n = ALTERED[letter];
  } else {
    n = BASE[letter];
  }
  return { n: n + 12 * (up - down), beats };
}

/**
 * Parse stages.txt. Returns { stages, errors } where each stage is
 * { line, text, items: [{ n, beats }] } and errors are "line N: message".
 */
export function parseStages(text) {
  const stages = [];
  const errors = [];
  text.split(/\r?\n/).forEach((rawLine, i) => {
    const line = rawLine.replace(/#.*/, '').trim();
    if (!line) return;
    const items = [];
    for (const tok of line.split(/[\s,]+/).filter(Boolean)) {
      const r = parseToken(tok);
      if (r.error) errors.push(`line ${i + 1}: ${r.error}`);
      else items.push(r);
    }
    // Silence at the start or end of a stage adds nothing: every stage starts
    // and ends on a pad anyway.
    while (items.length && items[0].n === null) items.shift();
    while (items.length && items[items.length - 1].n === null) items.pop();
    if (items.length) stages.push({ line: i + 1, text: line, items });
  });
  return { stages, errors };
}
