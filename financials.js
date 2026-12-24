/* ===========================================================================
 *  Financials: what the three Stripe numbers are, and how they are worked out.   (Nate's MBC-030)
 *
 *  From a Stripe account's subscriptions this works out (1) the ACTIVE SUBSCRIBERS, (2) the NEW SUBSCRIBERS in a period and (3) the MONTHLY RECURRING REVENUE.
 *  Plain data, no screens and no network: financials-ui.js reads Stripe and draws; this is tested in Node.
 *
 *  What each number means, said plainly so nobody has to guess:
 *    active subscribers   the customers who have at least one subscription whose status is "active" (a customer with two is one). Trialing and past-due ones are counted apart.
 *    new subscribers      the customers who started a subscription in the period (a customer is counted once). Incomplete payments that never went through are not counted.
 *    MRR                  every active subscription's recurring price x quantity, turned into a month (a year is a twelfth, a week is 52/12 of one, an interval count is divided out),
 *                         added up, in each currency. BEFORE discounts and tax; metered and tiered prices have no fixed amount and are left out and counted. Past-due revenue is shown apart.
 * ======================================================================== */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.MCFinancials = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const DAY = 86400000;
  const ZERO_DECIMAL = new Set(["bif", "clp", "djf", "gnf", "jpy", "kmf", "krw", "mga", "pyg", "rwf", "ugx", "vnd", "vuv", "xaf", "xof", "xpf"]);
  const THREE_DECIMAL = new Set(["bhd", "jod", "kwd", "omr", "tnd"]);
  const NOT_A_SUBSCRIBER = new Set(["incomplete", "incomplete_expired"]);

  /** What a key is: its mode (live or test), whether it is a restricted key, and why it cannot be used, if it cannot. */
  function keyKind(key) {
    const text = String(key || "").trim();
    const m = /^(sk|rk)_(live|test)_[A-Za-z0-9]{8,}$/.exec(text);
    if (m) return { ok: true, mode: m[2], restricted: m[1] === "rk", problem: "" };
    if (/^pk_(live|test)_/.test(text)) return { ok: false, mode: "", restricted: false, problem: "That is a publishable key, which cannot read subscribers. Use a secret key, or better a restricted key with read access to Subscriptions." };
    return { ok: false, mode: "", restricted: false, problem: "That does not look like a Stripe secret or restricted key (it starts sk_live_, sk_test_, rk_live_ or rk_test_)." };
  }

  /** Stripe's query string: nested names like created[gte] written the way its API reads them. */
  function query(params) {
    return Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "")
      .map(([k, v]) => encodeURIComponent(k) + "=" + encodeURIComponent(String(v))).join("&");
  }

  /** A price's amount per MONTH in the currency's smallest unit, or { skip } with why it cannot be worked out. */
  function monthlyAmount(item) {
    const price = (item && (item.price || item.plan)) || null;
    if (!price) return { skip: "other" };
    const recurring = item.price ? price.recurring : { interval: price.interval, interval_count: price.interval_count, usage_type: price.usage_type };
    if (!recurring || !recurring.interval) return { skip: "other" };
    if (recurring.usage_type === "metered") return { skip: "metered" };
    const unit = item.price ? price.unit_amount : price.amount;
    const decimal = item.price && price.unit_amount_decimal !== undefined && price.unit_amount_decimal !== null ? Number(price.unit_amount_decimal) : NaN;
    const amount = typeof unit === "number" ? unit : Number.isFinite(decimal) ? decimal : null;
    if (amount === null || price.billing_scheme === "tiered") return { skip: "tiered" };
    const quantity = typeof item.quantity === "number" && item.quantity >= 0 ? item.quantity : 1;
    const count = Math.max(1, Number(recurring.interval_count) || 1);
    const perMonth = { month: 1, year: 1 / 12, week: 52 / 12, day: 365 / 12 }[recurring.interval];
    if (perMonth === undefined) return { skip: "other" };
    return { amount: (amount * quantity * perMonth) / count, currency: String(price.currency || "").toLowerCase() };
  }

  /** The smallest-unit amount as a number of whole currency units. */
  function units(amount, currency) {
    const c = String(currency).toLowerCase();
    return ZERO_DECIMAL.has(c) ? amount : THREE_DECIMAL.has(c) ? amount / 1000 : amount / 100;
  }

  /** "$4,250" (whole units once it is 100 or more) or "$12.50"; the currency's own symbol. */
  function formatMoney(amount, currency) {
    const value = units(amount, currency);
    const code = String(currency || "usd").toUpperCase();
    const whole = Math.abs(value) >= 100;
    try { return new Intl.NumberFormat("en-US", { style: "currency", currency: code, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 }).format(value); }
    catch { return code + " " + value.toFixed(whole ? 0 : 2); }
  }

  /* ── periods ─────────────────────────────────────────────────────── */
  function zoneOffset(ms, zone) {
    const p = new Intl.DateTimeFormat("en-CA", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(ms));
    const get = (type) => Number(p.find((x) => x.type === type).value);
    return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second")) - Math.floor(ms / 1000) * 1000;
  }
  /** Midnight at the start of a calendar day (y, m 1-12, d) in a timezone, as a moment. */
  function midnight(y, m, d, zone) {
    const wall = Date.UTC(y, m - 1, d, 0, 0, 0);
    const first = wall - zoneOffset(wall, zone);
    return wall - zoneOffset(first, zone);
  }
  function monthStart(ms, zone, back) {
    const p = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit" }).formatToParts(new Date(ms));
    const y = Number(p.find((x) => x.type === "year").value), m = Number(p.find((x) => x.type === "month").value);
    const shifted = new Date(Date.UTC(y, m - 1 - (back || 0), 1));
    return midnight(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, 1, zone);
  }

  /** The periods offered: key -> label. */
  const PERIODS = [["7d", "7 days"], ["30d", "30 days"], ["month", "This month"]];

  /**
   * { start, end, prevStart, prevEnd, label, prevLabel } for a period at a moment. A rolling period is compared with the one before it of the same length; this month is compared
   * with last month (all of it).
   */
  function periodOf(key, nowMs, zone) {
    const tz = zone || "UTC";
    if (key === "month") {
      const start = monthStart(nowMs, tz, 0), prevStart = monthStart(nowMs, tz, 1);
      return { key, start, end: nowMs, prevStart, prevEnd: start, label: "this month", prevLabel: "last month", rolling: false };
    }
    const days = key === "7d" ? 7 : 30;
    return { key, start: nowMs - days * DAY, end: nowMs, prevStart: nowMs - 2 * days * DAY, prevEnd: nowMs - days * DAY, label: "the last " + days + " days", prevLabel: "the " + days + " days before", rolling: true };
  }

  /** How far back the subscriptions that are asked for by their start must reach, so every period (and the one before it) can be worked out from one read. */
  const lookback = (nowMs, zone) => Math.min(nowMs - 61 * DAY, monthStart(nowMs, zone || "UTC", 1));

  /* ── the numbers ─────────────────────────────────────────────────── */
  const customerOf = (sub) => (typeof sub.customer === "string" ? sub.customer : sub.customer && sub.customer.id) || sub.id;
  const distinct = (subs) => new Set(subs.map(customerOf)).size;

  /** Subscribers and revenue from the subscriptions of one status each. */
  function summarize(active, trialing, pastDue) {
    const live = Array.isArray(active) ? active : [];
    const sum = (subs) => {
      const byCurrency = {}, excluded = { metered: 0, tiered: 0, other: 0 };
      let counted = 0, discounted = 0, cancelling = 0;
      for (const sub of subs) {
        let any = false;
        for (const item of (sub.items && sub.items.data) || []) {
          const m = monthlyAmount(item);
          if (m.skip) { excluded[m.skip] += 1; continue; }
          byCurrency[m.currency] = (byCurrency[m.currency] || 0) + m.amount;
          any = true;
        }
        if (any) { counted += 1; if (sub.discount) discounted += 1; if (sub.cancel_at_period_end) cancelling += 1; }
      }
      for (const c of Object.keys(byCurrency)) byCurrency[c] = Math.round(byCurrency[c]);
      return { byCurrency, counted, excluded, discounted, cancelling };
    };
    return {
      active: { customers: distinct(live), subscriptions: live.length },
      trialing: { customers: distinct(trialing || []), subscriptions: (trialing || []).length },
      pastDue: { customers: distinct(pastDue || []), subscriptions: (pastDue || []).length },
      mrr: sum(live),
      atRisk: sum(pastDue || []),
    };
  }

  /** The customers (each once) who started a subscription between two moments (start inclusive, end exclusive), and how many subscriptions that was. `created` is in seconds. */
  function startedBetween(subs, startMs, endMs) {
    const found = (Array.isArray(subs) ? subs : []).filter((s) => !NOT_A_SUBSCRIBER.has(s.status) && s.created * 1000 >= startMs && s.created * 1000 < endMs);
    return { customers: distinct(found), subscriptions: found.length };
  }

  /** The new subscribers for a period, and the period before it: { now, before, change (customers now minus before) }. */
  function newSubscribers(subs, period) {
    const now = startedBetween(subs, period.start, period.end + 1);
    const before = startedBetween(subs, period.prevStart, period.prevEnd);
    return { now, before, change: now.customers - before.customers };
  }

  return { keyKind, query, monthlyAmount, formatMoney, units, periodOf, lookback, PERIODS, summarize, startedBetween, newSubscribers, customerOf };
});
