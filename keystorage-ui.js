/* ===========================================================================
 *  Key storage, on screen and for the rest of the app.   (MBC-016)
 *
 *  Settings -> Data -> Key storage: the keys by name (the description under it), each a button. Pressing one asks for its password
 *  and then shows the key with a Copy button. "Add a key" takes a name, a description, the key and a password (twice).
 *  The engine is keystorage.js; this file only draws it and offers it to the other screens.
 *
 *  Other screens and sub-apps find keys here by NAME through window.MBCKeys (never by reaching into key-storage.db):
 *
 *    await MBCKeys.list()                    every key's { id, name, description, createdAt }: names, never a key
 *    await MBCKeys.find("Stripe")            one of those by name (not case sensitive), or null
 *    await MBCKeys.get("Stripe", "to charge a card")
 *                                            asks the person for the password in the app's own prompt (the second argument says what
 *                                            the key is for) and resolves with the key, or null if they cancel. Nothing is shown.
 *    await MBCKeys.reveal("Stripe", password)  the key, for a caller that already has the password
 *    MBCKeys.onChange(fn)                    fn({ type: "added" | "removed", id }); returns the function that stops it
 *
 *  Text typed into a field, or kept in the list, is only ever set as text, never as markup. The password fields are cleared as soon as
 *  they are used, and a key that is on the screen is wiped from it when the prompt closes, and when the app goes to the background.
 * ======================================================================== */
