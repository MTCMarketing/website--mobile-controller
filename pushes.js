/* ===========================================================================
 *  Pushes kept on this phone.   (MBC-031)
 *
 *  A push used to be shown and forgotten: tapping it only opened the app. Now the service worker KEEPS each one here as it arrives (with the app closed,
 *  which is when it matters), and the page reads them back:
 *
 *    - a push for a notification the project already has (a scraper job, a missed call) is matched to that row, so a tap opens THAT notification;
 *    - a push with no row behind it (a test notification, anything sent straight to the phone) is listed in Notifications as a Title and a Subtitle.
 *
 *  The project's job pushes carry no id, only the title and body, cut to 100 and 300 characters; the row holds the same words, cut at 200 and 8000. So a
 *  push is matched on those words (the push's being the start of the row's) and on the time, one push to one row. If a sender ever includes the row's id as
 *  `notification`, that is used first.
 *
 *  One file for the service worker (importScripts) and the page, and Node for the tests: IndexedDB is the only thing it touches, and it is given.
 * ======================================================================== */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.MCPushes = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const DB = "mbc-pushes";
  const STORE = "pushes";
  const KEEP = 100;                 // the newest hundred are kept
  const NEAR = 15 * 60 * 1000;      // a push and its row are made together; the phone's clock may differ a little from the project's

  const text = (value, max) => (typeof value === "string" ? value.trim() : "").slice(0, max);

  /** What a push said, as a record. There is always a title: the app's name when the push gave none. */
  function record(said, at) {
    const s = said && typeof said === "object" ? said : {};
    const note = s.notification !== undefined ? s.notification : s.notification_id;
    return {
      id: Math.floor(at).toString(36) + "-" + Math.random().toString(36).slice(2, 8),
      at: Math.floor(at),
      title: text(s.title, 200) || "Mobile Controller",
      body: text(s.body || s.subtitle, 600),
      notification: note === undefined || note === null || note === "" ? "" : String(note).slice(0, 64),
      seenAt: "",
      archivedAt: "",
    };
  }

  const time = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? t : NaN; };

  /** Which row each push is for: a Map of push id to its row, or to null. A row belongs to at most one push, the newest push that fits it. */
  function pair(pushes, rows) {
    const list = (Array.isArray(rows) ? rows : []).filter((row) => row && !row.local && !row.dialer);
    const used = new Set();
    const out = new Map();
    for (const push of [...(Array.isArray(pushes) ? pushes : [])].sort((a, b) => Number(!!b.notification) - Number(!!a.notification) || b.at - a.at)) {
      let found = null;
      if (push.notification) found = list.find((row) => String(row.id) === push.notification && !used.has(row)) || null;
      if (!push.notification) {
        const fits = list
          .filter((row) => !used.has(row) && String(row.title || "").trim().startsWith(push.title) && String(row.body || "").trim().startsWith(push.body) && Math.abs(time(row.created_at) - push.at) <= NEAR)
          .sort((a, b) => Math.abs(time(a.created_at) - push.at) - Math.abs(time(b.created_at) - push.at));
        found = fits[0] || null;
      }
      if (found) used.add(found);
      out.set(push.id, found);
    }
    return out;
  }

  /** A push as a notification row, for the list: a title and a subtitle, and it is known to be local. */
  const asRow = (push) => ({
    id: "push:" + push.id,
    local: true,
    source: "Push",
    level: "info",
    title: push.title,
    body: push.body,
    tag: "",
    created_at: new Date(push.at).toISOString(),
    seen_at: push.seenAt || null,
    archived_at: push.archivedAt || null,
  });

  /** The project's rows plus the pushes that have no row, newest first. */
  function mergeInto(rows, pushes) {
    const made = pair(pushes, rows);
    const extra = (Array.isArray(pushes) ? pushes : []).filter((push) => !made.get(push.id)).map(asRow);
    return (Array.isArray(rows) ? rows : []).filter((row) => !row.local).concat(extra).sort((a, b) => (time(b.created_at) || 0) - (time(a.created_at) || 0));
  }

  function inbox(indexedDB) {
    const idb = indexedDB || (typeof self !== "undefined" ? self.indexedDB : undefined);
    const opened = () => new Promise((resolve, reject) => {
      if (!idb) return reject(new Error("No local storage here."));
      const request = idb.open(DB, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const run = async (mode, work) => {
      const db = await opened();
      try {
        return await new Promise((resolve, reject) => {
          const tx = db.transaction(STORE, mode);
          const store = tx.objectStore(STORE);
          let out;
          const request = work(store);
          if (request) request.onsuccess = () => { out = request.result; };
          tx.oncomplete = () => resolve(out);
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error || new Error("The push inbox could not be written."));
        });
      } finally {
        db.close();
      }
    };
    const api = {
      /** Keeps a push (what it said, and when). Resolves with the record. */
      async add(said, at) {
        const one = record(said, at === undefined ? Date.now() : at);
        await run("readwrite", (store) => store.put(one));
        const all = await api.list();
        const old = all.slice(KEEP);
        if (old.length) await run("readwrite", (store) => { for (const row of old) store.delete(row.id); });
        return one;
      },
      /** Every push, newest first. */
      async list() {
        return ((await run("readonly", (store) => store.getAll())) || []).sort((a, b) => b.at - a.at);
      },
      async get(id) {
        return (await run("readonly", (store) => store.get(id))) || null;
      },
      async update(id, patch) {
        const one = await api.get(id);
        if (!one) return null;
        const next = { ...one, ...patch };
        await run("readwrite", (store) => store.put(next));
        return next;
      },
      async remove(id) {
        await run("readwrite", (store) => store.delete(id));
      },
      /**
       * What the page's three calls on a notification mean for a push (it has no row in the project): read it, put it away or back, delete it.
       * Answers in the shape the project's own functions do, so the page can use the answer the same way.
       */
      async act(row, name, args) {
        const id = String(row.id).replace(/^push:/, "");
        const at = new Date().toISOString();
        if (name === "see") { await api.update(id, { seenAt: at }); return at; }
        if (name === "archive_notification") { const on = !args || args.p_on !== false; await api.update(id, { archivedAt: on ? at : "" }); return on ? at : null; }
        if (name === "delete_notification") { await api.remove(id); return true; }
        throw new Error("Not something a push on this phone can do.");
      },
    };
    return api;
  }

  return { DB, STORE, KEEP, NEAR, record, pair, asRow, mergeInto, inbox };
});
