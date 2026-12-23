// The N5 «Neon» look in GPUI (canvas sketches N5-neon, O4-lanes), shared by rail and side-tabs, timed as the sketch's CSS:
//   working — steady orange; only its glow breathes, slowly (3.4 s). The tube's drop-outs (flickAt) are off since
//             the running light came (2026-12-14): with it they read as the whole look blinking after every lap;
//   done    — green, steady: no running light, no breathing — it just glows (owner, 2026-12-14);
//   blocked — coral breathing with the waiting frame's cursor (2.6 s);
//   idle    — dim, no glow.
// GPUI has no text-shadow: the glow is deck/pool.svg (a soft round gradient) tinted and laid under a glyph, or
// soft rings round a box. still = macOS «Reduce motion»: the glow stays, nothing moves.
//
// Everything animates natively (loop, spin, frames) and every animated element carries a stable id, so a refresh
// of the view never restarts an animation.

import { div, svg } from "gpui-kit";
import { CORAL, CORAL_LIGHT, MOTION, NEON, NEON_MOTION } from "./deck.js";

export const GLYPH = { blocked: "◆", working: "●", done: "✓", idle: "○" };
const SPIN = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

// active(): is any agent working; still(): «Reduce motion».
// Kept for the mods that call it; the drop-out clock is off (see the head of this file): no timer redraws.
export function startFlicker(_cx, _opts) {}

// The core of a state (glyph, word, edge line): blocked breathes (el needs an id), the rest stay lit.
export function core(el, status, still) {
  if (status === "working") return el;
  if (status === "blocked" && !still) return el.loop("opacity", { from: 0.5, to: 1, period: MOTION.cursor, easing: "ease-in-out" });
  return el;
}

// The glow of a state: working breathes (el needs an id), done stays lit, blocked as its core.
export function glow(el, status, still) {
  if (status === "done") return el;
  if (status === "working") return still ? el : el.loop("opacity", { from: 0.5, to: 1, period: NEON_MOTION.flick, easing: "ease-in-out" });
  return core(el, status, still);
}

// Text that lives as its state (counts in side-tabs, words in rail).
export function alive(el, status, _id, still) {
  return core(el, status, still);
}

// A status glyph with its glow: `deck` is the mod's deck folder ("mods/rail/deck/"), `size` the glyph box.
export function neonGlyph(status, id, { deck, still = false, size = 12, text = null, spin = true } = {}) {
  const color = NEON[status] ?? NEON.idle;
  const box = div().id(`${id}-box`).relative().w(size).h(size + 4).flex_none();
  const spinning = status === "working" && spin && text === null;
  let g = div().id(`${id}-g`).absolute().left(0).top(0).w(size).h(size + 4).flex().items_center().justify_center()
    .text_color(color).child(text ?? (spinning ? SPIN[0] : GLYPH[status] ?? "·"));
  if (spinning && !still) g = g.frames(SPIN, 90);
  if (status === "idle" || !NEON[status]) return box.child(g);
  const pool = div().id(`${id}-p`).absolute().left(0).top(0).w(size).h(size + 4)
    .child(svg(`${deck}pool.svg`).absolute().left(-5).top(-3).size(size + 10).text_color(color).opacity(0.55));
  return box.child(glow(pool, status, still)).child(core(g, status, still));
}

// A box's neon edge, an absolute layer for a relative box w × h with radius r: soft rings outside it (glow, as the
// sketch's box-shadow) and the border. With { deck } the border carries a running light in the state's color
// (runEdge) — working and waiting; done keeps a steady lit line, it has nothing left to do (owner, 2026-12-14);
// without deck, a plain 1 px line. `content`, if
// given, is laid on top, 1 px in (the box's own text and marks).
// gait: lib/deck.js runGait — the agent's own start angle and lap.
export function neonEdge(status, id, w, h, r, still, { deck = null, content = null, gait = null } = {}) {
  const color = NEON[status];
  if (!color || status === "idle") return null;
  const ring = (d, alpha) => div().absolute().left(-d).top(-d).w(w + 2 * d).h(h + 2 * d).rounded(r + d).border_1().border_color(`${color}${alpha}`);
  const halo = glow(div().id(`${id}-halo`).absolute().left(0).top(0).w(w).h(h).child(ring(3, "18")).child(ring(2, "30")).child(ring(1, "55")), status, still);
  const edge = div().id(`${id}-edge`).absolute().left(0).top(0).w(w).h(h).child(halo);
  const lit = deck && status !== "done"
    ? edge.child(runEdge(id, w, h, r, { deck, still, color, light: LIGHT[status], gait }))
    : edge.child(core(div().id(`${id}-line`).absolute().left(0).top(0).w(w).h(h).rounded(r).border_1().border_color(`${color}cc`), status, still));
  return content ? lit.child(div().absolute().left(1).top(1).child(content)) : lit;
}

// The spark of each state's running light: the state's color, lifted toward white.
const LIGHT = { blocked: CORAL_LIGHT, working: "#ffcf9e", done: "#dcebcd" };

// A light running round a box's border (3.2 s a lap): a dim 1 px line in `color`, and over it four 1 px strips
// along the sides, each clipped, each holding the same wedge + spark spinning round the box's centre — so the light
// shows only on the border. (Inside a scrolling list GPUI paints a spinning svg over later boxes, so the waiting
// frame's trick — an opaque plate over the wedge — leaks there; clipping holds.) The corners keep the dim line.
export function runEdge(id, w, h, r, { deck, still = false, color = CORAL, light = CORAL_LIGHT, t = 1, gait = null }) {
  const files = { "wedge.svg": gait?.wedge ?? "wedge.svg", "spark.svg": gait?.spark ?? "spark.svg" };
  const lap = gait?.lap ?? MOTION.run;
  const S = Math.ceil(Math.hypot(w, h)) + 4;
  // Every animated piece has a stable id: without one GPUI knows an element by its place in the tree, and a line
  // appearing above it (an action, a «+1 sub») restarts its animation — the whole look blinked on every refresh.
  const spinner = (file, c, x, y, key) => {
    const el = svg(`${deck}${files[file]}`).id(key).absolute().left((w - S) / 2 - x).top((h - S) / 2 - y).size(S).text_color(c);
    return still ? el : el.spin(lap);
  };
  const k = Math.min(r, Math.floor(Math.min(w, h) / 2) - 1); // keep the strips off the rounded corners
  const strip = (side, x, y, sw, sh) => div().id(`${id}-${side}`).absolute().left(x).top(y).w(sw).h(sh).overflow_hidden()
    .child(spinner("wedge.svg", color, x, y, `${id}-${side}-w`)).child(spinner("spark.svg", light, x, y, `${id}-${side}-k`));
  return div().id(`${id}-run`).absolute().left(0).top(0).w(w).h(h)
    .child(div().absolute().left(0).top(0).w(w).h(h).rounded(r).border_1().border_color(`${color}55`))
    .child(strip("t", k, 0, w - 2 * k, t))
    .child(strip("b", k, h - t, w - 2 * k, t))
    .child(strip("l", 0, k, t, h - 2 * k))
    .child(strip("r", w - t, k, t, h - 2 * k));
}