(function () {
  "use strict";
  const store = window.MCKeyStorage;
  const box = document.getElementById("key-storage-box");
  if (!store || !box) return;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function field(label, input) {
    const wrap = el("label");
    wrap.append(el("span", "", label), input);
    return wrap;
  }
  function input(type, attrs) {
    const node = el(type === "textarea" ? "textarea" : "input");
    if (type !== "textarea") node.type = type;
    // A secret is typed once: no autofill, no spell check, no capital letter at the start, and no password manager offered to remember it.
    Object.assign(node, { autocomplete: "off", spellcheck: false, autocapitalize: "off", autocorrect: "off" });
    for (const [key, value] of Object.entries(attrs || {})) node.setAttribute(key, value);
    return node;
  }
  const say = (node, text, tone) => { node.textContent = text; node.classList.toggle("bad", tone === "bad"); node.classList.toggle("ok", tone === "ok"); };
  const words = (error) => (error && error.name === "KeyStorageError" ? error.message : "That did not work: " + (error && error.message ? error.message : error));

  /* ── the card ─────────────────────────────────────────────────────── */
  const card = el("div", "card");
  card.id = "key-card";
  const list = el("ul", "key-list");
  list.setAttribute("aria-label", "Stored keys");
  const said = el("p", "said");
  said.setAttribute("role", "status");
  const add = el("details", "more");
  card.append(
    el("h2", "", "Key storage"),
    el("p", "said", "Keys kept on this phone, each sealed with a password you choose. The password is never saved: if it is lost, the key cannot be recovered, and has to be added again."),
    list, said, add,
  );
  box.append(card);

  let showing = null;       // the prompt that is open, so it can be closed

  async function draw() {
    let keys;
    try { keys = await store.list(); } catch (error) { list.replaceChildren(); say(said, words(error), "bad"); return; }
    list.replaceChildren();
    if (keys.length === 0) list.append(el("li", "key-none", "No keys are stored yet."));
    for (const entry of keys) {
      const item = el("li");
      const press = el("button", "flat key-row");
      press.type = "button";
      press.append(el("b", "", entry.name));
      if (entry.description) press.append(el("span", "", entry.description));
      press.setAttribute("aria-label", "Open " + entry.name + (entry.description ? ", " + entry.description : ""));
      press.addEventListener("click", () => { void openPrompt(entry, "show"); });
      item.append(press);
      list.append(item);
    }
  }

  /* ── the prompt: the password, then (for a person) the key with a Copy button ───────────── */
  /**
   * mode "show": ends with the key on screen, to read and copy. mode "get": ends by handing the key to the caller, nothing shown.
   * Resolves with the key (mode "get") or null when cancelled; in mode "show" it resolves when the prompt is closed.
   */
  function openPrompt(entry, mode, reason) {
    if (showing) showing(null);
    return new Promise((resolve) => {
      const dialog = el("dialog", "key-dialog");
      dialog.setAttribute("aria-label", entry.name);
      const pass = input("password", { "aria-label": "Password for " + entry.name, "data-1p-ignore": "", "data-lpignore": "true" });
      const note = el("p", "said");
      note.setAttribute("role", "status");
      const shown = input("textarea", { readonly: "", rows: "3", "aria-label": "The key" });
      shown.classList.add("key-shown");
      let finished = false;

      const finish = (value) => {
        if (finished) return;
        finished = true;
        pass.value = "";
        shown.value = "";                                   // what was on the screen does not stay in the page
        showing = null;
        try { dialog.close(); } catch { /* not open */ }
        dialog.remove();
        resolve(value);
      };
      showing = finish;
      dialog.addEventListener("cancel", (event) => { event.preventDefault(); finish(null); });
      dialog.addEventListener("click", (event) => { if (event.target === dialog) finish(null); });      // a press on the dim area around it

      const head = [el("h3", "", entry.name)];
      if (entry.description) head.push(el("p", "key-desc", entry.description));
      if (reason) head.push(el("p", "key-desc", "Needed " + String(reason).slice(0, 120)));

      const remove = el("button", "flat danger key-delete", "Delete this key…");
      remove.type = "button";
      const ask = el("div", "ask hidden");
      ask.setAttribute("role", "alertdialog");
      ask.append(el("p", "", "Delete " + entry.name + "? It cannot be undone, and the key is gone with it."));
      const sure = el("div", "row");
      const yes = el("button", "danger", "Yes, delete");
      const keep = el("button", "flat", "Keep it");
      yes.type = keep.type = "button";
      sure.append(yes, keep);
      ask.append(sure);
      remove.addEventListener("click", () => { ask.classList.remove("hidden"); remove.classList.add("hidden"); });
      keep.addEventListener("click", () => { ask.classList.add("hidden"); remove.classList.remove("hidden"); });
      yes.addEventListener("click", async () => {
        yes.disabled = true;
        try { await store.remove(entry.id); finish(null); void draw(); }
        catch (error) { yes.disabled = false; say(note, words(error), "bad"); }
      });

      /* the password */
      const open = el("button", "", mode === "get" ? "Use key" : "Show key");
      const cancel = el("button", "flat", "Cancel");
      open.type = cancel.type = "button";
      cancel.addEventListener("click", () => finish(null));
      const unlock = async () => {
        if (pass.value === "") { say(note, "Enter the password.", "bad"); pass.focus(); return; }
        open.disabled = true;
        say(note, "Opening…");
        let key;
        try { key = await store.reveal(entry.id, pass.value); }
        catch (error) {
          open.disabled = false;
          say(note, error && error.code === "BAD_PASSWORD" ? "That password is not right." : words(error), "bad");
          pass.select();
          return;
        }
        pass.value = "";
        if (mode === "get") { finish(key); return; }
        // the key, with Copy
        shown.value = key;
        const copy = el("button", "", "Copy to clipboard");
        const close = el("button", "flat", "Close");
        copy.type = close.type = "button";
        close.addEventListener("click", () => finish(null));
        copy.addEventListener("click", async () => {
          const ok = await copyText(shown);
          copy.textContent = ok ? "Copied" : "Copy to clipboard";
          say(note, ok ? "Copied. It stays in the clipboard until something else is copied." : "This phone would not copy it. Press and hold the key above, then choose Copy.", ok ? "ok" : "bad");
          if (ok) window.setTimeout(() => { copy.textContent = "Copy to clipboard"; }, 2500);
        });
        pass.closest("label").replaceWith(shown);
        actions.replaceChildren(copy, close);
        say(note, "");
        shown.focus();
        shown.select();
      };
      open.addEventListener("click", () => { void unlock(); });
      pass.addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); void unlock(); } });
      const actions = el("div", "row");
      actions.append(open, cancel);

      dialog.append(...head, field("Password", pass), note, actions, remove, ask);
      document.body.append(dialog);
      if (typeof dialog.showModal === "function") dialog.showModal(); else dialog.setAttribute("open", "");
      pass.focus();
    });
  }

  /** Copies what is in a field. The clipboard API where it is allowed; otherwise the old way, from the selection. */
  async function copyText(field) {
    const text = field.value;
    // A browser that is waiting on a permission prompt can leave this pending for good: give it a moment, then try the selection.
    try { await Promise.race([navigator.clipboard.writeText(text), new Promise((resolve, reject) => window.setTimeout(reject, 1500))]); return true; } catch { /* not allowed here: try the selection */ }
    try { field.focus(); field.select(); field.setSelectionRange(0, text.length); return document.execCommand("copy"); } catch { return false; }
  }

  // The app going to the background (the phone locked, another app opened) puts a shown key away.
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && showing) showing(null); });

  /* ── adding a key ─────────────────────────────────────────────────── */
  add.append(el("summary", "", "Add a key"));
  const nameIn = input("text", { maxlength: String(store.limits.name), "aria-label": "Name" });
  const descIn = input("text", { maxlength: String(store.limits.description), "aria-label": "Description (optional)" });
  const keyIn = input("textarea", { rows: "3", maxlength: String(store.limits.secret), "aria-label": "The key" });
  const passIn = input("password", { maxlength: String(store.limits.passwordMax), "aria-label": "Password", "data-1p-ignore": "", "data-lpignore": "true" });
  const againIn = input("password", { maxlength: String(store.limits.passwordMax), "aria-label": "Password again", "data-1p-ignore": "", "data-lpignore": "true" });
  const saveSaid = el("p", "said");
  saveSaid.setAttribute("role", "status");
  const save = el("button", "", "Save key");
  save.type = "button";
  add.append(
    field("Name", nameIn),
    field("Description (optional)", descIn),
    field("Key", keyIn),
    field("Password (used to seal the key, not saved)", passIn),
    field("Password again", againIn),
    save, saveSaid,
  );
  save.addEventListener("click", async () => {
    if (passIn.value !== againIn.value) { say(saveSaid, "The two passwords are not the same.", "bad"); againIn.focus(); return; }
    save.disabled = true;
    say(saveSaid, "Sealing…");
    try {
      const entry = await store.add({ name: nameIn.value, description: descIn.value, secret: keyIn.value, password: passIn.value });
      nameIn.value = descIn.value = keyIn.value = passIn.value = againIn.value = "";
      say(saveSaid, "Saved " + entry.name + ". Remember the password: it is not saved anywhere.", "ok");
      await draw();
    } catch (error) {
      say(saveSaid, words(error), "bad");
    } finally { save.disabled = false; }
  });

  /* ── for the rest of the app ──────────────────────────────────────── */
  async function entryOf(nameOrId) {
    const byName = await store.find(nameOrId);
    if (byName) return byName;
    const byId = (await store.list()).find((one) => one.id === nameOrId);
    if (!byId) throw new Error("No key is stored under the name " + String(nameOrId).slice(0, 60) + ". Add it in Settings, Data, Key storage.");
    return byId;
  }
  window.MBCKeys = Object.freeze({
    list: () => store.list(),
    find: (name) => store.find(name),
    get: async (nameOrId, reason) => openPrompt(await entryOf(nameOrId), "get", reason),
    reveal: (idOrName, password) => store.reveal(idOrName, password),
    onChange: (fn) => store.onChange(fn),
  });

  store.onChange(() => { void draw(); });
  const fold = document.getElementById("data-fold");
  if (fold) fold.addEventListener("toggle", () => { if (fold.open) void draw(); });
  void draw();
})();
