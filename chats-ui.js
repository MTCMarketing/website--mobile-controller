/* ===========================================================================
 *  Chats: the sites' website chats, live, kept, and the reply.   (Nate, Dec 26)
 *
 *  The chat-inbox function (scraper-planner supabase/functions/chat-inbox) gives this signed-in account the website chats the Ably Manager
 *  knows (customer:<site>:client:web, one per site), the kept messages (chat-store saves every one, with any photo and the visitor's page
 *  details), each site's quick-reply buttons, the quick replies, the recent visits, and an Ably token for exactly those channels (clientId
 *  "inbox"). Each site is its own channel, and each visitor on it is its own conversation (visitorId), so two sites, or two visitors, never mix.
 *
 *  What Nate asked for, Dec 26:
 *    - one row per site; unread counts; read rows fainter; Chats | Settings at the top; Settings on screens of their own
 *    - a conversation laid out as WhatsApp is (the messages scroll, the reply bar moves only with the keyboard; a round back button and a pill)
 *    - quick replies to tap; "typing…" both ways; seen / delivered ticks; who the visitor is (page, device, place, first seen)
 *    - phone numbers and emails in a message as Call / Text / Email; swipe a row to archive or mark read; search; a "New messages" line;
 *      an "online now" dot; send a photo
 *
 *  A message is the widget's own shape (mockup-maker chat/core.mjs): { id, from: visitor|bot|agent, text, at, visitorId, name, image?, meta? }.
 *  A reply is { from: "agent", visitorId: <whose conversation> }. Signals ({ kind: typing|delivered|seen, from, visitorId, at }) are published
 *  as "signal" on the same channel and never kept.
 * ======================================================================== */
