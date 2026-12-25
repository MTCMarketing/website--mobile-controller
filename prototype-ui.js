/* ===========================================================================
 *  Prototype, and its first prototype: Images.   (Nate's MBC-29)
 *
 *  Menu -> Prototype is a place to try things that are not part of the Mobile Controller itself. The first is Images: a mobile image crop, uploader and searcher that looks
 *  like the iPhone's picture picker (a grid of squares, a search field, Select, a viewer with a toolbar underneath), so that getting a picture onto a website is: Add, Crop,
 *  Publish. A picture can be named, described, tagged, published, unpublished and copied.
 *
 *  Pictures are kept on this phone (imagelib.js). PUBLISH is a state for now: nothing is sent to a website from here yet.
 *  Text typed by anyone is only ever set as text, never as markup.
 * ======================================================================== */
(function () {
  "use strict";
  const L = window.MCImages;
  const X = window.MCCrop;
  const box = document.getElementById("prototype-box");
  if (!L || !X || !box) return;

  const MAX_SIDE = 2400;      // the longest side a kept picture is made at: plenty for a website, a fraction of a phone photo
  const THUMB_SIDE = 360;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  const svg = (inner) => '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inner + "</svg>";
  const ICON = {
    plus: svg('<path d="M12 5v14M5 12h14"/>'),
    crop: svg('<path d="M6 2v14a2 2 0 002 2h14M2 6h14a2 2 0 012 2v14"/>'),
    sliders: svg('<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>'),
    publish: svg('<path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3"/>'),
    unpublish: svg('<path d="M12 4v12M7 11l5 5 5-5M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3"/>'),
    copy: svg('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2"/>'),
    share: svg('<path d="M12 15V3M7 8l5-5 5 5M5 12v7a1 1 0 001 1h12a1 1 0 001-1v-7"/>'),
    trash: svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
    rotate: svg('<path d="M20 11a8 8 0 10-2.3 5.7M20 4v7h-7"/>'),
    check: svg('<path d="M5 13l4 4L19 7"/>'),
  };
  const iconButton = (icon, label, className) => {
    const b = el("button", "pi-tool" + (className ? " " + className : ""));
    b.type = "button";
    b.innerHTML = icon;
    b.append(el("span", "", label));
    return b;
  };
  const textButton = (label, className) => { const b = el("button", className || "pi-text", label); b.type = "button"; return b; };

  /** Runs `work` for a button pressed: at once it is off and spins, and comes back when the work is done. */
  async function spin(button, work) {
    if (button.disabled) return;
    button.disabled = true;
    button.classList.add("spinning");
    try { return await work(); }
    finally { button.disabled = false; button.classList.remove("spinning"); }
  }

  const plural = (n, one, many) => n + " " + (n === 1 ? one : many);
  const words = (error) => (error && error.name === "ImageError" ? error.message : "That did not work: " + (error && error.message ? error.message : error));

  /* ── what is on screen ───────────────────────────────────────────── */
  const state = {
    screen: "landing", items: [], query: "", filter: "all", tag: "", selecting: false, selected: new Set(),
    viewing: null, sheet: false, confirm: "", said: "", cropping: false, tagging: false,
  };
  let urls = [];                    // object URLs made for what is drawn, let go of when it is drawn again
  let ui = null;                    // the parts of the Images screen
  let viewUrl = "";                 // the viewer's picture
  let viewBlob = null;              // the picture's data that viewUrl was made from
  let viewZoom = { s: 1, x: 0, y: 0 };   // how the viewer's picture is zoomed and moved (kept while the viewer is redrawn)
  let overlay = null;               // the viewer or the crop editor

  const url = (blob) => { const u = URL.createObjectURL(blob); urls.push(u); return u; };
  const letGo = () => { for (const u of urls) URL.revokeObjectURL(u); urls = []; };
  const itemOf = (id) => state.items.find((one) => one.id === id) || null;
  const closeOverlay = () => { if (overlay) { overlay.remove(); overlay = null; } if (viewUrl) { URL.revokeObjectURL(viewUrl); viewUrl = ""; } viewBlob = null; };

  /**
   * The address the viewer's picture is shown from. Saving a picture (publish, unpublish, details) writes its record again, and on an iPhone the data read before that can stop
   * working, which showed as a broken picture (Nate: "when i click unpublish this happens"). So the address is made again from the data read after it, whenever that is a new read.
   */
  function viewUrlFor(one) {
    if (!viewUrl || viewBlob !== one.blob) {
      if (viewUrl) URL.revokeObjectURL(viewUrl);
      viewBlob = one.blob;
      viewUrl = URL.createObjectURL(one.blob);
    }
    return viewUrl;
  }

  async function load() {
    try { state.items = await L.list(); } catch (error) { state.said = words(error); state.items = []; }
  }

  /* ── the landing: what can be tried ──────────────────────────────── */
  function drawLanding() {
    closeOverlay();
    letGo();
    state.screen = "landing";
    ui = null;
    const list = el("ul", "pi-cards");
    const card = el("li");
    const open = el("button", "flat pi-card");
    open.type = "button";
    open.append(el("b", "", "Images"), el("span", "", "Crop, upload and search pictures for a website. Name, tag, publish, unpublish and copy them."));
    open.addEventListener("click", () => { void openImages(); });
    card.append(open);
    list.append(card);
    box.replaceChildren(
      el("h2", "", "Prototype"),
      el("p", "said", "A place to try new things that are not part of the Mobile Controller itself."),
      list,
    );
  }

  /* ── Images: the grid, like the iPhone's picker ──────────────────── */
  async function openImages() {
    state.screen = "images";
    state.query = ""; state.filter = "all"; state.tag = ""; state.selecting = false; state.selected = new Set(); state.said = "";
    await load();
    buildImages();
    refresh();
    void showUsage();
  }

  function buildImages() {
    closeOverlay();
    const back = textButton("‹ Prototype", "pi-text pi-back");
    back.addEventListener("click", drawLanding);
    const title = el("b", "pi-title", "Images");
    const select = textButton("Select");
    select.addEventListener("click", () => { state.selecting = !state.selecting; state.selected = new Set(); state.confirm = ""; state.tagging = false; refresh(); });
    const bar = el("div", "pi-bar");
    bar.append(back, title, select);

    const search = el("input", "pi-search");
    search.type = "search";
    search.placeholder = "Search name or tag";
    search.setAttribute("aria-label", "Search images by name, description or tag");
    search.autocomplete = "off";
    search.addEventListener("input", () => { state.query = search.value; refresh(true); });

    const fileInput = el("input");
    fileInput.type = "file";
    fileInput.accept = "image/*";
    fileInput.multiple = true;
    fileInput.className = "pi-file";
    fileInput.setAttribute("aria-label", "Choose pictures to add");
    fileInput.addEventListener("change", () => { const files = Array.from(fileInput.files || []); fileInput.value = ""; if (files.length) void addFiles(files); });
    const add = textButton("", "pi-add");
    add.innerHTML = ICON.plus;
    add.setAttribute("aria-label", "Add pictures");
    add.addEventListener("click", () => fileInput.click());

    const row = el("div", "pi-searchrow");
    row.append(search, add);
    const segs = el("div", "pi-segs");
    segs.setAttribute("role", "group");
    segs.setAttribute("aria-label", "Show");
    const chips = el("div", "pi-chips");
    const said = el("p", "said pi-said");
    said.setAttribute("role", "status");
    const grid = el("div", "pi-grid");
    grid.setAttribute("role", "list");
    const foot = el("p", "said pi-foot");
    const bulk = el("div", "pi-bulk hidden");
    ui = { bar, select, search, segs, chips, said, grid, foot, bulk, fileInput };
    box.replaceChildren(bar, row, segs, chips, said, grid, foot, bulk, fileInput);
  }

  /** Draws what depends on the pictures and the filters. `keepSearch` leaves the search field alone (it is being typed in). */
  function refresh() {
    if (state.screen !== "images" || !ui) return;
    letGo();
    ui.select.textContent = state.selecting ? "Cancel" : "Select";
    if (ui.search.value !== state.query) ui.search.value = state.query;

    ui.segs.replaceChildren();
    for (const [key, label] of [["all", "All"], ["yes", "Published"], ["no", "Unpublished"]]) {
      const b = el("button", "pi-seg", label);
      b.type = "button";
      b.setAttribute("aria-pressed", state.filter === key ? "true" : "false");
      b.addEventListener("click", () => { state.filter = key; refresh(); });
      ui.segs.append(b);
    }

    const tags = L.tagsIn(state.items);
    if (state.tag && !tags.some((t) => t.tag === state.tag)) state.tag = "";
    ui.chips.classList.toggle("hidden", tags.length === 0);
    ui.chips.replaceChildren();
    for (const t of tags.slice(0, 30)) {
      const b = el("button", "pi-chip", t.tag + " " + t.count);
      b.type = "button";
      b.setAttribute("aria-pressed", state.tag === t.tag ? "true" : "false");
      b.addEventListener("click", () => { state.tag = state.tag === t.tag ? "" : t.tag; refresh(); });
      ui.chips.append(b);
    }

    ui.said.textContent = state.said;
    const rows = L.search(state.items, state.query, { published: state.filter, tag: state.tag });
    ui.grid.replaceChildren();
    if (rows.length === 0) {
      ui.grid.append(el("p", "pi-empty", state.items.length === 0 ? "No pictures yet. Press + to add some from your photos or camera." : "No picture matches."));
    }
    for (const one of rows) {
      const cell = el("button", "pi-cell");
      cell.type = "button";
      cell.setAttribute("role", "listitem");
      cell.setAttribute("aria-label", one.name + (one.published ? ", published" : "") + (state.selecting ? (state.selected.has(one.id) ? ", selected" : ", not selected") : ""));
      cell.dataset.id = one.id;
      cell.dataset.selected = state.selected.has(one.id) ? "true" : "false";
      const img = el("img");
      img.alt = one.alt || one.name;
      img.draggable = false;
      // MBC-029: after a metadata write Safari may fail to decode an IndexedDB
      // blob URL. Retry from independent bytes, then use the original picture.
      // A filter change or redraw retires this entire batch of URLs.
      const batch = urls;
      let attempt = 0;
      img.addEventListener("error", async () => {
        if (batch !== urls || attempt >= 2) return;
        const retry = ++attempt;
        try {
          const fresh = await L.get(one.id);
          const source = retry === 1 ? fresh.thumb : fresh.blob;
          const bytes = await source.arrayBuffer();
          if (batch !== urls || attempt !== retry) return;
          img.src = url(new Blob([bytes], { type: source.type || "image/jpeg" }));
        } catch {
          if (batch === urls && attempt === retry && retry === 1) {
            attempt = 2;
            img.src = url(one.blob);
          }
        }
      });
      img.src = url(one.thumb || one.blob);
      img.loading = "lazy";
      cell.append(img);
      if (one.published) cell.append(el("span", "pi-live", "Live"));
      if (state.selecting) { const tick = el("span", "pi-tick"); tick.innerHTML = state.selected.has(one.id) ? ICON.check : ""; cell.append(tick); }
      cell.addEventListener("click", () => {
        if (!state.selecting) { openViewer(one.id); return; }
        if (state.selected.has(one.id)) state.selected.delete(one.id); else state.selected.add(one.id);
        state.confirm = "";
        refresh();
      });
      ui.grid.append(cell);
    }

    const live = state.items.filter((one) => one.published).length;
    ui.foot.textContent = plural(state.items.length, "image", "images") + " · " + live + " published";
    drawBulk();
  }

  async function showUsage() {
    try {
      if (!navigator.storage || !navigator.storage.estimate || !ui) return;
      const { usage } = await navigator.storage.estimate();
      if (usage && ui) ui.foot.dataset.usage = L.humanSize(usage);
    } catch { /* not offered here */ }
  }

  /* ── the bar that appears when pictures are selected ─────────────── */
  function drawBulk() {
    const count = state.selected.size;
    ui.bulk.classList.toggle("hidden", !(state.selecting && count > 0));
    ui.bulk.replaceChildren();
    if (!(state.selecting && count > 0)) return;
    const ids = [...state.selected];
    ui.bulk.append(el("p", "pi-count", plural(count, "picture", "pictures") + " selected"));
    if (state.confirm === "delete") {
      const ask = el("div", "ask");
      ask.setAttribute("role", "alertdialog");
      ask.append(el("p", "", "Delete " + (count === 1 ? "this picture" : "these " + count + " pictures") + "? It cannot be undone."));
      const row = el("div", "row");
      const yes = textButton("Yes, delete", "danger");
      const keep = textButton("Keep", "flat");
      yes.addEventListener("click", () => void spin(yes, async () => { await L.remove(ids); state.confirm = ""; state.selected = new Set(); state.selecting = false; await afterChange("Deleted."); }));
      keep.addEventListener("click", () => { state.confirm = ""; drawBulk(); });
      row.append(yes, keep);
      ask.append(row);
      ui.bulk.append(ask);
      return;
    }
    if (state.tagging) {
      const input = el("input", "pi-taginput");
      input.type = "text";
      input.placeholder = "Tags, separated by commas";
      input.setAttribute("aria-label", "Tags to add to the selected pictures");
      const go = textButton("Add tags");
      const cancel = textButton("Cancel", "flat");
      go.addEventListener("click", () => void spin(go, async () => {
        const add = L.cleanTags(input.value);
        if (add.length === 0) { state.said = "Type a tag first."; refresh(); return; }
        for (const id of ids) { const one = itemOf(id); if (one) await L.update(id, { tags: [...one.tags, ...add] }); }
        state.tagging = false;
        await afterChange("Tagged " + plural(ids.length, "picture", "pictures") + ".");
      }));
      cancel.addEventListener("click", () => { state.tagging = false; drawBulk(); });
      const row = el("div", "row");
      row.append(input, go, cancel);
      ui.bulk.append(row);
      return;
    }
    const row = el("div", "pi-tools");
    const publish = iconButton(ICON.publish, "Publish");
    const unpublish = iconButton(ICON.unpublish, "Unpublish");
    const tag = iconButton(ICON.sliders, "Tag");
    const del = iconButton(ICON.trash, "Delete", "pi-danger");
    publish.addEventListener("click", () => void spin(publish, async () => { const n = await L.setPublished(ids, true); await afterChange(plural(n, "picture", "pictures") + " published."); }));
    unpublish.addEventListener("click", () => void spin(unpublish, async () => { const n = await L.setPublished(ids, false); await afterChange(plural(n, "picture", "pictures") + " unpublished."); }));
    tag.addEventListener("click", () => { state.tagging = true; drawBulk(); });
    del.addEventListener("click", () => { state.confirm = "delete"; drawBulk(); });
    row.append(publish, unpublish, tag, del);
    ui.bulk.append(row);
  }

  /** Reads the pictures again and draws what changed, with a line saying what was done. */
  async function afterChange(said) {
    await load();
    state.said = said || "";
    for (const id of [...state.selected]) if (!itemOf(id)) state.selected.delete(id);
    if (state.viewing && !itemOf(state.viewing)) { state.viewing = null; closeOverlay(); }
    refresh();
    if (state.viewing) drawViewer();
  }

  /* ── adding: decode, make it web-sized, keep it ──────────────────── */
  async function decode(blob) {
    if (typeof createImageBitmap === "function") { try { return await createImageBitmap(blob); } catch { /* try the image element */ } }
    const img = new Image();
    const u = URL.createObjectURL(blob);
    try { img.src = u; await img.decode(); return img; } finally { URL.revokeObjectURL(u); }
  }
  const sizeOf = (source) => ({ w: source.naturalWidth || source.width, h: source.naturalHeight || source.height });

  /** Draws the (sx, sy, sw, sh) part of `source` no larger than `max` on a side, and resolves with { blob, width, height }. */
  async function render(source, sx, sy, sw, sh, max, type, quality) {
    const size = X.scaledSize(sw, sh, max);
    const canvas = document.createElement("canvas");
    canvas.width = size.w;
    canvas.height = size.h;
    const ctx = canvas.getContext("2d");
    if (type === "image/jpeg") { ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, size.w, size.h); }
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, size.w, size.h);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, quality));
    if (!blob) throw new Error("This phone could not make the picture.");
    return { blob, width: size.w, height: size.h };
  }

  async function addFiles(files) {
    state.said = "Adding…";
    refresh();
    let last = null, added = 0;
    const failed = [];
    for (const file of files) {
      if (!/^image\//.test(file.type || "")) { failed.push(file.name); continue; }
      try {
        const source = await decode(file);
        const { w, h } = sizeOf(source);
        const type = file.type === "image/png" ? "image/png" : "image/jpeg";
        const main = await render(source, 0, 0, w, h, MAX_SIDE, type, 0.9);
        const thumb = await render(source, 0, 0, w, h, THUMB_SIDE, "image/jpeg", 0.8);
        last = await L.add({ name: L.baseName(file.name), blob: main.blob, thumb: thumb.blob, width: main.width, height: main.height, type });
        added += 1;
        if (source.close) source.close();
      } catch (error) { failed.push(file.name || "a picture"); }
    }
    try { if (navigator.storage && navigator.storage.persist) void navigator.storage.persist(); } catch { /* not offered */ }
    await afterChange((added ? plural(added, "picture", "pictures") + " added. " : "") + (failed.length ? plural(failed.length, "file", "files") + " could not be added (not a picture, or too big for this phone)." : ""));
    if (added === 1 && last) openViewer(last.id);      // one picture: straight to it, to crop and publish
  }

  /* ── the viewer: one picture, and what can be done to it ─────────── */
  function openViewer(id) {
    state.viewing = id;
    state.sheet = false;
    state.confirm = "";
    state.said = "";
    if (viewUrl) { URL.revokeObjectURL(viewUrl); viewUrl = ""; }
    viewBlob = null;
    viewZoom = { s: 1, x: 0, y: 0 };
    if (!itemOf(id)) return;
    drawViewer();
  }

  /**
   * The picture alone is free (Nate: "the footer should lock, the black background should lock, but the image itself should be free"): two fingers zoom it, one finger moves it,
   * a double tap zooms in and back. It is clipped to its own box, so it never covers the bars; the bars and the background take no gesture. Let go, and it settles into its place.
   */
  function attachZoom(stage, img) {
    const pointers = new Map();
    let before = null, tap = null, lastTap = null;
    const sizes = () => ({ box: { w: stage.clientWidth || 1, h: stage.clientHeight || 1 }, img: { w: img.offsetWidth || 1, h: img.offsetHeight || 1 } });
    const centre = (e) => { const r = stage.getBoundingClientRect(); return { x: e.clientX - (r.left + r.width / 2), y: e.clientY - (r.top + r.height / 2) }; };
    const pair = () => { const [a, b] = [...pointers.values()]; return { a: { ...a }, b: { ...b } }; };
    const paint = (animate) => { img.style.transition = animate ? "transform .2s ease-out" : "none"; img.style.transform = "translate(" + viewZoom.x + "px," + viewZoom.y + "px) scale(" + viewZoom.s + ")"; };
    const settle = () => { const z = sizes(); viewZoom = X.settleView(viewZoom, z.box, z.img); paint(true); };
    paint(false);
    stage.addEventListener("pointerdown", (e) => {
      pointers.set(e.pointerId, centre(e));
      if (stage.setPointerCapture) { try { stage.setPointerCapture(e.pointerId); } catch { /* not capturable */ } }
      tap = pointers.size === 1 ? { t: Date.now(), moved: 0, ...centre(e) } : null;
      before = pointers.size === 2 ? pair() : null;
    });
    stage.addEventListener("pointermove", (e) => {
      if (!pointers.has(e.pointerId)) return;
      const now = centre(e), prev = pointers.get(e.pointerId);
      pointers.set(e.pointerId, now);
      if (pointers.size === 2 && before) { const cur = pair(); viewZoom = X.pinchView(viewZoom, before, cur); before = cur; paint(false); }
      else if (pointers.size === 1) {
        viewZoom = { s: viewZoom.s, x: viewZoom.x + now.x - prev.x, y: viewZoom.y + now.y - prev.y };
        if (tap) tap.moved += Math.abs(now.x - prev.x) + Math.abs(now.y - prev.y);
        paint(false);
      }
    });
    const lift = (e) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);
      if (pointers.size > 0) { before = pointers.size === 2 ? pair() : null; return; }
      const quick = tap && tap.moved < 10 && Date.now() - tap.t < 300;
      if (quick && lastTap && Date.now() - lastTap.t < 320 && Math.hypot(tap.x - lastTap.x, tap.y - lastTap.y) < 40) {
        const z = sizes();
        viewZoom = X.doubleTapView(viewZoom, tap, z.box, z.img);
        paint(true);
        lastTap = null; tap = null; before = null;
        return;
      }
      lastTap = quick ? tap : null;
      tap = null; before = null;
      settle();
    };
    stage.addEventListener("pointerup", lift);
    stage.addEventListener("pointercancel", lift);
  }

  function drawViewer() {
    const one = itemOf(state.viewing);
    if (!one) { closeOverlay(); return; }
    if (overlay) overlay.remove();
    overlay = el("div", "pi-overlay pi-viewer");
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-label", one.name);
    const close = textButton("Close", "pi-text");
    close.addEventListener("click", () => { state.viewing = null; state.sheet = false; closeOverlay(); refresh(); });
    const top = el("div", "pi-vtop");
    top.append(close, el("b", "pi-vname", one.name), el("span", "pi-vlive" + (one.published ? " on" : ""), one.published ? "Published" : "Draft"));

    const stage = el("div", "pi-vstage");
    const img = el("img", "pi-vimg");
    img.alt = one.alt || one.name;
    img.draggable = false;
    img.src = viewUrlFor(one);
    stage.append(img);
    attachZoom(stage, img);
    const meta = el("p", "pi-vmeta", one.width + " × " + one.height + " · " + L.humanSize(one.size) + (one.copyOf ? " · a copy" : "") + (one.tags.length ? " · " + one.tags.join(", ") : ""));

    const said = el("p", "pi-vsaid", state.said);
    said.setAttribute("role", "status");
    // If the picture still fails to show, read it from the saved record once more and show a copy held in memory (the record is never touched).
    let retried = false;
    img.addEventListener("error", () => {
      if (retried) return;
      retried = true;
      void (async () => {
        try {
          const fresh = await L.get(one.id);
          const copy = new Blob([await fresh.blob.arrayBuffer()], { type: fresh.type || "image/jpeg" });
          if (state.viewing !== one.id || !overlay) return;
          if (viewUrl) URL.revokeObjectURL(viewUrl);
          viewBlob = one.blob;
          viewUrl = URL.createObjectURL(copy);
          img.src = viewUrl;
        } catch { said.textContent = "The picture could not be shown, but it is still saved."; }
      })();
    });
    const tools = el("div", "pi-tools");
    const crop = iconButton(ICON.crop, "Crop");
    const details = iconButton(ICON.sliders, "Details");
    const publish = iconButton(one.published ? ICON.unpublish : ICON.publish, one.published ? "Unpublish" : "Publish");
    const copy = iconButton(ICON.copy, "Copy");
    const share = iconButton(ICON.share, "Share");
    const del = iconButton(ICON.trash, "Delete", "pi-danger");
    crop.addEventListener("click", () => { void openCrop(one.id); });
    details.addEventListener("click", () => { state.sheet = !state.sheet; state.confirm = ""; drawViewer(); });
    publish.addEventListener("click", () => void spin(publish, async () => {
      await L.setPublished(one.id, !one.published);
      await load();
      state.said = one.published ? "Unpublished." : "Published.";
      refresh();
      drawViewer();
    }));
    copy.addEventListener("click", () => void spin(copy, async () => {
      const made = await L.copy(one.id);
      await load();
      refresh();
      openViewer(made.id);
      state.said = "Copied: this is the copy, \"" + made.name + "\".";
      drawViewer();
    }));
    share.addEventListener("click", () => void spin(share, async () => { state.said = await shareOne(one); drawViewer(); }));
    del.addEventListener("click", () => { state.confirm = state.confirm === "delete" ? "" : "delete"; state.sheet = false; drawViewer(); });
    tools.append(crop, details, publish, copy, share, del);

    overlay.append(top, stage, meta, said);
    if (state.confirm === "delete") {
      const ask = el("div", "ask pi-ask");
      ask.setAttribute("role", "alertdialog");
      ask.append(el("p", "", "Delete \"" + one.name + "\"? It cannot be undone."));
      const row = el("div", "row");
      const yes = textButton("Yes, delete", "danger");
      const keep = textButton("Keep it", "flat");
      yes.addEventListener("click", () => void spin(yes, async () => { await L.remove(one.id); state.viewing = null; state.confirm = ""; closeOverlay(); await afterChange("Deleted."); }));
      keep.addEventListener("click", () => { state.confirm = ""; drawViewer(); });
      row.append(yes, keep);
      ask.append(row);
      overlay.append(ask);
    }
    if (state.sheet) overlay.append(detailsSheet(one));
    overlay.append(tools);
    box.append(overlay);
  }

  /** The sheet that names, describes and tags a picture. */
  function detailsSheet(one) {
    const sheet = el("div", "pi-sheet");
    const name = el("input");
    name.type = "text"; name.value = one.name; name.maxLength = L.limits.name; name.setAttribute("aria-label", "Name");
    const alt = el("textarea");
    alt.value = one.alt; alt.rows = 2; alt.maxLength = L.limits.alt; alt.setAttribute("aria-label", "Description (what a visitor who cannot see the picture would be told)");
    const tags = el("input");
    tags.type = "text"; tags.value = one.tags.join(", "); tags.setAttribute("aria-label", "Tags, separated by commas");
    const said = el("p", "said");
    said.setAttribute("role", "status");
    const done = textButton("Done");
    const cancel = textButton("Cancel", "flat");
    const label = (text, node) => { const l = el("label"); l.append(el("span", "", text), node); return l; };
    done.addEventListener("click", () => void spin(done, async () => {
      try {
        await L.update(one.id, { name: name.value, alt: alt.value, tags: tags.value });
        await load();
        state.sheet = false;
        state.said = "Saved.";
        refresh();
        drawViewer();
      } catch (error) { said.textContent = words(error); said.classList.add("bad"); }
    }));
    cancel.addEventListener("click", () => { state.sheet = false; drawViewer(); });
    const row = el("div", "row");
    row.append(done, cancel);
    sheet.append(label("Name", name), label("Description (alt text)", alt), label("Tags", tags), said, row);
    return sheet;
  }

  /** Hands the picture to the phone's share sheet (Save to Photos, Messages, Mail ...), or downloads it where there is none. */
  async function shareOne(one) {
    const ext = one.type === "image/png" ? ".png" : ".jpg";
    const file = new File([one.blob], one.name + ext, { type: one.type });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: one.name }); return "Shared."; }
    } catch (error) { if (error && error.name === "AbortError") return ""; }
    const a = document.createElement("a");
    const u = URL.createObjectURL(one.blob);
    a.href = u; a.download = one.name + ext;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(u), 4000);
    return "Saved to this phone's downloads.";
  }

  /* ── the crop editor ─────────────────────────────────────────────── */
  async function openCrop(id) {
    const one = itemOf(id);
    if (!one) return;
    let source;
    try { source = await decode(one.blob); } catch (error) { state.said = "This picture could not be opened for cropping."; drawViewer(); return; }
    const session = { id, source, natural: sizeOf(source), ratio: null, rect: null, shown: null, handles: null };
    const view = el("div", "pi-overlay pi-crop");
    view.setAttribute("role", "dialog");
    view.setAttribute("aria-label", "Crop " + one.name);
    const cancel = textButton("Cancel", "pi-text");
    const reset = textButton("Reset", "pi-text");
    const done = textButton("Done", "pi-text pi-strong");
    const top = el("div", "pi-vtop");
    top.append(cancel, reset, done);
    const stage = el("div", "pi-cstage");
    const canvas = el("canvas", "pi-ccanvas");
    const frame = el("div", "pi-frame");
    frame.setAttribute("aria-label", "Crop area: drag to move, drag a corner to resize");
    for (const corner of ["nw", "ne", "sw", "se"]) { const h = el("span", "pi-handle pi-h-" + corner); h.dataset.corner = corner; frame.append(h); }
    const pic = el("div", "pi-pic");
    pic.append(canvas, frame);
    stage.append(pic);
    const aspects = el("div", "pi-aspects");
    aspects.setAttribute("role", "group");
    aspects.setAttribute("aria-label", "Shape");
    const bottom = el("div", "pi-cbottom");
    const rotate = iconButton(ICON.rotate, "Rotate");
    const copyBtn = textButton("Save as copy", "pi-text");
    const said = el("p", "pi-vsaid");
    said.setAttribute("role", "status");
    bottom.append(rotate, aspects, copyBtn);
    view.append(top, stage, bottom, said);
    if (overlay) overlay.remove();
    overlay = view;
    state.cropping = true;
    box.append(view);

    const bounds = () => ({ w: session.shown.w, h: session.shown.h });
    function drawFrame() {
      const r = session.rect;
      frame.style.left = r.x + "px"; frame.style.top = r.y + "px"; frame.style.width = r.w + "px"; frame.style.height = r.h + "px";
    }
    function layout() {
      const room = { w: stage.clientWidth || 320, h: stage.clientHeight || 420 };
      const fit = X.fitRect(room.w, room.h, session.natural.w, session.natural.h);
      session.shown = { w: fit.w, h: fit.h };
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(fit.w * dpr));
      canvas.height = Math.max(1, Math.round(fit.h * dpr));
      canvas.style.width = fit.w + "px"; canvas.style.height = fit.h + "px";
      pic.style.width = fit.w + "px"; pic.style.height = fit.h + "px";
      canvas.getContext("2d").drawImage(session.source, 0, 0, canvas.width, canvas.height);
      session.rect = session.rect ? clampInto(session.rect) : X.withAspect(bounds(), session.ratio);
      drawFrame();
    }
    const clampInto = (r) => ({ x: Math.min(Math.max(r.x, 0), Math.max(0, bounds().w - r.w)), y: Math.min(Math.max(r.y, 0), Math.max(0, bounds().h - r.h)), w: Math.min(r.w, bounds().w), h: Math.min(r.h, bounds().h) });

    for (const a of X.ASPECTS) {
      const b = el("button", "pi-chip", a.label);
      b.type = "button";
      b.setAttribute("aria-pressed", a.ratio === session.ratio ? "true" : "false");
      b.addEventListener("click", () => {
        session.ratio = a.ratio;
        session.rect = X.withAspect(bounds(), a.ratio);
        for (const other of aspects.children) other.setAttribute("aria-pressed", other === b ? "true" : "false");
        drawFrame();
      });
      aspects.append(b);
    }

    /* dragging: the frame moves, a corner resizes, from where the finger went down */
    let drag = null;
    frame.addEventListener("pointerdown", (event) => {
      const corner = event.target && event.target.dataset ? event.target.dataset.corner : "";
      drag = { corner: corner || "", x: event.clientX, y: event.clientY, rect: { ...session.rect } };
      if (frame.setPointerCapture && event.pointerId !== undefined) { try { frame.setPointerCapture(event.pointerId); } catch { /* not capturable */ } }
      event.preventDefault();
    });
    frame.addEventListener("pointermove", (event) => {
      if (!drag) return;
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      session.rect = drag.corner ? X.resizeRect(drag.rect, drag.corner, dx, dy, bounds(), session.ratio) : X.moveRect(drag.rect, dx, dy, bounds());
      drawFrame();
    });
    const endDrag = () => { drag = null; };
    frame.addEventListener("pointerup", endDrag);
    frame.addEventListener("pointercancel", endDrag);

    rotate.addEventListener("click", () => {
      const c = document.createElement("canvas");
      c.width = session.natural.h; c.height = session.natural.w;
      const ctx = c.getContext("2d");
      ctx.translate(c.width, 0);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(session.source, 0, 0);
      session.source = c;
      session.natural = { w: c.width, h: c.height };
      session.rect = null;
      layout();
    });
    reset.addEventListener("click", () => { session.ratio = null; session.rect = null; for (const other of aspects.children) other.setAttribute("aria-pressed", other.textContent === "Free" ? "true" : "false"); layout(); });
    const closeCrop = () => { window.removeEventListener("resize", layout); state.cropping = false; };
    cancel.addEventListener("click", () => { closeCrop(); drawViewer(); });

    /** The picture made from what is inside the frame. */
    async function cropped() {
      const r = X.toImageRect(session.rect, session.shown, session.natural);
      const type = one.type === "image/png" ? "image/png" : "image/jpeg";
      const main = await render(session.source, r.x, r.y, r.w, r.h, MAX_SIDE, type, 0.9);
      const thumb = await render(session.source, r.x, r.y, r.w, r.h, THUMB_SIDE, "image/jpeg", 0.8);
      return { blob: main.blob, thumb: thumb.blob, width: main.width, height: main.height, type };
    }
    const finish = async (made, said2) => {
      await load();
      closeCrop();
      state.said = said2;
      refresh();
      openViewer(made.id);
      state.said = said2;
      drawViewer();
    };
    done.addEventListener("click", () => void spin(done, async () => {
      try { const made = await L.replace(id, await cropped()); await finish(made, "Cropped."); } catch (error) { said.textContent = words(error); said.classList.add("bad"); }
    }));
    copyBtn.addEventListener("click", () => void spin(copyBtn, async () => {
      try {
        const piece = await cropped();
        const made = await L.add({ ...piece, name: one.name + " cropped", alt: one.alt, tags: one.tags, copyOf: one.id });
        await finish(made, "Saved as a copy, \"" + made.name + "\"; the original is unchanged.");
      } catch (error) { said.textContent = words(error); said.classList.add("bad"); }
    }));
    window.addEventListener("resize", layout);
    window.requestAnimationFrame(layout);
  }

  /* ── from the menu, and when pictures change in another tab ──────── */
  L.onChange(() => { if (state.screen === "images" && !state.cropping) void load().then(() => { refresh(); if (state.viewing && !overlay) drawViewer(); }); });

  window.MBCPrototype = Object.freeze({ open() { drawLanding(); } });
  drawLanding();
})();
