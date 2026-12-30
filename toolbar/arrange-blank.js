/**
 * Blank canvas: sketch a page that does not exist yet, as labelled blocks.
 *
 * Opened from Layout moves (arrange.js), which owns the layer, the panel, every
 * window listener and saving; this owns the sheet of paper and what is on it.
 * The page underneath is covered, never changed. The whole sketch becomes ONE
 * note: a `placement` of a "new page", in the shape server/format.js already
 * reads, with every block's name, size and place written out in words.
 *
 * Positions are CSS pixels from the top left of the NEW page, never of the page
 * the reviewer happened to be on. The paper is only drawn smaller to fit.
 */
import { PIECES, resizeRect, relationTo } from "./arrange.js";
import { isRect, rectOnly, textOf, steps, storedNote } from "./arrange-drafts.js";
import { ACCENT, INK, FOCUS } from "./brand.js";
import { Z } from "./ui.js";

/** Page sizes to sketch at: [id, name, width, shortest height]. */
export const DEVICES = [["desktop", "Desktop", 1280, 800], ["tablet", "Tablet", 768, 1024], ["phone", "Phone", 390, 844]];
export const MAX_BLOCKS = 40;
const LABEL = 80, NAME = 120, MAX_HEIGHT = 8000, MIN = 8, SLOP = 4, COALESCE = 600, EDGE = 32, GAP = 24, ROOM = 60;
const INTENTS = [["change", "Build this"], ["question", "Exploring"]];
const GRIPS = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const deviceOf = (id) => DEVICES.find(([d]) => d === id) || DEVICES[0];
const pieceName = (type) => PIECES.find(([t]) => t === type)?.[1] || type;
const clamp = (n, low, high) => Math.min(Math.max(n, low), Math.max(low, high));
const line = (s) => String(s || "").replace(/\s+/g, " ").trim();

/** Keep a block wholly on its page. A pull on one side never moves the other. */
export function fitBlock(r, width, dir = "") {
  let { x, y, width: w, height: h } = r;
  if (dir) {
    if (x < 0) { w += x; x = 0; }
    if (y < 0) { h += y; y = 0; }
    w = Math.min(w, width - x); h = Math.min(h, MAX_HEIGHT - y);
  }
  w = Math.round(clamp(w, MIN, width)); h = Math.round(clamp(h, MIN, MAX_HEIGHT));
  return { x: Math.round(clamp(x, 0, width - w)), y: Math.round(clamp(y, 0, MAX_HEIGHT - h)), width: w, height: h };
}
/** The page is as tall as its device, or as its lowest block. */
export const pageSize = (d) => { const [, , width, height] = deviceOf(d.device); return { width, height: Math.max(height, ...d.blocks.map((b) => b.y + b.height)) }; };
/** Top to bottom, then left to right: the order they would be read in. */
export const inOrder = (blocks) => [...blocks].sort((a, b) => a.y - b.y || a.x - b.x);

/** One sentence per block. Pixels only mean something on this paper, so each also says what it is next to. */
export function describeBlocks(d) {
  const { width } = pageSize(d), list = inOrder(d.blocks);
  return list.map((b, i) => {
    // Beside something in the same row says more than below the row above.
    const all = list.slice(0, i), row = all.filter((o) => Math.min(o.y + o.height, b.y + b.height) - Math.max(o.y, b.y) > Math.min(o.height, b.height) / 2);
    const rel = relationTo(b, row.length ? row : all), near = rel && { position: rel.position, index: list.indexOf((row.length ? row : all)[rel.index]) }, label = line(b.label);
    return `${pieceName(b.type)}${label ? ` “${label}”` : ""}, ${b.width}×${b.height} at x ${b.x}, y ${b.y}${b.width >= width ? ", full width" : ""}${near ? `, ${near.position} ${near.index + 1}` : ""}`;
  });
}

/**
 * The note. `comment` and `placement.text` say everything in words, because
 * that is what the inbox and the CLI print. `layout` holds the same in numbers:
 * the usual fields, plus `page` and `blocks`. It has no x, y or selector, since
 * it is not a place on the page it was sent from.
 */
