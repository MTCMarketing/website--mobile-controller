/* ===========================================================================
 *  Financials, on screen.   (Nate's MBC-030)
 *
 *  Menu -> Financials looks in the Key Manager for STRIPE_LIVE_KEY and/or STRIPE_TEST_KEY. After the key's password has been given (the Key Manager's own prompt),
 *  it asks Stripe, read-only, for the subscriptions and shows three numbers: ACTIVE SUBSCRIBERS, NEW SUBSCRIBERS (7 days, 30 days or this month, against the period
 *  before) and MONTHLY RECURRING REVENUE. What the numbers mean and how they are worked out is in financials.js, and is said on the screen where it matters.
 *
 *  The key is kept in memory for five minutes at most (and not once the app goes to the background), shown nowhere and stored nowhere. Only GET calls are made:
 *  nothing is changed in Stripe. A restricted key limited to Subscriptions: Read is the safe key to use, and the screen says so.
 * ======================================================================== */
(function () {
  "use strict";
  const F = window.MCFinancials;
  const box = document.getElementById("financials-box");
  if (!F || !box) return;

  const API = "https://api.stripe.com";
  const NAMES = { live: "STRIPE_LIVE_KEY", test: "STRIPE_TEST_KEY" };
  const HOLD_MS = 5 * 60 * 1000;
  const MAX_PAGES = 50;               // 100 a page: 5,000 subscriptions of one kind, then it says so

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  const svg = (inner) => '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inner + "</svg>";
  const ICON = {
    users: svg('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0113 0M16 4.6a3.5 3.5 0 010 6.8M18 14.3a6.5 6.5 0 013.5 5.7"/>'),
    plus: svg('<circle cx="10" cy="8" r="3.5"/><path d="M3.5 20a6.5 6.5 0 0113 0M19 8v6M16 11h6"/>'),
    trend: svg('<path d="M3 17l6-6 4 4 8-9M15 6h6v6"/>'),
    lock: svg('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>'),
    link: svg('<path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/>'),
  };
  const count = (n) => Number(n).toLocaleString("en-US");
  const button = (label, className) => { const b = el("button", className || "flat", label); b.type = "button"; return b; };
  const zone = () => (typeof window.mbcTimeZone === "function" ? window.mbcTimeZone() : Intl.DateTimeFormat().resolvedOptions().timeZone);

  /** Runs `work` for a pressed button: it is off and spins at once, and comes back when the work is done. */
  async function spin(b, work) {
    if (b.disabled) return;
    b.disabled = true;
    b.classList.add("spinning");
    try { return await work(); } finally { b.disabled = false; b.classList.remove("spinning"); }
  }

  const state = { phase: "checking", present: { live: false, test: false }, mode: "live", period: "30d", data: null, problem: "", at: 0 };
  const held = { live: null, test: null };           // the keys, in memory only: { key, kind }
  const timers = { live: 0, test: 0 };
  const drop = (mode) => { held[mode] = null; window.clearTimeout(timers[mode]); };
  const dropAll = () => { drop("live"); drop("test"); };
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") dropAll(); });
  function hold(mode, key, kind) {
    window.clearTimeout(timers[mode]);
    held[mode] = { key, kind };
    timers[mode] = window.setTimeout(() => drop(mode), HOLD_MS);
  }

  /* ── Stripe, read-only ───────────────────────────────────────────── */
  async function stripe(path, key) {
    let response;
    try { response = await fetch(API + path, { headers: { Authorization: "Bearer " + key } }); }
    catch { throw Object.assign(new Error("Stripe could not be reached from this phone. Check the connection and press Refresh."), { network: true }); }
    let body = null;
    try { body = await response.json(); } catch { /* not JSON */ }
    if (response.status === 401) throw Object.assign(new Error("Stripe did not accept the key. Check it in Settings, Key Manager."), { rejected: true });
    if (response.status === 403) throw new Error("This key is not allowed to read subscriptions. In Stripe, make a restricted key with Subscriptions set to Read, and keep that in the Key Manager.");
    if (response.status === 429) throw new Error("Stripe is busy. Wait a moment and press Refresh.");
    if (!response.ok) throw new Error((body && body.error && body.error.message && !/_(live|test)_/.test(body.error.message) ? body.error.message : "Stripe answered " + response.status + "."));
    return body;
  }

  /** Every page of a list, 100 at a time, following the last id; { rows, truncated }. */
  async function listAll(path, params, key) {
    const rows = [];
    let after = "";
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const body = await stripe(path + "?" + F.query({ ...params, starting_after: after }), key);
      const data = body && Array.isArray(body.data) ? body.data : [];
      rows.push(...data);
      if (!(body && body.has_more) || data.length === 0) return { rows, truncated: false };
      after = data[data.length - 1].id;
    }
    return { rows, truncated: true };
  }

  /* ── what happens ────────────────────────────────────────────────── */
  async function open() {
    state.phase = "checking"; state.problem = "";
    draw();
    try {
      if (!window.MBCKeys) throw new Error("The Key Manager is not available, so the Stripe key cannot be found.");
      const [live, test] = await Promise.all([window.MBCKeys.find(NAMES.live), window.MBCKeys.find(NAMES.test)]);
      state.present = { live: !!live, test: !!test };
    } catch (error) { state.phase = "error"; state.problem = error && error.message ? error.message : "The keys could not be checked."; draw(); return; }
    if (!state.present.live && !state.present.test) { state.phase = "empty"; draw(); return; }
    if (!state.present[state.mode]) state.mode = state.present.live ? "live" : "test";
    state.data = null;
    if (held[state.mode]) await load();
    else { state.phase = "locked"; draw(); }
  }

  /** Asks for the key's password (the Key Manager's prompt) and reads Stripe. Nothing happens if the person cancels. */
  async function unlock() {
    const mode = state.mode;
    let key;
    try { key = await window.MBCKeys.get(NAMES[mode], "to read your Stripe subscribers (read-only)"); }
    catch (error) { state.phase = "error"; state.problem = error && error.message ? error.message : "The key could not be opened."; draw(); return; }
    if (!key) return;
    const kind = F.keyKind(key);
    if (!kind.ok) { state.phase = "error"; state.problem = NAMES[mode] + ": " + kind.problem; draw(); return; }
    if (kind.mode !== mode) { state.phase = "error"; state.problem = NAMES[mode] + " holds a " + kind.mode + " key. Put the " + mode + " key in it, or the " + kind.mode + " key in " + NAMES[kind.mode] + "."; draw(); return; }
    hold(mode, key.trim(), kind);
    await load();
  }

  async function load() {
    const mode = state.mode;
    const mine = held[mode];
    if (!mine) { state.phase = "locked"; draw(); return; }
    state.phase = "loading"; state.problem = "";
    draw();
    try {
      const now = Date.now();
      const since = Math.floor(F.lookback(now, zone()) / 1000);
      const [active, trialing, pastDue, recent] = await Promise.all([
        listAll("/v1/subscriptions", { status: "active", limit: 100 }, mine.key),
        listAll("/v1/subscriptions", { status: "trialing", limit: 100 }, mine.key),
        listAll("/v1/subscriptions", { status: "past_due", limit: 100 }, mine.key),
        listAll("/v1/subscriptions", { status: "all", limit: 100, "created[gte]": since }, mine.key),
      ]);
      state.data = { now, active: active.rows, trialing: trialing.rows, pastDue: pastDue.rows, recent: recent.rows, truncated: active.truncated || recent.truncated, kind: mine.kind };
      state.at = now;
      state.phase = "ready";
    } catch (error) {
      if (error && error.rejected) { drop(mode); state.phase = "locked"; } else state.phase = "error";
      state.problem = error && error.message ? error.message : "Stripe could not be read.";
    }
    draw();
  }

  /* ── drawing ─────────────────────────────────────────────────────── */
  function header() {
    const bar = el("div", "fin-head");
    bar.append(el("h2", "", "Financials"));
    const right = el("div", "fin-right");
    if (state.phase === "ready" || state.phase === "loading") {
      const pill = el("span", "fin-mode" + (state.mode === "test" ? " test" : ""), state.mode === "test" ? "Test mode" : "Live");
      right.append(pill);
      const refresh = button("Refresh");
      refresh.disabled = state.phase === "loading";
      if (state.phase === "loading") refresh.classList.add("spinning");
      refresh.addEventListener("click", () => void spin(refresh, load));
      right.append(refresh);
    }
    bar.append(right);
    return bar;
  }

  /** Live / Test, when both keys are in the Key Manager. */
  function modeSwitch() {
    if (!(state.present.live && state.present.test)) return null;
    const wrap = el("div", "fin-seg fin-modes");
    wrap.setAttribute("role", "group");
    wrap.setAttribute("aria-label", "Which Stripe account");
    for (const [mode, label] of [["live", "Live"], ["test", "Test"]]) {
      const b = button(label, "fin-seg-b");
      b.setAttribute("aria-pressed", state.mode === mode ? "true" : "false");
      b.addEventListener("click", () => { if (state.mode === mode) return; state.mode = mode; state.data = null; if (held[mode]) void load(); else { state.phase = "locked"; state.problem = ""; draw(); } });
      wrap.append(b);
    }
    return wrap;
  }

  function note(text, className) { return el("p", "fin-note" + (className ? " " + className : ""), text); }

  function card(icon, label, tone) {
    const c = el("section", "fin-card");
    const top = el("div", "fin-top");
    const dot = el("span", "fin-icon fin-" + tone);
    dot.innerHTML = icon;
    top.append(el("span", "fin-label", label), dot);
    c.append(top);
    return { c, top };
  }

  function skeleton() {
    const out = [];
    for (let i = 0; i < 3; i += 1) { const c = el("section", "fin-card fin-skel"); c.setAttribute("aria-hidden", "true"); c.append(el("div", "fin-line short"), el("div", "fin-line big"), el("div", "fin-line")); out.push(c); }
    return out;
  }

  function activeCard(d, sum) {
    const { c } = card(ICON.users, "Active subscribers", "blue");
    c.append(el("div", "fin-big", count(sum.active.customers) + (d.truncated ? "+" : "")));
    c.append(note(sum.active.subscriptions === sum.active.customers ? "Customers with an active subscription" : "Customers with an active subscription (" + count(sum.active.subscriptions) + " subscriptions)"));
    const extra = el("div", "fin-chips");
    if (sum.trialing.customers) extra.append(el("span", "fin-chip", count(sum.trialing.customers) + " trialing"));
    if (sum.pastDue.customers) extra.append(el("span", "fin-chip warn", count(sum.pastDue.customers) + " past due"));
    if (extra.children.length) c.append(extra);
    if (d.truncated) c.append(note("Stripe has more than 5,000 here; the count stops at what could be read.", "warn"));
    return c;
  }

  function newCard(d) {
    const { c } = card(ICON.plus, "New subscribers", "green");
    const period = F.periodOf(state.period, d.now, zone());
    const got = F.newSubscribers(d.recent, period);
    const seg = el("div", "fin-seg");
    seg.setAttribute("role", "group");
    seg.setAttribute("aria-label", "Period");
    for (const [key, label] of F.PERIODS) {
      const b = button(label, "fin-seg-b");
      b.setAttribute("aria-pressed", state.period === key ? "true" : "false");
      b.addEventListener("click", () => { state.period = key; draw(); });
      seg.append(b);
    }
    c.append(seg);
    c.append(el("div", "fin-big", count(got.now.customers)));
    c.append(note("Customers who started a subscription in " + period.label));
    if (period.rolling) {
      const change = got.change;
      const chip = el("span", "fin-chip " + (change > 0 ? "up" : change < 0 ? "down" : ""), change === 0 ? "Same as " + period.prevLabel : (change > 0 ? "▲ " + count(change) + " more" : "▼ " + count(-change) + " fewer") + " than " + period.prevLabel);
      const row = el("div", "fin-chips");
      row.append(chip);
      c.append(row);
    } else {
      const row = el("div", "fin-chips");
      row.append(el("span", "fin-chip", "Last month: " + count(got.before.customers)));
      c.append(row);
    }
    return c;
  }

  function mrrCard(d, sum) {
    const { c } = card(ICON.trend, "Monthly recurring revenue", "violet");
    const rows = Object.entries(sum.mrr.byCurrency).sort((a, b) => b[1] - a[1]);
    if (rows.length === 0) {
      c.append(el("div", "fin-big", F.formatMoney(0, "usd")));
    } else {
      c.append(el("div", "fin-big", F.formatMoney(rows[0][1], rows[0][0])));
      for (const [currency, amount] of rows.slice(1)) c.append(el("div", "fin-second", "+ " + F.formatMoney(amount, currency)));
    }
    if (rows.length) c.append(note("About " + F.formatMoney(rows[0][1] * 12, rows[0][0]) + " a year" + (rows.length > 1 ? " (" + rows[0][0].toUpperCase() + ")" : "")));
    c.append(note("From " + count(sum.mrr.counted) + " active " + (sum.mrr.counted === 1 ? "subscription" : "subscriptions") + ", before discounts and tax"));
    const chips = el("div", "fin-chips");
    const risk = Object.entries(sum.atRisk.byCurrency).sort((a, b) => b[1] - a[1])[0];
    if (risk) chips.append(el("span", "fin-chip warn", F.formatMoney(risk[1], risk[0]) + " past due"));
    if (sum.mrr.cancelling) chips.append(el("span", "fin-chip", count(sum.mrr.cancelling) + " ending at period end"));
    if (sum.mrr.discounted) chips.append(el("span", "fin-chip", count(sum.mrr.discounted) + " discounted (not subtracted)"));
    if (chips.children.length) c.append(chips);
    const left = sum.mrr.excluded.metered + sum.mrr.excluded.tiered;
    if (left) c.append(note(count(left) + " usage-based or tiered " + (left === 1 ? "price has" : "prices have") + " no fixed amount and " + (left === 1 ? "is" : "are") + " not included.", "warn"));
    return c;
  }

  function ready() {
    const d = state.data;
    const sum = F.summarize(d.active, d.trialing, d.pastDue);
    const out = [];
    if (state.mode === "test") out.push(el("p", "fin-banner", "Test mode: this is Stripe's test data, not real money."));
    out.push(activeCard(d, sum), newCard(d), mrrCard(d, sum));
    const foot = el("div", "fin-foot");
    foot.append(el("span", "fin-note", "Updated " + new Date(state.at).toLocaleTimeString([], { timeZone: zone(), hour: "numeric", minute: "2-digit" }) + " · read only"));
    const lock = button("Lock", "fin-link");
    lock.addEventListener("click", () => { drop(state.mode); state.phase = "locked"; state.data = null; draw(); });
    foot.append(lock);
    out.push(foot);
    if (d.kind && !d.kind.restricted) out.push(note("Tip: this is a full secret key. A restricted key limited to Subscriptions: Read is safer for a phone.", "fin-tip"));
    return out;
  }

  function emptyState() {
    const c = el("section", "fin-card fin-empty");
    const dot = el("span", "fin-icon fin-blue big");
    dot.innerHTML = ICON.link;
    c.append(dot, el("h3", "", "Connect Stripe"), el("p", "fin-note", "Financials reads your subscribers from Stripe. It needs a key in the Key Manager:"));
    const steps = el("ol", "fin-steps");
    for (const text of [
      "In Stripe: Developers, API keys, Create restricted key, and give it Subscriptions: Read (nothing else).",
      "Here: Settings, Key Manager, Add a key named STRIPE_LIVE_KEY (and/or STRIPE_TEST_KEY for test data), with a password.",
      "Come back and unlock it with that password.",
    ]) steps.append(el("li", "", text));
    c.append(steps);
    const go = button("Open the Key Manager", "");
    go.addEventListener("click", () => { if (typeof window.go === "function") window.go("settings"); const fold = document.getElementById("keys-fold"); if (fold) fold.open = true; });
    c.append(go);
    return c;
  }

  function lockedState() {
    const c = el("section", "fin-card fin-empty");
    const dot = el("span", "fin-icon fin-blue big");
    dot.innerHTML = ICON.lock;
    c.append(dot, el("h3", "", "Stripe is connected"), el("p", "fin-note", "Enter the password of " + NAMES[state.mode] + " to read your numbers. The key stays in memory for five minutes, and nothing in Stripe is changed."));
    if (state.problem) c.append(el("p", "fin-note warn", state.problem));
    const go = button("Unlock", "");
    go.addEventListener("click", () => void spin(go, unlock));
    c.append(go);
    return c;
  }

  function errorState() {
    const c = el("section", "fin-card");
    c.append(el("h3", "", "Financials could not be read"), el("p", "fin-note warn", state.problem || "Something went wrong."));
    const retry = button("Try again", "");
    retry.addEventListener("click", () => void spin(retry, async () => { if (held[state.mode]) await load(); else await open(); }));
    c.append(retry);
    return c;
  }

  function draw() {
    const parts = [header()];
    const sw = state.phase === "checking" ? null : modeSwitch();
    if (sw) parts.push(sw);
    if (state.phase === "checking" || state.phase === "loading") parts.push(...(state.phase === "loading" && state.data ? ready() : skeleton()));
    else if (state.phase === "empty") parts.push(emptyState());
    else if (state.phase === "locked") parts.push(lockedState());
    else if (state.phase === "error") parts.push(errorState());
    else if (state.phase === "ready") parts.push(...ready());
    box.replaceChildren(...parts);
  }

  window.MBCFinancials = Object.freeze({ open() { void open(); } });
  draw();
})();
