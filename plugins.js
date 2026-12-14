/* ===========================================================================
 *  The plugin host.   (MBC-011)
 *
 *  The core (vendor/pwa-core.js, from pwa--plugin-core) installs, verifies, runs, updates and rolls back plugins, which
 *  live in plugins.db on this phone. Plugins are downloaded from GitHub releases or imported from a ZIP in Settings,
 *  Plugins: nothing here is rebuilt or redeployed when one is installed or updated.
 *
 *  Which signing keys are trusted: the public keys in trusted-keys.json (shipped with the app) and any added on the phone.
 *  A plugin signed by a key not on that list will not run.
 *
 *  What the app gives a plugin: the unlock dialog (askPassword), a hook for "the app went to the background", and
 *  persistent storage. A GitHub token for private plugin repositories is typed in Settings and kept in memory only, or
 *  chosen from the encrypted API credentials once the Security plugin is installed; it is never written down in the clear.
 * ======================================================================== */
var pluginHost = null;         // the core, once it is up (db.js reads the Security plugin's key store through it)
const pluginTokens = typeof PWACore === "object" ? PWACore.createTokenStore({ credentials: () => (pluginHost ? pluginHost.service("security.credentials") : null) }) : null;

const pluginsReady = (async () => {
  if (typeof PWACore !== "object" || typeof Dexie !== "function" || typeof indexedDB === "undefined") return null;
  let trustedKeys = [];
  try {
    const response = await fetch("./trusted-keys.json", { cache: "no-cache" });
    if (response.ok) trustedKeys = await response.json();
  } catch (error) { /* offline and never cached: only keys added on the phone */ }
  const backgrounds = new Set();
  document.addEventListener("visibilitychange", () => { if (document.hidden) for (const fn of [...backgrounds]) fn(); });
  const core = PWACore.createCore({
    Dexie, app: { name: "Mobile Controller" }, storage: navigator.storage, trustedKeys: Array.isArray(trustedKeys) ? trustedKeys : [],
    getToken: () => pluginTokens.get(),
    askPassword: PWACore.askPassword,
    onBackground: (fn) => { backgrounds.add(fn); return () => backgrounds.delete(fn); },
  });
  await core.init();
  pluginHost = core;
  await installSeeds(core);
  return core;
})().catch(() => null);

/* What this build ships with (plugins/seeds.json, made by `npm run vendor`): installed on the first run, through the same checks
   as any plugin (a signature from a trusted key), and from then on updated, rolled back and removed like any other. If it cannot be
   installed the reason is kept, and the Data screen says so. */
var pluginSeedProblem = "";
async function installSeeds(core) {
  let seeds = [];
  try { const response = await fetch("./plugins/seeds.json", { cache: "no-cache" }); if (response.ok) seeds = await response.json(); } catch (error) { return; }
  // A plugin the app has any history of (installed, turned off, removed) is not installed again: the person's choices stand.
  const seen = new Set((await core.history({ limit: 500 })).map((h) => h.pluginId).filter(Boolean));
  const have = new Set([...(await core.list()).map((p) => p.id), ...seen]);
  const missing = (Array.isArray(seeds) ? seeds : []).filter((seed) => !have.has(seed.id));
  if (missing.length && "serviceWorker" in navigator && !navigator.serviceWorker.controller) {
    // On the very first visit the app's service worker takes control a moment after load and the page reloads itself once, which would
    // cut an install short. Wait for that reload (this page then simply goes away), or give up waiting if no worker is coming.
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 4000);
      navigator.serviceWorker.addEventListener("controllerchange", () => clearTimeout(timer), { once: true });
    });
  }
  for (const seed of missing) {
    try {
      const response = await fetch("./plugins/" + seed.file);
      if (!response.ok) throw new Error("The file that ships with the app is missing.");
      await core.install({ zip: new Uint8Array(await response.arrayBuffer()) }, { approve: async () => true });
    } catch (error) { pluginSeedProblem = "The " + seed.id + " plugin that ships with the app could not be installed: " + (error && error.message ? error.message : error); }
  }
}