export function blankNote({ d, view, url, now = Date.now() }) {
  const { width, height } = pageSize(d), name = line(d.name), why = d.why.trim(), said = describeBlocks(d), device = deviceOf(d.device)[1].toLowerCase();
  const list = said.map((s, i) => `${i + 1}. ${s}`).join("; "), count = `${said.length} ${said.length === 1 ? "block" : "blocks"}`;
  return {
    id: d.id, kind: "placement", timestamp: now, url, viewport: view, intent: d.intent, severity: "important", ...(why ? { note: why } : {}),
    element: "new page", elementPath: "",
    comment: `New page ${name ? `“${name}”` : "(no name yet)"}, ${device} ${width}×${height}, ${count}: ${list}`,
    placement: { componentType: "new page", width, height, text: `${name ? `“${name}”` : "No name yet"}. A new page, not a change to this one. ${device} ${width}×${height}, measured from its top left, ${count}: ${list}` },
    layout: {
      version: 1, units: "css-px", origin: "document", before: null, after: { x: 0, y: 0, width, height }, scroll: { x: 0, y: 0 },
      page: { new: true, name, device: d.device },
      blocks: inOrder(d.blocks).map(({ type, label, ...r }) => ({ type, ...(line(label) ? { label: line(label) } : {}), ...rectOnly(r) })),
    },
  };
}
/** Is this note a sketch of a new page? Its box is not a place on this one. */
export const isBlank = (a) => a?.kind === "placement" && a.layout?.page?.new === true;

const okBlock = (b) => isRect(b) && typeof b.id === "string" && PIECES.some(([t]) => t === b.type);
const okPage = (s) => !!s && DEVICES.some(([d]) => d === s.device) && Array.isArray(s.blocks) && s.blocks.length <= MAX_BLOCKS && s.blocks.every(okBlock);
const tidy = (s) => ({ device: s.device, blocks: s.blocks.map((b) => ({ id: b.id, type: b.type, label: textOf(b.label, LABEL), ...fitBlock(b, deviceOf(s.device)[2]) })) });
/** A kept sketch, checked. It leans on nothing in the page, so it is always safe to open again. */
export function readBlank(raw) {
  if (!okPage(raw) || typeof raw.id !== "string" || !raw.id) return null;
  return {
    id: raw.id.slice(0, 128), ...tidy(raw), name: textOf(raw.name, NAME), why: textOf(raw.why, 4000), intent: INTENTS.some(([v]) => v === raw.intent) ? raw.intent : "change",
    past: steps(raw.past, okPage, tidy), future: steps(raw.future, okPage, tidy), stored: storedNote(raw.stored), storedAs: textOf(raw.storedAs, 60000), sent: raw.sent === true,
  };
}

/**
 * `host` is arrange.js: {h, button, say, render, saving, page, who, newId, drafts,
 * keep(slot, draft, data), forget(slot, draft), ready(draft), deliver(slot, draft, note, shape), view}.
 */
