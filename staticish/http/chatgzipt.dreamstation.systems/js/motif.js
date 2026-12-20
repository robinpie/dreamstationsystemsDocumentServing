// The three Motif widgets a browser has no styleable version of: menus, option menus, scroll bars.
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

/* ---------- popup menus ----------
 * items: { label, run, href, on (selected), off (insensitive) } or null for a separator. */
let close = null;
export const closeMenu = () => close?.();
export function popup(anchor, items, { over = false, choose = false, step } = {}) {
  close?.();
  const menu = el("div", { className: "popup", role: choose ? "listbox" : "menu" });
  const rows = items.map((it) => {
    if (!it) return el("hr");
    const r = el(it.href ? "a" : "button", { textContent: it.label, role: choose ? "option" : "menuitem", tabIndex: -1 });
    if (it.href) r.href = it.href; else { r.type = "button"; r.disabled = !!it.off; }
    if (choose) r.setAttribute("aria-selected", !!it.on);
    r.onclick = () => { shut(true); it.run?.(); };
    r.onpointerenter = () => r.focus({ preventScroll: true });
    return r;
  });
  menu.append(...rows); document.body.append(menu);
  anchor.classList.add("armed"); anchor.setAttribute("aria-expanded", "true");
  const live = rows.filter((r) => r.tagName !== "HR" && !r.disabled), a = anchor.getBoundingClientRect();
  if (over) menu.style.minWidth = `${a.width}px`;
  const start = rows[items.findIndex((i) => i?.on)] ?? live[0], m = menu.getBoundingClientRect();
  // An option menu opens with the current choice sitting on top of its button.
  const top = over ? a.top - (start.getBoundingClientRect().top - m.top) + (a.height - start.offsetHeight) / 2 : a.bottom + m.height > innerHeight ? a.top - m.height : a.bottom;
  menu.style.left = `${Math.round(Math.max(2, Math.min(a.left, innerWidth - m.width - 2)))}px`;
  menu.style.top = `${Math.round(Math.max(2, Math.min(top, innerHeight - m.height - 2)))}px`;
  start?.focus({ preventScroll: true });
  const outside = (e) => { if (!menu.contains(e.target) && !anchor.contains(e.target)) shut(false); };
  const shut = close = (refocus) => {
    if (close !== shut) return;
    close = null; menu.remove(); anchor.classList.remove("armed"); anchor.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", outside, true); removeEventListener("blur", blur); removeEventListener("resize", blur);
    if (refocus) anchor.focus();
  };
  const blur = () => shut(false);
  document.addEventListener("pointerdown", outside, true); addEventListener("blur", blur); addEventListener("resize", blur);
  menu.onkeydown = (e) => {
    const i = live.indexOf(document.activeElement), go = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: live.length - 1 }[e.key];
    if (go !== undefined) live[(go + live.length) % live.length]?.focus();
    else if (e.key === "Escape") shut(true);
    else if (e.key === "Tab") { shut(true); return; }
    else if (step && (e.key === "ArrowLeft" || e.key === "ArrowRight")) step(e.key === "ArrowRight" ? 1 : -1);
    else if (e.key.length === 1 && e.key !== " ") live.find((r) => r.textContent.toLowerCase().startsWith(e.key.toLowerCase()))?.focus();
    else return;
    e.preventDefault(); e.stopPropagation();
  };
}
/* A button that opens a menu. Clicking it again closes the menu. */
export function menuButton(b, items, opts = {}) {
  b.setAttribute("aria-haspopup", opts.choose ? "listbox" : "menu"); b.setAttribute("aria-expanded", "false");
  b.onclick = () => { if (b.classList.contains("armed")) closeMenu(); else popup(b, items(), opts); };
  b.onkeydown = (e) => { if (e.key === "ArrowDown" || (opts.choose && e.key === "ArrowUp")) { e.preventDefault(); if (!b.classList.contains("armed")) b.click(); } };
}
export function menuBar(bar, menus) {
  const buttons = [...bar.children];
  buttons.forEach((b) => b.setAttribute("role", "menuitem"));
  const menuButtons = buttons.filter((b) => menus[b.dataset.menu]);
  menuButtons.forEach((b, i) => {
    const step = (d) => menuButtons[(i + d + menuButtons.length) % menuButtons.length].click();
    menuButton(b, menus[b.dataset.menu], { step });
    b.onpointerenter = () => { if (bar.querySelector(".armed") && !b.classList.contains("armed")) b.click(); };
  });
}
/* XmOptionMenu: a <select> in all but name. Set .choices and .value; listens through onpick. */
export function optionMenu({ label, labelledBy, choices = [], value, onpick }) {
  const text = el("span"), b = el("button", { type: "button", className: "option" }, text);
  if (label) b.ariaLabel = label;
  const draw = () => { text.textContent = choices.find((c) => c.value === value)?.label ?? ""; if (label) b.ariaLabel = `${label}: ${text.textContent}`; };
  if (labelledBy) { text.id = `${labelledBy}-value`; b.setAttribute("aria-labelledby", `${labelledBy} ${text.id}`); }
  menuButton(b, () => choices.map((c) => ({ label: c.label, on: c.value === value, run: () => { value = c.value; draw(); onpick?.(value); } })), { over: true, choose: true });
  Object.defineProperties(b, { value: { get: () => value, set: (v) => { value = v; draw(); } }, choices: { get: () => choices, set: (c) => { choices = c; if (!c.some((x) => x.value === value)) value = c[0]?.value; draw(); } } });
  draw();
  return b;
}

