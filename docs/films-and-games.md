# Films, sounds, pictures and games

The same loop as a web page: point, say what should change, press Send, keep
going, check the result. What differs is what a note remembers and what can be
measured.

| You're reviewing | Start it with | A note remembers |
| --- | --- | --- |
| A finished film, sound or picture | `show-and-tell open film.mp4` | the frame, the place pointed at, the shot, eight frames around it |
| A folder of them | `show-and-tell open renders/` | the same, with a file menu |
| A game or page exported to one `.html` | `show-and-tell open game.html` | the moment, the object, the last three seconds, the game's own values |
| A game with a dev server | `show-and-tell start --game` | the same |
| A game on Vite | `showAndTell({ game: true })` | the same |
| A HyperFrames preview | `show-and-tell start` | the time and the clips on screen ([README](../README.md#a-film-or-any-page-with-a-timeline)) |

Files being reviewed are only ever read.

## Films, sounds and pictures

```bash
show-and-tell open out/film.mp4 --src . --agent claude --build "node render.mjs"
```

`--src` is the folder that makes the film (default: the file's own folder).
`--build` is the command that renders it. The agent edits the source, then the
server runs that command. If it fails, the agent gets the last lines and one
more try. Without `--build`, render it yourself to the same name. Either way the
page shows the new version by itself.

- **Moving around:** Space plays. ← and → step one frame, with Shift one second.
  `[` and `]` jump between cuts.
- **A stretch of time:** I marks the start and O the end. The next note is about
  that part.
- Needs `ffmpeg`. A format the browser can't play (ProRes, HEVC) is played from
  a copy kept with the notes.

A note stays with its picture. Hold the first shot longer and later notes move
with their shots. If a shot can no longer be recognised, its marker goes away,
the note stays in the inbox, and the check says it can't find the moment.

A render is never cut short because a note changed. Only stopping the review
server ends one, and the terminal then says the file may be incomplete.

**What can be checked by itself:** `shotLength`, `shotStart`, `length`, `level`
(loudness at that moment), `loudness` (of the whole), `brightness`, `contrast`,
`saturation`, `color` and `motion`. Composition, performance and wording are
yours to judge.

The rest is compared too: the other shots, and the note's own shot for anything
the request doesn't explain. A shot that was held longer must still show the
same pictures, and a brighter corner must not cost the title. What can't be
explained comes to you with the time it happens. The comparison uses
small pictures, 64 cells across and eight a second, and leaves out the first and
last moments of a shot. A very small, faint or brief change can be missed. Sound is
compared by how loud it is, so another sound just as loud isn't noticed.

Always yours to judge: where time was added in one long take, animated GIFs
(only the first frame is read) and SVG files.

The agent is given the note's own pictures of the film (one frame with the place
marked, and the strip). Those go to whichever agent you connect.

## Games

Play as usual. When something is off, press `` ` `` (left of 1 on most keyboards) or the
toolbar button. The game stops there: movement, clocks, timers and sound. Point,
say what should change, and press `` ` `` again to play on from the same moment.

The game hears neither that key, nor the toolbar button, nor what you type. ⌘⇧F
(Ctrl⇧F) works too, but its ⇧ and ⌘ are played before the game stops: where Shift
is a dash, you dash.

In a three.js game, whatever is under the pointer is outlined and named, so the
note says `hero › head` with its size, position and colour. Unnamed objects still
work, but names help the agent find the code: `mesh.name = 'lantern'`.

### What the check does, and what stays yours

A game note is never closed by itself. Half a second of a game can't show that
the jump feels right or that an enemy still patrols, so you play it and press
**Looks right** or **Retry**. The check saves you the measuring:

- **It measures what you asked for:** size, position, colour, a tuning value.
- **It fails what is clearly wrong:** the wrong way, the wrong object, a new
  error, a missing file, the thing gone or out of view.
- **It says what else changed:** other objects changed, moved, hidden, gone or no
  longer moving; the light; the camera; words on the page over the game; other
  tuning values.

### Two lines that show your own moment

A fresh load starts at the beginning, so out of the box the check looks at the
game's opening. Give the game a way back and it looks at the moment you stopped,
with before and after pictures of it, and compares the whole picture too:

```js
window.__SHOW_AND_TELL__ = { ...window.__SHOW_AND_TELL__, game: {
  state: () => ({ level, hero: { x: hero.x, y: hero.y, speed: TUNING.speed } }),  // plain values
  restore: (s) => { loadLevel(s.level); hero.x = s.hero.x; hero.y = s.hero.y; },
  // Optional:
  pick: (x, y) => ({ name: 'lamp', source: 'src/lamps.js' }),  // canvas pixels: what is here, for a 2D game
  pause() {}, resume() {},                                     // only if stopping frames isn't enough
} };
```

Put tuning values in `state`, not only positions. "He walks too slowly" can then
be checked as `state.hero.speed larger`, and a fix that also changes the jump
is pointed out.

Restoring by building the level again is fine. In a 2D game the picture is all
there is to compare, so `restore` matters most there.

### Good to know

- A page is a game only when you say so: `--game`, `open game.html`, the plugin's
  `game: true`, or the hook above. Maps and charts fill the window too, and
  nobody wants their dashboard stopped.
- With only the hook, the toolbar arrives after the game's own scripts. It still
  stops frames and clocks, but not key listeners or timers the game already has.
- Things that spin, bob or walk are looked at three times, and only a change
  larger than their own movement counts.
- A click on a score or a menu over the game is a note about that, and is checked
  like any page.
- A check loads the game by itself, without the internet. Code from a CDN has to
  be served locally, and an online game doesn't join its server.
- Objects are only recognised in three.js. Other engines and 2D canvases get
  the place, the picture and the strip, or names through `pick`.
- Work in a Web Worker isn't stopped.
- Native builds (Unity, Unreal, Godot) need a web export.

### Review captions alongside two exports

In the offline `show-and-tell compare` page, expand **Frames, volume and captions**.
Select the source frame rate and step both cuts. These are time-based seeks,
so a browser can display a neighboring frame, especially with variable frame
rates. The volume slider only affects preview playback.

Mark in and out, enter a caption and save it. Use **Next caption** to revisit
a range, then edit or remove it. The page keeps up to 100 non-overlapping cues
in memory. Saved captions are in the handoff. After reviewing it, download a
WebVTT sidecar. Unsaved drafts block approval. Replacing either source or
closing the page clears cues, so export before you switch cuts.

For a frame-exact check, decode stills from the original files with FFmpeg.
Both frame numbers start at zero. A single number applies to both. The two
exports can have different frame rates or different edits.

```sh
show-and-tell compare --frame 120,96 a.mp4 b.mp4 > pair.html
```

This decodes up to the selected frame in presentation order, without
seeking by time. Each PNG must fit in 32 MiB and decode within two minutes.
The HTML embeds both pictures and the file names. Keep it private.