export function createBlank(host) {
  const { h, button, say } = host;
  const kept = new Map(); // page + reviewer → the sketch, so it is there even where storage is not
  let d = null, ui = null, on = false, reviewing = false, sure = false, sel = null, drag = null, frame = 0, scale = 1, nodes = new Map();

  const slotOf = (x) => `${x.page}\n${x.who}`;
  const dirty = (x = d) => !!x && (!!x.blocks.length || !!line(x.name) || !!x.why.trim());
  const picked = () => d?.blocks.find((b) => b.id === sel) || null;
  const fresh = () => ({ id: host.newId(), page: host.page(), who: host.who(), device: innerWidth <= 640 ? "phone" : "desktop", name: "", why: "", intent: "change", blocks: [], past: [], future: [], stored: null, storedAs: "", sent: false });
  function save() {
    if (!d) return;
    if (dirty()) { kept.set(slotOf(d), d); host.keep("blank", d, { ...d, past: d.past.slice(-50), future: d.future.slice(-50) }); }
    else { kept.delete(slotOf(d)); host.forget("blank", d); }
  }
  /** The sketch for the page and reviewer there are now, from this tab or from before a reload. */
  function load() {
    const at = { page: host.page(), who: host.who() };
    if (d && slotOf(d) === slotOf(at)) return;
    const raw = kept.get(slotOf(at)) || readBlank(host.drafts.read("blank", at.page, at.who));
    d = raw ? Object.assign(raw, at) : null; sel = null; reviewing = false;
    if (d) kept.set(slotOf(d), d);
  }

  // ---- changing it: every change can be undone ----
  const snap = () => ({ device: d.device, blocks: d.blocks.map((b) => ({ ...b })) });
  function change(fn, tag = "") {
    if (!d || host.saving() || reviewing) return;
    const was = snap(), now = Date.now();
    fn();
    if (JSON.stringify(was) === JSON.stringify(snap())) return;
    if (!tag || d.tag !== tag || now - d.at > COALESCE) d.past = [...d.past, was].slice(-200);
    d.tag = tag; d.at = now; d.future = []; sure = false;
    save(); host.render();
  }
  function step(from, to) {
    if (!d || host.saving() || reviewing || !d[from].length) return;
    d[to].push(snap()); Object.assign(d, d[from].pop()); d.tag = "";
    const had = ui.root.activeElement?.dataset?.block;
    if (!picked()) sel = null;
    save(); say(from === "past" ? "Undone." : "Redone."); host.render();
    if (had && !nodes.has(had)) ui.pieces.querySelector("button").focus({ preventScroll: true });
  }
  const setRect = (b, r, tag, dir = "") => change(() => Object.assign(b, fitBlock(r, deviceOf(d.device)[2], dir)), tag && `${tag}:${b.id}`);
  function add(type) {
    if (d.blocks.length >= MAX_BLOCKS) { say(`A sketch holds ${MAX_BLOCKS} blocks. Remove one to add another.`, true); return; }
    const [, , w, height] = PIECES.find(([t]) => t === type), page = deviceOf(d.device)[2], side = w && page > w ? Math.min(40, (page - w) / 2) : 0;
    const y = d.blocks.length ? Math.max(...d.blocks.map((b) => b.y + b.height)) + (w ? GAP : 0) : 0;
    insert({ type, label: "", x: side, y: Math.min(y, MAX_HEIGHT - height), width: Math.min(w || page, page), height });
    say(`${pieceName(type)} added. Drag it, or use the arrow keys.`);
  }
  function insert(b) {
    const id = host.newId();
    change(() => { d.blocks.push({ id, ...b, ...fitBlock(b, deviceOf(d.device)[2]) }); sel = id; });
    show(id);
  }
  function remove() {
    const b = picked(); if (!b) return;
    const at = d.blocks.indexOf(b);
    change(() => { d.blocks.splice(at, 1); sel = null; });
    say(`${nameOf(b)} removed. Undo brings it back.`);
    const next = d.blocks[Math.min(at, d.blocks.length - 1)];
    if (next) nodes.get(next.id).focus({ preventScroll: true }); else ui.pieces.querySelector("button").focus({ preventScroll: true });
  }
  function resize(device) {
    if (device === d.device) return;
    const from = deviceOf(d.device)[2], to = deviceOf(device)[2];
    change(() => { d.device = device; d.blocks.forEach((b) => Object.assign(b, fitBlock({ ...b, x: b.x * to / from, width: b.width * to / from }, to))); });
    if (d.blocks.length) say("The blocks were fitted to the new width. Undo puts them back.");
  }
  const nameOf = (b) => `${pieceName(b.type)}${line(b.label) ? ` “${line(b.label)}”` : ""}`;
  function show(id) { const n = nodes.get(id); if (n) { n.focus({ preventScroll: true }); n.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" }); } }
  function pick(id, focus = false) { if (sel !== id) { sel = id; sure = false; host.render(); } if (focus && id) show(id); }

  // ---- adding it ----
  function review() {
    if (!d.blocks.length) { say("Add a block first."); return; }
    reviewing = true; sure = false; say("Check it, then add it. Nothing is added yet."); host.render();
    ui.scroll.scrollTop = 0; ui.sum.focus({ preventScroll: true });
  }
  function edit() { if (host.saving()) return; reviewing = false; say(""); host.render(); ui.go.focus({ preventScroll: true }); }
  async function commit() {
    const x = d;
    if (!x || !reviewing || host.saving() || !x.blocks.length || !host.ready(x)) return;
    const note = blankNote({ d: x, view: host.view(), url: location.href });
    const ok = await host.deliver("blank", x, note, JSON.stringify([note.placement.text, note.layout.blocks]));
    if (!ok) return;
    kept.delete(slotOf(x));
    if (d === x) { d = null; reviewing = false; }
    host.exit("New page added to your notes.");
  }
  function discard() {
    if (host.saving()) return;
    if (dirty() && !sure) { sure = true; say("This throws the whole sketch away, with no undo. Press Discard again to do it.", true); host.render(); return; }
    const { stored, sent } = d;
    if (stored) host.keepNote(stored);
    host.forget("blank", d); kept.delete(slotOf(d)); d = null; reviewing = false; sel = null; sure = false;
    host.exit(stored ? "The page is in your notes, without a reason." : sent ? "Discarded here. It may already be in your notes: check the inbox." : "Blank canvas discarded. Nothing was added.");
  }

  // ---- drawing it ----
  function build() {
    nodes = new Map();
    const paper = h("div", { class: "paper", role: "group", "aria-label": "New page" });
    const stage = h("div", { class: "stage" }, paper), desk = h("div", { class: "desk", hidden: "" }, stage);
    const field = (key, name) => h("label", {}, name, h("input", { type: "number", "data-place": key, step: "1" }));
    const label = h("input", { type: "text", id: "b-label", maxlength: String(LABEL), placeholder: "e.g. Customer quotes" }), what = h("h3", { class: "what" });
    const one = h("div", { class: "part one", hidden: "" }, what, h("label", { class: "stack", for: "b-label" }, "Label", label),
      h("div", { class: "nums", role: "group", "aria-label": "Exact position and size, in pixels" }, field("x", "X"), field("y", "Y"), field("width", "W"), field("height", "H")),
      h("div", { class: "row" }, button("b-copy", "Duplicate"), button("b-remove", "Remove")));
    const pieces = h("div", { class: "pieces", role: "group", "aria-label": "Add a block" }, ...PIECES.map(([type, name]) => { const b = button(`b-add:${type}`, "", "piece"); b.append(h("i", { class: `wire ${type}`, "aria-hidden": "true" }), name); return b; }));
    const name = h("input", { type: "text", id: "b-name", maxlength: String(NAME), placeholder: "e.g. Pricing" });
    const sizes = h("div", { class: "row", role: "group", "aria-label": "Page size" }, ...DEVICES.map(([v, t]) => button(`b-size:${v}`, t, "chip")));
    const list = h("ol", { class: "blocks", "aria-label": "Blocks on this page" });
    const drop = button("b-discard", "Discard");
    const work = h("div", { class: "part" }, one, h("h3", {}, "Add a block"), pieces, h("label", { class: "stack", for: "b-name" }, "Name of the new page (optional)", name), sizes, list,
      h("div", { class: "row" }, button("b-exit", "Back to this page"), drop));
    const sum = h("h3", { class: "what", tabindex: "-1" }), lines = h("ol", { class: "lines" });
    const why = h("textarea", { id: "b-why", rows: "2", maxlength: "4000", placeholder: "e.g. People ask for prices before they sign up" });
    const intents = h("div", { class: "row", role: "group", "aria-label": "Kind of request" }, ...INTENTS.map(([v, t]) => button(`b-intent:${v}`, t, "chip")));
    const check = h("div", { class: "part", hidden: "" }, sum, lines, h("label", { class: "stack", for: "b-why" }, "Why (optional)", why), intents);
    const undo = button("b-undo", "Undo"), redo = button("b-redo", "Redo"), go = button("b-review", "Review", "primary"), back = button("b-edit", "Keep editing"), add = button("b-commit", "Add to notes", "primary");
    const foot = h("div", { class: "foot", hidden: "" }, undo, redo, back, go, add);
    const part = h("div", { class: "part", hidden: "" }, work, check);
    ui = { desk, stage, paper, part, foot, work, check, one, what, label, pieces, name, sizes, list, drop, sum, lines, why, intents, undo, redo, go, back, add };
    return ui;
  }
  function node(b) {
    const n = h("div", { class: "block", tabindex: "0", role: "application", "data-block": b.id, "aria-describedby": "b-keys" }, h("span", { class: "words", "aria-hidden": "true" }),
      ...GRIPS.map((g) => (g === "se" ? h("button", { type: "button", class: "grip se", "data-grip": g, "aria-label": "Resize. Arrow keys change the size" }) : h("i", { class: `grip ${g}`, "data-grip": g }))));
    nodes.set(b.id, n); return n;
  }
  /** Only the paper: cheap enough for every pointer move. */
  function paint() {
    if (!on || !d) return;
    const style = getComputedStyle(ui.stage), size = pageSize(d);
    scale = clamp((ui.stage.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)) / size.width, 0.05, 1);
    Object.assign(ui.paper.style, { width: `${size.width * scale}px`, height: `${size.height * scale}px` });
    for (const b of d.blocks) {
      const n = nodes.get(b.id), w = b.width * scale, high = b.height * scale;
      Object.assign(n.style, { left: `${b.x * scale}px`, top: `${b.y * scale}px`, width: `${w}px`, height: `${high}px` });
      n.classList.toggle("tight", w < ROOM || high < ROOM);
      n.setAttribute("aria-label", `${nameOf(b)}, ${b.width}×${b.height} at ${b.x}, ${b.y}`);
      n.querySelector(".words").textContent = line(b.label) || pieceName(b.type);
    }
    const b = picked();
    if (b) for (const n of ui.one.querySelectorAll("[data-place]")) if (ui.root.activeElement !== n) n.value = String(b[n.dataset.place]);
  }
  const press = (group, value) => { for (const b of group.querySelectorAll("[data-act]")) b.setAttribute("aria-pressed", String(b.dataset.act.split(":")[1] === value)); };
  const fill = (n, value) => { if (n.value !== value) n.value = value; };
  function render() {
    ui.desk.hidden = ui.part.hidden = ui.foot.hidden = !on;
    if (!on || !d) return;
    const busy = host.saving(), b = picked(), ids = new Set(d.blocks.map((x) => x.id));
    for (const [id, n] of nodes) if (!ids.has(id)) { n.remove(); nodes.delete(id); }
    d.blocks.forEach((x) => { const n = nodes.get(x.id) || node(x); if (!n.isConnected) ui.paper.append(n); n.classList.toggle("on", x.id === sel && !reviewing); n.tabIndex = reviewing ? -1 : 0; });
    ui.paper.classList.toggle("still", reviewing);
    ui.work.hidden = reviewing; ui.check.hidden = !reviewing; ui.one.hidden = !b;
    for (const n of [ui.undo, ui.redo, ui.go]) n.hidden = reviewing;
    for (const n of [ui.back, ui.add]) n.hidden = !reviewing;
    ui.undo.disabled = !d.past.length; ui.redo.disabled = !d.future.length; ui.go.disabled = !d.blocks.length;
    ui.back.disabled = ui.add.disabled = busy; ui.why.readOnly = busy; ui.add.textContent = busy ? "Adding…" : d.stored ? "Try again" : "Add to notes";
    ui.drop.textContent = sure ? "Discard for good" : "Discard"; ui.drop.hidden = !dirty();
    press(ui.sizes, d.device); press(ui.intents, d.intent); fill(ui.name, d.name); fill(ui.why, d.why);
    if (b) { ui.what.textContent = nameOf(b); fill(ui.label, b.label); }
    const order = inOrder(d.blocks), focused = ui.root.activeElement?.dataset?.act;
    ui.list.hidden = !order.length;
    ui.list.replaceChildren(...order.map((x) => h("li", {}, button(`b-pick:${x.id}`, nameOf(x), "quiet", { "aria-pressed": String(x.id === sel) }))));
    if (focused?.startsWith("b-pick:")) ui.list.querySelector(`[data-act="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
    if (reviewing) {
      const size = pageSize(d);
      ui.sum.textContent = `New page ${line(d.name) ? `“${line(d.name)}”` : "(no name yet)"}, ${size.width}×${size.height}`;
      ui.lines.replaceChildren(...describeBlocks(d).map((s) => h("li", {}, s)));
    }
    paint();
  }

  // ---- hands ----
  const at = (e) => { const r = ui.paper.getBoundingClientRect(); return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale }; };
  function follow() {
    const { b, mode, from, start, last } = drag, p = at(last); let dx = p.x - start.x, dy = p.y - start.y;
    if (mode === "move" && last.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
    Object.assign(b, mode === "move" ? fitBlock({ ...from, x: from.x + dx, y: from.y + dy }, deviceOf(d.device)[2]) : fitBlock(resizeRect(from, mode, dx, dy, last.shiftKey), deviceOf(d.device)[2], mode));
    paint();
  }
  /** Held near the top or bottom of the paper's window, keep going. */
  function edge() {
    frame = 0;
    if (!drag?.moved) return;
    const r = ui.stage.getBoundingClientRect(), y = drag.last.clientY, was = ui.stage.scrollTop;
    ui.stage.scrollTop += y < r.top + EDGE ? -10 : y > r.bottom - EDGE ? 10 : 0;
    if (ui.stage.scrollTop !== was) { follow(); frame = requestAnimationFrame(edge); }
  }
  function endDrag(undo = false) {
    if (!drag) return;
    const { b, from, id, moved } = drag, to = rectOnly(b); drag = null;
    cancelAnimationFrame(frame); frame = 0;
    try { ui.stage.releasePointerCapture(id); } catch { /* already gone */ }
    Object.assign(b, from);
    if (!undo && moved) change(() => Object.assign(b, to)); else paint();
  }
  function pointer(e, path) {
    const n = path.find((x) => x.dataset?.block), grip = path.find((x) => x.dataset?.grip);
    if (e.type === "click" && e.detail === 0 && n && !reviewing) pick(n.dataset.block, true);
    if (e.type === "pointerdown") {
      if (drag || reviewing || host.saving() || e.button !== 0 || !e.isPrimary || !path.includes(ui.desk)) return;
      if (!n) { if (path.includes(ui.paper)) pick(null); return; }
      pick(n.dataset.block); (grip?.localName === "button" ? grip : n).focus({ preventScroll: true });
      const b = picked();
      drag = { id: e.pointerId, b, mode: grip ? grip.dataset.grip : "move", from: rectOnly(b), start: at(e), cx: e.clientX, cy: e.clientY, moved: false };
      try { ui.stage.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer */ }
    } else if (drag?.id !== e.pointerId) return;
    else if (e.type === "pointermove") {
      if (!drag.moved && Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy) < SLOP) return;
      drag.moved = true; drag.last = { clientX: e.clientX, clientY: e.clientY, shiftKey: e.shiftKey };
      follow(); if (!frame) frame = requestAnimationFrame(edge);
    } else if (e.type === "pointerup") endDrag();
    else if (e.type === "pointercancel") endDrag(true);
  }
  function key(e, { t, mod, typing, arrow }) {
    const b = t.dataset?.block ? d.blocks.find((x) => x.id === t.dataset.block) : t.dataset?.grip ? picked() : null;
    const stop = () => e.preventDefault();
    if (e.key === "Escape") {
      stop(); if (e.repeat) return;
      if (drag) { endDrag(true); say("Drag cancelled."); }
      else if (host.saving()) say("Still adding this one.");
      else if (reviewing) edit();
      else if (typing && picked()) show(sel);
      else host.exit(dirty() ? "Your blank canvas is kept, not added yet." : "");
    } else if (mod && e.key === "Enter") { stop(); if (!e.repeat) { if (reviewing) commit(); else review(); } }
    else if (typing) return;
    else if (mod && e.key.toLowerCase() === "z") { stop(); if (e.shiftKey) step("future", "past"); else step("past", "future"); }
    else if (b && !reviewing && !drag && !mod && !e.altKey) {
      if (arrow) {
        stop(); if (sel !== b.id) pick(b.id);
        const by = e.shiftKey ? 10 : 1, dx = arrow[0] * by, dy = arrow[1] * by, size = !!t.dataset.grip;
        setRect(b, size ? resizeRect(b, "se", dx, dy) : { ...b, x: b.x + dx, y: b.y + dy }, size ? "size" : "move", size ? "se" : "");
        nodes.get(b.id).scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
      } else if (t.dataset.block && (e.key === "Enter" || e.key === " ")) { stop(); pick(b.id); if (e.key === "Enter") ui.label.focus(); }
      else if (t.dataset.block && (e.key === "Delete" || e.key === "Backspace")) { stop(); if (!e.repeat) { pick(b.id); remove(); } }
    }
  }
  function input(t) {
    if (!d || host.saving()) return;
    if (t === ui.label) { const b = picked(); if (b) change(() => { b.label = t.value; }, `label:${b.id}`); return; }
    if (t === ui.name) d.name = t.value; else if (t === ui.why) d.why = t.value; else return;
    sure = false; save(); ui.drop.hidden = !dirty();
  }
  function number(t) {
    const k = t.dataset?.place, b = picked(), value = Number(t.value);
    if (!k || !b) return;
    if (t.value !== "" && Number.isFinite(value)) setRect(b, { ...b, [k]: value }, "", k === "width" ? "e" : k === "height" ? "s" : "");
    t.value = String(b[k]);
  }
  function act(what, value) {
    if (!d || host.saving()) return;
    if (what === "b-add") add(value);
    else if (what === "b-size") resize(value);
    else if (what === "b-pick") pick(value, true);
    else if (what === "b-copy") { const b = picked(); if (b && d.blocks.length < MAX_BLOCKS) { const { id: _id, ...rest } = b; insert({ ...rest, y: b.y + b.height + GAP }); say("Duplicated below."); } else if (b) say(`A sketch holds ${MAX_BLOCKS} blocks.`, true); }
    else if (what === "b-remove") remove();
    else if (what === "b-undo") step("past", "future");
    else if (what === "b-redo") step("future", "past");
    else if (what === "b-review") review();
    else if (what === "b-edit") edit();
    else if (what === "b-intent") { d.intent = value; save(); host.render(); }
    else if (what === "b-commit") commit();
    else if (what === "b-discard") discard();
    else if (what === "b-exit") host.exit(dirty() ? "Your blank canvas is kept, not added yet." : "");
  }

  return {
    build(root, scroll) { build(); ui.root = root; ui.scroll = scroll; return ui; },
    load, render, paint, pointer, key, input, number, act,
    active: () => on,
    dragging: () => !!drag,
    dirty: () => dirty(),
    draft: () => d,
    /** "3 blocks, not added yet", for the way in. */
    summary: () => (dirty() ? `${d.blocks.length} ${d.blocks.length === 1 ? "block" : "blocks"}, not added yet` : ""),
    enter() {
      load(); const back = dirty();
      if (!d) d = fresh();
      on = true; reviewing = false; sure = false;
      say(d.sent && !d.stored ? "This may already be in your notes. Adding it again updates that note, it never makes a second one." : back ? "Your sketch is back, not added yet." : "An empty page. Add a block to start.");
      host.render(); ui.pieces.querySelector("button").focus({ preventScroll: true });
    },
    leave() { endDrag(true); on = false; reviewing = false; sure = false; },
    /** Taken back after it was added: the drawing is worth keeping, as a draft of a new note. */
    revive(note) {
      load(); if (d || note.page !== host.page()) return false;
      const raw = readBlank({ id: host.newId(), device: note.layout.page.device, name: note.layout.page.name, why: note.note || "", intent: note.intent, blocks: note.layout.blocks.map((b) => ({ ...b, id: host.newId() })) });
      if (!raw) return false;
      d = { ...raw, page: host.page(), who: host.who() }; save(); return true;
    },
    /** A guest who has since given a name is the same person: the sketch goes with them. */
    rename(from, to) {
      for (const [k, x] of [...kept]) if (x.who === from) { host.forget("blank", x); kept.delete(k); x.who = to; kept.set(slotOf(x), x); host.keep("blank", x, x); }
    },
    clear() { d = null; kept.clear(); },
  };
}

// ⚠️ No backticks inside: this is a template literal.
export const BLANK_CSS = `
  .door { display: flex; align-items: center; gap: 12px; text-align: left; padding: 10px 12px; min-height: 52px; border: 0; border-radius: 10px; background: var(--sk-raised); color: var(--sk-text); font: 600 13px/1.3 var(--sk-font); cursor: pointer; }
  .door:hover { background: var(--sk-hover); }
  .door i { flex: none; width: 26px; height: 32px; border: 1.5px dashed currentColor; border-radius: 3px; opacity: .8; }
  .door span { display: block; font-weight: 400; font-size: 12px; color: var(--sk-text-2); }
  .desk { position: fixed; inset: 0; z-index: ${Z.marker + 3}; background: #DDD8E2; touch-action: none; }
  .stage { position: absolute; inset: 0; box-sizing: border-box; overflow: auto; overscroll-behavior: contain; padding: 20px 336px 96px 20px; touch-action: pan-x pan-y; }
  .paper { position: relative; margin: 0 auto; background: #fff; box-shadow: 0 2px 18px rgba(29,26,47,.18); }
  .block { position: absolute; box-sizing: border-box; display: grid; place-items: center; cursor: move; touch-action: none; border: 1.5px solid ${INK}; border-radius: 3px; background: color-mix(in srgb, ${INK} 7%, #fff); color: ${INK}; font: 500 12px/1.2 var(--sk-font); }
  .block .words { max-width: 100%; max-height: 100%; overflow: hidden; padding: 0 4px; box-sizing: border-box; text-overflow: ellipsis; white-space: nowrap; pointer-events: none; }
  .block .grip { display: none; }
  .block.on { z-index: 1; border-color: ${ACCENT}; box-shadow: 0 0 0 1px ${ACCENT}; background: color-mix(in srgb, ${ACCENT} 16%, #fff); }
  .block.on .grip { display: block; }
  .block.tight .grip:not(.se) { display: none; } .block.tight .grip.se { margin: 0; }
  .block.tight .grip.se::after { inset: 0 -12px -12px 0; }
  .block:focus-visible { outline: 3px solid ${FOCUS}; outline-offset: 2px; }
  .still .block { cursor: default; touch-action: auto; }
  .panel.sheet .say:empty { display: none; }
  .blocks, .lines { margin: 0; padding: 0 0 0 22px; font-size: 12px; display: grid; gap: 4px; }
  .blocks li, .lines li { display: list-item; overflow-wrap: anywhere; }
  .blocks .quiet { width: 100%; text-align: left; overflow-wrap: anywhere; }
  .blocks .quiet[aria-pressed=true] { box-shadow: inset 0 0 0 1.5px var(--sk-accent); }
  .panel.sheet .foot > :first-child { margin-left: 0; } .panel.sheet .foot .primary { margin-left: auto; }
  @media (pointer: coarse) { .block .grip:not(.se) { display: none !important; } .block .grip.se { width: 18px; height: 18px; margin: 0; } .block.on .grip.se::after { inset: -4px -22px -22px -4px; } .blocks .quiet { min-height: 44px; } }
  @media (max-width: 640px) {
    .stage { bottom: calc(76px + 44vh); padding: 12px 24px 24px 12px; }
    .panel.sheet, .panel.sheet[data-side=left] { height: 44vh; max-height: 44vh; }
    .panel.sheet .hd { padding-top: 4px; padding-bottom: 4px; }
  }
  @media (forced-colors: active) { .block { border-color: CanvasText; } .block.on { outline: 2px solid Highlight; } }
`;
