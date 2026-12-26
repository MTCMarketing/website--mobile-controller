/* ===========================================================================
 *  Chats: the sites' website chats, live, and the reply.   (Nate, Dec 26: "have it delivered to MBC, then have MBC able to type in a response
 *  and have the webpage see it")
 *
 *  The chat-inbox function (scraper-planner supabase/functions/chat-inbox) gives this signed-in account the website chats the Ably Manager
 *  knows (customer:<site>:client:web, one per site) and an Ably token for exactly those, as the clientId "inbox". Each site is its own
 *  channel, and each visitor on it is its own conversation (the message's visitorId), so two sites, or two visitors, never mix.
 *
 *  A message is the widget's own shape (mockup-maker chat/core.mjs): { id, from: visitor|bot|agent, text, at, visitorId, name }. A reply is
 *  { from: "agent", visitorId: <whose conversation> }, which is what makes that visitor's widget show it and no other.
 * ======================================================================== */
(function () {
  "use strict";
  const box = document.getElementById("chats-box");
  if (!box) return;
  const SDK = "https://cdn.ably.com/lib/ably.min-3.js";

  let client = null;
  let channels = []; // [{ channel, site, name, url }]
  const threads = new Map(); // key "channel|visitorId" -> { channel, site, name, visitorId, visitor, messages: [] }
  const seen = new Set();
  let open = ""; // the conversation on screen
  let said = "";

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  const when = (iso) => {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? "" : d.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  };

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

  async function ask() {
    if (!window.MBCApi) throw new Error("Sign in first.");
    const response = await window.MBCApi.call("/functions/v1/chat-inbox", { method: "GET" });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || "The chats could not be read (" + response.status + ").");
    return body;
  }

  function keep(channel, m) {
    if (!m || typeof m.text !== "string" || typeof m.id !== "string" || !m.visitorId || seen.has(m.id)) return false;
    seen.add(m.id);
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

  async function connect() {
    said = "Connecting…";
    draw();
    const first = await ask();
    channels = first.channels || [];
    // the kept conversations first (chat-store keeps every message; Ably forgets them after about two minutes)
    for (const m of first.messages || []) keep(m.channel, m);
    if (!channels.length) {
      said = "No website chats yet. Make a channel in the Mockup Maker’s Deploy tab (Chat channel), then come back.";
      draw();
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
      said = change.current === "connected" ? "" : change.current === "failed" || change.current === "suspended" ? "Not connected: " + (change.reason ? change.reason.message : change.current) : said;
      draw();
    });
    for (const c of channels) {
      const ch = client.channels.get(c.channel);
      await ch.subscribe("message", (msg) => { if (keep(c.channel, parse(msg.data))) draw(); });
      const page = await ch.history({ limit: 100, direction: "forwards" }).catch(() => null);
      for (const item of (page && page.items) || []) keep(c.channel, parse(item.data));
    }
    said = "";
    draw();
    openWanted();
  }

  function reply(t, text) {
    const message = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8), from: "agent", text, at: new Date().toISOString(), visitorId: t.visitorId, name: "Nate" };
    keep(t.channel, message);
    draw();
    client.channels.get(t.channel).publish("message", message).catch((e) => {
      said = "Not sent: " + (e && e.message ? e.message : e);
      draw();
    });
  }

  function draw() {
    box.replaceChildren();
    const head = el("div", "card-head");
    head.append(el("h2", "", open ? "" : "Chats"));
    box.append(head);
    if (said) box.append(el("p", "said", said));
    const t = open && threads.get(open);
    if (t) {
      const top = el("div", "chat-top");
      const back = el("button", "flat", "← All chats");
      back.type = "button";
      back.addEventListener("click", () => { open = ""; draw(); });
      top.append(back, el("strong", "", t.name + " · " + (t.visitor || "Visitor " + t.visitorId.slice(0, 6))));
      box.append(top);
      const list = el("ul", "chat-thread");
      for (const m of t.messages) {
        const li = el("li", "chat-msg is-" + m.from);
        li.append(el("span", "chat-text", m.text), el("small", "", (m.from === "agent" ? "You" : m.from === "bot" ? "Auto-reply" : t.visitor || "Visitor") + " · " + when(m.at)));
        list.append(li);
      }
      box.append(list);
      const form = el("form", "chat-reply");
      const input = el("input");
      input.placeholder = "Reply…";
      input.maxLength = 2000;
      input.setAttribute("aria-label", "Reply");
      const send = el("button", "", "Send");
      send.type = "submit";
      form.append(input, send);
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const text = input.value.trim();
        if (!text || !client) return;
        input.value = "";
        reply(t, text);
      });
      box.append(form);
      list.lastElementChild && list.lastElementChild.scrollIntoView({ block: "end" });
      setTimeout(() => input.focus(), 0);
      return;
    }
    const all = [...threads.values()].sort((a, b) => String(b.messages.at(-1).at).localeCompare(String(a.messages.at(-1).at)));
    if (!all.length && !said) box.append(el("p", "muted", "No conversations yet. A visitor’s message on a site arrives here the moment it is sent."));
    const list = el("ul", "chat-list");
    for (const t of all) {
      const last = t.messages.at(-1);
      const li = el("li");
      const b = el("button", "flat chat-row");
      b.type = "button";
      b.append(el("strong", "", t.name), el("span", "", (t.visitor || "Visitor " + t.visitorId.slice(0, 6)) + ": " + last.text), el("small", "", when(last.at)));
      b.addEventListener("click", () => { open = t.key; draw(); });
      li.append(b);
      list.append(li);
    }
    box.append(list);
  }

  let started = false;
  let wanted = ""; // a site to open once its conversations are in (from a chat push's "Go to chat")
  function openWanted() {
    if (!wanted) return;
    const t = [...threads.values()].filter((x) => x.name === wanted).sort((a, b) => String(b.messages.at(-1).at).localeCompare(String(a.messages.at(-1).at)))[0];
    if (t) { open = t.key; wanted = ""; draw(); }
  }
  window.MBCChats = Object.freeze({
    /** The newest conversation of the site with this name (as the push's title says it). */
    openSite(name) {
      wanted = String(name || "");
      openWanted();
    },
    open() {
      open = "";
      draw();
      if (started) return;
      started = true;
      connect().catch((e) => { started = false; said = e.message || String(e); draw(); });
    },
  });
})();