(function () {
  "use strict";
  const box = document.getElementById("chats-box");
  if (!box) return;
  const SDK = "https://cdn.ably.com/lib/ably.min-3.js";
  const SEEN_KEY = "mbc-chats-seen:v1";
  const ARCHIVE_KEY = "mbc-chats-archived:v1";
  const QUICK = "mbc-quick-replies";
  const DEFAULT_REPLIES = ["Thanks! I'll call you shortly.", "What's the address of the job?", "What's the best number to reach you?", "Can you send a photo?", "Thanks, we'll be in touch today."];

  let client = null;
  let channels = []; // [{ channel, site, name, url }]
  let settings = {}; // site -> [{ label, ask, icon, dark }]; QUICK -> the quick replies
  let visits = []; // [{ site, at, city, region, country, path, timezone }]
  const threads = new Map(); // "channel|visitorId" -> { key, channel, site, name, visitorId, visitor, messages: [] }
  const seenIds = new Set();
  const online = new Map(); // channel -> Set(visitorId)
  const typingUntil = new Map(); // thread key -> ms
  const delivered = new Map(); // thread key -> at (ISO) the visitor's page has
  const seenBy = new Map(); // thread key -> at (ISO) the visitor has seen
  const pending = new Set(); // ids of my replies not yet acknowledged by Ably
  let view = "list"; // list | site | thread | settings | setting | replies
  let settingSite = "";
  let openSiteChannel = "";
  let open = "";
  let said = "";
  let wanted = "";
  let started = false;
  let query = "";
  let showArchived = false;

  /* ── kept on this device: when each conversation was last read, and which are archived ── */
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || "") || d; } catch { return d; } };
  const keep = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked: kept for this visit */ } };
  const seen = load(SEEN_KEY, {});
  const archived = load(ARCHIVE_KEY, {});
  function markSeen(t) {
    const last = t.messages.at(-1);
    if (!last) return;
    seen[t.key] = last.at;
    keep(SEEN_KEY, seen);
  }
  const unreadOf = (t) => t.messages.filter((m) => m.from === "visitor" && String(m.at) > String(seen[t.key] || "")).length;
  const lastAt = (t) => String((t.messages.at(-1) || {}).at || "");
  const newestFirst = (a, b) => lastAt(b).localeCompare(lastAt(a));
  const isArchived = (t) => Boolean(archived[t.key]) && String(archived[t.key]) >= lastAt(t);
  const threadsOf = (channel, all) => [...threads.values()].filter((t) => t.channel === channel && (all || showArchived === isArchived(t))).sort(newestFirst);
  const totalUnread = () => [...threads.values()].filter((t) => !isArchived(t)).reduce((n, t) => n + unreadOf(t), 0);
  const isOnline = (t) => Boolean(online.get(t.channel)?.has(t.visitorId));
  const isTyping = (t) => (typingUntil.get(t.key) || 0) > Date.now();
  const channelOnline = (channel) => (online.get(channel)?.size || 0) > 0;
  const channelTyping = (channel) => [...typingUntil.entries()].some(([k, until]) => k.startsWith(channel + "|") && until > Date.now());

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  const svg = (path, size = 18) => {
    const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("width", size);
    s.setAttribute("height", size);
    s.setAttribute("fill", "none");
    s.setAttribute("stroke", "currentColor");
    s.setAttribute("stroke-width", "2");
    s.setAttribute("stroke-linecap", "round");
    s.setAttribute("stroke-linejoin", "round");
    s.setAttribute("aria-hidden", "true");
    s.innerHTML = path;
    return s;
  };
  const ICON = {
    back: '<path d="M15 5l-7 7 7 7"/>',
    send: '<path d="M4 12 20 4l-6 16-3-7z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
    sms: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10h14V9M10 13h4"/>',
    check: '<path d="m5 12 5 5 9-10"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  };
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
  const post = (body) => ask({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  function add(channel, m) {
    if (!m || typeof m.text !== "string" || typeof m.id !== "string" || !m.visitorId || seenIds.has(m.id)) return false;
    seenIds.add(m.id);
    const site = channels.find((c) => c.channel === channel) || { site: channel, name: channel };
    const key = channel + "|" + m.visitorId;
    let t = threads.get(key);
    if (!t) {
      t = { key, channel, site: site.site, name: site.name, visitorId: m.visitorId, visitor: "", meta: null, messages: [] };
      threads.set(key, t);
    }
    if (m.from === "visitor" && m.name) t.visitor = m.name;
    if (m.from === "visitor" && m.meta) t.meta = m.meta;
    t.messages.push(m);
    t.messages.sort((a, b) => String(a.at).localeCompare(String(b.at)));
    return true;
  }
  const parse = (data) => {
    if (typeof data !== "string") return data;
    try { return JSON.parse(data); } catch { return null; }
  };

  function drawCount() {
    const n = totalUnread();
    const tag = document.getElementById("unseen-chats");
    if (tag) {
      tag.textContent = String(n);
      tag.classList.toggle("hidden", n === 0);
    }
    const dot = document.getElementById("menu-dot");
    const other = ["unseen", "unseen-contacts"].some((id) => { const x = document.getElementById(id); return x && !x.classList.contains("hidden"); });
    if (dot) dot.classList.toggle("hidden", n === 0 && !other);
  }

  const onScreen = () => !document.getElementById("chats").classList.contains("hidden");
  const loading = (on) => { try { window.MBCLoading && window.MBCLoading[on ? "start" : "stop"](); } catch { /* the bar is a nicety */ } };
  let ready = false;
  function skeleton(n) {
    const list = el("ul", "chat-list");
    for (let i = 0; i < n; i += 1) {
      const li = el("li", "chat-skel");
      li.append(el("span", "sk sk-title"), el("span", "sk sk-line"));
      list.append(li);
    }
    return list;
  }
  function redraw() { if (onScreen()) draw(); }

  const CACHE_KEY = "mbc-chats-cache:v1";
  /** Show what was there last time straight away, while the fresh copy is fetched. */
  function fromCache() {
    const c = load(CACHE_KEY, null);
    if (!c || !Array.isArray(c.channels)) return false;
    channels = c.channels;
    settings = c.settings || {};
    visits = c.visits || [];
    for (const m of c.messages || []) add(m.channel, m);
    drawCount();
    return true;
  }
  function toCache(first) {
    const messages = (first.messages || []).slice(-300);
    keep(CACHE_KEY, { channels: first.channels || [], settings: first.settings || {}, visits: (first.visits || []).slice(0, 100), messages, at: Date.now() });
  }

  async function connect() {
    loading(true);
    let first;
    try {
      first = await ask();
    } finally {
      loading(false);
    }
    toCache(first);
    channels = first.channels || [];
    settings = first.settings || {};
    visits = first.visits || [];
    for (const m of first.messages || []) add(m.channel, m);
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
    await Promise.all(channels.map(async (c) => {
      const ch = client.channels.get(c.channel);
      await ch.subscribe("message", (msg) => {
        const m = parse(msg.data);
        if (!add(c.channel, m)) return;
        const t = threads.get(c.channel + "|" + m.visitorId);
        if (m.from === "visitor") { typingUntil.delete(t.key); if (archived[t.key]) { delete archived[t.key]; keep(ARCHIVE_KEY, archived); } }
        if (onScreen() && view === "thread" && open === t.key) { markSeen(t); appendMessage(t, m); drawHeadState(t); }
        else redraw();
        drawCount();
      });
      // typing / delivered / seen from the visitors' pages
      ch.subscribe("signal", (msg) => {
        const s = parse(msg.data);
        if (!s || s.from !== "visitor" || !s.visitorId) return;
        const key = c.channel + "|" + s.visitorId;
        if (s.kind === "typing") { typingUntil.set(key, Date.now() + 5000); setTimeout(() => refreshTyping(key), 5100); }
        if (s.kind === "delivered" && String(s.at) > String(delivered.get(key) || "")) delivered.set(key, s.at);
        if (s.kind === "seen") {
          if (String(s.at) > String(seenBy.get(key) || "")) seenBy.set(key, s.at);
          if (String(s.at) > String(delivered.get(key) || "")) delivered.set(key, s.at);
        }
        refreshTyping(key);
      });
      // who has the page open right now
      const syncPresence = () =>
        ch.presence.get().then((members) => {
          online.set(c.channel, new Set((members || []).map((p) => (p.data && p.data.visitorId) || p.clientId)));
          refreshOnline();
        }).catch(() => {});
      ch.presence.subscribe(() => void syncPresence());
      void syncPresence();
      const page = await ch.history({ limit: 100, direction: "forwards" }).catch(() => null);
      for (const item of (page && page.items) || []) if (item.name !== "signal") add(c.channel, parse(item.data));
    }));
    said = "";
    ready = true;
    drawCount();
    openWanted();
    redraw();
  }

  /** Small redraws that must not disturb a half-typed reply. */
  function refreshTyping(key) {
    if (!onScreen()) return;
    if (view === "thread" && open === key) { drawHeadState(threads.get(key)); paintTicks(); }
    else if (view === "list" || view === "site") draw();
  }
  function refreshOnline() {
    if (!onScreen()) return;
    if (view === "thread") drawHeadState(threads.get(open));
    else if (view === "list" || view === "site") draw();
  }

  let lastTypingSent = 0;
  function sendTyping(t) {
    if (!client || Date.now() - lastTypingSent < 2500) return;
    lastTypingSent = Date.now();
    client.channels.get(t.channel).publish("signal", { kind: "typing", from: "agent", visitorId: t.visitorId, at: new Date().toISOString() }).catch(() => {});
  }

  function reply(t, text, image) {
    const message = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8), from: "agent", text: text || "", at: new Date().toISOString(), visitorId: t.visitorId, name: "Nate" };
    if (image) message.image = image;
    add(t.channel, message);
    markSeen(t);
    pending.add(message.id);
    appendMessage(t, message);
    client.channels.get(t.channel).publish("message", message).then(() => { pending.delete(message.id); paintTicks(); }).catch((e) => {
      pending.delete(message.id);
      said = "Not sent: " + (e && e.message ? e.message : e);
      redraw();
    });
  }

  /* ── the top: Chats | Settings ── */
  function tabs() {
    const bar = el("div", "chat-tabs");
    for (const [name, label] of [["list", "Chats"], ["settings", "Settings"]]) {
      const on = name === "list" ? !["settings", "setting", "replies"].includes(view) : ["settings", "setting", "replies"].includes(view);
      const b = el("button", "chat-tab" + (on ? " is-on" : ""), label);
      b.type = "button";
      if (name === "list" && totalUnread()) b.append(el("span", "count", String(totalUnread())));
      b.addEventListener("click", () => { view = name; open = ""; openSiteChannel = ""; showArchived = false; draw(); });
      bar.append(b);
    }
    return bar;
  }

  /* ── a row that can be swiped: left archives, right marks read ── */
  function row({ title, snippet, time, unread = 0, live = false, typing = false, onClick, onArchive, onRead, archiveLabel = "Archive" }) {
    const li = el("li", "chat-swipe");
    const under = el("div", "chat-under");
    const readSide = el("span", "chat-under-read");
    readSide.append(svg(ICON.check, 18), document.createTextNode(" Read"));
    const archSide = el("span", "chat-under-archive");
    archSide.append(svg(ICON.archive, 18), document.createTextNode(" " + archiveLabel));
    under.append(readSide, archSide);
    const b = el("button", "flat chat-row" + (unread ? " is-unread" : " is-read"));
    b.type = "button";
    const top = el("div", "chat-row-top");
    const name = el("strong", "", title);
    if (live) name.prepend(el("span", "chat-live", ""));
    top.append(name, el("small", "", time));
    const bottom = el("div", "chat-row-bottom");
    bottom.append(el("span", typing ? "chat-typing" : "", typing ? "typing…" : snippet));
    if (unread) bottom.append(el("span", "chat-unread", String(unread)));
    b.append(top, bottom);
    let x0 = 0;
    let y0 = 0;
    let dx = 0;
    let sliding = false;
    b.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; sliding = false; b.style.transition = "none"; }, { passive: true });
    b.addEventListener("touchmove", (e) => {
      const mx = e.touches[0].clientX - x0;
      const my = e.touches[0].clientY - y0;
      if (!sliding && Math.abs(mx) > 12 && Math.abs(mx) > Math.abs(my)) sliding = true;
      if (!sliding) return;
      dx = Math.max(-120, Math.min(120, mx));
      b.style.transform = "translateX(" + dx + "px)";
      li.classList.toggle("show-read", dx > 0);
      li.classList.toggle("show-archive", dx < 0);
    }, { passive: true });
    b.addEventListener("touchend", () => {
      b.style.transition = "";
      b.style.transform = "";
      if (sliding && dx < -80 && onArchive) onArchive();
      else if (sliding && dx > 80 && onRead) onRead();
      setTimeout(() => { sliding = false; }, 0);
    });
    b.addEventListener("click", (e) => { if (sliding) { e.preventDefault(); return; } onClick(); });
    li.append(under, b);
    return li;
  }
  const archiveThreads = (ts) => { for (const t of ts) archived[t.key] = showArchived ? "" : new Date().toISOString(); for (const k of Object.keys(archived)) if (!archived[k]) delete archived[k]; keep(ARCHIVE_KEY, archived); draw(); drawCount(); };
  const readThreads = (ts) => { for (const t of ts) markSeen(t); draw(); drawCount(); };

  /* ── the list: search, one row per site, archived ── */
  function drawList() {
    const search = el("label", "chat-search");
    search.append(svg(ICON.search, 17));
    const input = el("input");
    input.type = "search";
    input.placeholder = "Search chats, names, numbers…";
    input.value = query;
    input.setAttribute("aria-label", "Search chats");
    search.append(input);
    box.append(search);
    const results = el("div", "");
    box.append(results);
    const paint = () => {
      results.replaceChildren();
      if (!ready && !threads.size) return results.append(skeleton(4));
      if (query.trim()) return paintSearch(results);
      const list = el("ul", "chat-list");
      const sites = channels.map((c) => ({ c, ts: threadsOf(c.channel) })).filter((s) => s.ts.length).sort((a, b) => newestFirst(a.ts[0], b.ts[0]));
      if (!sites.length && !said) results.append(el("p", "muted", showArchived ? "Nothing archived." : "No conversations yet. A visitor’s message on a site arrives here the moment it is sent."));
      for (const { c, ts } of sites) {
        const last = ts[0].messages.at(-1);
        const unread = ts.reduce((n, t) => n + unreadOf(t), 0);
        const lead = last.from === "agent" ? "You: " : ts.length > 1 ? who(ts[0]) + ": " : "";
        list.append(row({
          title: c.name + (ts.length > 1 ? " · " + ts.length + " visitors" : ""),
          snippet: lead + (last.text || (last.image ? "📷 Photo" : "")),
          time: when(last.at),
          unread,
          live: channelOnline(c.channel),
          typing: channelTyping(c.channel),
          archiveLabel: showArchived ? "Unarchive" : "Archive",
          onClick: () => {
            if (ts.length === 1) { view = "thread"; open = ts[0].key; } else { view = "site"; openSiteChannel = c.channel; }
            draw();
          },
          onArchive: () => archiveThreads(ts),
          onRead: () => readThreads(ts),
        }));
      }
      results.append(list);
      const archivedCount = [...threads.values()].filter(isArchived).length;
      if (archivedCount || showArchived) {
        const toggle = el("button", "flat chat-archived-link", showArchived ? "← Back to chats" : `Archived (${archivedCount})`);
        toggle.type = "button";
        toggle.addEventListener("click", () => { showArchived = !showArchived; draw(); });
        results.append(toggle);
      }
      if (sites.length) results.append(el("p", "chat-hint", "Tip: swipe a chat left to archive it, right to mark it read."));
    };
    input.addEventListener("input", () => { query = input.value; paint(); });
    paint();
  }

  /** Search: any conversation whose site, visitor or messages match; the matching words shown. */
  function paintSearch(results) {
    const q = query.trim().toLowerCase();
    const hits = [...threads.values()]
      .map((t) => ({ t, m: [...t.messages].reverse().find((m) => (m.text || "").toLowerCase().includes(q)) }))
      .filter(({ t, m }) => m || t.name.toLowerCase().includes(q) || who(t).toLowerCase().includes(q))
      .sort((a, b) => newestFirst(a.t, b.t));
    if (!hits.length) return results.append(el("p", "muted", "Nothing found for “" + query.trim() + "”."));
    const list = el("ul", "chat-list");
    for (const { t, m } of hits) {
      const shown = m || t.messages.at(-1);
      list.append(row({ title: t.name + " · " + who(t), snippet: shown.text || "📷 Photo", time: when(shown.at), unread: unreadOf(t), live: isOnline(t), onClick: () => { view = "thread"; open = t.key; draw(); } }));
    }
    results.append(list);
  }

  function drawSite() {
    const c = channels.find((x) => x.channel === openSiteChannel);
    if (!c) { view = "list"; return drawList(); }
    const top = el("div", "chat-set-top");
    const back = el("button", "flat", "← All chats");
    back.type = "button";
    back.addEventListener("click", () => { view = "list"; draw(); });
    top.append(back);
    box.append(top, el("h3", "chat-site-title", c.name));
    const list = el("ul", "chat-list");
    for (const t of threadsOf(c.channel)) {
      const last = t.messages.at(-1);
      list.append(row({
        title: who(t),
        snippet: (last.from === "agent" ? "You: " : "") + (last.text || "📷 Photo"),
        time: when(last.at),
        unread: unreadOf(t),
        live: isOnline(t),
        typing: isTyping(t),
        onClick: () => { view = "thread"; open = t.key; draw(); },
        onArchive: () => archiveThreads([t]),
        onRead: () => readThreads([t]),
      }));
    }
    box.append(list);
  }

  /* ── a conversation ── */
  let thread = null;
  let headSub = null;
  function linkify(text) {
    const actions = [];
    const phones = (text.match(/(\+?\(?\d[\d\s().-]{7,}\d)/g) || []).map((p) => p.trim()).filter((p) => p.replace(/\D/g, "").length >= 7);
    const emails = text.match(/[\w.+-]+@[\w-]+\.[\w.-]+/g) || [];
    for (const p of [...new Set(phones)]) {
      const num = p.replace(/[^\d+]/g, "");
      actions.push(["Call " + p, "tel:" + num, ICON.phone], ["Text", "sms:" + num, ICON.sms]);
    }
    for (const e of [...new Set(emails)]) actions.push(["Email " + e, "mailto:" + e, ICON.mail]);
    return actions;
  }
  function bubble(t, m) {
    const li = el("li", "chat-msg is-" + m.from);
    li.dataset.id = m.id;
    li.dataset.at = m.at;
    if (m.text) li.append(el("span", "chat-text", m.text));
    if (m.image) {
      const img = el("img", "chat-photo is-loading");
      img.addEventListener("load", () => img.classList.remove("is-loading"));
      img.src = m.image;
      img.alt = "Photo";
      img.loading = "lazy";
      img.addEventListener("load", () => { if (thread) thread.scrollTop = thread.scrollHeight; });
      li.append(img);
    }
    const foot = el("small", "chat-foot", (m.from === "agent" ? "You" : m.from === "bot" ? "Auto-reply" : who(t)) + " · " + when(m.at));
    if (m.from === "agent") foot.append(el("span", "chat-ticks", ""));
    li.append(foot);
    if (m.from === "visitor" && m.text) {
      const acts = linkify(m.text);
      if (acts.length) {
        const row2 = el("div", "chat-actions");
        for (const [label, href, icon] of acts) {
          const a = el("a", "chat-action");
          a.href = href;
          a.append(svg(icon, 15), document.createTextNode(" " + label));
          row2.append(a);
        }
        li.append(row2);
      }
    }
    return li;
  }
  /** ✓ sent · ✓✓ delivered to the visitor's page · blue ✓✓ seen. */
  function paintTicks() {
    if (!thread || view !== "thread") return;
    const t = threads.get(open);
    if (!t) return;
    const d = String(delivered.get(t.key) || "");
    const s = String(seenBy.get(t.key) || "");
    for (const li of thread.querySelectorAll(".chat-msg.is-agent")) {
      const tick = li.querySelector(".chat-ticks");
      if (!tick) continue;
      const at = li.dataset.at;
      const state = pending.has(li.dataset.id) ? "…" : s && at <= s ? "seen" : d && at <= d ? "delivered" : "sent";
      tick.className = "chat-ticks is-" + (state === "…" ? "pending" : state);
      tick.textContent = state === "…" ? " · sending" : state === "sent" ? " ✓" : " ✓✓";
      tick.title = state === "seen" ? "Seen" : state === "delivered" ? "Delivered" : state === "sent" ? "Sent" : "Sending";
    }
  }
  function appendMessage(t, m) {
    if (!thread || view !== "thread" || open !== t.key) return redraw();
    const near = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 120;
    thread.append(bubble(t, m));
    paintTicks();
    if (near || m.from === "agent") thread.scrollTop = thread.scrollHeight;
  }
  function drawHeadState(t) {
    if (!headSub || !t) return;
    headSub.textContent = isTyping(t) ? "typing…" : isOnline(t) ? "online now" : who(t);
    headSub.className = isTyping(t) ? "is-typing" : isOnline(t) ? "is-online" : "";
  }
  function fitToKeyboard() {
    const frame = box.querySelector(".chat-frame");
    if (!frame) return;
    const vv = window.visualViewport;
    const keyboard = vv && window.innerHeight - vv.height > 120;
    if (keyboard) {
      frame.style.top = vv.offsetTop + "px";
      frame.style.height = vv.height + "px";
      frame.style.bottom = "auto";
    } else {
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
  document.addEventListener("focusout", () => setTimeout(fitToKeyboard, 250));

  /** Who the visitor is: what their page said, and the visit to the site nearest their first message. */
  function detailsOf(t) {
    const firstAt = (t.messages.find((m) => m.from === "visitor") || t.messages[0] || {}).at;
    const meta = t.meta || {};
    const near = visits
      .filter((v) => v.site === t.site && v.city)
      .map((v) => ({ v, d: Math.abs(Date.parse(v.at) - Date.parse(firstAt)) }))
      .filter((x) => x.d < 30 * 60 * 1000)
      .sort((a, b) => a.d - b.d)[0];
    const place = near ? [near.v.city, near.v.region, near.v.country].filter(Boolean).join(", ") : "";
    let local = "";
    try { if (meta.tz) local = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZone: meta.tz }) + " their time"; } catch { local = ""; }
    return [
      ["Page", meta.page || ""],
      ["Device", meta.device || ""],
      ["Place", place ? place + " (from the visit)" : ""],
      ["Time zone", meta.tz ? meta.tz.replace(/_/g, " ") + (local ? " · " + local : "") : ""],
      ["Came from", meta.ref || ""],
      ["First message", firstAt ? when(firstAt) : ""],
      ["Messages", String(t.messages.filter((m) => m.from === "visitor").length)],
    ].filter(([, v]) => v);
  }

  function drawThread() {
    const t = threads.get(open);
    if (!t) { view = "list"; return drawList(); }
    const firstUnread = t.messages.findIndex((m) => m.from === "visitor" && String(m.at) > String(seen[t.key] || ""));
    markSeen(t);
    drawCount();
    document.body.classList.add("chat-open");
    const frame = el("div", "chat-frame");
    const head = el("div", "chat-head");
    const back = el("button", "chat-back");
    back.append(svg(ICON.back, 22));
    back.setAttribute("aria-label", "All chats");
    back.addEventListener("click", () => {
      view = threadsOf(t.channel, true).length > 1 ? "site" : "list";
      openSiteChannel = t.channel;
      open = "";
      draw();
    });
    const title = el("button", "chat-head-title");
    title.type = "button";
    title.setAttribute("aria-label", "About this visitor");
    const avatar = el("span", "chat-avatar", (t.name.match(/[A-Za-z0-9]/) || ["?"])[0].toUpperCase());
    if (isOnline(t)) avatar.append(el("span", "chat-live-dot", ""));
    const words = el("div", "chat-head-words");
    headSub = el("small", "", "");
    words.append(el("strong", "", t.name), headSub);
    title.append(avatar, words, svg(ICON.info, 18));
    head.append(back, title);
    drawHeadState(t);

    thread = el("ul", "chat-thread");
    // who this is, at the top, the way a contact card is
    const about = el("li", "chat-about hidden");
    const dl = el("dl", "");
    for (const [k, v] of detailsOf(t)) dl.append(el("dt", "", k), el("dd", "", v));
    about.append(el("strong", "", "About " + who(t)), dl);
    thread.append(about);
    title.addEventListener("click", () => { about.classList.toggle("hidden"); if (!about.classList.contains("hidden")) thread.scrollTop = 0; });
    t.messages.forEach((m, i) => {
      if (i === firstUnread && firstUnread > 0) thread.append(el("li", "chat-new-line", "New messages"));
      thread.append(bubble(t, m));
    });
    if (said) thread.prepend(el("li", "said chat-said", said));

    // quick replies: tap one to put it in the box
    const quick = el("div", "chat-quick");
    const replies = (settings[QUICK] || []).map((r) => r.ask || r.label).filter(Boolean);
    for (const text of replies.length ? replies : DEFAULT_REPLIES) {
      const chip = el("button", "chat-chip", text);
      chip.type = "button";
      chip.addEventListener("click", () => { input.value = text; input.focus(); sendTyping(t); });
      quick.append(chip);
    }
    const form = el("form", "chat-reply");
    const attach = el("label", "chat-attach");
    attach.setAttribute("aria-label", "Send a photo");
    attach.append(svg(ICON.plus, 22));
    const file = el("input");
    file.type = "file";
    file.accept = "image/jpeg,image/png,image/webp,image/gif";
    file.hidden = true;
    attach.append(file);
    const input = el("input");
    input.placeholder = "Reply…";
    input.maxLength = 2000;
    input.enterKeyHint = "send";
    input.setAttribute("aria-label", "Reply");
    input.addEventListener("input", () => sendTyping(t));
    const send = el("button", "chat-send");
    send.type = "submit";
    send.setAttribute("aria-label", "Send");
    send.append(svg(ICON.send, 20));
    form.append(attach, input, send);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text || !client) return;
      input.value = "";
      reply(t, text);
      input.focus();
    });
    file.addEventListener("change", async () => {
      const f = file.files && file.files[0];
      file.value = "";
      if (!f || !client) return;
      const note = el("li", "chat-uploading", "Sending photo…");
      thread.append(note);
      thread.scrollTop = thread.scrollHeight;
      try {
        loading(true);
        const up = await post({ kind: "upload", type: f.type, size: f.size }).finally(() => loading(false));
        const r = await fetch(up.uploadUrl, { method: "PUT", headers: { "content-type": f.type }, body: f });
        if (!r.ok) throw new Error("The photo did not upload (" + r.status + ").");
        note.remove();
        reply(t, "", up.publicUrl);
      } catch (err) {
        note.textContent = err.message || String(err);
      }
    });
    const bottom = el("div", "chat-bottom");
    bottom.append(quick, form);
    frame.append(thread, head, bottom);
    box.append(frame);
    fitToKeyboard();
    paintTicks();
    requestAnimationFrame(() => {
      if (!thread) return;
      const line = thread.querySelector(".chat-new-line");
      if (line) line.scrollIntoView({ block: "center" });
      else thread.scrollTop = thread.scrollHeight;
    });
  }

  /* ── Settings: the sites' buttons, and my quick replies, each on a screen of its own ── */
  function drawSettings() {
    box.append(el("p", "muted", "Pick what to change."));
    const list = el("ul", "chat-list");
    const n = (settings[QUICK] || []).length;
    list.append(row({ title: "My quick replies", snippet: n ? n + " saved answers" : "The standard answers (tap to make your own)", time: "", onClick: () => { view = "replies"; draw(); } }));
    for (const c of channels) {
      const k = (settings[c.site] || []).length;
      list.append(row({ title: c.name, snippet: k ? k + " button" + (k === 1 ? "" : "s") + " set here" : "The site’s own buttons", time: "", onClick: () => { view = "setting"; settingSite = c.site; draw(); } }));
    }
    box.append(list);
  }
  function backTo(label, to) {
    const top = el("div", "chat-set-top");
    const back = el("button", "flat", "← " + label);
    back.type = "button";
    back.addEventListener("click", () => { view = to; draw(); });
    top.append(back);
    return top;
  }
  /** My quick replies: the answers I tap in a conversation. */
  function drawReplies() {
    box.append(backTo("Settings", "settings"), el("h3", "chat-site-title", "My quick replies"), el("p", "muted", "Tap one in a chat to put it in the reply box."));
    const card = el("section", "chat-set");
    const list = el("div", "chat-set-list");
    const add2 = (text) => {
      const line = el("div", "chat-reply-row");
      const i = el("input");
      i.value = text || "";
      i.maxLength = 200;
      i.placeholder = "A reply you send often";
      const x = el("button", "flat", "✕");
      x.type = "button";
      x.setAttribute("aria-label", "Remove");
      x.addEventListener("click", () => line.remove());
      line.append(i, x);
      list.append(line);
    };
    const saved = (settings[QUICK] || []).map((r) => r.ask || r.label);
    (saved.length ? saved : DEFAULT_REPLIES).forEach(add2);
    const note = el("p", "said", "");
    const actions = el("div", "chat-set-actions");
    const more = el("button", "flat", "+ Add a reply");
    more.type = "button";
    more.addEventListener("click", () => { if (list.children.length < 8) add2(""); });
    const save = el("button", "", "Save");
    save.type = "button";
    save.addEventListener("click", async () => {
      const replies = [...list.querySelectorAll("input")].map((i) => i.value.trim()).filter(Boolean).map((text) => ({ label: text.slice(0, 40), ask: text }));
      note.textContent = "Saving…";
      try {
        const out = await post({ kind: "replies", replies });
        settings[QUICK] = out.replies || [];
        note.textContent = "Saved.";
      } catch (e) {
        note.textContent = e.message || String(e);
      }
    });
    actions.append(more, save);
    card.append(list, actions, note);
    box.append(card);
  }
  /** One site's quick-reply buttons (what its widget shows; read through chat-config). */
  function drawSetting() {
    const c = channels.find((x) => x.site === settingSite);
    if (!c) { view = "settings"; return drawSettings(); }
    box.append(backTo("Settings", "settings"), el("h3", "chat-site-title", c.name), el("p", "muted", "The buttons this site’s chat shows. Saved here, the site shows them the next time it is opened, with no rebuild."));
    const card = el("section", "chat-set");
    const saved = settings[c.site] || [];
    const list = el("div", "chat-set-list");
    const add2 = (chip) => {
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
    (saved.length ? saved : [{ label: "Get a quote", ask: "Can I get a quote?", icon: "💰", dark: true }]).forEach(add2);
    const note = el("p", "said", saved.length ? "" : "Not set: the site shows its own buttons (made from its services). Save to use these instead.");
    const actions = el("div", "chat-set-actions");
    const more = el("button", "flat", "+ Add a button");
    more.type = "button";
    more.addEventListener("click", () => { if (list.children.length < 8) add2({}); });
    const reset = el("button", "flat", "Use the site’s own");
    reset.type = "button";
    const save = el("button", "", "Save");
    save.type = "button";
    const store = async (chips, done) => {
      save.disabled = reset.disabled = true;
      note.textContent = "Saving…";
      try {
        const out = await post({ site: c.site, chips });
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

  function draw() {
    document.body.classList.remove("chat-open");
    thread = null;
    headSub = null;
    box.replaceChildren();
    if (view === "thread") return drawThread();
    box.append(tabs());
    if (said) box.append(el("p", "said", said));
    if (view === "settings") return drawSettings();
    if (view === "setting") return drawSetting();
    if (view === "replies") return drawReplies();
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
    if (fromCache()) redraw();
    connect().catch((e) => { started = false; said = e.message || String(e); redraw(); });
  }

  window.MBCChats = Object.freeze({
    start,
    openSite(name) {
      wanted = String(name || "");
      openWanted();
    },
    open() {
      view = "list";
      open = "";
      openSiteChannel = "";
      showArchived = false;
      draw();
      start();
    },
    leave() { document.body.classList.remove("chat-open"); },
  });
})();
