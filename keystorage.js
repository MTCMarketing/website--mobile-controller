/* ===========================================================================
 *  Key storage: names, descriptions and keys kept on this device, each sealed with a password.   (MBC-016)
 *
 *  A person adds a name, an optional description and a key (an API key, a token, a secret) and chooses a password. The password is used
 *  to seal the key and is NEVER kept: not here, not in memory after the call, not anywhere else. Seeing the key again needs the password.
 *
 *  What is stored, per key, in key-storage.db (its own database: never synced, never uploaded; nothing here talks to a server):
 *    in the clear, so a list can be drawn and found by name:  id, name, description, dates
 *    sealed:  the key itself. A key is made from the password with PBKDF2-SHA-256 (600,000 rounds, a random 16-byte salt of its own),
 *             and the key is sealed with AES-256-GCM under it (a fresh random 12-byte IV, and the record's id as authenticated data, so
 *             a sealed key moved onto another record does not open). A wrong password, or any change to what was stored, fails to open:
 *             there is no way to tell the two apart, and no "hint".
 *
 *  What this protects against, and what it does not
 *    protects:  the key being read out of the database, a backup or an export of it, or a copy of it: it is ciphertext, and opening it
 *               takes the password and 600,000 rounds a guess. Script running in this page cannot open a key without the password.
 *    does NOT:  a weak password (that is the only thing between a copy of the database and the key; 8 characters is the least accepted,
 *               and a longer phrase is far better), a password typed while something is watching the keyboard or the page, or a key
 *               that is on the screen or in the clipboard: once shown it is as readable as any text. A lost password cannot be
 *               recovered; the key has to be added again.
 *
 *  The password can be changed (it needs the current one): the key is opened and sealed again under the new one, with a salt and IV of their own.
 *
 *  Other parts of the app find keys here by NAME: list() and find() return names and descriptions only, never a key; reveal() returns a
 *  key to a caller that has the password. Plain IndexedDB and WebCrypto: nothing here depends on Dexie, the plugin host or any plugin,
 *  so it is there whatever plugins are installed.
 * ======================================================================== */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.MCKeyStorage = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const STORE = "keys";
  const LIMITS = { name: 60, description: 200, secret: 4096, passwordMin: 8, passwordMax: 200 };
  const ITERATIONS = 600000;
  const ITERATIONS_MIN = 1000, ITERATIONS_MAX = 5000000;          // a stored record asking for more or less than this is not trusted
  const CONTROL = /[\u0000-\u001f\u007f]/;

  class KeyStorageError extends Error {
    constructor(code, message) {
      super(message);
      this.name = "KeyStorageError";
      this.code = code;
    }
  }

  const enc = new TextEncoder(), dec = new TextDecoder();
  const aadFor = (id) => enc.encode("mc-keystorage|v1|" + id);
  const available = () => typeof indexedDB !== "undefined" && typeof crypto !== "undefined" && !!crypto.subtle && typeof crypto.getRandomValues === "function";
  const randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n));
  const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  const nameKeyOf = (name) => name.toLocaleLowerCase();
  const isText = (v) => typeof v === "string";

  /** What a caller may see of a record: never the sealed key, its salt or its IV. */
  const publicOf = (r) => ({ id: r.id, name: r.name, description: r.description, createdAt: r.createdAt, updatedAt: r.updatedAt || r.createdAt });
  const base64 = (bytes) => {
    let text = "";
    for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode.apply(null, bytes.subarray(at, at + 8192));
    return btoa(text);
  };
  const sameBytes = (a, b) => a instanceof Uint8Array && b instanceof Uint8Array && a.length === b.length && a.every((byte, at) => byte === b[at]);
  const passwordRule = (password) => {
    if (!isText(password) || [...password].length < LIMITS.passwordMin || [...password].length > LIMITS.passwordMax) {
      throw new KeyStorageError("BAD_PASSWORD_RULE", "The password is " + LIMITS.passwordMin + " to " + LIMITS.passwordMax + " characters. It is not saved, and it cannot be recovered.");
    }
  };

  function check(options) {
    if (!available()) throw new KeyStorageError("UNAVAILABLE", "This browser cannot keep encrypted keys (it has no IndexedDB or no WebCrypto).");
    return options;
  }

  /**
   * @param options.dbName      the database (default key-storage.db)
   * @param options.iterations  PBKDF2 rounds for NEW keys (default 600,000; lowering it is for tests)
   */
  function create(options) {
    const dbName = (options && options.dbName) || "key-storage.db";
    const rounds = (options && options.iterations) || ITERATIONS;
    const listeners = new Set();
    const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel(dbName) : null;
    const heard = (event) => { for (const fn of listeners) { try { fn(event); } catch { /* a listener's problem is its own */ } } };
    if (channel) {
      channel.onmessage = (message) => heard(message.data);
      if (typeof channel.unref === "function") channel.unref();      // Node: an open channel must not keep a test run alive
    }
    const told = (event) => { heard(event); if (channel) { try { channel.postMessage(event); } catch { /* no other tab to tell */ } } };

    function open() {
      return new Promise((resolve, reject) => {
        const request = indexedDB.open(dbName, 1);
        request.onupgradeneeded = () => {
          const store = request.result.createObjectStore(STORE, { keyPath: "id" });
          store.createIndex("nameKey", "nameKey", { unique: true });
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error("The key storage could not be opened."));
        request.onblocked = () => reject(new Error("The key storage is busy."));
      });
    }

    /** One request in one transaction; resolves with its result once the transaction has committed. */
    async function run(mode, make) {
      const db = await open();
      return new Promise((resolve, reject) => {
        let request;
        const tx = db.transaction(STORE, mode);
        tx.oncomplete = () => { db.close(); resolve(request ? request.result : undefined); };
        tx.onabort = () => { db.close(); reject(tx.error || (request && request.error) || new Error("The key storage could not be written.")); };
        try { request = make(tx.objectStore(STORE)); } catch (error) { try { tx.abort(); } catch { /* already over */ } reject(error); }
      });
    }

    async function sealingKey(password, salt, iterations, usage) {
      const base = await crypto.subtle.importKey("raw", enc.encode(password.normalize("NFKC")), "PBKDF2", false, ["deriveKey"]);
      return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, base, { name: "AES-GCM", length: 256 }, false, [usage]);
    }

    function cleanName(name) {
      const text = isText(name) ? name.trim() : "";
      if (text === "" || text.length > LIMITS.name || CONTROL.test(text)) throw new KeyStorageError("BAD_NAME", "Give the key a name (up to " + LIMITS.name + " characters).");
      return text;
    }

    function recordFor(found) {
      if (!found) throw new KeyStorageError("NOT_FOUND", "There is no such key.");
      return found;
    }

    async function lookup(idOrName) {
      if (!isText(idOrName) || idOrName === "") throw new KeyStorageError("NOT_FOUND", "There is no such key.");
      const byId = await run("readonly", (store) => store.get(idOrName));
      if (byId) return byId;
      return recordFor(await run("readonly", (store) => store.index("nameKey").get(nameKeyOf(idOrName.trim()))));
    }

    const api = {
      available,
      limits: LIMITS,
      KeyStorageError,

      /** Seals a key under a password and keeps it. Resolves with what list() shows for it. */
      async add(input) {
        check();
        const spec = input || {};
        const name = cleanName(spec.name);
        const description = spec.description === undefined || spec.description === null ? "" : spec.description;
        if (!isText(description) || description.trim().length > LIMITS.description || CONTROL.test(description)) {
          throw new KeyStorageError("BAD_DESCRIPTION", "The description is text of up to " + LIMITS.description + " characters, on one line.");
        }
        const secret = isText(spec.secret) ? spec.secret.trim() : "";
        if (secret === "" || secret.length > LIMITS.secret) throw new KeyStorageError("BAD_KEY", "Enter the key (up to " + LIMITS.secret + " characters).");
        const password = spec.password;
        passwordRule(password);

        const id = hex(randomBytes(16));
        const salt = randomBytes(16), iv = randomBytes(12);
        const key = await sealingKey(password, salt, rounds, "encrypt");
        const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aadFor(id) }, key, enc.encode(secret)));
        const now = new Date().toISOString();
        const record = {
          id, name, nameKey: nameKeyOf(name), description: description.trim(), createdAt: now, updatedAt: now,
          version: 1, kdf: { name: "PBKDF2", hash: "SHA-256", iterations: rounds, salt }, iv, sealed,
        };
        try {
          await run("readwrite", (store) => store.add(record));
        } catch (error) {
          if (error && error.name === "ConstraintError") throw new KeyStorageError("DUPLICATE", "A key called " + name + " is already stored. Names are not case sensitive.");
          throw error;
        }
        const entry = publicOf(record);
        told({ type: "added", id });
        return entry;
      },

      /** Every key's id, name and description, by name. Never a key. */
      async list() {
        check();
        const rows = await run("readonly", (store) => store.getAll());
        return rows.map(publicOf).sort((a, b) => nameKeyOf(a.name).localeCompare(nameKeyOf(b.name)));
      },

      /** One key's id, name and description by its name (not case sensitive), or null. */
      async find(name) {
        check();
        if (!isText(name) || name.trim() === "") return null;
        const row = await run("readonly", (store) => store.index("nameKey").get(nameKeyOf(name.trim())));
        return row ? publicOf(row) : null;
      },

      /** The key itself, for whoever has the password. `idOrName` is an id from list() or a name. Fails the same way for a wrong password and for a changed record. */
      async reveal(idOrName, password) {
        check();
        const record = await lookup(idOrName);
        if (!isText(password) || password === "") throw new KeyStorageError("BAD_PASSWORD", "Enter the password.");
        const kdf = record.kdf || {};
        if (record.version !== 1 || kdf.name !== "PBKDF2" || kdf.hash !== "SHA-256" || !Number.isInteger(kdf.iterations) || kdf.iterations < ITERATIONS_MIN || kdf.iterations > ITERATIONS_MAX ||
            !(kdf.salt instanceof Uint8Array) || !(record.iv instanceof Uint8Array) || !(record.sealed instanceof Uint8Array)) {
          throw new KeyStorageError("DAMAGED", "This key was not stored in a form this version can open.");
        }
        const key = await sealingKey(password, kdf.salt, kdf.iterations, "decrypt");
        try {
          return dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: record.iv, additionalData: aadFor(record.id) }, key, record.sealed));
        } catch {
          throw new KeyStorageError("BAD_PASSWORD", "That password does not open this key.");
        }
      },

      /**
       * Everything that is stored about one key, for the person to read: its name and description, when it was last updated, how it is sealed, and the sealed
       * value itself (base64) with the salt and IV beside it. None of that opens the key without the password, and none of it is secret. Never the key.
       */
      async details(idOrName) {
        check();
        const record = await lookup(idOrName);
        const kdf = record.kdf || {};
        const bytes = (value) => (value instanceof Uint8Array ? base64(value) : "");
        return Object.assign(publicOf(record), {
          cipher: "AES-256-GCM",
          keyDerivation: kdf.name && kdf.hash ? kdf.name + "-" + kdf.hash : "",
          rounds: Number.isInteger(kdf.iterations) ? kdf.iterations : 0,
          sealed: bytes(record.sealed), salt: bytes(kdf.salt), iv: bytes(record.iv),
        });
      },

      /**
       * Seals the same key under a new password. Needs the current one (a wrong one changes nothing). The new seal has a salt and an IV of its own and the
       * rounds a new key gets today, and it is written only if the record is still the one that was opened, so two tabs cannot overwrite each other's change.
       */
      async changePassword(idOrName, current, next) {
        check();
        passwordRule(next);
        const record = await lookup(idOrName);
        const secret = await api.reveal(record.id, current);
        const salt = randomBytes(16), iv = randomBytes(12);
        const key = await sealingKey(next, salt, rounds, "encrypt");
        const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aadFor(record.id) }, key, enc.encode(secret)));
        const updated = Object.assign({}, record, { kdf: { name: "PBKDF2", hash: "SHA-256", iterations: rounds, salt }, iv, sealed, updatedAt: new Date().toISOString() });
        const db = await open();
        await new Promise((resolve, reject) => {
          const tx = db.transaction(STORE, "readwrite");
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onabort = () => { db.close(); reject(tx.error || new KeyStorageError("CHANGED", "This key was changed or removed while its password was being changed. Nothing was saved; try again.")); };
          const store = tx.objectStore(STORE);
          const read = store.get(record.id);
          read.onsuccess = () => { if (!read.result || !sameBytes(read.result.sealed, record.sealed)) tx.abort(); else store.put(updated); };
        });
        const entry = publicOf(updated);
        told({ type: "changed", id: record.id });
        return entry;
      },

      /** Forgets a key for good. Resolves true when there was one. */
      async remove(idOrName) {
        check();
        let record;
        try { record = await lookup(idOrName); } catch (error) { if (error.code === "NOT_FOUND") return false; throw error; }
        await run("readwrite", (store) => store.delete(record.id));
        told({ type: "removed", id: record.id });
        return true;
      },

      /** Calls fn({ type: "added" | "removed" | "changed", id }) when a key is added, removed or given a new password, here or in another tab. Returns the function that stops it. */
      onChange(fn) {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    };
    return api;
  }

  const shared = create();
  return Object.assign(shared, { create, ITERATIONS });
});
