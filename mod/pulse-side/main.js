// «Pulse»: a block between MCP and the Claude limits. Three rings (CPU orange, memory violet, GPU pink),
// the network «cardiogram» (TCP connect to 1.1.1.1 every 2 s, teal; orange when slow, a flat red line when offline) and
// the agent activity tiles of the last hour (green, brighter = more agents at work; yellow = someone waited).
// Helpers and colors: lib/pulse.js. Ring arcs are svg files made at sync (arcs/aNNN.svg, every 5 %).

import { Background, PathBuilder, View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";

import { agents, checking, exec, layout, theme, window } from "herdr";
import { findNode } from "./lib/layout.js";
import {
  CPU_EVERY_MS, PING_EVERY_MS, PING_HOST, PULSE_COLORS as C, RING_STEP, SYS_EVERY_MS, TILE_MS,
  CONNECT_ARGS, activityCells, addActivity, arcFile, netTone, parseConnect, parseTopCpu, parseGpu, parseMemUsed, pingLevel, pingText,
  pushSample, ringPulse, snap, tileAlpha,
} from "./lib/pulse.js";
import { MOTION, NET, TONE, CORAL, deckArc, ribbonSegments, ringTone, NEON } from "./lib/deck.js";

const NARROW_PX = 160;
const ARCS = "mods/pulse-side/";
const TILES_KEY = "pulse.tiles";
const ACTIVITY_MS = 15000;
const STEP = 5; // px per ping sample
const LINE_H = 24;
const DECK = "mods/pulse-side/";
const TONES = ["ok", "warn", "hot"];
const RING = 56;

const hhmm = (ms) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

export default class PulseSide extends View {
  init(_props, cx) {
    this.ping = [];
    this.target = { cpu: null, mem: null, gpu: null };
    this.shown = { cpu: 0, mem: 0, gpu: 0 };
    try {
      this.tiles = JSON.parse(localStorage.getItem(TILES_KEY) ?? "[]");
    } catch {
      this.tiles = [];
    }
    this.still = false; // macOS «Reduce motion»: glow stays, nothing breathes
    if (checking()) return;
    cx.spawn(async () => {
      try {
        const r = await exec("defaults", ["read", "com.apple.universalaccess", "reduceMotion"], { timeout: 3000 });
        this.still = r.stdout.trim() === "1";
      } catch {}
    });
    this.pollPing(cx);
    this.pollSys(cx);
    this.pollCpu(cx);
    this.sampleAgents(cx);
    cx.timer.every(PING_EVERY_MS, (cx) => this.pollPing(cx));
    cx.timer.every(SYS_EVERY_MS, (cx) => this.pollSys(cx));
    cx.timer.every(CPU_EVERY_MS, (cx) => this.pollCpu(cx));
    cx.timer.every(ACTIVITY_MS, (cx) => this.sampleAgents(cx));
  }

  pollPing(cx) {
    if (this.pinging) return;
    this.pinging = true;
    cx.spawn(async (cx) => {
      let ms = null;
      try {
        const r = await exec("curl", CONNECT_ARGS, { timeout: 5000 });
        ms = parseConnect(r.stdout, r.code);
      } catch {}
      this.ping = pushSample(this.ping, ms);
      this.pinging = false;
      if (window()?.visible !== false) cx.notify();
    });
  }

  pollSys(cx) {
    cx.spawn(async (cx) => {
      const out = async (bin, args) => {
        try {
          return (await exec(bin, args, { timeout: 5000 })).stdout;
        } catch {
          return "";
        }
      };
      this.target.mem = parseMemUsed(await out("memory_pressure", ["-Q"]));
      this.target.gpu = parseGpu(await out("ioreg", ["-r", "-d", "1", "-c", "IOAccelerator"]));
      this.grow(cx);
    });
  }

  // CPU as Activity Monitor shows it: top's second sample over 1 s (lib/pulse.js parseTopCpu).
  pollCpu(cx) {
    if (this.topping) return;
    this.topping = true;
    cx.spawn(async (cx) => {
      try {
        const v = parseTopCpu((await exec("top", ["-l", "2", "-n", "0", "-s", "1"], { timeout: 6000 })).stdout);
        if (v !== null) this.target.cpu = v;
      } catch {}
      this.topping = false;
      this.grow(cx);
    });
  }

  // Rings move to the new value 5 % at a time (about 35 ms a step), not in one jump.
  grow(cx) {
    if (this.growing) return;
    this.growing = true;
    cx.spawn(async (cx) => {
      for (;;) {
        let moved = false;
        for (const k of Object.keys(this.shown)) {
          const to = snap(this.target[k] ?? 0);
          const at = this.shown[k];
          if (at !== to) {
            this.shown[k] = at + Math.sign(to - at) * RING_STEP;
            moved = true;
          }
          if (this.mixStep(k, 35)) moved = true;
        }
        cx.notify();
        if (!moved) break;
        await cx.sleep(35);
      }
      this.growing = false;
    });
  }

  sampleAgents(cx) {
    const all = agents();
    const working = all.filter((a) => a.status === "working").length;
    const waiting = all.some((a) => a.status === "blocked");
    this.tiles = addActivity(this.tiles, Date.now(), working, waiting);
    localStorage.setItem(TILES_KEY, JSON.stringify(this.tiles));
    cx.notify();
  }

  width() {
    return findNode(layout(), "sidebar")?.size?.px ?? 300;
  }

  // ---------------------------------------------------------------- rings
  ring(t, key, label, size, withText) {
    const v = this.target[key];
    const color = TONE[ringTone(this.shown[key])]; // the P4 look: neon by level, as the wide rings
    const tips = {
      cpu: `CPU ${v ?? "—"} %`,
      mem: `Memory used ${v ?? "—"} %`,
      gpu: `GPU busy ${v ?? "—"} %`,
    };
    const box = div().id(`ring-${key}`).relative().size(size).flex_none().tooltip(tips[key])
      .child(svg(`${ARCS}${arcFile(100)}`).absolute().top(0).left(0).size(size).text_color(`${color}2e`))
      .child(svg(`${ARCS}${arcFile(this.shown[key])}`).id(`arc-${key}`).absolute().top(0).left(0).size(size).text_color(color)
        .when(v !== null && ringPulse(v), (el) => el.loop("opacity", { from: 0.55, to: 1, period: 1400 })))
      .when(withText, (el) => el.child(h_flex().absolute().top(0).left(0).size(size).items_center().justify_center()
        .text_size(11).font_semibold().text_color(t.foreground).child(v === null ? "—" : `${v}`)));
    if (!withText) return box;
    return v_flex().items_center().gap(2).child(box)
      .child(div().text_size(10).text_color(t.dim).child(label));
  }

  rings(t, size, withText) {
    return h_flex().justify_between().items_center()
      .child(this.ring(t, "cpu", "CPU", size, withText))
      .child(this.ring(t, "mem", "memory", size, withText))
      .child(this.ring(t, "gpu", "GPU", size, withText));
  }

  // ---------------------------------------------------------------- cardiogram
  netColor() {
    return C[netTone(this.ping)];
  }

  netTip() {
    const ok = this.ping.filter((s) => s !== null).sort((a, b) => a - b);
    const lost = this.ping.length - ok.length;
    const med = ok.length ? ok[Math.floor(ok.length / 2)] : null;
    return `Network: TCP connect to ${PING_HOST} every 2 s: ${pingText(this.ping)}`
      + `${med !== null ? `\nmedian over ${Math.round(this.ping.length * 2 / 60) || 1} min: ${Math.round(med)} ms` : ""}`
      + `\nlost: ${lost} of ${this.ping.length}`;
  }

  cardiogram(t, w) {
    const n = Math.max(2, Math.floor(w / STEP));
    const s = this.ping.slice(-n);
    const color = this.netColor();
    const h = LINE_H;
    const yOf = (lv) => Math.round((1 - lv) * (h - 4)) + 1;
    const parts = [];
    let prev = null;
    s.forEach((ms, i) => {
      const x = (n - s.length + i) * STEP;
      const a = 0.25 + 0.75 * ((i + 1) / s.length);
      const lost = ms === null;
      const y = yOf(lost ? 0 : pingLevel(ms));
      const c = lost ? C.netLost : color;
      if (prev !== null && prev !== y) {
        parts.push(div().absolute().left(x).top(Math.min(prev, y)).w(2).h(Math.abs(prev - y) + 2).bg(c).opacity(a));
      }
      parts.push(div().absolute().left(x).top(y).w(STEP).h(2).bg(c).opacity(a));
      prev = y;
    });
    const last = s.at(-1);
    if (last !== undefined) {
      const x = n * STEP;
      const y = yOf(last === null ? 0 : pingLevel(last));
      parts.push(div().id("ping-halo").absolute().left(x - 6).top(y - 5).size(12).rounded(6).bg(`${color}55`)
        .loop("opacity", { from: 0.15, to: 0.9, period: 1200 }));
      parts.push(div().absolute().left(x - 3).top(y - 2).size(6).rounded(3).bg(color));
    }
    return div().id("net-line").relative().w(n * STEP + 4).h(h).flex_none().tooltip(this.netTip())
      .child(div().absolute().left(0).right(0).top(h / 2).h(1).bg(t.border))
      .children(parts);
  }

  // ---------------------------------------------------------------- tiles
  tile(t, c, size) {
    const a = tileAlpha(c.max);
    const fill = c.wait ? C.waiting : C.agents;
    const tip = `${hhmm(c.b * TILE_MS)}–${hhmm((c.b + 1) * TILE_MS)}: `
      + (c.max ? `up to ${c.max} working` : "nobody working") + (c.wait ? " · someone waited for you" : "");
    return div().id(`tile-${c.b}`).size(size).flex_none().rounded(3).tooltip(tip)
      .when(a === 0 && !c.wait, (el) => el.bg(t.border))
      .when(a > 0 || c.wait, (el) => el.bg(fill).opacity(c.wait ? Math.max(a, 0.85) : a))
      .when(c.now, (el) => el.border_1().border_color(t.foreground));
  }


  // ---------------------------------------------------------------- P4 «Deck» look (lib/deck.js)
  breathe(el, from, to, period) {
    return this.still ? el.opacity(to) : el.loop("opacity", { from, to, period, easing: "ease-in-out" });
  }

  // A change of level cross-fades the ring's color over 1.2 s (ease-in-out): grow() moves mix[key].k from 0 to 1.
  mixStep(key, dt) {
    this.mix ??= {};
    const now = ringTone(this.shown[key]);
    const m = this.mix[key];
    if (!m) this.mix[key] = { from: now, to: now, k: 1 };
    else if (m.to !== now) this.mix[key] = { from: m.k >= 0.5 ? m.to : m.from, to: now, k: this.still ? 1 : 0 };
    else if (m.k < 1) m.k = Math.min(1, m.k + dt / MOTION.ring);
    return this.mix[key].k < 1;
  }

  toned(id, key, make) {
    const now = ringTone(this.shown[key]);
    const m = this.mix?.[key] ?? { from: now, to: now, k: 1 };
    const ease = (x) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);
    const k = ease(m.k);
    const layers = m.from === m.to ? [[m.to, 1]] : [[m.from, 1 - k], [m.to, k]];
    return layers.map(([tone, op]) => div().absolute().top(0).left(0).size_full().opacity(op).child(make(TONE[tone])));
  }

  deckRing(t, key, label) {
    const v = this.target[key];
    const pct = this.shown[key];
    const tips = { cpu: `CPU ${v ?? "—"} %`, mem: `Memory used ${v ?? "—"} %`, gpu: `GPU busy ${v ?? "—"} %` };
    const pool = this.breathe(div().id(`pool-${key}`).absolute().left(-14).top(-14).size(RING + 28), 0.45, 1, MOTION.glow)
      .children(this.toned(`pool-${key}`, key, (c) => svg(`${DECK}deck/pool.svg`).size(RING + 28).text_color(c).opacity(0.2)));
    const glow = this.breathe(div().id(`glow-${key}`).absolute().left(-2).top(-2).size(RING + 4), 0.25, 0.7, MOTION.glow)
      .children(this.toned(`glowc-${key}`, key, (c) => svg(`${DECK}${deckArc(pct, "glow")}`).size(RING + 4).text_color(`${c}66`)));
    const arc = div().id(`arc-${key}`).absolute().top(0).left(0).size(RING)
      .children(this.toned(`arcc-${key}`, key, (c) => svg(`${DECK}${deckArc(pct)}`).size(RING).text_color(c)));
    return div().id(`ring-${key}`).relative().size(RING).flex_none().tooltip(tips[key])
      .child(pool)
      .child(div().absolute().top(0).left(0).size(RING).rounded_full().bg(t.chrome ?? "#101114"))
      .child(svg(`${DECK}${deckArc(100)}`).absolute().top(0).left(0).size(RING).text_color("#ffffff12"))
      .child(glow)
      .child(arc)
      .child(v_flex().absolute().top(0).left(0).size(RING).items_center().justify_center()
        .child(h_flex().items_end()
          .child(div().text_size(17).line_height("18px").font_light().text_color(t.foreground).child(v === null ? "—" : `${v}`))
          .child(div().text_size(9).line_height("14px").text_color(t.muted).child(v === null ? "" : "%")))
        .child(div().text_size(9.5).line_height("11px").text_color(t.muted).child(label)));
  }

  // The network line: the last samples as a smooth curve with a fading fill under it.
  netLine(t, w) {
    const h = 16;
    const s = this.ping.slice(-40);
    const tone = netTone(this.ping);
    const color = tone === "net" ? NET : tone === "netSlow" ? TONE.warn : CORAL;
    const box = div().id("net-line").relative().w(w).h(h).flex_none().tooltip(this.netTip());
    if (s.length < 2) return box.child(div().absolute().left(0).top(h - 3).w(w).h(1).bg(t.border));
    const step = (w - 4) / (s.length - 1);
    const pts = s.map((ms, i) => [i * step, ms === null ? h - 2 : +(h - 2 - pingLevel(ms) * (h - 6)).toFixed(2)]);
    const curve = (b) => {
      b = b.move_to(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) {
        const [x0, y0] = pts[i - 1];
        const [x1, y1] = pts[i];
        const mx = (x0 + x1) / 2;
        b = b.cubic_bezier_to(x1, y1, mx, y0, mx, y1);
      }
      return b;
    };
    const area = curve(PathBuilder.fill()).line_to(pts.at(-1)[0], h).line_to(0, h).close().build();
    const line = curve(PathBuilder.stroke(1.2)).build();
    const fill = Background.linear_gradient(180, Background.stop(`${color}40`, 0), Background.stop(`${color}00`, 100));
    const [lx, ly] = pts.at(-1);
    return box
      .child(div().absolute().top(0).left(0).w(w).h(h).child(globalThis.window.paint_path(area, fill)))
      .child(div().absolute().top(0).left(0).w(w).h(h).child(globalThis.window.paint_path(line, `${color}cc`)))
      .child(this.breathe(div().id("net-dot").absolute().left(lx - 2.5).top(ly - 2.5).size(5).rounded_full().bg(color), 0.45, 1, MOTION.glow));
  }

  // Agent activity as one ribbon: 3-min cells, equal neighbours joined; the «now» dot breathes at the right end.
  ribbon(t, w, cells, working) {
    const cw = w / cells.length;
    const box = div().id("ribbon").relative().w(w).h(8).flex_none()
      .child(div().absolute().left(0).top(2.5).w(w).h(3).rounded(2).bg("#ffffff0c"));
    for (const g of ribbonSegments(cells, tileAlpha)) {
      const color = g.kind === "wait" ? CORAL : NEON.working;
      const left = g.from * cw + 2;
      const width = Math.max(3, (g.to - g.from + 1) * cw - 4);
      const c0 = cells[g.from];
      const c1 = cells[g.to];
      const tip = `${hhmm(c0.b * TILE_MS)}–${hhmm((c1.b + 1) * TILE_MS)}: `
        + (g.kind === "wait" ? "someone waited for you" : `up to ${Math.max(...cells.slice(g.from, g.to + 1).map((c) => c.max))} working`);
      box.child(div().id(`seg-${c0.b}`).absolute().left(left - 1).top(0.5).w(width + 2).h(7).rounded(4).bg(color).opacity(g.alpha * 0.22).tooltip(tip))
        .child(div().absolute().left(left).top(2.5).w(width).h(3).rounded(2).bg(color).opacity(g.alpha));
    }
    const dot = working ? NEON.working : t.dim;
    return box.child(this.breathe(div().id("ribbon-now").absolute().left(w - 5).top(1.5).size(5).rounded_full().bg(dot), 0.45, 1, MOTION.glow));
  }

  deck(t, w, cells, working) {
    const inner = w - 16 - 24;
    const tone = netTone(this.ping);
    const netColor = tone === "net" ? NET : tone === "netSlow" ? TONE.warn : CORAL;
    return v_flex().id("pulse").size_full().pt(8).px(8)
      .child(v_flex().flex_1().bg(t.surface).rounded_t(12).border_t_1().border_color("#ffffff0d").px(12).pt(12).gap(10)
        .child(h_flex().h(RING).px(8).justify_between()
          .child(this.deckRing(t, "cpu", "CPU"))
          .child(this.deckRing(t, "mem", "memory"))
          .child(this.deckRing(t, "gpu", "GPU")))
        .child(v_flex().gap(3)
          .child(h_flex().h(14).justify_between().text_size(11)
            .child(div().text_color(t.muted).child("Network"))
            .child(div().text_color(netColor).child(pingText(this.ping))))
          .child(this.netLine(t, inner))
          .child(this.ribbon(t, inner, cells, working))
          .child(h_flex().id("ribbon-axis").h(13).justify_between().text_size(10.5).text_color(t.dim)
            .tooltip("Agents over the last hour, one step = 3 min")
            .child(div().child("1h ago"))
            .child(div().text_color(working ? NEON.working : t.dim).child(working ? `${working} working now` : "idle")))));
  }

  render() {
    const t = theme();
    const w = this.width();
    const cells = activityCells(this.tiles, Date.now());
    const working = agents().filter((a) => a.status === "working").length;
    const net = this.netColor();

    if (w < NARROW_PX) {
      return v_flex().id("pulse").size_full().px(4).py(8).gap(8).justify_center().border_t(1).border_color(t.border)
        .child(this.rings(t, 20, false))
        .child(h_flex().id("net-n").gap(4).justify_center().items_center().tooltip(this.netTip())
          .child(div().id("net-n-dot").size(7).rounded(4).bg(net).loop("opacity", { from: 0.4, to: 1, period: 1200 }))
          .child(div().text_size(10).text_color(t.muted).child(pingText(this.ping).replace(" ms", "").replace("offline", "off"))))
        .child(h_flex().gap(2).justify_center().children(cells.slice(-6).map((c) => this.tile(t, c, 8))));
    }

    return this.deck(t, w, cells, working);
  }
}