/* ---------- scroll bars ----------
 * The element still scrolls natively (wheel, touch, keyboard); this draws Motif's bar beside it. */
export function scrollBar(view) {
  const thumb = el("div", { className: "thumb" }), trough = el("div", { className: "trough" }, thumb);
  const up = el("div", { className: "arrow up" }), down = el("div", { className: "arrow down" });
  const bar = el("div", { className: "sbar" }, up, trough, down);
  bar.setAttribute("aria-hidden", "true"); view.classList.add("has-bar"); view.after(bar);
  let room = 0, size = 0;
  const draw = () => {
    const h = trough.clientHeight, full = view.scrollHeight, seen = view.clientHeight;
    size = full > seen ? Math.max(14, Math.round(h * seen / full)) : h; room = h - size;
    thumb.style.height = `${size}px`; thumb.style.top = `${full > seen ? Math.round(room * view.scrollTop / (full - seen)) : 0}px`;
    bar.classList.toggle("idle", full <= seen);
  };
  view.addEventListener("scroll", draw, { passive: true });
  const ro = new ResizeObserver(draw); ro.observe(view); for (const k of view.children) ro.observe(k);
  thumb.onpointerdown = (e) => {
    e.preventDefault(); e.stopPropagation(); thumb.setPointerCapture(e.pointerId);
    const y = e.clientY, from = view.scrollTop;
    thumb.onpointermove = (m) => { if (room > 0) view.scrollTop = from + (m.clientY - y) * (view.scrollHeight - view.clientHeight) / room; };
    thumb.onpointerup = thumb.onpointercancel = () => { thumb.onpointermove = null; };
  };
  const hold = (part, by) => {
    let t; const stop = () => { clearInterval(t); part.classList.remove("armed"); };
    part.onpointerdown = (e) => {
      e.preventDefault(); stop(); const d = by(e); part.setPointerCapture(e.pointerId); part.classList.add("armed"); view.scrollTop += d;
      const wait = performance.now() + 250; t = setInterval(() => { if (performance.now() > wait) view.scrollTop += d; }, 50);
    };
    part.onpointerup = part.onpointercancel = stop;
  };
  hold(up, () => -34); hold(down, () => 34);
  hold(trough, (e) => (e.clientY < thumb.getBoundingClientRect().top ? -1 : 1) * Math.max(40, view.clientHeight - 34));
  draw();
}
