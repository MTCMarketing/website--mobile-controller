/* ===========================================================================
 *  Chats: the sites' website chats, live, kept, and the reply.   (Nate, Dec 26)
 *
 *  The chat-inbox function (scraper-planner supabase/functions/chat-inbox) gives this signed-in account the website chats the Ably Manager
 *  knows (customer:<site>:client:web, one per site), the kept messages (chat-store saves every one), each site's quick-reply buttons, and
 *  an Ably token for exactly those channels, as the clientId "inbox". Each site is its own channel, and each visitor on it is its own
 *  conversation (the message's visitorId), so two sites, or two visitors, never mix.
 *
 *  What Nate asked for, Dec 26:
 *    - one row per site, its newest message on the outside; a site with more than one visitor opens to its conversations
 *    - unread shown (a count), read rows a little fainter; the total on the menu's Chats
 *    - "Chats" and "Settings" at the top in place of the way back; Settings edits each site's quick-reply buttons (read by its widget)
 *    - a conversation laid out as WhatsApp is: the messages scroll, the reply bar stays at the bottom and moves only with the keyboard
 *
 *  A message is the widget's own shape (mockup-maker chat/core.mjs): { id, from: visitor|bot|agent, text, at, visitorId, name }. A reply is
 *  { from: "agent", visitorId: <whose conversation> }, which is what makes that visitor's widget show it and no other.
 * ======================================================================== */
