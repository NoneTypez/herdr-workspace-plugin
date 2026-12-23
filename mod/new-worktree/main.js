// ⌘⇧T «Агент в новом worktree»: the project of the focused pane decides (config projects.<key>.worktree).
//   rule "aio"   — this window: number + slug → shows the git commands → Enter again creates the worktree
//                  from origin/main and opens a tab with the agent in it.
//   rule "herdr" — Herdr's own «New worktree» dialog for the pane's repo, with the agent.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { checking, closeOverlay, exec, focused, home, openOverlay, panes, props, readTextFile, run, theme } from "herdr";
import { CONFIG_PATH, LOCAL_CONFIG_PATH, loadConfig, paneArgv } from "./lib/config.js";
import { projectOf } from "./lib/projects.js";
import { aioPlan, nextTaskId } from "./lib/worktree.js";

const tilde = (p) => p.replace(home(), "~");

async function git(cwd, args, timeout = 120000) {
  const r = await exec("git", args, { cwd, timeout });
  return { ok: r.code === 0, out: (r.stdout ?? "").trim(), err: (r.stderr ?? "").trim() };
}

export default class NewWorktree extends View {
  init(_props, cx) {
    this.project = null;
    this.stage = "loading"; // loading | form | confirm | busy | none
    this.error = "";
    this.plan = null;
    this.id = InputState.new({ value: "", placeholder: "050" });
    this.slug = InputState.new({ value: "", placeholder: "ui-real-evidence" });
    for (const input of [this.id, this.slug]) {
      input.on("change", (_e, cx) => {
        this.stage = this.stage === "confirm" ? "form" : this.stage;
        this.error = "";
        cx.notify();
      });
      input.on("submit", (_e, cx) => this.submit(cx));
    }
    if (checking()) return;
    cx.spawn(async (cx) => {
      try {
        this.cfg = loadConfig(
          await readTextFile(`${home()}/${CONFIG_PATH}`),
          await readTextFile(`${home()}/${LOCAL_CONFIG_PATH}`),
          home(),
        );
        const f = focused();
        this.space = f?.space;
        this.cwd = panes().find((x) => x.terminal === f?.terminal)?.cwd ?? null;
        const key = projectOf(this.cwd, this.cfg);
        this.project = key ? this.cfg.projects[key] : null;
        const rule = this.project?.worktree?.rule;
        if (rule === "herdr") return this.herdrDialog();
        if (rule !== "aio") {
          this.stage = "none";
          return cx.notify();
        }
        const branches = await git(this.project.folder, ["branch", "-a", "--format=%(refname:short)"]);
        const wt = await git(this.project.folder, ["worktree", "list", "--porcelain"]);
        this.id = InputState.new({ value: nextTaskId([branches.out, wt.out]), placeholder: "050" });
        this.id.on("change", (_e, cx) => this.edited(cx));
        this.id.on("submit", (_e, cx) => this.submit(cx));
        this.stage = "form";
        this.slug.focus();
      } catch (e) {
        this.error = String(e.message ?? e);
        this.stage = "none";
      }
      cx.notify();
    });
  }

  edited(cx) {
    if (this.stage === "confirm") this.stage = "form";
    this.error = "";
    cx.notify();
  }

  close() {
    closeOverlay(props()?.overlay);
  }

  herdrDialog() {
    this.close();
    openOverlay({
      mod: "worktree",
      kind: "dialog",
      width: 460,
      height: 280,
      props: { space: this.space, folder: this.cwd, action: "new", argv: paneArgv(this.cfg, this.project.key) ?? undefined },
    });
  }

  submit(cx) {
    if (this.stage === "form") {
      const w = this.project.worktree;
      const plan = aioPlan({ repo: this.project.folder, root: w.root, base: w.base, id: this.id.value(), slug: this.slug.value() });
      if (plan.error) this.error = plan.error;
      else {
        this.plan = plan;
        this.stage = "confirm";
      }
      return cx.notify();
    }
    if (this.stage === "confirm") this.create(cx);
  }

  create(cx) {
    const p = this.plan;
    const repo = this.project.folder;
    this.stage = "busy";
    cx.notify();
    cx.spawn(async (cx) => {
      let error = "";
      if ((await git(repo, ["show-ref", "--verify", "--quiet", `refs/heads/${p.branch}`])).ok) error = `ветка ${p.branch} уже есть`;
      else if ((await exec("test", ["-e", p.path])).code === 0) error = `папка ${tilde(p.path)} уже есть`;
      for (const args of error ? [] : p.commands) {
        const r = await git(repo, args, 600000);
        if (!r.ok) {
          error = r.err || `git ${args[0]} не прошёл`;
          break;
        }
      }
      if (error) {
        this.error = error;
        this.stage = "form";
        return cx.notify();
      }
      run("tab.new", { name: p.name.replace(/^(task-\d+).*/, "$1"), space: this.space, folder: p.path, argv: paneArgv(this.cfg, this.project.key) ?? undefined });
      this.close();
    });
  }

  render() {
    const t = theme();
    const field = (label, input) => h_flex().gap(10).items_center()
      .child(div().w(56).flex_none().text_color(t.dim).child(label))
      .child(div().flex_1().child(Input.new(input).h(30).px(10).items_center().rounded(6).border(1).border_color(t.input)
        .bg(t.background).text_color(t.foreground)));
    const body = v_flex().gap(8);
    if (this.stage === "loading") body.child(div().text_color(t.dim).child("читаю репозиторий…"));
    else if (this.stage === "none") {
      body.child(div().text_color(t.dim).child(this.error || "панель в фокусе не в проекте с правилом worktree"));
    } else {
      body.child(field("номер", this.id)).child(field("slug", this.slug));
      if (this.plan && this.stage !== "form") {
        body.child(v_flex().gap(2).pt(4).text_size(12).text_color(t.muted)
          .child(`ветка  ${this.plan.branch}`)
          .child(`папка  ${tilde(this.plan.path)}`)
          .children(this.plan.commands.map((c) => div().text_color(t.dim).truncate().child(`git ${c.join(" ")}`))));
      }
    }
    const hint = { form: "Enter — проверить", confirm: "Enter ещё раз — создать worktree и открыть агента", busy: "создаю…" }[this.stage] ?? "";

    return v_flex().id("new-worktree").size_full().min_h(0).p(16).gap(10).rounded(8).bg(t.popover).text_size(13)
      .on_key_down((e, cx) => {
        if (e.key !== "escape") return;
        cx.stop_propagation();
        this.close();
      })
      .child(h_flex().justify_between()
        .child(div().text_size(15).font_semibold().text_color(t.foreground).child(`Новый worktree${this.project ? ` · ${this.project.name}` : ""}`))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(body)
      .child(div().flex_1())
      .when(Boolean(this.error), (el) => el.child(div().text_color(t.blocked).child(this.error)))
      .child(div().text_size(11.5).text_color(this.stage === "confirm" ? t.working : t.dim).child(hint));
  }
}
