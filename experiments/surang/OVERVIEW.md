# Surang (सुरंग)

A full-screen, portrait-first singing game. A ball rolls through tunnels: it moves forward only while you sing,
and its height is your pitch. Pitch detection, swar names and the tanpura come from Sur (`../sur/js/`).

## Rules

- **Stages** are the lines of [`stages.txt`](stages.txt), played top to bottom. Each stage starts on a pad.
- **Tunnel shape:** every swar is a passage at that swar's height, as long as the swar is held. Neighbouring
  swars are joined by vertical shafts 0.55 beats wide (at most 80% of the shorter swar). When a short peak or
  valley would leave a sliver of rock under 0.5 s wide between the shaft in and the shaft out, that sliver is
  opened up. A dashed seam marks the same swar sung twice in a row.
- **Tunnel width** is the tolerance: ±40¢, ±25¢ or ±15¢. The drawn walls are offset by the ball's radius, so the
  ball touching a wall on screen is exactly when your pitch leaves the tolerance.
- **Tempo:** 60, 80 or 110 bpm. It sets how long a beat's passage is.
- **Quiet:** the mic holds your last pitch for 0.25 s, which bridges the detector's short dropouts. After that the
  ball glides to a stop over 0.2 s and starts to sink, barely at first and then faster (its downward acceleration
  grows with the silence), so a full silence inside a medium tunnel fails after about 0.9 s. Inside a tunnel it hits
  the floor; on a pad it just rests. When you sing again it speeds back up over 0.12 s and eases back to your pitch.
  Going quiet inside a tunnel stops it moving, so keep singing until you're out.
- **Silence in a stage (x)** is an open gap with a pad underneath. The ball rolls across it on its own, at tempo,
  so you can breathe there.
- **Entering a tunnel:** the ball waits at the mouth until you're singing the first swar within tolerance.
- **Failing** (touching any wall) flashes that wall red and returns the ball to the stage's pad after 0.8 s.
- **Camera:** a stage that fits the screen is shown whole; a longer one scrolls, with the ball 30% of the way in.
  The view zooms vertically to fit each stage (at least 10 semitones).
- **On screen** there is only the game and a settings button. Swar lanes cover every swar used in `stages.txt`,
  with edges halfway between neighbours and the target lane lit. Tapping a label on the left plays that swar.
- **Progress** (the stage you're on) and settings are saved in the browser.

## Stage notation (`stages.txt`)

| Write | Means |
|---|---|
| `s r g m p d n` | Sa Re Ga Ma Pa Dha Ni (shuddh), middle octave |
| `r' g' d' n'` | komal Re, Ga, Dha, Ni |
| `m'` | teevra Ma |
| `s+` `s++` / `s-` `s--` | one or two octaves higher / lower |
| `s2` `s3` | held 2 or 3 beats (1 is the default) |
| `s/2` `s/3` `s/4` | half, a third, a quarter of a beat; `s3/2` is 1½ |
| `x` `x2` `x/2` | silence of 1, 2 or ½ beats |

Marks combine before the length: `d'-2` is komal Dha, lower octave, 2 beats. One stage per line; anything after
`#` is a comment. Silence at the start or end of a line is ignored. Mistakes are listed in the settings screen
and the rest of the line still plays. In the settings screen's stage list, held beats show as ऽ (or `-`) and
fractions as ½, ⅓, ¼.

## Settings (gear, top right)

Your Sa, tunnel width, tempo, tanpura, Devanagari or Roman letters, mic sensitivity, and the stage list (tap a
stage to play it).

## Art

The default theme is **lagoon** (`sprites/lagoon/`): flat colour blocks in muted teal, turquoise and deep navy,
a coral ball, a pale-yellow sun, and layered hills with simple trees behind. Every sprite is
drawn by [`sprites/lagoon/make.py`](sprites/lagoon/make.py) (`python make.py`, needs Pillow and numpy), so the
colours and shapes are edited there.
Other themes live in `sprites/<theme>/` and load with `?theme=<theme>`; `?theme=placeholder` shows the code-drawn
art. Anything a theme leaves out is drawn in code. See [`sprites/README.md`](sprites/README.md).

## Testing

`?sim` skips the microphone; `surang.simulate(freq)` in the console then feeds a test tone.
