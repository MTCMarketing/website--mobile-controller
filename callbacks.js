/* ===========================================================================
 *  Callbacks: the days, the weeks, the dots and the list, as plain data.   (MBC-019)
 *
 *  No screens and no network here: callbacks-ui.js draws what this works out, and reads the rows. A callback and an order are rows as the dialer keeps them
 *  (dialer-v7: `callback` has number, note, scheduled_at, created_at, contact_name, business_name; `orders` has number, note, created_at, business_name).
 *
 *    callback  -> blue dot, on the day it is scheduled for (scheduled_at, else created_at)
 *    order     -> green dot, on the day it was taken (an order is what closes a callback). Which callback an order closed is not guessed: each is its own item.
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
  const when = (...values) => { for (const value of values) { const at = typeof value === "string" ? Date.parse(value) : NaN; if (Number.isFinite(at)) return at; } return NaN; };

  /** Callback and order rows as one list of items, each { kind, id, at, title, note, number, business }. A row with no usable time is left out. */
  function itemsFrom(callbacks, orders) {
    const items = [];
    for (const row of Array.isArray(callbacks) ? callbacks : []) {
      const at = when(row && row.scheduled_at, row && row.created_at);
      if (!Number.isFinite(at)) continue;
      const number = text(row.number), business = text(row.business_name), contact = text(row.contact_name);
      items.push({ kind: "callback", id: "callback:" + (row.id ?? row.callback_id ?? at), at, title: contact || business || number || "Callback", note: text(row.note), number, business: contact ? business : "" });
    }
    for (const row of Array.isArray(orders) ? orders : []) {
      const at = when(row && row.created_at);
      if (!Number.isFinite(at)) continue;
      const number = text(row.number), business = text(row.business_name);
      items.push({ kind: "order", id: "order:" + (row.id ?? at), at, title: business || number || "Order", note: text(row.note), number, business: "" });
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
    for (const list of days.values()) list.sort((a, b) => a.at - b.at || (a.kind < b.kind ? -1 : 1));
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

  return { dayKey, weekdayOf, addDays, weekOf, monthGrid, shiftMonth, itemsFrom, byDay, dotsFor, tally, nextUp };
});
