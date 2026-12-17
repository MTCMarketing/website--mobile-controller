/* ===========================================================================
 *  Key Manager, on screen and for the rest of the app.   (MBC-016, MBC-016(b))
 *
 *  Settings -> Key Manager. Three things: the list of keys (a name, and its description under it), add a key, remove a key.
 *  Pressing a key in the list opens what is known about it:
 *    - its name and description
 *    - when it was last updated
 *    - the encryption used, and a description in words of how the key is secured
 *    - the stored value, as it is kept on this phone (encrypted), to read for peace of mind
 *    - Show key: the password, then the key with a Copy button
 *    - Change password: the current one, then a new one (twice)
 *    - Remove key
 *  The engine is keystorage.js; this file only draws it and offers it to the other screens.
 *
 *  Other screens and sub-apps find keys here by NAME through window.MBCKeys (never by reaching into key-storage.db):
 *
 *    await MBCKeys.list()                    every key's { id, name, description, createdAt, updatedAt }: names, never a key
 *    await MBCKeys.find("Stripe")            one of those by name (not case sensitive), or null
 *    await MBCKeys.get("Stripe", "to charge a card")
 *                                            asks the person for the password in the app's own prompt (the second argument says what
 *                                            the key is for) and resolves with the key, or null if they cancel. Nothing is shown.
 *    await MBCKeys.reveal("Stripe", password)  the key, for a caller that already has the password
 *    MBCKeys.onChange(fn)                    fn({ type: "added" | "removed" | "changed", id }); returns the function that stops it
 *
 *  Text typed into a field, or kept in the list, is only ever set as text, never as markup. The password fields are cleared as soon as
 *  they are used, and a key that is on the screen is wiped from it when it is hidden, when the view is left, and when the app goes to the background.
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
  const passwordInput = (label) => input("password", { maxlength: String(store.limits.passwordMax), "aria-label": label, "data-1p-ignore": "", "data-lpignore": "true" });
  const buttonOf = (label, className) => { const b = el("button", className || "", label); b.type = "button"; return b; };
  const say = (node, text, tone) => { node.textContent = text; node.classList.toggle("bad", tone === "bad"); node.classList.toggle("ok", tone === "ok"); };
  const status = () => { const p = el("p", "said"); p.setAttribute("role", "status"); return p; };
  const words = (error) => (error && error.name === "KeyStorageError" ? error.message : "That did not work: " + (error && error.message ? error.message : error));

  /** A date in the timezone Settings is set to (the device's, unless one was chosen). */
  function dateText(iso) {
    const date = new Date(iso);
    if (!iso || Number.isNaN(date.getTime())) return "unknown";
    const options = { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" };
    try { return date.toLocaleString([], Object.assign(options, typeof window.mbcTimeZone === "function" ? { timeZone: window.mbcTimeZone() } : {})); }
    catch { return date.toLocaleString([], options); }
  }

  /** What a key's lock is, in words. Everything in it is true of how keystorage.js seals a key. */
  function securedBy(info) {
    return "The key is locked with " + info.cipher + " encryption. The lock's own key is made from your password with " + info.keyDerivation + " (" + info.rounds.toLocaleString("en-US") +
      " rounds, and a random salt of its own), so the password itself is never stored. No key file (such as a PEM file) is involved: the password alone opens it, and without it the stored value below cannot be read, here or anywhere else.";
  }

  /* ── the card: a list, or one key ─────────────────────────────────── */
  const card = el("div", "card");
  card.id = "key-card";
  box.append(card);

  let busy = 0;             // this tab is adding, removing or changing a key and will draw the result itself
  const quietly = async (work) => { busy += 1; try { return await work(); } finally { busy -= 1; } };
  let current = null;       // what is on the screen that has to be wiped: a key that is shown, and the fields around it
  const wipe = () => { if (current) { current(); current = null; } };

  const SAFE = "Keys kept on this phone, each sealed with a password you choose. The password is never saved: if it is lost, the key cannot be recovered, and has to be added again.";

  async function drawList() {
    wipe();
    const list = el("ul", "key-list");
    list.setAttribute("aria-label", "Keys");
    const said = status();
    let keys = [];
    try { keys = await store.list(); } catch (error) { say(said, words(error), "bad"); }
    if (keys.length === 0) list.append(el("li", "key-none", "No keys are stored yet."));
    for (const entry of keys) {
      const item = el("li");
      const press = buttonOf("", "flat key-row");
      press.append(el("b", "", entry.name));
      if (entry.description) press.append(el("span", "", entry.description));
      press.setAttribute("aria-label", "Open " + entry.name + (entry.description ? ", " + entry.description : ""));
      press.addEventListener("click", () => { void drawKey(entry.id); });
      item.append(press);
      list.append(item);
    }
    card.replaceChildren(el("p", "said", SAFE), list, said, addForm());
  }

  /* ── adding a key ─────────────────────────────────────────────────── */
  function addForm() {
    const add = el("details", "more");
    add.append(el("summary", "", "Add a key"));
    const nameIn = input("text", { maxlength: String(store.limits.name), "aria-label": "Name" });
    const descIn = input("text", { maxlength: String(store.limits.description), "aria-label": "Description (optional)" });
    const keyIn = input("textarea", { rows: "3", maxlength: String(store.limits.secret), "aria-label": "The key" });
    const passIn = passwordInput("Password");
    const againIn = passwordInput("Password again");
    const saveSaid = status();
    const save = buttonOf("Save key");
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
        await quietly(async () => {
          const entry = await store.add({ name: nameIn.value, description: descIn.value, secret: keyIn.value, password: passIn.value });
          nameIn.value = descIn.value = keyIn.value = passIn.value = againIn.value = "";
          await drawList();
          const said = card.querySelector(".key-list + .said");
          if (said) say(said, "Saved " + entry.name + ". Remember the password: it is not saved anywhere.", "ok");
        });
      } catch (error) {
        say(saveSaid, words(error), "bad");
        save.disabled = false;
      }
    });
    return add;
  }

  /* ── one key ──────────────────────────────────────────────────────── */
  async function drawKey(id) {
    wipe();
    let info;
    try { info = await store.details(id); } catch (error) { await drawList(); return; }

    const back = buttonOf("← All keys", "flat");
    back.addEventListener("click", () => { void drawList(); });
    const facts = el("dl", "key-facts");
    const fact = (label, value) => facts.append(el("dt", "", label), el("dd", "", value));
    fact("Description", info.description || "none");
    fact("Last updated", dateText(info.updatedAt));
    fact("Encryption", info.cipher + ", password protected (key made with " + info.keyDerivation + ")");
    fact("How it is secured", securedBy(info));

    const stored = input("textarea", { readonly: "", rows: "4", "aria-label": "The stored value, encrypted" });
    stored.classList.add("key-shown");
    stored.value = info.sealed;
    stored.addEventListener("focus", () => stored.select());
    const storedNote = el("p", "said", "This is what is kept on this phone for the key: its encrypted form. Without the password it cannot be turned back into the key.");

    /* show the key */
    const showBox = el("div", "key-part");
    const pass = passwordInput("Password to show the key");
    const showSaid = status();
    const shown = input("textarea", { readonly: "", rows: "3", "aria-label": "The key" });
    shown.classList.add("key-shown");
    const open = buttonOf("Show key");
    const unlock = async () => {
      if (pass.value === "") { say(showSaid, "Enter the password.", "bad"); pass.focus(); return; }
      open.disabled = true;
      say(showSaid, "Opening…");
      try { shown.value = await store.reveal(info.id, pass.value); }
      catch (error) {
        open.disabled = false;
        say(showSaid, error && error.code === "BAD_PASSWORD" ? "That password is not right." : words(error), "bad");
        pass.select();
        return;
      }
      pass.value = "";
      const copy = buttonOf("Copy to clipboard");
      const hide = buttonOf("Hide key", "flat");
      hide.addEventListener("click", () => { shown.value = ""; open.disabled = false; showBox.replaceChildren(...askPassword()); });
      copy.addEventListener("click", async () => {
        const ok = await copyText(shown);
        copy.textContent = ok ? "Copied" : "Copy to clipboard";
        say(showSaid, ok ? "Copied. It stays in the clipboard until something else is copied." : "This phone would not copy it. Press and hold the key above, then choose Copy.", ok ? "ok" : "bad");
        if (ok) window.setTimeout(() => { copy.textContent = "Copy to clipboard"; }, 2500);
      });
      const row = el("div", "row");
      row.append(copy, hide);
      showBox.replaceChildren(el("h3", "", "The key"), shown, row, showSaid);
      say(showSaid, "");
      shown.focus();
      shown.select();
    };
    open.addEventListener("click", () => { void unlock(); });
    pass.addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); void unlock(); } });
    const askPassword = () => { say(showSaid, ""); return [el("h3", "", "Show the key"), field("Password", pass), open, showSaid]; };
    showBox.append(...askPassword());

    /* change the password */
    const change = el("details", "more");
    change.append(el("summary", "", "Change password"));
    const oldIn = passwordInput("Current password");
    const newIn = passwordInput("New password");
    const againIn = passwordInput("New password again");
    const changeSaid = status();
    const apply = buttonOf("Change password");
    change.append(
      field("Current password", oldIn), field("New password (not saved)", newIn), field("New password again", againIn),
      apply, changeSaid,
    );
    apply.addEventListener("click", async () => {
      if (newIn.value !== againIn.value) { say(changeSaid, "The two new passwords are not the same.", "bad"); againIn.focus(); return; }
      apply.disabled = true;
      say(changeSaid, "Sealing again…");
      try {
        await quietly(async () => {
          await store.changePassword(info.id, oldIn.value, newIn.value);
          await drawKey(info.id);
          const again = card.querySelector(".key-changed");
          if (again) say(again, "Password changed. The old one no longer opens this key. Remember the new one: it is not saved anywhere.", "ok");
        });
      } catch (error) {
        apply.disabled = false;
        say(changeSaid, error && error.code === "BAD_PASSWORD" ? "The current password is not right." : words(error), "bad");
      }
    });

    /* remove the key */
    const removeBox = el("div", "key-part");
    const remove = buttonOf("Remove key…", "flat danger");
    const ask = el("div", "ask hidden");
    ask.setAttribute("role", "alertdialog");
    ask.append(el("p", "", "Remove " + info.name + "? It cannot be undone, and the key is gone with it."));
    const sure = el("div", "row");
    const yes = buttonOf("Yes, remove", "danger");
    const keep = buttonOf("Keep it", "flat");
    sure.append(yes, keep);
    ask.append(sure);
    const removeSaid = status();
    remove.addEventListener("click", () => { ask.classList.remove("hidden"); remove.classList.add("hidden"); });
    keep.addEventListener("click", () => { ask.classList.add("hidden"); remove.classList.remove("hidden"); });
    yes.addEventListener("click", async () => {
      yes.disabled = true;
      try { await quietly(async () => { await store.remove(info.id); await drawList(); }); }
      catch (error) { yes.disabled = false; say(removeSaid, words(error), "bad"); }
    });
    removeBox.append(remove, ask, removeSaid);

    const changed = status();
    changed.classList.add("key-changed");
    current = () => { pass.value = oldIn.value = newIn.value = againIn.value = ""; shown.value = ""; };      // what was on the screen does not stay in the page
    const head = el("h3", "", info.name);
    card.replaceChildren(back, head, changed, facts, el("h3", "", "Stored value"), stored, storedNote, showBox, change, removeBox);
  }

  /** Copies what is in a field. The clipboard API where it is allowed; otherwise the old way, from the selection. */
  async function copyText(target) {
    const text = target.value;
    // A browser that is waiting on a permission prompt can leave this pending for good: give it a moment, then try the selection.
    try { await Promise.race([navigator.clipboard.writeText(text), new Promise((resolve, reject) => window.setTimeout(reject, 1500))]); return true; } catch { /* not allowed here: try the selection */ }
    try { target.focus(); target.select(); target.setSelectionRange(0, text.length); return document.execCommand("copy"); } catch { return false; }
  }

  /* ── for the rest of the app: a prompt for the password, and the key handed over ──────────── */
  let asking = null;        // the prompt that is open, so a second one closes the first

  function openPrompt(entry, reason) {
    if (asking) asking(null);
    return new Promise((resolve) => {
      const dialog = el("dialog", "key-dialog");
      dialog.setAttribute("aria-label", entry.name);
      const pass = passwordInput("Password for " + entry.name);
      const note = status();
      let finished = false;
      const finish = (value) => {
        if (finished) return;
        finished = true;
        pass.value = "";
        asking = null;
        try { dialog.close(); } catch { /* not open */ }
        dialog.remove();
        resolve(value);
      };
      asking = finish;
      dialog.addEventListener("cancel", (event) => { event.preventDefault(); finish(null); });
      dialog.addEventListener("click", (event) => { if (event.target === dialog) finish(null); });      // a press on the dim area around it

      const use = buttonOf("Use key");
      const cancel = buttonOf("Cancel", "flat");
      cancel.addEventListener("click", () => finish(null));
      const unlock = async () => {
        if (pass.value === "") { say(note, "Enter the password.", "bad"); pass.focus(); return; }
        use.disabled = true;
        say(note, "Opening…");
        try { finish(await store.reveal(entry.id, pass.value)); }
        catch (error) {
          use.disabled = false;
          say(note, error && error.code === "BAD_PASSWORD" ? "That password is not right." : words(error), "bad");
          pass.select();
        }
      };
      use.addEventListener("click", () => { void unlock(); });
      pass.addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); void unlock(); } });
      const actions = el("div", "row");
      actions.append(use, cancel);

      const head = [el("h3", "", entry.name)];
      if (entry.description) head.push(el("p", "key-desc", entry.description));
      if (reason) head.push(el("p", "key-desc", "Needed " + String(reason).slice(0, 120)));
      dialog.append(...head, field("Password", pass), note, actions);
      document.body.append(dialog);
      if (typeof dialog.showModal === "function") dialog.showModal(); else dialog.setAttribute("open", "");
      pass.focus();
    });
  }

  // The app going to the background (the phone locked, another app opened) puts a shown key away, and closes a prompt.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "hidden") return;
    if (asking) asking(null);
    if (current) { current(); void drawList(); }
  });

  async function entryOf(nameOrId) {
    const byName = await store.find(nameOrId);
    if (byName) return byName;
    const byId = (await store.list()).find((one) => one.id === nameOrId);
    if (!byId) throw new Error("No key is stored under the name " + String(nameOrId).slice(0, 60) + ". Add it in Settings, Key Manager.");
    return byId;
  }
  window.MBCKeys = Object.freeze({
    list: () => store.list(),
    find: (name) => store.find(name),
    get: async (nameOrId, reason) => openPrompt(await entryOf(nameOrId), reason),
    reveal: (idOrName, password) => store.reveal(idOrName, password),
    onChange: (fn) => store.onChange(fn),
  });

  // Keys added, removed or changed in another tab show here (what this tab does itself it draws itself); the list is read afresh whenever the section is opened.
  store.onChange(() => { if (busy === 0 && !current) void drawList(); });
  const fold = document.getElementById("keys-fold");
  if (fold) fold.addEventListener("toggle", () => { if (fold.open && !current) void drawList(); });
  void drawList();
})();
