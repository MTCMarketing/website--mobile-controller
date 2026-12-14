/* ===========================================================================
 *  The sign-in session, kept encrypted on this device.   (security)
 *
 *  The access token and refresh token are real credentials. They used to sit in localStorage in the clear. They are now sealed:
 *  AES-256-GCM under a key made on this device and stored in IndexedDB as a NON-EXTRACTABLE CryptoKey (the browser will use it, but
 *  will not give its bytes to any script), with a fresh IV for every write. Plain IndexedDB and WebCrypto only: nothing here depends on
 *  Dexie, on the plugin host or on the Security plugin, so signing in never waits for, or depends on, any plugin.
 *
 *  What this protects against, and what it does not
 *    protects:  the session being read out of storage as text (a localStorage viewer, a profile or backup export, a screenshot of
 *               developer tools), and a copied blob being opened anywhere without the key.
 *    does NOT:  script running in this page (a bug in the app, a malicious plugin): it can ask the browser to decrypt with the same key,
 *               just as the app does. And whoever can copy this browser's whole profile can copy the key handle with it. The key is
 *               not protected by a password, on purpose: the app must start without asking for one.
 *
 *  No fallback to plain storage: if IndexedDB or WebCrypto is not there (or fails), available() is false / the calls throw, and the
 *  app keeps the session in memory for that page only and says so. Nothing is ever written in the clear instead.
 * ======================================================================== */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.MCSession = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const DB = "session.db", STORE = "vault", KEY = "device-key", RECORD = "session";
  const AAD = new TextEncoder().encode("mc-session|v1");

  const available = () => typeof indexedDB !== "undefined" && typeof crypto !== "undefined" && !!crypto.subtle && typeof crypto.getRandomValues === "function";

  function open() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("The encrypted store could not be opened."));
      request.onblocked = () => reject(new Error("The encrypted store is busy."));
    });
  }

  /** Runs `work(store)` in one transaction and resolves with what it returns once the transaction has committed. */
  async function transact(mode, work) {
    const db = await open();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        let result;
        try { result = work(tx.objectStore(STORE)); } catch (error) { reject(error); return; }
        tx.oncomplete = () => resolve(result && "result" in result ? result.result : undefined);
        tx.onerror = () => reject(tx.error || new Error("The encrypted store failed."));
        tx.onabort = () => reject(tx.error || new Error("The encrypted store was stopped."));
      });
    } finally { db.close(); }
  }

  const get = (name) => transact("readonly", (store) => store.get(name));
  const put = (name, value) => transact("readwrite", (store) => store.put(value, name));

  /** The device key: made once, never exportable. */
  async function deviceKey(create) {
    const kept = await get(KEY);
    if (kept) return kept;
    if (!create) return null;
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    await put(KEY, key);
    return (await get(KEY)) || key;
  }

  /** Seals { token, refresh, who } and keeps it. Throws if it cannot be kept (the caller then holds it in memory only). */
  async function save(session) {
    if (!session || typeof session.token !== "string" || !session.token) throw new Error("There is no session to keep.");
    const key = await deviceKey(true);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const plain = new TextEncoder().encode(JSON.stringify({ token: session.token, refresh: session.refresh || "", who: session.who || "" }));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, tagLength: 128, additionalData: AAD }, key, plain));
    plain.fill(0);
    await put(RECORD, { v: 1, iv, ct });
    return true;
  }

  /**
   * The kept session, or null if there is none. A record that cannot be opened (altered, or its key gone) is removed and reported
   * as `problem: "unreadable"`: the person simply signs in again. Throws if the store itself cannot be read.
   */
  async function load() {
    const record = await get(RECORD);
    if (!record) return { session: null, problem: "" };
    const key = await deviceKey(false);
    try {
      if (!key || !record.iv || !record.ct) throw new Error("incomplete");
      const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: record.iv, tagLength: 128, additionalData: AAD }, key, record.ct));
      const session = JSON.parse(new TextDecoder().decode(plain));
      plain.fill(0);
      if (!session || typeof session.token !== "string" || !session.token) throw new Error("empty");
      return { session: { token: session.token, refresh: String(session.refresh || ""), who: String(session.who || "") }, problem: "" };
    } catch (error) {
      await clear();
      return { session: null, problem: "unreadable" };
    }
  }

  /** Removes the sealed session AND the device key: signing out leaves nothing behind. */
  async function clear() {
    await transact("readwrite", (store) => store.clear());
  }

  return { available, save, load, clear };
});
