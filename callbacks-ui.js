/* ===========================================================================
 *  Callbacks, on screen.   (MBC-019)
 *
 *  Menu -> Callbacks. A week bar at the top to scan the days (tap one for its list), a Month button that opens the month with the days dotted --
 *  a blue dot for each callback, a green dot for each order (an order is what closes a callback) -- and, under it, the day's list: the time, who, and
 *  what was said, with the next callback still to come lit. The days, weeks and dots are worked out in callbacks.js; this file reads the rows and draws.
 *
 *  Where the rows come from: the `callback` and `orders` tables of the project the app is signed in to, with the columns the dialer keeps them in. The
 *  dialer keeps its own copy on its own computer, which a phone cannot reach, so until those two tables are in the project (supabase/callbacks.sql makes
 *  them, and the dialer has to copy its rows into them) the screen says so plainly instead of showing an empty week.
 *
 *  Text from a row is only ever set as text, never as markup. Dates and times are read in the timezone Settings is set to.
 * ======================================================================== */
(function () {
  "use strict";
  const M = window.MCCallbacks;
  const box = document.getElementById("callbacks-box");
  if (!M || !box) return;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  const button = (label, className) => { const b = el("button", className || "flat", label); b.type = "button"; return b; };
  const zone = () => (typeof window.mbcTimeZone === "function" ? window.mbcTimeZone() : Intl.DateTimeFormat().resolvedOptions().timeZone);
  const todayKey = () => M.dayKey(Date.now(), zone());
  const noonOf = (key) => new Date(key + "T12:00:00Z");
  const plural = (n, one, many) => n + " " + (n === 1 ? one : many);

  const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const INITIALS = ["S", "M", "T", "W", "T", "F", "S"];
  const CLOCK = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
  const CHEVRON = (path) => '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + path + '"/></svg>';

  let items = [];           // every callback and order read, as callbacks.js made them
  let days = new Map();     // day key -> that day's items
  let problem = "";         // what stops the screen showing anything
  let note = "";            // what is missing but does not stop it
  let status = "";          // "Reading…" and the like
  let selected = null;      // the day whose list is shown
  let monthOpen = false;
  let shown = null;         // { year, month } while the month is open

  /* ── reading ──────────────────────────────────────────────────────── */
  // One at a time: the first may renew an expired sign-in, and two at once would each try to.
  async function read(table, columns) {
    return window.rest("GET", "/" + table + "?select=" + columns + "&order=created_at.desc&limit=2000");
  }

  async function load() {
    problem = note = "";
    status = "Reading…";
    draw();
    let callbacks = [], orders = [];
    try {
      callbacks = await read("callback", "id,callback_id,number,note,scheduled_at,created_at,contact_name,business_name");
    } catch (error) {
      problem = error && error.missing
        ? "Callbacks are not in this project yet. They are on the dialer's own computer, which a phone cannot reach, so the dialer has to copy its callback and orders tables into this project (supabase/callbacks.sql makes them)."
        : "Callbacks could not be read: " + (error && error.message ? error.message : error);
    }
    if (!problem) {
      try { orders = await read("orders", "id,number,note,created_at,business_name"); }
      catch (error) { note = error && error.missing ? "Orders are not in this project yet, so there are no green dots." : "Orders could not be read: " + (error && error.message ? error.message : error); }
    }
    items = M.itemsFrom(callbacks, orders);
    days = M.byDay(items, zone());
    status = "";
    draw();
  }

  /* ── the bar: the week, or the month ──────────────────────────────── */
  function dotsOf(key) {
    const { dots, more } = M.dotsFor(days.get(key));
    const row = el("span", "cb-dots");
    for (const kind of dots) { const dot = el("i", "cb-dot"); dot.dataset.kind = kind; row.append(dot); }
    if (more) row.append(el("small", "", "+" + more));
    return row;
  }

  function dayButton(key, label, className) {
    const press = el("button", "cb-day" + (className ? " " + className : ""));
    press.type = "button";
    const t = M.tally(days.get(key));
    press.setAttribute("aria-pressed", key === selected ? "true" : "false");
    press.setAttribute("aria-label", noonOf(key).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }) + ", " + plural(t.callbacks, "callback", "callbacks") + ", " + plural(t.orders, "order", "orders"));
    if (key === todayKey()) press.dataset.today = "true";
    press.append(...label, el("span", "cb-num", String(Number(key.slice(8)))), dotsOf(key));
    press.addEventListener("click", () => { selected = key; if (monthOpen) shown = { year: Number(key.slice(0, 4)), month: Number(key.slice(5, 7)) }; draw(); });
    return press;
  }

  function bar() {
    const wrap = el("div", "cb-bar");
    const head = el("div", "cb-bar-head");
    const prev = button("", "flat cb-step"); prev.innerHTML = CHEVRON("M15 6l-6 6 6 6"); prev.setAttribute("aria-label", monthOpen ? "Previous month" : "Previous week");
    const next = button("", "flat cb-step"); next.innerHTML = CHEVRON("M9 6l6 6-6 6"); next.setAttribute("aria-label", monthOpen ? "Next month" : "Next week");
    const title = monthOpen ? shown : { year: Number(selected.slice(0, 4)), month: Number(selected.slice(5, 7)) };
    const heading = el("b", "cb-title", noonOf(title.year + "-" + String(title.month).padStart(2, "0") + "-01").toLocaleDateString([], { month: "long", year: "numeric", timeZone: "UTC" }));
    const toggle = button(monthOpen ? "Week" : "Month", "flat cb-toggle");
    toggle.setAttribute("aria-expanded", monthOpen ? "true" : "false");
    const todayButton = button("Today", "flat cb-toggle");
    prev.addEventListener("click", () => { if (monthOpen) shown = M.shiftMonth(shown.year, shown.month, -1); else selected = M.addDays(selected, -7); draw(); });
    next.addEventListener("click", () => { if (monthOpen) shown = M.shiftMonth(shown.year, shown.month, 1); else selected = M.addDays(selected, 7); draw(); });
    toggle.addEventListener("click", () => { monthOpen = !monthOpen; shown = { year: Number(selected.slice(0, 4)), month: Number(selected.slice(5, 7)) }; draw(); });
    todayButton.addEventListener("click", () => { selected = todayKey(); shown = { year: Number(selected.slice(0, 4)), month: Number(selected.slice(5, 7)) }; draw(); });
    head.append(prev, heading, next, el("span", "cb-gap"), todayButton, toggle);
    wrap.append(head);

    if (monthOpen) {
      const grid = el("div", "cb-month");
      for (const initial of INITIALS) grid.append(el("span", "cb-initial", initial));
      for (const week of M.monthGrid(shown.year, shown.month)) {
        for (const cell of week) grid.append(dayButton(cell.day, [], cell.inMonth ? "" : "cb-out"));
      }
      wrap.append(grid);
    } else {
      const strip = el("div", "cb-week");
      M.weekOf(selected).forEach((key, at) => strip.append(dayButton(key, [el("span", "cb-wd", WEEKDAYS[at])], "")));
      wrap.append(strip);
    }
    const legend = el("p", "cb-legend");
    const blue = el("i", "cb-dot"); blue.dataset.kind = "callback";
    const green = el("i", "cb-dot"); green.dataset.kind = "order";
    legend.append(blue, " Callback  ", green, " Order (closes a callback)");
    wrap.append(legend);
    return wrap;
  }

  /* ── the day's list ───────────────────────────────────────────────── */
  const timeText = (at) => new Date(at).toLocaleTimeString([], { timeZone: zone(), hour: "numeric", minute: "2-digit" });

  function caption() {
    const t = M.tally(days.get(selected));
    const line = el("div", "cb-caption");
    const dayName = noonOf(selected).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
    line.append(el("span", "cb-date", dayName + (selected === todayKey() ? " (Today)" : "")));
    line.append(el("span", "cb-count", t.callbacks + t.orders === 0 ? "Nothing" : [t.callbacks ? plural(t.callbacks, "callback", "callbacks") : "", t.orders ? plural(t.orders, "order", "orders") : ""].filter(Boolean).join(" · ")));
    return line;
  }

  function list() {
    const rows = days.get(selected) || [];
    const lit = selected === todayKey() ? M.nextUp(rows, Date.now()) : null;
    const ul = el("ul", "cb-list");
    ul.setAttribute("aria-label", "Callbacks and orders for the day");
    if (rows.length === 0) ul.append(el("li", "cb-none", "Nothing on this day."));
    for (const row of rows) {
      const li = el("li", "cb-item");
      li.dataset.kind = row.kind;
      if (row.id === lit) li.dataset.next = "true";
      const main = el("div", "cb-main");
      const time = el("div", "cb-time");
      time.innerHTML = CLOCK;
      time.append(timeText(row.at));
      main.append(time, el("b", "cb-name", row.title));
      if (row.note) main.append(el("span", "cb-sub", row.note));
      const meta = [row.number && row.number !== row.title ? row.number : "", row.business].filter(Boolean).join(" · ");
      if (meta) main.append(el("span", "cb-meta", meta));
      li.append(main);
      if (row.kind === "order") li.append(el("span", "cb-chip", "Order"));
      ul.append(li);
    }
    return ul;
  }

  /* ── the screen ───────────────────────────────────────────────────── */
  function draw() {
    if (!selected) selected = todayKey();
    const head = el("div", "card-head");
    head.append(el("h2", "", "Callbacks"));
    const refresh = button("Refresh");
    refresh.addEventListener("click", () => { void load(); });
    head.append(refresh);
    const said = el("p", "said", problem || note || status);
    said.setAttribute("role", "status");
    if (problem) said.classList.add("bad");
    if (problem) { box.replaceChildren(head, said); return; }
    box.replaceChildren(head, bar(), caption(), said, list());
  }

  // Opened from the menu: the day is today again, and the rows are read afresh.
  window.MBCCallbacks = Object.freeze({
    open() { selected = todayKey(); monthOpen = false; void load(); },
  });
  draw();
})();