(function () {
  "use strict";
  const box = document.getElementById("chats-box");
  if (!box) return;
  const SDK = "https://cdn.ably.com/lib/ably.min-3.js";
  const SEEN_KEY = "mbc-chats-seen:v1";

  let client = null;
  let channels = []; // [{ channel, site, name, url }]
  let settings = {}; // site -> [{ label, ask, icon, dark }]
  const threads = new Map(); // "channel|visitorId" -> { key, channel, site, name, visitorId, visitor, messages: [] }
  const seenIds = new Set();
  let view = "list"; // list | site | thread | settings | setting
  let settingSite = "";
  let openSiteChannel = "";
  let open = ""; // the conversation on screen
  let said = "";
  let wanted = ""; // a site to open once its conversations are in (from a chat push)
  let started = false;

  /* ── when each conversation was last read, on this device ── */
  let seen = {};
  try { seen = JSON.parse(localStorage.getItem(SEEN_KEY) || "{}") || {}; } catch { seen = {}; }
  function markSeen(t) {
    const last = t.messages.at(-1);
    if (!last) return;
    seen[t.key] = last.at;
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(seen)); } catch { /* storage blocked: unread is shown again next time */ }
  }
  /** A visitor's messages after the last read; the auto-replies and my own replies are not news. */
  const unreadOf = (t) => t.messages.filter((m) => m.from === "visitor" && String(m.at) > String(seen[t.key] || "")).length;
  const lastAt = (t) => String((t.messages.at(-1) || {}).at || "");
  const newestFirst = (a, b) => lastAt(b).localeCompare(lastAt(a));
  const threadsOf = (channel) => [...threads.values()].filter((t) => t.channel === channel).sort(newestFirst);
  const totalUnread = () => [...threads.values()].reduce((n, t) => n + unreadOf(t), 0);

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  const when = (iso) => {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    const today = new Date().toDateString() === d.toDateString();
    return today ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : d.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  };
  const who = (t) => t.visitor || "Visitor " + t.visitorId.slice(0, 6);

  function loadSdk() {
    if (window.AblyPubSub || window.Ably) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const tag = document.createElement("script");
      tag.src = SDK;
      tag.onload = () => resolve();
      tag.onerror = () => reject(new Error("Could not load the chat library."));
      document.head.appendChild(tag);
    });
  }

  async function ask(init) {
    if (!window.MBCApi) throw new Error("Sign in first.");
    const response = await window.MBCApi.call("/functions/v1/chat-inbox", init || { method: "GET" });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || "The chats could not be read (" + response.status + ").");
    return body;
  }

  function keep(channel, m) {
    if (!m || typeof m.text !== "string" || typeof m.id !== "string" || !m.visitorId || seenIds.has(m.id)) return false;
    seenIds.add(m.id);
    const site = channels.find((c) => c.channel === channel) || { site: channel, name: channel };
    const key = channel + "|" + m.visitorId;
    let t = threads.get(key);
    if (!t) {
      t = { key, channel, site: site.site, name: site.name, visitorId: m.visitorId, visitor: "", messages: [] };
      threads.set(key, t);
    }
    if (m.from === "visitor" && m.name) t.visitor = m.name;
    t.messages.push(m);
    t.messages.sort((a, b) => String(a.at).localeCompare(String(b.at)));
    return true;
  }
  function parse(data) {
    if (typeof data === "string") {
      try { return JSON.parse(data); } catch { return null; }
    }
    return data;
  }

  /* ── the number on the menu ── */
  function drawCount() {
    const n = totalUnread();
    const tag = document.getElementById("unseen-chats");
    if (tag) {
      tag.textContent = String(n);
      tag.classList.toggle("hidden", n === 0);
    }
    // the dot on the menu button: on for unread chats; off only when nothing else is unread either
    const dot = document.getElementById("menu-dot");
    const other = ["unseen", "unseen-contacts"].some((id) => { const x = document.getElementById(id); return x && !x.classList.contains("hidden"); });
    if (dot) dot.classList.toggle("hidden", n === 0 && !other);
  }

  const onScreen = () => !document.getElementById("chats").classList.contains("hidden");
  function redraw() { if (onScreen()) draw(); }

  async function connect() {
    const first = await ask();
    channels = first.channels || [];
    settings = first.settings || {};
    for (const m of first.messages || []) keep(m.channel, m);
    drawCount();
    if (!channels.length) {
      said = "No website chats yet. Make a channel in the Mockup Maker’s Deploy tab (Chat channel), then come back.";
      redraw();
      return;
    }
    await loadSdk();
    const lib = window.AblyPubSub || window.Ably;
    let handed = first.tokenRequest;
    const auth = {
      authCallback: (_params, done) => {
        const give = handed ? Promise.resolve({ tokenRequest: handed }) : ask();
        handed = null;
        give.then((b) => done(null, b.tokenRequest), (e) => done(e.message, null));
      },
    };
    client = lib.createClient ? lib.createClient(auth) : new lib.Realtime(auth);
    client.connection.on((change) => {
      const bad = change.current === "failed" || change.current === "suspended";
      const next = change.current === "connected" ? "" : bad ? "Not connected: " + (change.reason ? change.reason.message : change.current) : said;
      if (next !== said) { said = next; redraw(); }
    });
    for (const c of channels) {
      const ch = client.channels.get(c.channel);
      await ch.subscribe("message", (msg) => {
        const m = parse(msg.data);
        if (!keep(c.channel, m)) return;
        const t = threads.get(c.channel + "|" + m.visitorId);
        if (onScreen() && view === "thread" && open === t.key) { markSeen(t); appendMessage(t, m); }
        else redraw();
        drawCount();
      });
      const page = await ch.history({ limit: 100, direction: "forwards" }).catch(() => null);
      for (const item of (page && page.items) || []) keep(c.channel, parse(item.data));
    }
    said = "";
    drawCount();
    openWanted();
    redraw();
  }

  function reply(t, text) {
    const message = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8), from: "agent", text, at: new Date().toISOString(), visitorId: t.visitorId, name: "Nate" };
    keep(t.channel, message);
    markSeen(t);
    appendMessage(t, message);
    client.channels.get(t.channel).publish("message", message).catch((e) => {
      said = "Not sent: " + (e && e.message ? e.message : e);
      redraw();
    });
  }

  /* ── the top: Chats | Settings (in place of the way back) ── */
  function tabs() {
    const bar = el("div", "chat-tabs");
    for (const [name, label] of [["list", "Chats"], ["settings", "Settings"]]) {
      const on = name === "list" ? view !== "settings" && view !== "setting" : view === "settings" || view === "setting";
      const b = el("button", "chat-tab" + (on ? " is-on" : ""), label);
      b.type = "button";
      if (name === "list" && totalUnread()) b.append(el("span", "count", String(totalUnread())));
      b.addEventListener("click", () => { view = name; open = ""; openSiteChannel = ""; draw(); });
      bar.append(b);
    }
    return bar;
  }

  function row(title, snippet, time, unread, onClick) {
    const li = el("li");
    const b = el("button", "flat chat-row" + (unread ? " is-unread" : " is-read"));
    b.type = "button";
    const top = el("div", "chat-row-top");
    top.append(el("strong", "", title), el("small", "", time));
    const bottom = el("div", "chat-row-bottom");
    bottom.append(el("span", "", snippet));
    if (unread) bottom.append(el("span", "chat-unread", String(unread)));
    b.append(top, bottom);
    b.addEventListener("click", onClick);
    li.append(b);
    return li;
  }

  /** One row per site: its newest message outside, the unread of all its conversations. */
  function drawList() {
    const list = el("ul", "chat-list");
    const sites = channels
      .map((c) => ({ c, ts: threadsOf(c.channel) }))
      .filter((s) => s.ts.length)
      .sort((a, b) => newestFirst(a.ts[0], b.ts[0]));
    if (!sites.length && !said) box.append(el("p", "muted", "No conversations yet. A visitor’s message on a site arrives here the moment it is sent."));
    for (const { c, ts } of sites) {
      const last = ts[0].messages.at(-1);
      const unread = ts.reduce((n, t) => n + unreadOf(t), 0);
      const lead = last.from === "agent" ? "You: " : ts.length > 1 ? who(ts[0]) + ": " : "";
      list.append(
        row(c.name + (ts.length > 1 ? " · " + ts.length + " visitors" : ""), lead + last.text, when(last.at), unread, () => {
          if (ts.length === 1) { view = "thread"; open = ts[0].key; } else { view = "site"; openSiteChannel = c.channel; }
          draw();
        }),
      );
    }
    box.append(list);
  }

  /** A site with more than one visitor: its conversations. */
  function drawSite() {
    const c = channels.find((x) => x.channel === openSiteChannel);
    if (!c) { view = "list"; return drawList(); }
    box.append(el("h3", "chat-site-title", c.name));
    const list = el("ul", "chat-list");
    for (const t of threadsOf(c.channel)) {
      const last = t.messages.at(-1);
      list.append(row(who(t), (last.from === "agent" ? "You: " : "") + last.text, when(last.at), unreadOf(t), () => { view = "thread"; open = t.key; draw(); }));
    }
    box.append(list);
  }

  /* ── a conversation, WhatsApp's way: a fixed frame the height of what is visible; only the messages scroll; the reply bar moves only
        with the keyboard (the frame follows the visual viewport) ── */
  let thread = null;
  function bubble(t, m) {
    const li = el("li", "chat-msg is-" + m.from);
    li.append(el("span", "chat-text", m.text), el("small", "", (m.from === "agent" ? "You" : m.from === "bot" ? "Auto-reply" : who(t)) + " · " + when(m.at)));
    return li;
  }
  function appendMessage(t, m) {
    if (!thread || view !== "thread" || open !== t.key) return redraw();
    const near = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 120;
    thread.append(bubble(t, m));
    if (near || m.from === "agent") thread.scrollTop = thread.scrollHeight;
  }
  function fitToKeyboard() {
    const frame = box.querySelector(".chat-frame");
    if (!frame) return;
    const vv = window.visualViewport;
    const keyboard = vv && window.innerHeight - vv.height > 120;
    if (keyboard) {
      // the keyboard is up: the frame is exactly the part of the screen that is still visible
      frame.style.top = vv.offsetTop + "px";
      frame.style.height = vv.height + "px";
      frame.style.bottom = "auto";
    } else {
      // no keyboard: the whole screen, the reply bar at the very bottom
      frame.style.top = "";
      frame.style.height = "";
      frame.style.bottom = "";
    }
    if (thread) thread.scrollTop = thread.scrollHeight;
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", fitToKeyboard);
    window.visualViewport.addEventListener("scroll", fitToKeyboard);
  }
  // iOS does not always say the keyboard went away: look again when the box loses focus
  document.addEventListener("focusout", () => setTimeout(fitToKeyboard, 250));

  function drawThread() {
    const t = threads.get(open);
    if (!t) { view = "list"; return drawList(); }
    markSeen(t);
    drawCount();
    document.body.classList.add("chat-open");
    const frame = el("div", "chat-frame");
    const head = el("div", "chat-head");
    const back = el("button", "chat-back");
    back.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';
    back.type = "button";
    back.setAttribute("aria-label", "All chats");
    back.addEventListener("click", () => {
      view = threadsOf(t.channel).length > 1 ? "site" : "list";
      openSiteChannel = t.channel;
      open = "";
      draw();
    });
    const title = el("div", "chat-head-title");
    const avatar = el("span", "chat-avatar", (t.name.match(/[A-Za-z0-9]/) || ["?"])[0].toUpperCase());
    const words = el("div", "chat-head-words");
    words.append(el("strong", "", t.name), el("small", "", who(t)));
    title.append(avatar, words);
    head.append(back, title);
    thread = el("ul", "chat-thread");
    for (const m of t.messages) thread.append(bubble(t, m));
    const form = el("form", "chat-reply");
    const input = el("input");
    input.placeholder = "Reply…";
    input.maxLength = 2000;
    input.enterKeyHint = "send";
    input.setAttribute("aria-label", "Reply");
    const send = el("button", "chat-send");
    send.type = "submit";
    send.setAttribute("aria-label", "Send");
    send.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12 20 4l-6 16-3-7z"/></svg>';
    form.append(input, send);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text || !client) return;
      input.value = "";
      reply(t, text);
      input.focus();
    });
    if (said) thread.prepend(el("li", "said chat-said", said));
    frame.append(thread, head, form);
    box.append(frame);
    fitToKeyboard();
    requestAnimationFrame(() => { if (thread) thread.scrollTop = thread.scrollHeight; });
  }

  /* ── Settings: each site's quick-reply buttons (what its widget shows; read through chat-config) ── */
  function drawSettings() {
    box.append(el("p", "muted", "The quick-reply buttons each site’s chat shows. Pick a site."));
    const list = el("ul", "chat-list");
    for (const c of channels) {
      const n = (settings[c.site] || []).length;
      list.append(row(c.name, n ? n + " button" + (n === 1 ? "" : "s") + " set here" : "The site’s own buttons", "", 0, () => { view = "setting"; settingSite = c.site; draw(); }));
    }
    box.append(list);
  }

  /** One site's quick-reply buttons, on a screen of its own. */
  function drawSetting() {
    const c = channels.find((x) => x.site === settingSite);
    if (!c) { view = "settings"; return drawSettings(); }
    const top = el("div", "chat-set-top");
    const back = el("button", "flat", "← All sites");
    back.type = "button";
    back.addEventListener("click", () => { view = "settings"; draw(); });
    top.append(back);
    box.append(top, el("p", "muted", "Saved here, the site shows them the next time it is opened, with no rebuild."));
    for (const c2 of [c]) {
      const c = c2;
      const card = el("section", "chat-set");
      card.append(el("h3", "", c.name));
      const saved = settings[c.site] || [];
      const list = el("div", "chat-set-list");
      const add = (chip) => {
        const line = el("div", "chat-set-row");
        const icon = el("input", "chat-set-icon");
        icon.placeholder = "🙂";
        icon.value = chip.icon || "";
        icon.maxLength = 8;
        icon.setAttribute("aria-label", "Icon");
        const label = el("input");
        label.placeholder = "Button";
        label.value = chip.label || "";
        label.maxLength = 40;
        label.setAttribute("aria-label", "Button");
        const q = el("input");
        q.placeholder = "Message it sends";
        q.value = chip.ask || "";
        q.maxLength = 200;
        q.setAttribute("aria-label", "Message it sends");
        const darkWrap = el("label", "chat-set-dark");
        const dark = el("input");
        dark.type = "checkbox";
        dark.checked = chip.dark === true;
        darkWrap.append(dark, el("span", "", "Dark"));
        const remove = el("button", "flat", "✕");
        remove.type = "button";
        remove.setAttribute("aria-label", "Remove this button");
        remove.addEventListener("click", () => line.remove());
        line.append(icon, label, q, darkWrap, remove);
        list.append(line);
      };
      (saved.length ? saved : [{ label: "Get a quote", ask: "Can I get a quote?", icon: "💰", dark: true }]).forEach(add);
      const note = el("p", "said", saved.length ? "" : "Not set: the site shows its own buttons (made from its services). Save to use these instead.");
      const actions = el("div", "chat-set-actions");
      const more = el("button", "flat", "+ Add a button");
      more.type = "button";
      more.addEventListener("click", () => { if (list.children.length < 8) add({}); });
      const reset = el("button", "flat", "Use the site’s own");
      reset.type = "button";
      const save = el("button", "", "Save");
      save.type = "button";
      const store = async (chips, done) => {
        save.disabled = reset.disabled = true;
        note.textContent = "Saving…";
        try {
          const out = await ask({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ site: c.site, chips }) });
          settings[c.site] = out.chips || [];
          note.textContent = done;
        } catch (e) {
          note.textContent = e.message || String(e);
        } finally {
          save.disabled = reset.disabled = false;
        }
      };
      save.addEventListener("click", () => {
        const chips = [...list.children]
          .map((line) => {
            const [icon, label, q, wrap] = line.children;
            return { icon: icon.value.trim(), label: label.value.trim(), ask: q.value.trim(), dark: wrap.querySelector("input").checked };
          })
          .filter((x) => x.label);
        void store(chips, "Saved. The site shows these from its next visit.");
      });
      reset.addEventListener("click", () => void store([], "Back to the site’s own buttons."));
      actions.append(more, reset, save);
      card.append(list, actions, note);
      box.append(card);
    }
  }

  function draw() {
    document.body.classList.remove("chat-open");
    thread = null;
    box.replaceChildren();
    if (view === "thread") return drawThread();
    box.append(tabs());
    if (said) box.append(el("p", "said", said));
    if (view === "settings") return drawSettings();
    if (view === "setting") return drawSetting();
    if (view === "site") return drawSite();
    return drawList();
  }

  function openWanted() {
    if (!wanted) return;
    const t = [...threads.values()].filter((x) => x.name === wanted).sort(newestFirst)[0];
    if (t) { view = "thread"; open = t.key; wanted = ""; redraw(); }
  }

  function start() {
    if (started) return;
    started = true;
    connect().catch((e) => { started = false; said = e.message || String(e); redraw(); });
  }

  window.MBCChats = Object.freeze({
    /** Connects once signed in, so the menu counts unread chats before Chats is opened. */
    start,
    /** The newest conversation of the site with this name (as a chat push's title says it). */
    openSite(name) {
      wanted = String(name || "");
      openWanted();
    },
    open() {
      view = "list";
      open = "";
      openSiteChannel = "";
      draw();
      start();
    },
    /** Leaving Chats: the page scrolls again. */
    leave() { document.body.classList.remove("chat-open"); },
  });
})();
