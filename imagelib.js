/* ===========================================================================
 *  The image library: pictures kept on this phone, with a name, tags and a published state.   (Nate's MBC-29, Prototype -> Images)
 *
 *  Each picture is a record in IndexedDB (its own database, never synced, never uploaded): the picture itself (already cropped and no bigger than a website needs), a small
 *  thumbnail for the grid, and what somebody says about it -- a name, a description (the alt text a website wants), tags -- and whether it is PUBLISHED. Copies are records of
 *  their own, pointing back at the one they came from.
 *
 *  "Published" is a state here, set and cleared and listed; nothing is sent to a website from this file. Where published pictures go is the next step.
 *
 *  Plain IndexedDB, no dependencies: the same code is tested in Node. Searching, tag handling and naming are plain functions.
 * ======================================================================== */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.MCImages = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const STORE = "images";
  const LIMITS = { name: 80, alt: 300, tag: 30, tags: 20 };

  class ImageError extends Error {
    constructor(code, message) { super(message); this.name = "ImageError"; this.code = code; }
  }

  const available = () => typeof indexedDB !== "undefined";
  const clean = (value, max) => String(value === undefined || value === null ? "" : value).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
  const newId = () => (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : Array.from({ length: 16 }, () => Math.floor(Math.random() * 256).toString(16).padStart(2, "0")).join(""));

  /** Tags from a list or from text separated by commas or line breaks: lower case, trimmed, no empties, no repeats, a few of them. */
  function cleanTags(input) {
    const raw = Array.isArray(input) ? input : typeof input === "string" ? input.split(/[,\n]/) : [];
    const out = [];
    for (const one of raw) {
      const tag = clean(one, LIMITS.tag).toLowerCase().replace(/^#+/, "");
      if (tag && !out.includes(tag)) out.push(tag);
    }
    return out.slice(0, LIMITS.tags);
  }

  /** A file's name without its extension: "IMG_1234.HEIC" -> "IMG_1234". */
  const baseName = (file) => clean(String(file || "").replace(/\.[A-Za-z0-9]{1,5}$/, ""), LIMITS.name) || "Image";

  /** `name`, or `name 2`, `name 3` ... when another picture already has it (not case sensitive). */
  function uniqueName(name, items) {
    const taken = new Set((items || []).map((one) => one.name.toLowerCase()));
    const base = clean(name, LIMITS.name - 4) || "Image";
    if (!taken.has(base.toLowerCase())) return base;
    for (let n = 2; n < 10000; n += 1) if (!taken.has((base + " " + n).toLowerCase())) return base + " " + n;
    return base;
  }

  /** "2.4 MB", "310 KB". */
  function humanSize(bytes) {
    const n = Number(bytes) || 0;
    return n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
  }

  /**
   * The pictures that match what was typed and the filters. Every word typed must be in the name, the description or a tag (not case sensitive, in any order).
   * @param opts { published: "all" | "yes" | "no", tag: "" | a tag }
   */
  function search(items, query, opts) {
    const o = opts || {};
    const words = clean(query, 200).toLowerCase().split(" ").filter(Boolean);
    return (Array.isArray(items) ? items : []).filter((one) => {
      if (o.published === "yes" && !one.published) return false;
      if (o.published === "no" && one.published) return false;
      if (o.tag && !one.tags.includes(o.tag)) return false;
      const text = (one.name + " " + one.alt + " " + one.tags.join(" ")).toLowerCase();
      return words.every((word) => text.includes(word));
    }).sort((a, b) => (b.createdAt < a.createdAt ? -1 : b.createdAt > a.createdAt ? 1 : 0));
  }

  /** Every tag in use with how many pictures have it, most used first. */
  function tagsIn(items) {
    const counts = new Map();
    for (const one of Array.isArray(items) ? items : []) for (const tag of one.tags) counts.set(tag, (counts.get(tag) || 0) + 1);
    return [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || (a.tag < b.tag ? -1 : 1));
  }

  /**
   * @param options.dbName  the database (default prototype-images.db)
   * @param options.now     a function giving the time in ms (for tests)
   */
  function create(options) {
    const dbName = (options && options.dbName) || "prototype-images.db";
    const now = (options && options.now) || (() => Date.now());
    const stamp = () => new Date(now()).toISOString();
    const listeners = new Set();
    const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel(dbName) : null;
    const heard = (event) => { for (const fn of listeners) { try { fn(event); } catch { /* a listener's problem is its own */ } } };
    if (channel) { channel.onmessage = (message) => heard(message.data); if (typeof channel.unref === "function") channel.unref(); }
    const told = (event) => { heard(event); if (channel) { try { channel.postMessage(event); } catch { /* nobody else is listening */ } } };

    function open() {
      if (!available()) return Promise.reject(new ImageError("UNAVAILABLE", "This browser cannot keep pictures (it has no IndexedDB)."));
      return new Promise((resolve, reject) => {
        const request = indexedDB.open(dbName, 1);
        request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error("The pictures could not be opened."));
        request.onblocked = () => reject(new Error("The pictures are busy."));
      });
    }

    /** Runs `work(store)` in one transaction; resolves with its request's result once the transaction has committed. */
    async function run(mode, work) {
      const db = await open();
      return new Promise((resolve, reject) => {
        let result;
        const tx = db.transaction(STORE, mode);
        tx.oncomplete = () => { db.close(); resolve(result && "result" in result ? result.result : result); };
        tx.onabort = () => { db.close(); reject(tx.error || new Error("The pictures could not be saved (the phone may be out of room).")); };
        try { result = work(tx.objectStore(STORE)); } catch (error) { try { tx.abort(); } catch { /* over */ } reject(error); }
      });
    }

    const read = (id) => run("readonly", (store) => store.get(id));
    const need = async (id) => { const found = await read(id); if (!found) throw new ImageError("NOT_FOUND", "That picture is not there any more."); return found; };
    const put = (record) => run("readwrite", (store) => store.put(record));
    const sizeOf = (blob) => (blob && typeof blob.size === "number" ? blob.size : 0);

    return {
      available, limits: LIMITS, ImageError,

      /** Keeps a new picture (unpublished). `blob` is the picture, `thumb` a small copy for the grid. Resolves with the record. */
      async add(input) {
        const spec = input || {};
        if (!spec.blob || typeof spec.blob.size !== "number" || spec.blob.size === 0) throw new ImageError("NO_PICTURE", "There is no picture to keep.");
        const all = await this.list();
        const at = stamp();
        const record = {
          id: newId(), name: uniqueName(spec.name || "Image", all), alt: clean(spec.alt, LIMITS.alt), tags: cleanTags(spec.tags),
          published: false, publishedAt: "", createdAt: at, updatedAt: at, width: Math.max(0, Math.floor(Number(spec.width) || 0)), height: Math.max(0, Math.floor(Number(spec.height) || 0)),
          size: sizeOf(spec.blob), type: clean(spec.type || spec.blob.type || "image/jpeg", 40), copyOf: spec.copyOf ? String(spec.copyOf) : "", blob: spec.blob, thumb: spec.thumb || spec.blob,
        };
        await put(record);
        told({ type: "changed" });
        return record;
      },

      /** Every picture, newest first. */
      async list() {
        const rows = await run("readonly", (store) => store.getAll());
        return rows.sort((a, b) => (b.createdAt < a.createdAt ? -1 : b.createdAt > a.createdAt ? 1 : 0));
      },

      get: need,

      /** Changes the name, description and/or tags. A name another picture has gets a number after it. */
      async update(id, patch) {
        const record = await need(id);
        const p = patch || {};
        if (p.name !== undefined) {
          const wanted = clean(p.name, LIMITS.name);
          if (!wanted) throw new ImageError("BAD_NAME", "Give the picture a name.");
          if (wanted.toLowerCase() !== record.name.toLowerCase()) record.name = uniqueName(wanted, (await this.list()).filter((one) => one.id !== id));
          else record.name = wanted;
        }
        if (p.alt !== undefined) record.alt = clean(p.alt, LIMITS.alt);
        if (p.tags !== undefined) record.tags = cleanTags(p.tags);
        record.updatedAt = stamp();
        await put(record);
        told({ type: "changed" });
        return record;
      },

      /** Publishes or unpublishes each of these (an id or a list of ids). Resolves with how many changed. */
      async setPublished(ids, on) {
        let changed = 0;
        for (const id of [].concat(ids)) {
          const record = await read(id);
          if (!record || record.published === !!on) continue;
          record.published = !!on;
          record.publishedAt = on ? stamp() : "";
          record.updatedAt = stamp();
          await put(record);
          changed += 1;
        }
        if (changed) told({ type: "changed" });
        return changed;
      },

      /** Puts a new picture in the place of this one (a crop): the same name, tags and state, a new size and thumbnail. */
      async replace(id, input) {
        const record = await need(id);
        const spec = input || {};
        if (!spec.blob || !(spec.blob.size > 0)) throw new ImageError("NO_PICTURE", "There is no picture to keep.");
        Object.assign(record, { blob: spec.blob, thumb: spec.thumb || spec.blob, width: Math.floor(Number(spec.width) || record.width), height: Math.floor(Number(spec.height) || record.height), size: sizeOf(spec.blob), type: clean(spec.type || spec.blob.type || record.type, 40), updatedAt: stamp() });
        await put(record);
        told({ type: "changed" });
        return record;
      },

      /** A copy of this picture: its own record, named "<name> copy", with the same tags and description, not published, and pointing back at the original. */
      async copy(id) {
        const original = await need(id);
        const all = await this.list();
        const copy = await this.add({ name: uniqueName(original.name + " copy", all), alt: original.alt, tags: original.tags, width: original.width, height: original.height, type: original.type, blob: original.blob, thumb: original.thumb, copyOf: original.id });
        return copy;
      },

      /** Forgets these pictures for good (an id or a list). Resolves with how many were there. */
      async remove(ids) {
        let gone = 0;
        for (const id of [].concat(ids)) {
          if (await read(id)) { await run("readwrite", (store) => store.delete(id)); gone += 1; }
        }
        if (gone) told({ type: "changed" });
        return gone;
      },

      /** Calls fn({ type: "changed" }) when pictures are added, changed or removed, here or in another tab. Returns the function that stops it. */
      onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    };
  }

  const shared = create();
  return Object.assign(shared, { create, cleanTags, baseName, uniqueName, humanSize, search, tagsIn });
});
