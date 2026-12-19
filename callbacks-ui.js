/* ===========================================================================
 *  Callbacks, on screen.   (MBC-019, MBC-021)
 *
 *  Menu -> Callbacks. A week bar at the top to scan the days (tap one for its list), a Month button that opens the month with the days dotted -- a blue dot for each
 *  callback, a green dot for each order (a callback that was closed) -- and, under it, the day's list: the time, who, a few lines of what was said, and the number as
 *  people read it, with the next callback still to come lit. Pressing one opens its own view: the whole comment, broken into labelled lines, and the actions.
 *  The days, weeks, dots, number and comment formatting are worked out in callbacks.js; this file reads Todoist and draws.
 *
 *  Where they come from: Todoist. The dialer makes a Todoist task for each callback (label "dialer") and closes it when the callback is closed, so open tasks are the
 *  callbacks (blue) and closed ones are the green dots. The phone reads them with the Todoist API key in the Key Manager, stored under the name TODOIST_API_KEY: the
 *  screen asks for that key's password when it needs the key, keeps the key in memory for five minutes at most (and not once the app goes to the background), and
 *  never stores it.
 *
 *  What can be done to a callback (an open task; a closed one is left as it is), all in Todoist and nowhere else:
 *    Archive     closes the task (Todoist's own way of putting one away), so it becomes a green, closed callback
 *    Delete      deletes the task, after asking
 *    Reschedule  gives the task a new due date and time
 *  The dialer keeps its own copy of each callback on its own computer, and a change made here does not reach it.
 *
 *  Text from a task is only ever set as text, never as markup. Dates and times are read in the timezone Settings is set to.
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
  /** While a change is on its way, the buttons for it are disabled, and the one that was pressed shows a spinner. */
  function busy(b, id, action) {
    if (!working) return b;
    b.disabled = true;
    if (working.id === id && working.action === action) { b.classList.add("spinning"); b.setAttribute("aria-busy", "true"); }
    return b;
  }
  const zone = () => (typeof window.mbcTimeZone === "function" ? window.mbcTimeZone() : Intl.DateTimeFormat().resolvedOptions().timeZone);
  const todayKey = () => M.dayKey(Date.now(), zone());
  const noonOf = (key) => new Date(key + "T12:00:00Z");
  const plural = (n, one, many) => n + " " + (n === 1 ? one : many);
  const message = (error, fallback) => (error && error.message ? error.message : fallback);

  const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const INITIALS = ["S", "M", "T", "W", "T", "F", "S"];
  const svg = (inner, size) => '<svg viewBox="0 0 24 24" width="' + (size || 18) + '" height="' + (size || 18) + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inner + "</svg>";
  const CLOCK = svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', 15);
  const CHEVRON = (path) => svg('<path d="' + path + '"/>');
  const ARCHIVE = svg('<path d="M3 4h18v4H3zM5 8v12h14V8M10 12h4"/>', 20);
  const TRASH = svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', 20);

  let items = [];           // every callback and order read, as callbacks.js made them
  let days = new Map();     // day key -> that day's items
  let problem = "";         // what stops the screen showing anything
  let note = "";            // something that went wrong but does not stop it
  let status = "";          // "Reading…", "Archived." and the like
  let selected = null;      // the day whose list is shown
  let monthOpen = false;
  let shown = null;         // { year, month } while the month is open
  let openId = null;        // the callback whose own view is open
  let confirmId = null;     // the callback whose delete is being asked about
  let rescheduling = false; // the reschedule form is open in the callback's own view
  let working = null;       // { id, action } from the press of Archive, Delete or Reschedule until Todoist has answered (MBC-022)

  /* ── Todoist ──────────────────────────────────────────────────────── */
  const TODOIST = "https://api.todoist.com/api/v1";
  const KEY_NAME = "TODOIST_API_KEY";
  const KEY_HOLD_MS = 5 * 60 * 1000;      // how long the key is kept in memory after its password was given
  const CLOSED_DAYS = 89;                 // Todoist gives closed tasks for at most three months at a time
  let token = null;
  let tokenTimer = 0;
  let accountZone = "";     // the Todoist account's timezone: a time typed in Todoist's own app has no zone and means this one
  const dropToken = () => { token = null; window.clearTimeout(tokenTimer); };
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") dropToken(); });

  /** The Todoist key, asking for the password of its place in the Key Manager when it is not already held. null when the person cancels. */
  async function keyOf(reason) {
    if (token) return token;
    if (!window.MBCKeys) throw new Error("The Key Manager is not available, so the Todoist key cannot be read.");
    const key = await window.MBCKeys.get(KEY_NAME, reason || "to read your callbacks from Todoist");
    if (!key) return null;
    token = key.trim();
    window.clearTimeout(tokenTimer);
    tokenTimer = window.setTimeout(dropToken, KEY_HOLD_MS);
    return token;
  }

  /** One call to Todoist. Resolves with its answer (null when it has none). A refused key is dropped, so the next call asks for the password again. */
  async function todoist(path, key, init) {
    let response;
    try { response = await fetch(TODOIST + path, { method: (init && init.method) || "GET", headers: Object.assign({ Authorization: "Bearer " + key }, init && init.body ? { "Content-Type": "application/json" } : {}), ...(init && init.body ? { body: JSON.stringify(init.body) } : {}) }); }
    catch { throw Object.assign(new Error("Todoist could not be reached. Check the connection and try again."), { network: true }); }
    if (response.status === 401 || response.status === 403) throw Object.assign(new Error("Todoist did not accept the key. Check " + KEY_NAME + " in Settings, Key Manager."), { rejected: true });
    if (response.status === 404 && init && init.method && init.method !== "GET") throw Object.assign(new Error("Todoist no longer has this callback. Press Refresh."), { gone: true });
    if (!response.ok) throw new Error("Todoist answered " + response.status + ".");
    const body = await response.text();
    return body ? JSON.parse(body) : null;
  }

  /** Every page of a list, following Todoist's cursor (a page holds up to 200). The tasks are in `field`, or `results` (the two ways its answers come). */
  async function pages(path, key, field, most) {
    const out = [];
    let cursor = "";
    for (let page = 0; page < most; page += 1) {
      const answer = await todoist(path + (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""), key);
      const list = answer && Array.isArray(answer[field]) ? answer[field] : answer && Array.isArray(answer.results) ? answer.results : Array.isArray(answer) ? answer : [];
      out.push(...list);
      cursor = answer && typeof answer.next_cursor === "string" ? answer.next_cursor : "";
      if (!cursor) break;
    }
    return out;
  }

  const stampOf = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
  const rebuild = () => { days = M.byDay(items, zone()); };

  async function load() {
    problem = note = "";
    status = "Reading…";
    openId = confirmId = null;
    rescheduling = false;
    draw();
    let open = [], closed = [];
    try {
      const key = await keyOf();
      if (!key) {
        problem = "Callbacks are read from Todoist with the key " + KEY_NAME + ". Press Refresh and enter its password.";
      } else {
        status = "Reading Todoist…";
        draw();
        try { const me = await todoist("/user", key); accountZone = me && me.tz_info && typeof me.tz_info.timezone === "string" ? me.tz_info.timezone : ""; }
        catch (error) { if (error && error.rejected) throw error; accountZone = ""; }
        open = await pages("/tasks?label=dialer&limit=200", key, "results", 20);
        const now = Date.now();
        try { closed = await pages("/tasks/completed/by_completion_date?since=" + encodeURIComponent(stampOf(now - CLOSED_DAYS * 86400000)) + "&until=" + encodeURIComponent(stampOf(now)) + "&limit=200", key, "items", 10); }
        catch (error) {
          if (error && error.rejected) throw error;
          note = "Closed callbacks could not be read from Todoist (" + message(error, error) + "), so there are no green dots.";
        }
      }
    } catch (error) {
      if (error && error.rejected) dropToken();
      problem = message(error, "Callbacks could not be read.");
    }
    items = M.itemsFromTodoist(open, closed, zone(), accountZone);
    rebuild();
    status = "";
    draw();
  }

  /* ── what can be done to a callback ───────────────────────────────── */
  /** Runs one change in Todoist: asks for the key if it is not held, then `work(key)`; says what went wrong, or `done`. */
  async function change(doing, done, work, id, action) {
    note = "";
    status = doing;
    working = { id, action };      // at once, before the password is asked for or anything is sent
    draw();
    try {
      const key = await keyOf("to change a callback in Todoist");
      if (!key) { working = null; status = ""; note = "Nothing was changed: the password was not given."; draw(); return false; }
      await work(key);
      working = null;
      status = done;
      draw();
      return true;
    } catch (error) {
      if (error && error.rejected) dropToken();
      working = null;
      status = "";
      note = "Nothing was changed. " + message(error, "It did not work.");
      draw();
      return false;
    }
  }

  const archiveCallback = (item) => change("Archiving…", "Archived: closed in Todoist. It shows as a closed callback now.", async (key) => {
    await todoist("/tasks/" + encodeURIComponent(item.taskId) + "/close", key, { method: "POST" });
    item.kind = "order"; item.id = "order:" + item.taskId; item.at = Date.now(); item.allDay = false;
    openId = null; confirmId = null; rebuild();
  }, item.id, "archive");

  const deleteCallback = (item) => change("Deleting…", "Deleted from Todoist.", async (key) => {
    await todoist("/tasks/" + encodeURIComponent(item.taskId), key, { method: "DELETE" });
    items = items.filter((one) => one !== item);
    openId = null; confirmId = null; rebuild();
  }, item.id, "delete");

  const rescheduleCallback = (item, at) => change("Rescheduling…", "Rescheduled.", async (key) => {
    await todoist("/tasks/" + encodeURIComponent(item.taskId), key, { method: "POST", body: { due_datetime: new Date(at).toISOString() } });
    item.at = at; item.allDay = false;
    selected = M.dayKey(at, zone());
    openId = null; rescheduling = false; rebuild();      // back to the list, on the day it was moved to
  }, item.id, "reschedule");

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
    press.addEventListener("click", () => { selected = key; confirmId = null; if (monthOpen) shown = { year: Number(key.slice(0, 4)), month: Number(key.slice(5, 7)) }; draw(); });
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
    legend.append(blue, " Callback  ", green, " Order (a closed callback)");
    wrap.append(legend);
    return wrap;
  }

  /* ── the day's list ───────────────────────────────────────────────── */
  const timeText = (at) => new Date(at).toLocaleTimeString([], { timeZone: zone(), hour: "numeric", minute: "2-digit" });
  const clockOf = (item) => (item.allDay ? "All day" : timeText(item.at));

  function caption() {
    const t = M.tally(days.get(selected));
    const line = el("div", "cb-caption");
    const dayName = noonOf(selected).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
    line.append(el("span", "cb-date", dayName + (selected === todayKey() ? " (Today)" : "")));
    line.append(el("span", "cb-count", t.callbacks + t.orders === 0 ? "Nothing" : [t.callbacks ? plural(t.callbacks, "callback", "callbacks") : "", t.orders ? plural(t.orders, "order", "orders") : ""].filter(Boolean).join(" · ")));
    return line;
  }

  function iconButton(icon, label, onClick) {
    const b = button("", "flat");
    b.innerHTML = icon;
    b.setAttribute("aria-label", label);
    b.title = label;
    b.addEventListener("click", onClick);
    return b;
  }

  /** The question before a delete, in a row or in a callback's own view. */
  function askDelete(item) {
    const ask = el("div", "ask");
    ask.setAttribute("role", "alertdialog");
    ask.append(el("p", "", "Delete this callback from Todoist? It cannot be undone."));
    const choices = el("div", "row");
    const yes = busy(button("Yes, delete", "danger"), item.id, "delete");
    const keep = busy(button("Keep it"), item.id, "keep");
    yes.addEventListener("click", () => { void deleteCallback(item); });      // the question stays, its Yes spinning, until Todoist has answered
    keep.addEventListener("click", () => { confirmId = null; draw(); });
    choices.append(yes, keep);
    ask.append(choices);
    ask.addEventListener("click", (event) => event.stopPropagation());
    return ask;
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
      li.tabIndex = 0;
      li.setAttribute("role", "button");
      const main = el("div", "cb-main");
      const time = el("div", "cb-time");
      time.innerHTML = CLOCK;
      time.append(clockOf(row));
      main.append(time, el("b", "cb-name", row.title));
      if (row.summary) main.append(el("span", "cb-sub", row.summary));
      if (row.numberText && row.numberText !== row.title) main.append(el("span", "cb-meta", row.numberText));
      li.append(main);
      if (row.kind === "order") {
        li.append(el("span", "cb-chip", "Order"));
      } else {
        const acts = el("div", "cb-acts");
        acts.append(busy(iconButton(ARCHIVE, "Archive", () => { void archiveCallback(row); }), row.id, "archive"), busy(iconButton(TRASH, "Delete", () => { confirmId = row.id; draw(); }), row.id, "ask"));
        acts.addEventListener("click", (event) => event.stopPropagation());
        li.append(acts);
      }
      if (confirmId === row.id) li.append(askDelete(row));
      const openIt = () => { openId = row.id; confirmId = null; rescheduling = false; note = ""; status = ""; draw(); };
      li.addEventListener("click", openIt);
      li.addEventListener("keydown", (event) => { if (event.target === li && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); openIt(); } });
      ul.append(li);
    }
    return ul;
  }

  /* ── one callback, in full ────────────────────────────────────────── */
  function rescheduleForm(item) {
    const form = el("div", "cb-form");
    const date = el("input"); date.type = "date";
    const time = el("input"); time.type = "time";
    const day = M.dayKey(item.at, zone());
    date.value = day;
    time.value = item.allDay ? "09:00" : new Date(item.at).toLocaleTimeString("en-GB", { timeZone: zone(), hourCycle: "h23", hour: "2-digit", minute: "2-digit" });
    date.setAttribute("aria-label", "New date");
    time.setAttribute("aria-label", "New time");
    const save = busy(button("Save new time", ""), item.id, "reschedule");
    const cancel = busy(button("Cancel"), item.id, "cancel");
    const said = el("p", "said"); said.setAttribute("role", "status");
    save.addEventListener("click", () => {
      const at = date.value && time.value ? M.localToEpoch(date.value + "T" + time.value + ":00", zone()) : NaN;
      if (!Number.isFinite(at)) { said.textContent = "Choose a date and a time."; said.classList.add("bad"); return; }
      void rescheduleCallback(item, at);
    });
    cancel.addEventListener("click", () => { rescheduling = false; draw(); });
    const row = el("div", "row");
    row.append(save, cancel);
    const labelled = (text, input) => { const l = el("label"); l.append(el("span", "", text), input); return l; };
    form.append(labelled("Date", date), labelled("Time", time), row, said);
    return form;
  }

  function detail(item) {
    const view = el("div", "cb-detail");
    const back = button("← All callbacks");
    back.addEventListener("click", () => { openId = null; confirmId = null; rescheduling = false; draw(); });
    const when = noonOf(M.dayKey(item.at, zone())).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
    const time = el("div", "cb-time");
    time.innerHTML = CLOCK;
    time.append((item.kind === "order" ? "Closed " : "") + when + (item.allDay ? "" : ", " + timeText(item.at)));
    view.append(back, el("h3", "cb-d-title", item.title), time);
    if (item.numberText) {
      const call = el("a", "cb-phone", item.numberText);
      call.setAttribute("href", "tel:" + item.number.replace(/[^\d+]/g, ""));
      view.append(call);
    }
    if (item.lines.length) {
      const facts = el("dl", "cb-lines");
      for (const line of item.lines) {
        if (line.label) { facts.append(el("dt", "", line.label), el("dd", "", line.value)); }
        else facts.append(el("dd", "cb-plain", line.value));
      }
      view.append(facts);
    } else {
      view.append(el("p", "said", "No comment was left."));
    }
    if (item.kind === "order") {
      view.append(el("p", "said", "A closed callback is shown as it was; it can only be changed in Todoist."));
    } else {
      const acts = el("div", "row cb-d-acts");
      const reschedule = busy(button("Reschedule"), item.id, "ask");
      reschedule.setAttribute("aria-expanded", rescheduling ? "true" : "false");
      reschedule.addEventListener("click", () => { rescheduling = !rescheduling; draw(); });
      const archive = busy(button("Archive"), item.id, "archive");
      archive.addEventListener("click", () => { void archiveCallback(item); });
      const remove = busy(button("Delete…", "flat danger"), item.id, "ask");
      remove.addEventListener("click", () => { confirmId = item.id; draw(); });
      acts.append(reschedule, archive, remove);
      view.append(acts);
      if (rescheduling) view.append(rescheduleForm(item));
      if (confirmId === item.id) view.append(askDelete(item));
    }
    return view;
  }

  /* ── the screen ───────────────────────────────────────────────────── */
  function draw() {
    if (!selected) selected = todayKey();
    const head = el("div", "card-head");
    head.append(el("h2", "", "Callbacks"));
    const refresh = busy(button("Refresh"), "", "refresh");
    refresh.addEventListener("click", () => { void load(); });
    head.append(refresh);
    const said = el("p", "said", problem || note || status);
    said.setAttribute("role", "status");
    if (problem || note) said.classList.add("bad");
    if (problem) { box.replaceChildren(head, said); return; }
    const item = openId ? items.find((one) => one.id === openId) : null;
    if (item) { box.replaceChildren(head, said, detail(item)); return; }
    openId = null;
    box.replaceChildren(head, bar(), caption(), said, list());
  }

  // Opened from the menu: the day is today again, and the tasks are read afresh.
  window.MBCCallbacks = Object.freeze({
    open() { selected = todayKey(); monthOpen = false; void load(); },
  });
  draw();
})();
