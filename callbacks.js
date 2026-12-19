/* ===========================================================================
 *  Callbacks: the days, the weeks, the dots and the list, as plain data.   (MBC-019)
 *
 *  No screens and no network here: callbacks-ui.js draws what this works out, and reads Todoist. The dialer makes one Todoist task for each callback (todoist-sync.ts in
 *  dialer-v7): label "dialer", content "Callback: <who>", a description of "<note>", "<number>" and "[dialer:<callbackId>]" (blank-line separated), and a due time; it
 *  closes the task when the callback is closed.
 *
 *    an open task    -> a callback: a blue dot, on the day it is due (its due time, else the day it was added)
 *    a closed task   -> a callback that was closed, which is what an order does: a green dot, on the day it was closed. Which order closed it is not guessed.
 *
 *  Days are "YYYY-MM-DD" keys read in a given timezone, so a late-evening callback lands on the day the person means, whatever clock the phone has.
 *  Weeks start on Sunday, as the dialer's calendar does.
 * ======================================================================== */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.MCCallbacks = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const pad = (n) => String(n).padStart(2, "0");
  const keyOfParts = (y, m, d) => y + "-" + pad(m) + "-" + pad(d);
  const partsOf = (key) => { const [y, m, d] = key.split("-").map(Number); return { y, m, d }; };
  const utc = (key) => { const { y, m, d } = partsOf(key); return new Date(Date.UTC(y, m - 1, d)); };

  /** The calendar day of a moment, in a timezone. */
  function dayKey(ms, zone) {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(ms));
    const get = (type) => parts.find((p) => p.type === type).value;
    return get("year") + "-" + get("month") + "-" + get("day");
  }

  /** 0 (Sunday) to 6 (Saturday). */
  const weekdayOf = (key) => utc(key).getUTCDay();

  function addDays(key, days) {
    const date = utc(key);
    date.setUTCDate(date.getUTCDate() + days);
    return keyOfParts(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
  }

  /** The seven days (Sunday first) of the week a day is in. */
  function weekOf(key) {
    const start = addDays(key, -weekdayOf(key));
    return Array.from({ length: 7 }, (_, at) => addDays(start, at));
  }

  /** A month as weeks of seven days (Sunday first), the days of the months either side filling the first and last week. `month` is 1 to 12. */
  function monthGrid(year, month) {
    const first = keyOfParts(year, month, 1);
    const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const start = addDays(first, -weekdayOf(first));
    const rows = Math.ceil((weekdayOf(first) + days) / 7);
    return Array.from({ length: rows }, (_, row) => Array.from({ length: 7 }, (_, col) => {
      const day = addDays(start, row * 7 + col);
      return { day, inMonth: partsOf(day).m === month };
    }));
  }

  /** The month before or after, as { year, month }. */
  function shiftMonth(year, month, by) {
    const date = new Date(Date.UTC(year, month - 1 + by, 1));
    return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 };
  }

  const text = (value) => (typeof value === "string" ? value.trim() : "");
  const NUMBER = /^[+()\d][\d\s().+-]{5,}$/;
  const MARKER = /^\[dialer:[^\]]*\]$/;

  /** What the dialer wrote in a task's description: the note, the phone number and the callback's id. Anything it did not write is kept as the note. */
  function parseDescription(description) {
    const parts = text(description).split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
    let number = "";
    const notes = [];
    for (const part of parts) {
      if (MARKER.test(part)) continue;
      if (!number && NUMBER.test(part)) number = part;
      else notes.push(part);
    }
    return { note: notes.join(" ").trim(), number };
  }

  /** The offset of a timezone from UTC at a moment, in milliseconds. */
  function offsetAt(ms, zone) {
    const p = new Intl.DateTimeFormat("en-CA", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(ms));
    const get = (type) => Number(p.find((x) => x.type === type).value);
    return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second")) - Math.floor(ms / 1000) * 1000;
  }

  /** A wall-clock reading ("2026-12-18T09:30:00") in a timezone, as a moment. */
  function localToEpoch(local, zone) {
    const [date, time = "00:00:00"] = local.split("T");
    const [y, m, d] = date.split("-").map(Number);
    const [hh, mm, ss = 0] = time.split(":").map(Number);
    const wall = Date.UTC(y, m - 1, d, hh, mm, ss);
    const first = wall - offsetAt(wall, zone);
    return wall - offsetAt(first, zone);
  }

  /** A timezone name the browser knows, else "". */
  function validZone(name) {
    try { if (typeof name === "string" && name) { new Intl.DateTimeFormat("en-CA", { timeZone: name }); return name; } } catch { /* not one */ }
    return "";
  }

  /**
   * When a Todoist task is due, from its `due`: { at, allDay }. A date with no time is all day, on its own day in `zone` (the screen's). A time ending in Z or an offset is that
   * moment. A time with no zone is "floating" -- what Todoist makes of a time typed in its own app -- and means that wall-clock time in the task's own timezone, else in the
   * Todoist ACCOUNT's timezone (`floatingZone`), else in `zone`. at is NaN when there is no due.
   */
  function dueOf(due, zone, floatingZone) {
    const date = due && typeof due.date === "string" ? due.date.trim() : "";
    if (!date) return { at: NaN, allDay: false };
    if (!date.includes("T")) return { at: localToEpoch(date + "T00:00:00", zone), allDay: true };
    if (/(Z|[+-]\d{2}:?\d{2})$/.test(date)) return { at: Date.parse(date), allDay: false };
    return { at: localToEpoch(date, validZone(due.timezone) || validZone(floatingZone) || zone), allDay: false };
  }

  const stamp = (value) => { const at = typeof value === "string" ? Date.parse(value) : NaN; return Number.isFinite(at) ? at : NaN; };
  const isDialer = (task) => (Array.isArray(task.labels) && task.labels.includes("dialer")) || /\[dialer:[^\]]*\]/.test(text(task.description));

  /** A phone number as people read it: (206) 285-9656, or +1 (206) 285-9656 when it was given with the country code. Anything else is left as it was written. */
  function formatPhone(raw) {
    const written = text(raw);
    const digits = written.replace(/\D/g, "");
    const national = digits.length === 11 && digits[0] === "1" ? digits.slice(1) : digits;
    if (national.length !== 10) return written;
    return (national.length !== digits.length ? "+1 " : "") + "(" + national.slice(0, 3) + ") " + national.slice(3, 6) + "-" + national.slice(6);
  }

  const LABELED = /^([A-Za-z][A-Za-z0-9 /&'()?-]{0,40}?):\s+(.+)$/;
  const CALL_BACK = /^call back on\s+(.+)$/i;
  const TIMED = /\((client|your time)\)\s*$/i;

  /**
   * A messy comment as lines: { label, value } for each "Label: value", and { label: "", value } for the rest. The dialer writes a note as one run of text, its parts
   * separated by " · ", and its call-back times as "Call back on <time> (client) · <time> (your time)". Each part becomes a line; a "Call back on ..." is its own line, and a
   * time that follows one (its "(your time)" twin) is joined to it. Nothing is dropped or changed: only broken into lines.
   */
  function formatNote(raw) {
    const flat = text(raw).replace(/\s*\n+\s*/g, " · ").replace(/\s+(?=Call back on\b)/g, " · ");
    const lines = [];
    for (const part of flat.split(/\s*·\s*/).map((p) => p.trim()).filter(Boolean)) {
      const last = lines[lines.length - 1];
      const labeled = LABELED.exec(part);
      const callBack = CALL_BACK.exec(part);
      if (!labeled && !callBack && last && TIMED.test(part) && /\(client\)\s*$/i.test(last.value)) { last.value += " / " + part; continue; }
      if (callBack) lines.push({ label: "Call back", value: callBack[1] });
      else if (labeled) lines.push({ label: labeled[1].trim(), value: labeled[2].trim() });
      else lines.push({ label: "", value: part });
    }
    return lines;
  }

  /** The lines of a note in one short run for a list row: "Name: Levi · Top 3 services: ...", cut at a word near `max` characters. */
  function summaryOf(lines, max = 160) {
    const all = (Array.isArray(lines) ? lines : []).map((l) => (l.label ? l.label + ": " : "") + l.value).join(" · ");
    if (all.length <= max) return all;
    const cut = all.slice(0, max);
    return cut.slice(0, Math.max(cut.lastIndexOf(" "), Math.floor(max / 2))).replace(/[\s·,;:-]+$/, "") + "…";
  }

  function itemOf(task, kind, at, allDay) {
    const { note, number } = parseDescription(task.description);
    const who = text(task.content).replace(/^callback:\s*/i, "");
    const lines = formatNote(note);
    return {
      kind, id: kind + ":" + (task.task_id ?? task.id ?? at), taskId: String(task.task_id ?? task.id ?? ""), at, allDay,
      title: (NUMBER.test(who) ? formatPhone(who) : who) || (number ? formatPhone(number) : "") || (kind === "order" ? "Order" : "Callback"),
      note, lines, summary: summaryOf(lines), number, numberText: formatPhone(number), business: "",
    };
  }

  /**
   * Todoist's open tasks (callbacks) and closed tasks (callbacks that were closed: orders) as one list of items, each { kind, id, at, allDay, title, note, number, business }.
   * Open tasks are the ones asked for by label, so all are taken; closed ones come from everything closed lately, so only the dialer's are (its label, or its marker).
   * A task with no usable time is left out.
   */
  function itemsFromTodoist(open, closed, zone, floatingZone) {
    const items = [];
    for (const task of Array.isArray(open) ? open : []) {
      if (!task) continue;
      const due = dueOf(task.due, zone, floatingZone);
      const at = Number.isFinite(due.at) ? due.at : stamp(task.added_at || task.created_at);
      if (Number.isFinite(at)) items.push(itemOf(task, "callback", at, Number.isFinite(due.at) && due.allDay));
    }
    for (const task of Array.isArray(closed) ? closed : []) {
      if (!task || !isDialer(task)) continue;
      const at = stamp(task.completed_at);
      const due = dueOf(task.due, zone, floatingZone);
      const when = Number.isFinite(at) ? at : due.at;
      if (Number.isFinite(when)) items.push(itemOf(task, "order", when, false));
    }
    return items;
  }

  /** The items of each day (a Map of day key -> items, earliest first), the days read in `zone`. */
  function byDay(items, zone) {
    const days = new Map();
    for (const item of items) {
      const key = dayKey(item.at, zone);
      if (!days.has(key)) days.set(key, []);
      days.get(key).push(item);
    }
    for (const list of days.values()) list.sort((a, b) => (b.allDay ? 1 : 0) - (a.allDay ? 1 : 0) || a.at - b.at || (a.kind < b.kind ? -1 : 1));
    return days;
  }

  /** The dots under a day: a blue one for each callback, then a green one for each order, at most `max` (the rest are counted in `more`). */
  function dotsFor(dayItems, max = 6) {
    const list = Array.isArray(dayItems) ? dayItems : [];
    const kinds = [...list.filter((i) => i.kind === "callback").map(() => "callback"), ...list.filter((i) => i.kind === "order").map(() => "order")];
    return { dots: kinds.slice(0, max), more: Math.max(0, kinds.length - max) };
  }

  /** How many of each a day holds. */
  function tally(dayItems) {
    const list = Array.isArray(dayItems) ? dayItems : [];
    return { callbacks: list.filter((i) => i.kind === "callback").length, orders: list.filter((i) => i.kind === "order").length };
  }

  /** The id of the next callback still to come today, or null: the one the list lights. Orders are done, so they are never next. */
  function nextUp(dayItems, nowMs) {
    const next = (Array.isArray(dayItems) ? dayItems : []).find((i) => i.kind === "callback" && i.at >= nowMs);
    return next ? next.id : null;
  }

  return { dayKey, weekdayOf, addDays, weekOf, monthGrid, shiftMonth, parseDescription, localToEpoch, validZone, dueOf, formatPhone, formatNote, summaryOf, itemsFromTodoist, byDay, dotsFor, tally, nextUp };
});
