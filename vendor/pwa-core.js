/* pwa--plugin-core 1.0.0 */
var PWACore = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/index.mjs
  var index_exports = {};
  __export(index_exports, {
    HOST_API_VERSION: () => HOST_API_VERSION,
    PERMISSIONS: () => PERMISSIONS,
    PERMISSION_NOTICE: () => PERMISSION_NOTICE,
    PROTECTED_DATABASES: () => PROTECTED_DATABASES,
    PluginError: () => PluginError,
    askPassword: () => askPassword,
    compare: () => compare,
    confirmBox: () => confirmBox,
    createCore: () => createCore,
    createTokenStore: () => createTokenStore,
    describePermissions: () => describePermissions,
    formBox: () => formBox,
    highest: () => highest,
    isVersion: () => isVersion,
    kit: () => kit_exports,
    mountPluginManager: () => mountPluginManager,
    mountPluginSections: () => mountPluginSections,
    parsePublicKey: () => parsePublicKey,
    parseRepository: () => parseRepository,
    readZip: () => readZip,
    satisfies: () => satisfies,
    writeZip: () => writeZip
  });

  // src/errors.mjs
  var PluginError = class extends Error {
    constructor(code, message, detail) {
      super(message);
      this.name = "PluginError";
      this.code = code;
      if (detail !== void 0) this.detail = detail;
    }
  };
  function messageOf(error) {
    return error && error.message ? String(error.message) : String(error);
  }

  // src/semver.mjs
  var VERSION = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/;
  var PARTIAL = /^(\d+)(?:\.(\d+|x|X|\*))?(?:\.(\d+|x|X|\*))?(?:-([0-9A-Za-z.-]+))?$/;
  function parse(text2) {
    const m = VERSION.exec(String(text2).trim());
    if (!m) return null;
    return { major: +m[1], minor: +m[2], patch: +m[3], pre: m[4] ? m[4].split(".") : [] };
  }
  var isVersion = (text2) => parse(text2) !== null;
  function comparePre(a, b) {
    if (!a.length && !b.length) return 0;
    if (!a.length) return 1;
    if (!b.length) return -1;
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (a[i] === void 0) return -1;
      if (b[i] === void 0) return 1;
      const an = /^\d+$/.test(a[i]), bn = /^\d+$/.test(b[i]);
      if (an && bn) {
        if (+a[i] !== +b[i]) return +a[i] < +b[i] ? -1 : 1;
      } else if (an) return -1;
      else if (bn) return 1;
      else if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
    }
    return 0;
  }
  function compare(a, b) {
    const x = parse(a), y = parse(b);
    if (!x || !y) throw new Error("Not a version number: " + (x ? b : a));
    for (const part of ["major", "minor", "patch"]) if (x[part] !== y[part]) return x[part] < y[part] ? -1 : 1;
    return comparePre(x.pre, y.pre);
  }
  function partial(text2) {
    const m = PARTIAL.exec(text2);
    if (!m) return null;
    const wild = (s) => s === void 0 || /^[xX*]$/.test(s);
    return { major: +m[1], minor: wild(m[2]) ? null : +m[2], patch: wild(m[3]) ? null : +m[3], pre: m[4] || "" };
  }
  function comparators(token) {
    if (token === "" || token === "*" || token === "x" || token === "X") return [];
    const m = /^(>=|<=|>|<|=|\^|~)?(.+)$/.exec(token);
    const op = m[1] || "=";
    const p = partial(m[2]);
    if (!p) throw new Error("Not a version range: " + token);
    const lo = p.major + "." + (p.minor ?? 0) + "." + (p.patch ?? 0) + (p.pre ? "-" + p.pre : "");
    const nextMajor = p.major + 1 + ".0.0";
    const nextMinor = p.major + "." + ((p.minor ?? 0) + 1) + ".0";
    if (op === "^") {
      if (p.major > 0 || p.minor === null) return [[">=", lo], ["<", nextMajor]];
      if (p.minor > 0 || p.patch === null) return [[">=", lo], ["<", nextMinor]];
      return [[">=", lo], ["<", "0.0." + (p.patch + 1)]];
    }
    if (op === "~") return p.minor === null ? [[">=", lo], ["<", nextMajor]] : [[">=", lo], ["<", nextMinor]];
    if (op === "=") {
      if (p.minor === null) return [[">=", lo], ["<", nextMajor]];
      if (p.patch === null) return [[">=", lo], ["<", nextMinor]];
      return [["=", lo]];
    }
    if (op === ">") return p.minor === null ? [[">=", nextMajor]] : p.patch === null ? [[">=", nextMinor]] : [[">", lo]];
    if (op === "<=") return p.minor === null ? [["<", nextMajor]] : p.patch === null ? [["<", nextMinor]] : [["<=", lo]];
    return [[op, lo]];
  }
  function satisfies(version, range) {
    const v = parse(version);
    if (!v) return false;
    return String(range).split("||").some((set) => {
      const tokens = set.trim().replace(/(>=|<=|>|<|=|\^|~)\s+/g, "$1").split(/\s+/).filter(Boolean);
      const list = tokens.flatMap(comparators);
      if (v.pre.length && !list.some(([, wanted]) => parse(wanted).pre.length)) return false;
      return list.every(([op, wanted]) => {
        const c = compare(version, wanted);
        return op === "=" ? c === 0 : op === ">=" ? c >= 0 : op === ">" ? c > 0 : op === "<=" ? c <= 0 : c < 0;
      });
    });
  }
  function isRange(text2) {
    try {
      satisfies("1.0.0", text2);
      return typeof text2 === "string";
    } catch {
      return false;
    }
  }
  function highest(versions, range, { prerelease = false } = {}) {
    const ok = versions.filter((v) => isVersion(v) && (prerelease || parse(v).pre.length === 0) && (!range || satisfies(v, range)));
    return ok.sort(compare).pop() || null;
  }

  // src/zip.mjs
  var LIMITS = { maxEntries: 2e3, maxFile: 32 * 1024 * 1024, maxTotal: 64 * 1024 * 1024 };
  var te = new TextEncoder();
  var td = new TextDecoder("utf-8", { fatal: true });
  var TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 3988292384 ^ c >>> 1 : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes2) {
    let c = 4294967295;
    for (let i = 0; i < bytes2.length; i++) c = TABLE[(c ^ bytes2[i]) & 255] ^ c >>> 8;
    return (c ^ 4294967295) >>> 0;
  }
  var bad = (message) => new PluginError("BAD_ZIP", message);
  async function inflate(data, expected) {
    let reader;
    try {
      reader = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
      const chunks = [];
      let size = 0;
      for (; ; ) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > expected) {
          await reader.cancel();
          throw bad("A file in the ZIP is larger than it says it is.");
        }
        chunks.push(value);
      }
      const out = new Uint8Array(size);
      let at = 0;
      for (const chunk of chunks) {
        out.set(chunk, at);
        at += chunk.length;
      }
      return out;
    } catch (error) {
      if (error instanceof PluginError) throw error;
      throw bad("A file in the ZIP is damaged.");
    }
  }
  function checkName(name) {
    if (!name || name.length > 200 || name.startsWith("/") || name.includes("\\") || name.includes("\0") || /^[A-Za-z]:/.test(name) || name.split("/").some((part) => part === ".." || part === "." || part === "")) {
      throw bad("The ZIP has a file with an unsafe path: " + JSON.stringify(name.slice(0, 60)));
    }
  }
  async function readZip(input, limits = {}) {
    const max = { ...LIMITS, ...limits };
    const bytes2 = input instanceof Uint8Array ? input : new Uint8Array(input);
    const view = new DataView(bytes2.buffer, bytes2.byteOffset, bytes2.byteLength);
    let end = -1;
    for (let i = bytes2.length - 22; i >= Math.max(0, bytes2.length - 22 - 65535); i--) if (view.getUint32(i, true) === 101010256) {
      end = i;
      break;
    }
    if (end < 0) throw bad("This is not a ZIP file.");
    const count = view.getUint16(end + 10, true), cdSize = view.getUint32(end + 12, true), cdAt = view.getUint32(end + 16, true);
    if (count === 65535 || cdAt === 4294967295) throw bad("ZIP64 files are not supported.");
    if (count > max.maxEntries) throw bad("The ZIP has too many files.");
    if (cdAt + cdSize > end) throw bad("The ZIP is damaged.");
    const out = /* @__PURE__ */ new Map();
    let total = 0, p = cdAt;
    for (let n = 0; n < count; n++) {
      if (p + 46 > bytes2.length || view.getUint32(p, true) !== 33639248) throw bad("The ZIP is damaged.");
      const flags = view.getUint16(p + 8, true), method = view.getUint16(p + 10, true), crc = view.getUint32(p + 16, true);
      const csize = view.getUint32(p + 20, true), usize = view.getUint32(p + 24, true);
      const nameLength = view.getUint16(p + 28, true), extraLength = view.getUint16(p + 30, true), commentLength = view.getUint16(p + 32, true);
      const local = view.getUint32(p + 42, true);
      let name;
      try {
        name = td.decode(bytes2.subarray(p + 46, p + 46 + nameLength));
      } catch {
        throw bad("The ZIP has a file name that is not valid text.");
      }
      p += 46 + nameLength + extraLength + commentLength;
      if (name.endsWith("/")) continue;
      if (flags & 1) throw bad("The ZIP is password protected.");
      checkName(name);
      if (out.has(name)) throw bad("The ZIP lists " + name + " twice.");
      if (usize > max.maxFile) throw bad(name + " is too large.");
      total += usize;
      if (total > max.maxTotal) throw bad("The ZIP is too large when unpacked.");
      if (local + 30 > bytes2.length || view.getUint32(local, true) !== 67324752) throw bad("The ZIP is damaged.");
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      if (start + csize > end) throw bad("The ZIP is damaged.");
      const data = bytes2.subarray(start, start + csize);
      let content;
      if (method === 0) content = data.slice();
      else if (method === 8) content = await inflate(data, usize);
      else throw bad(name + " is compressed in a way that is not supported.");
      if (content.length !== usize || crc32(content) !== crc) throw bad(name + " does not match its checksum: the ZIP is damaged.");
      out.set(name, content);
    }
    const names = [...out.keys()];
    const roots = new Set(names.map((name) => name.split("/")[0]));
    if (names.length && names.every((name) => name.includes("/")) && roots.size === 1) {
      const root = [...roots][0] + "/";
      return new Map(names.map((name) => [name.slice(root.length), out.get(name)]));
    }
    return out;
  }
  async function deflate(data) {
    const stream = new Blob([data]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  var u16 = (n) => new Uint8Array([n & 255, n >>> 8 & 255]);
  var u32 = (n) => new Uint8Array([n & 255, n >>> 8 & 255, n >>> 16 & 255, n >>> 24 & 255]);
  var join = (parts) => {
    const out = new Uint8Array(parts.reduce((n, a) => n + a.length, 0));
    let at = 0;
    for (const a of parts) {
      out.set(a, at);
      at += a.length;
    }
    return out;
  };
  async function writeZip(files) {
    const entries = files instanceof Map ? [...files] : Object.entries(files);
    const body = [], central = [];
    let offset = 0;
    for (const [name, value] of entries) {
      checkName(name);
      const raw = typeof value === "string" ? te.encode(value) : value;
      const packed = await deflate(raw);
      const method = packed.length < raw.length ? 8 : 0;
      const data = method === 8 ? packed : raw;
      const nameBytes = te.encode(name), crc = crc32(raw);
      body.push(join([u32(67324752), u16(20), u16(2048), u16(method), u16(0), u16(33), u32(crc), u32(data.length), u32(raw.length), u16(nameBytes.length), u16(0), nameBytes, data]));
      central.push(join([u32(33639248), u16(20), u16(20), u16(2048), u16(method), u16(0), u16(33), u32(crc), u32(data.length), u32(raw.length), u16(nameBytes.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset), nameBytes]));
      offset += body[body.length - 1].length;
    }
    const directory = join(central);
    return join([...body, directory, u32(101010256), u16(0), u16(0), u16(entries.length), u16(entries.length), u32(directory.length), u32(offset), u16(0)]);
  }

  // src/manifest.mjs
  var ID = /^[a-z][a-z0-9-]{1,39}$/;
  var DB_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,60}$/;
  var REPOSITORY = /^https:\/\/github\.com\/[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;
  var ROUTE = /^\/[A-Za-z0-9/_-]{0,80}$/;
  var PERMISSIONS = {
    encryption: "Use encryption keys, and encrypt or decrypt data",
    indexeddb: "Create and use its own local databases",
    network: "Make network requests (for example to Supabase or GitHub)",
    navigation: "Add items to the app's navigation and settings",
    storage: "Ask for persistent storage and read how much is used",
    notifications: "Show notifications"
  };
  var PERMISSION_NOTICE = "These are what the plugin says it needs. They are shown so you can decide, and they are not a security boundary: a plugin runs inside the app, and can do anything the app can. Only install plugins you trust.";
  function describePermissions(manifest) {
    return manifest.permissions.map((permission) => ({ permission, meaning: PERMISSIONS[permission] || "(not a known permission)", enforced: false }));
  }
  var bad2 = (message) => new PluginError("BAD_MANIFEST", "The plugin's manifest.json is not valid: " + message);
  var text = (value, label, { max = 200, required = true } = {}) => {
    if (value === void 0 && !required) return "";
    if (typeof value !== "string" || required && !value.trim() || value.length > max) throw bad2(label + " must be text of up to " + max + " characters.");
    return value;
  };
  var path = (value, label) => {
    text(value, label, { max: 120 });
    if (value.startsWith("/") || value.includes("..") || value.includes("\\") || /[\0:]/.test(value)) throw bad2(label + " must be a plain relative path.");
    return value;
  };
  function validateManifest(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw bad2("it is not an object.");
    if (typeof raw.id !== "string" || !ID.test(raw.id)) throw bad2("id must be lower case letters, digits and - (2 to 40 characters).");
    const m = { id: raw.id, name: text(raw.name, "name", { max: 80 }) };
    if (typeof raw.version !== "string" || !isVersion(raw.version)) throw bad2("version must look like 1.2.3.");
    m.version = raw.version;
    m.description = text(raw.description, "description", { max: 500, required: false });
    if (raw.repository !== void 0 && raw.repository !== "" && !REPOSITORY.test(raw.repository)) throw bad2("repository must be a https://github.com/owner/name address.");
    m.repository = raw.repository || "";
    m.entry = path(raw.entry, "entry");
    m.stylesheet = raw.stylesheet === void 0 ? "" : path(raw.stylesheet, "stylesheet");
    if (typeof raw.hostApiVersion !== "string" || !isRange(raw.hostApiVersion)) throw bad2('hostApiVersion must be a version or a range such as ">=1.0.0".');
    m.hostApiVersion = raw.hostApiVersion;
    const deps = raw.dependencies === void 0 ? {} : raw.dependencies;
    if (!deps || typeof deps !== "object" || Array.isArray(deps)) throw bad2("dependencies must be an object of plugin id to version range.");
    m.dependencies = {};
    for (const [id, range] of Object.entries(deps)) {
      if (!ID.test(id) || id === m.id || typeof range !== "string" || !isRange(range)) throw bad2("dependency " + id + " is not valid.");
      m.dependencies[id] = range;
    }
    const optional = raw.optionalDependencies === void 0 ? {} : raw.optionalDependencies;
    if (!optional || typeof optional !== "object" || Array.isArray(optional)) throw bad2("optionalDependencies must be an object of plugin id to version range.");
    m.optionalDependencies = {};
    for (const [id, range] of Object.entries(optional)) {
      if (!ID.test(id) || id === m.id || id in m.dependencies || typeof range !== "string" || !isRange(range)) throw bad2("optional dependency " + id + " is not valid.");
      m.optionalDependencies[id] = range;
    }
    const list = (value, label, ok) => {
      if (value === void 0) return [];
      if (!Array.isArray(value) || !value.every((one) => typeof one === "string" && ok(one))) throw bad2(label + " is not valid.");
      return [...new Set(value)];
    };
    m.permissions = list(raw.permissions, "permissions", (p) => /^[a-z][a-z0-9-]{0,30}$/.test(p));
    m.provides = list(raw.provides, "provides", (p) => /^[a-z][A-Za-z0-9.]{1,60}$/.test(p));
    m.databases = list(raw.databases, "databases", (p) => DB_NAME.test(p));
    m.snapshotDatabases = list(raw.snapshotDatabases, "snapshotDatabases", (p) => DB_NAME.test(p));
    if (m.snapshotDatabases.some((name) => !m.databases.includes(name))) throw bad2("snapshotDatabases must be among databases.");
    const nav = raw.navigation === void 0 ? [] : raw.navigation;
    if (!Array.isArray(nav) || nav.length > 20) throw bad2("navigation must be a list.");
    m.navigation = nav.map((n) => {
      if (!n || typeof n !== "object" || typeof n.label !== "string" || !n.label.trim() || n.label.length > 40 || typeof n.route !== "string" || !ROUTE.test(n.route)) throw bad2("a navigation entry needs a label and a route.");
      return { label: n.label, route: n.route, icon: typeof n.icon === "string" ? n.icon.slice(0, 40) : "" };
    });
    return m;
  }

  // src/verify.mjs
  var td2 = new TextDecoder();
  var subtle = () => globalThis.crypto.subtle;
  var hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
  var base64 = {
    encode(bytes2) {
      let s = "";
      for (let i = 0; i < bytes2.length; i += 32768) s += String.fromCharCode(...bytes2.subarray(i, i + 32768));
      return btoa(s);
    },
    decode(text2) {
      const s = atob(String(text2).replace(/\s+/g, ""));
      const out = new Uint8Array(s.length);
      for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
      return out;
    }
  };
  var sha256Hex = async (bytes2) => hex(await subtle().digest("SHA-256", bytes2));
  var keyIdOf = async (spki) => (await sha256Hex(spki)).slice(0, 32);
  async function parsePublicKey(text2) {
    let spki;
    try {
      spki = base64.decode(String(text2).replace(/-----(BEGIN|END) PUBLIC KEY-----/g, ""));
    } catch {
      throw new PluginError("BAD_KEY", "That is not a public key.");
    }
    try {
      const key = await subtle().importKey("spki", spki, { name: "ECDSA", namedCurve: "P-256" }, true, ["verify"]);
      return { id: await keyIdOf(spki), spki, key };
    } catch {
      throw new PluginError("BAD_KEY", "That is not an ECDSA P-256 public key.");
    }
  }
  async function verifyRelease(files, trusted) {
    const sums = files.get("checksums.json");
    if (!sums) throw new PluginError("NO_CHECKSUMS", "This release has no checksums.json.");
    const sig = files.get("signature.sig");
    if (!sig) throw new PluginError("NO_SIGNATURE", "This release is not signed, so it cannot be trusted.");
    if (!trusted.length) throw new PluginError("NO_TRUSTED_KEYS", "The app has no trusted signing key, so it cannot check who made this release. Add one in the plugin settings.");
    let signature;
    try {
      signature = base64.decode(td2.decode(sig));
    } catch {
      throw new PluginError("BAD_SIGNATURE", "The signature file is damaged.");
    }
    let signer = null;
    for (const one of trusted) {
      let ok = false;
      try {
        ok = await subtle().verify({ name: "ECDSA", hash: "SHA-256" }, one.key, signature, sums);
      } catch {
        ok = false;
      }
      if (ok) {
        signer = { id: one.id, name: one.name };
        break;
      }
    }
    if (!signer) throw new PluginError("BAD_SIGNATURE", "This release was not signed by any key the app trusts.");
    let checksums;
    try {
      checksums = JSON.parse(td2.decode(sums));
    } catch {
      throw new PluginError("NO_CHECKSUMS", "checksums.json is damaged.");
    }
    if (!checksums || checksums.algorithm !== "SHA-256" || !checksums.files || typeof checksums.files !== "object") throw new PluginError("NO_CHECKSUMS", "checksums.json is not in a format this app knows.");
    const expected = Object.keys(checksums.files).sort();
    const actual = [...files.keys()].filter((name) => name !== "checksums.json" && name !== "signature.sig").sort();
    const extra = actual.filter((name) => !expected.includes(name)), missing = expected.filter((name) => !files.has(name));
    if (extra.length || missing.length) throw new PluginError("FILE_LIST", "The files in this release are not the files that were signed" + (extra.length ? " (extra: " + extra.join(", ") + ")" : "") + (missing.length ? " (missing: " + missing.join(", ") + ")" : "") + ".", { extra, missing });
    for (const name of expected) {
      if (await sha256Hex(files.get(name)) !== checksums.files[name]) throw new PluginError("CHECKSUM", name + " has been changed since it was signed.");
    }
    const manifestBytes = files.get("manifest.json");
    if (!manifestBytes) throw new PluginError("NO_MANIFEST", "This release has no manifest.json.");
    let raw;
    try {
      raw = JSON.parse(td2.decode(manifestBytes));
    } catch {
      throw new PluginError("BAD_MANIFEST", "manifest.json is not valid JSON.");
    }
    const manifest = validateManifest(raw);
    if (!files.has(manifest.entry)) throw new PluginError("MISSING_ENTRY", "The release does not contain " + manifest.entry + ".");
    if (manifest.stylesheet && !files.has(manifest.stylesheet)) throw new PluginError("MISSING_ENTRY", "The release does not contain " + manifest.stylesheet + ".");
    return { manifest, signer, checksums };
  }

  // src/events.mjs
  function createEvents(onError = () => {
  }) {
    const handlers = /* @__PURE__ */ new Map();
    function on(name, fn) {
      if (typeof fn !== "function") throw new TypeError("An event handler is a function.");
      if (!handlers.has(name)) handlers.set(name, /* @__PURE__ */ new Set());
      handlers.get(name).add(fn);
      return () => off(name, fn);
    }
    function off(name, fn) {
      const set = handlers.get(name);
      if (set) {
        set.delete(fn);
        if (!set.size) handlers.delete(name);
      }
    }
    function once(name, fn) {
      const stop = on(name, (detail, n) => {
        stop();
        return fn(detail, n);
      });
      return stop;
    }
    function emit(name, detail) {
      for (const fn of [...handlers.get(name) || [], ...handlers.get("*") || []]) {
        try {
          const result = fn(detail, name);
          if (result && typeof result.catch === "function") result.catch((error) => onError(error, name));
        } catch (error) {
          onError(error, name);
        }
      }
    }
    return { on, off, once, emit, count: (name) => (handlers.get(name) || /* @__PURE__ */ new Set()).size };
  }

  // src/storage.mjs
  function createStorage(nav) {
    const has = (fn) => !!nav && typeof nav[fn] === "function";
    async function usage() {
      if (!has("estimate")) return { supported: false };
      const estimate = await nav.estimate();
      const used = estimate.usage || 0, quota = estimate.quota || 0;
      return { supported: true, usage: used, quota, free: Math.max(0, quota - used), percent: quota ? used / quota : 0, persisted: has("persisted") ? !!await nav.persisted() : false };
    }
    async function request() {
      if (!has("persist")) return { supported: false, persisted: false };
      let persisted = has("persisted") ? !!await nav.persisted() : false;
      if (!persisted) persisted = !!await nav.persist();
      return { supported: true, persisted };
    }
    function watch(fn, { everyMs = 6e4, warnAt = 0.8, timers = globalThis } = {}) {
      let stopped = false;
      const tick = async () => {
        if (stopped) return;
        try {
          const u = await usage();
          if (!stopped) fn({ ...u, warn: !!u.supported && u.percent >= warnAt });
        } catch {
        }
      };
      tick();
      const handle = timers.setInterval(tick, everyMs);
      if (handle && typeof handle.unref === "function") handle.unref();
      return () => {
        stopped = true;
        timers.clearInterval(handle);
      };
    }
    return {
      usage,
      request,
      watch,
      estimate: has("estimate") ? () => nav.estimate() : void 0,
      persisted: has("persisted") ? () => nav.persisted() : void 0,
      persist: has("persist") ? () => nav.persist() : void 0
    };
  }

  // src/dexietools.mjs
  var PROTECTED_DATABASES = ["plugins.db", "keys.db", "api-keys.db"];
  function createDexieTools(Dexie) {
    const isProtected = (name) => PROTECTED_DATABASES.includes(name);
    async function open(name) {
      const db = new Dexie(name);
      await db.open();
      return db;
    }
    const schemaOf = (db) => Object.fromEntries(db.tables.map((t) => [t.name, [t.schema.primKey.src, ...t.schema.indexes.map((i) => i.src)].join(",")]));
    async function names() {
      return (await Dexie.getDatabaseNames()).sort();
    }
    async function exists(name) {
      return Dexie.exists(name);
    }
    async function describe(name) {
      const db = await open(name);
      try {
        return {
          name,
          version: Math.round(db.verno),
          tables: await Promise.all(db.tables.map(async (t) => ({ name: t.name, primaryKey: t.schema.primKey.src, indexes: t.schema.indexes.map((i) => i.src), count: await t.count() })))
        };
      } finally {
        db.close();
      }
    }
    async function snapshot(list) {
      const databases = {};
      for (const name of list) {
        if (!await exists(name)) continue;
        const db = await open(name);
        try {
          const tables = {};
          for (const t of db.tables) {
            const inbound = !!t.schema.primKey.keyPath;
            tables[t.name] = inbound ? { rows: await t.toArray() } : { rows: await t.toArray(), keys: await t.toCollection().primaryKeys() };
          }
          databases[name] = { version: Math.round(db.verno), schema: schemaOf(db), tables };
        } finally {
          db.close();
        }
      }
      return { takenAt: (/* @__PURE__ */ new Date()).toISOString(), databases };
    }
    async function restore(snap) {
      for (const [name, one] of Object.entries(snap.databases)) {
        await Dexie.delete(name);
        const db = new Dexie(name);
        db.version(one.version).stores(one.schema);
        await db.open();
        try {
          for (const [table, data] of Object.entries(one.tables)) {
            if (data.keys) await db.table(table).bulkPut(data.rows, data.keys);
            else if (data.rows.length) await db.table(table).bulkPut(data.rows);
          }
        } finally {
          db.close();
        }
      }
    }
    async function remove(name) {
      await Dexie.delete(name);
    }
    return { names, exists, describe, snapshot, restore, remove, open, isProtected, PROTECTED: PROTECTED_DATABASES };
  }

  // src/github.mjs
  var RELEASE_ASSET = "plugin-release.zip";
  var MAX_BUNDLE = 25 * 1024 * 1024;
  var TAG = /^v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/;
  function parseRepository(input) {
    const text2 = String(input || "").trim().replace(/\/+$/, "").replace(/\.git$/, "");
    const m = /^(?:https:\/\/(?:www\.)?github\.com\/|github\.com\/)?([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9._-]{1,100})$/.exec(text2);
    if (!m || m[2] === "." || m[2] === "..") throw new PluginError("BAD_REPOSITORY", "That is not a GitHub repository address. Use https://github.com/owner/name.");
    return { owner: m[1], repo: m[2], url: "https://github.com/" + m[1] + "/" + m[2] };
  }
  function createGitHub({ fetch: fetch2, getToken }) {
    async function request(url, accept, what) {
      if (typeof fetch2 !== "function") throw new PluginError("NETWORK", "This browser cannot make the request.");
      const headers = { Accept: accept };
      const token = getToken ? await getToken() : null;
      if (token) headers.Authorization = "Bearer " + token;
      let response;
      try {
        response = await fetch2(url, { headers, credentials: "omit", redirect: "follow" });
      } catch {
        throw new PluginError("NETWORK", "Could not reach GitHub. Check the connection.");
      }
      if (response.ok) return response;
      if (response.status === 404) throw new PluginError("NOT_FOUND", what + " was not found. If the repository is private, add an access token that can read it.");
      if (response.status === 401) throw new PluginError("UNAUTHORIZED", "GitHub did not accept the access token.");
      if (response.status === 403 || response.status === 429) throw new PluginError("RATE_LIMIT", "GitHub is limiting requests" + (token ? "." : " (60 an hour without an access token). Add one to raise the limit."));
      throw new PluginError("GITHUB", "GitHub answered " + response.status + " for " + what + ".");
    }
    async function releases(repository) {
      const repo = parseRepository(repository);
      const response = await request("https://api.github.com/repos/" + repo.owner + "/" + repo.repo + "/releases?per_page=30", "application/vnd.github+json", repo.url);
      const list = await response.json();
      if (!Array.isArray(list)) throw new PluginError("GITHUB", "GitHub's answer for " + repo.url + " was not a list of releases.");
      return list.filter((r) => r && !r.draft && typeof r.tag_name === "string" && TAG.test(r.tag_name)).map((r) => ({
        tag: r.tag_name,
        version: TAG.exec(r.tag_name)[1],
        prerelease: !!r.prerelease,
        publishedAt: r.published_at || "",
        assets: (Array.isArray(r.assets) ? r.assets : []).map((a) => ({ name: a.name, id: a.id, url: a.url, size: a.size }))
      }));
    }
    async function bytesOf(asset, what, limit) {
      if (asset.size > limit) throw new PluginError("TOO_LARGE", what + " is larger than this app will download.");
      const response = await request(asset.url, "application/octet-stream", what);
      const bytes2 = new Uint8Array(await response.arrayBuffer());
      if (bytes2.length > limit) throw new PluginError("TOO_LARGE", what + " is larger than this app will download.");
      return bytes2;
    }
    async function bundle(release, repository) {
      const asset = release.assets.find((a) => a.name === RELEASE_ASSET);
      if (!asset) throw new PluginError("NO_BUNDLE", "Release " + release.tag + " has no " + RELEASE_ASSET + ".");
      return bytesOf(asset, release.tag + " of " + parseRepository(repository).repo, MAX_BUNDLE);
    }
    async function manifestOf(release) {
      const asset = release.assets.find((a) => a.name === "manifest.json");
      if (!asset) return null;
      try {
        return validateManifest(JSON.parse(new TextDecoder().decode(await bytesOf(asset, "manifest.json", 256 * 1024))));
      } catch (error) {
        if (error instanceof PluginError && error.code !== "BAD_MANIFEST" && error.code !== "TOO_LARGE") throw error;
        return null;
      }
    }
    return { releases, bundle, manifestOf };
  }

  // src/pluginsdb.mjs
  function openPluginsDb(Dexie, name = "plugins.db") {
    const db = new Dexie(name);
    db.version(1).stores({
      plugins: "id",
      // one row per installed plugin: version, enabled, error, config, pinned
      bundles: "[id+version], id",
      // the verified release files of each retained version (kept for rollback)
      snapshots: "[id+version], id",
      // data copies taken before an update, for restoring on rollback
      history: "++seq, pluginId, at",
      // installs, updates, rollbacks, enables, errors
      trust: "id",
      // trusted signing keys
      repos: "url"
      // repositories the user has added
    });
    return db;
  }

  // src/ui/kit.mjs
  var kit_exports = {};
  __export(kit_exports, {
    askPassword: () => askPassword,
    button: () => button,
    bytes: () => bytes,
    clear: () => clear,
    confirmBox: () => confirmBox,
    dialog: () => dialog,
    download: () => download,
    formBox: () => formBox,
    h: () => h,
    pickFile: () => pickFile,
    pill: () => pill,
    put: () => put,
    runWith: () => runWith,
    statusLine: () => statusLine,
    when: () => when
  });
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [name, value] of Object.entries(attrs || {})) {
      if (value === false || value === null || value === void 0) continue;
      if (name === "class") el.className = value;
      else if (name === "text") el.textContent = value;
      else if (name === "value") el.value = value;
      else if (name === "checked" || name === "disabled" || name === "selected" || name === "hidden") el[name] = !!value;
      else if (name.startsWith("on") && typeof value === "function") el.addEventListener(name.slice(2), value);
      else el.setAttribute(name, value === true ? "" : String(value));
    }
    return put(el, ...children);
  }
  function put(parent, ...children) {
    const add = (child) => {
      if (child === null || child === void 0 || child === false) return;
      if (Array.isArray(child)) child.forEach(add);
      else parent.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
    };
    children.forEach(add);
    return parent;
  }
  var clear = (el) => {
    while (el.firstChild) el.removeChild(el.firstChild);
    return el;
  };
  function when(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? "" : d.toLocaleString(void 0, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  }
  function bytes(n) {
    if (!Number.isFinite(n)) return "";
    const units = ["B", "KB", "MB", "GB"];
    let i = 0, v = n;
    while (v >= 1024 && i < units.length - 1) {
      v /= 1024;
      i++;
    }
    return (i ? v.toFixed(v < 10 ? 1 : 0) : v) + " " + units[i];
  }
  function statusLine() {
    const el = h("p", { class: "said", role: "status", "aria-live": "polite" });
    const say = (message, bad3) => {
      el.textContent = message || "";
      el.classList.toggle("bad", !!bad3);
    };
    return { el, say };
  }
  function runWith(button2, say, action) {
    return async () => {
      if (button2.disabled) return;
      button2.disabled = true;
      say("");
      try {
        await action();
      } catch (error) {
        say(error && error.message ? error.message : String(error), true);
      } finally {
        button2.disabled = false;
      }
    };
  }
  function button(label, onClick, { danger = false, flat = true, say, title } = {}) {
    const el = h("button", { type: "button", class: (flat && !danger ? "flat" : "") + (danger ? " danger" : ""), title });
    el.textContent = label;
    el.addEventListener("click", say ? runWith(el, say, onClick) : onClick);
    return el;
  }
  function pill(text2, tone) {
    return h("span", { class: "pill", "data-tone": tone || "", text: text2 });
  }
  function pickFile({ accept = "", kind = "text" } = {}) {
    return new Promise((resolve) => {
      const input = h("input", { type: "file", accept, style: "position:fixed;left:-9999px" });
      let settled = false;
      const done = (value) => {
        if (!settled) {
          settled = true;
          input.remove();
          resolve(value);
        }
      };
      input.addEventListener("change", async () => {
        const file = input.files && input.files[0];
        if (!file) return done(null);
        try {
          done({ name: file.name, data: kind === "bytes" ? new Uint8Array(await file.arrayBuffer()) : await file.text() });
        } catch {
          done(null);
        }
      });
      input.addEventListener("cancel", () => done(null));
      document.body.appendChild(input);
      input.click();
    });
  }
  function download(filename, text2, type = "application/json") {
    const url = URL.createObjectURL(new Blob([text2], { type }));
    const a = h("a", { href: url, download: filename, style: "display:none" });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1e3);
  }
  function dialog({ title, body, actions, onCancel = () => {
  } }) {
    const previous = document.activeElement;
    const box = h("div", { class: "pc-dialog", role: "dialog", "aria-modal": "true", "aria-label": title }, h("h3", { text: title }), body, h("div", { class: "row pc-actions" }, actions));
    const overlay = h("div", { class: "pc-overlay" }, box);
    const close = () => {
      overlay.remove();
      document.removeEventListener("keydown", onKey, true);
      if (previous && previous.focus) previous.focus();
    };
    const onKey = (event) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        close();
        onCancel();
      }
    };
    document.addEventListener("keydown", onKey, true);
    document.body.appendChild(overlay);
    const first = box.querySelector("input, select, textarea, button");
    if (first) first.focus();
    return { close, box };
  }
  function askPassword(info = {}) {
    return new Promise((resolve) => {
      const field = h("input", { type: "password", autocomplete: "current-password", "aria-label": "Password", placeholder: "Password" });
      const said = h("p", { class: "said bad" });
      let ui;
      const finish = (value) => {
        field.value = "";
        ui.close();
        resolve(value);
      };
      const submit = () => {
        if (!field.value) {
          said.textContent = "Type the password.";
          return;
        }
        finish(field.value);
      };
      field.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          submit();
        }
      });
      ui = dialog({
        title: info.name ? "Unlock \u201C" + info.name + "\u201D" : "Unlock",
        body: h("div", null, h("p", { class: "said", text: "The key stays unlocked only in memory, and locks again by its own rule." }), field, said),
        actions: [button("Cancel", () => finish(null)), button("Unlock", submit, { flat: false })],
        onCancel: () => {
          field.value = "";
          resolve(null);
        }
      });
    });
  }
  function confirmBox({ title, message, confirm = "OK", danger = false, typeToConfirm = "", details = null }) {
    return new Promise((resolve) => {
      const typed = typeToConfirm ? h("input", { type: "text", "aria-label": "Type " + typeToConfirm + " to confirm", placeholder: typeToConfirm, autocomplete: "off" }) : null;
      let ui;
      const finish = (value) => {
        ui.close();
        resolve(value);
      };
      const go = button(confirm, () => finish(true), { danger, flat: false });
      if (typed) {
        go.disabled = true;
        typed.addEventListener("input", () => {
          go.disabled = typed.value.trim() !== typeToConfirm;
        });
      }
      ui = dialog({
        title,
        body: h("div", null, h("p", { text: message }), details, typed ? h("p", { class: "said", text: "Type " + typeToConfirm + " to go on." }) : null, typed),
        actions: [button("Cancel", () => finish(false)), go],
        onCancel: () => resolve(false)
      });
    });
  }
  function formBox({ title, fields, submit = "Save", note = "" }) {
    return new Promise((resolve) => {
      const inputs = {};
      const said = h("p", { class: "said bad" });
      const rows = fields.map((f) => {
        const control = f.type === "select" ? h("select", { "aria-label": f.label }, f.options.map((o) => h("option", { value: o.value, selected: o.value === f.value, text: o.label }))) : f.type === "textarea" ? h("textarea", { rows: 3, "aria-label": f.label, value: f.value || "", placeholder: f.placeholder || "" }) : f.type === "checkbox" ? h("input", { type: "checkbox", checked: !!f.value, "aria-label": f.label }) : h("input", { type: f.type || "text", "aria-label": f.label, value: f.value || "", placeholder: f.placeholder || "", autocomplete: f.type === "password" ? "new-password" : "off" });
        inputs[f.name] = control;
        return f.type === "checkbox" ? h("label", { class: "check" }, control, h("span", { text: f.label })) : h("label", null, h("span", { text: f.label }), control, f.hint ? h("small", { class: "said", text: f.hint }) : null);
      });
      let ui;
      const finish = (value) => {
        for (const f of fields) if (f.type === "password") inputs[f.name].value = "";
        ui.close();
        resolve(value);
      };
      const go = () => {
        const out = {};
        for (const f of fields) {
          const v = f.type === "checkbox" ? inputs[f.name].checked : inputs[f.name].value;
          if (f.required && !String(v).trim()) {
            said.textContent = f.label + " is needed.";
            return;
          }
          out[f.name] = f.type === "checkbox" ? v : f.type === "password" ? v : typeof v === "string" ? v.trim() : v;
        }
        finish(out);
      };
      ui = dialog({
        title,
        body: h("div", null, note ? h("p", { class: "said", text: note }) : null, rows, said),
        actions: [button("Cancel", () => finish(null)), button(submit, go, { flat: false })],
        onCancel: () => resolve(null)
      });
    });
  }

  // src/core.mjs
  var HOST_API_VERSION = "1.0.0";
  var KEEP_VERSIONS = 5;
  var MAX_HISTORY = 500;
  var MAX_CONFIG = 100 * 1024;
  var td3 = new TextDecoder();
  var te2 = new TextEncoder();
  var now = () => (/* @__PURE__ */ new Date()).toISOString();
  var MIME = { svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", json: "application/json", txt: "text/plain", css: "text/css", woff2: "font/woff2" };
  async function defaultImport(code) {
    if (typeof document !== "undefined" && typeof URL.createObjectURL === "function") {
      const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
      try {
        return await import(
          /* @vite-ignore */
          url
        );
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    return import("data:text/javascript;base64," + base64.encode(te2.encode(code)));
  }
  function createCore(options = {}) {
    const Dexie = options.Dexie;
    if (typeof Dexie !== "function") throw new Error("createCore needs Dexie.");
    const app = Object.freeze({ name: "app", version: "", ...options.app || {} });
    const events = createEvents();
    const storage = createStorage(options.storage);
    const dexie = createDexieTools(Dexie);
    const db = openPluginsDb(Dexie, options.dbName || "plugins.db");
    const github = createGitHub({ fetch: options.fetch || (typeof fetch === "function" ? fetch.bind(globalThis) : void 0), getToken: () => options.getToken ? options.getToken() : null });
    const importModule = options.importModule || defaultImport;
    const timers = options.timers || globalThis;
    const hookTimeoutMs = options.hookTimeoutMs ?? 3e4;
    const services = /* @__PURE__ */ new Map();
    const running = /* @__PURE__ */ new Map();
    const regs = /* @__PURE__ */ new Map();
    let keyCache = null;
    async function must(id) {
      const record = await db.plugins.get(id);
      if (!record) throw new PluginError("NOT_INSTALLED", "No plugin called " + id + " is installed.");
      return record;
    }
    async function log(entry) {
      await db.history.add({ at: now(), ok: true, ...entry });
      const count = await db.history.count();
      if (count > MAX_HISTORY) await db.history.orderBy("seq").limit(count - MAX_HISTORY).delete();
    }
    function call(plugin, hook, host, arg) {
      if (typeof plugin[hook] !== "function") return Promise.resolve();
      let timer;
      return Promise.race([
        Promise.resolve().then(() => plugin[hook](host, arg)),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new PluginError("HOOK_TIMEOUT", "The plugin did not finish " + hook + " in time.")), hookTimeoutMs);
        })
      ]).finally(() => clearTimeout(timer));
    }
    async function trustedKeys() {
      if (!keyCache) {
        keyCache = [];
        for (const row of await db.trust.toArray()) {
          try {
            keyCache.push({ id: row.id, name: row.name, key: (await parsePublicKey(row.publicKey)).key });
          } catch {
          }
        }
      }
      return keyCache;
    }
    const trust = {
      async list() {
        return (await db.trust.toArray()).map(({ id, name, builtin, addedAt }) => ({ id, name, builtin: !!builtin, addedAt })).sort((a, b) => a.name.localeCompare(b.name));
      },
      async add(name, publicKey, { builtin = false } = {}) {
        if (typeof name !== "string" || !name.trim() || name.length > 80) throw new PluginError("BAD_KEY", "A trusted key needs a name.");
        const parsed = await parsePublicKey(publicKey);
        const existing = await db.trust.get(parsed.id);
        if (existing) return { id: parsed.id, name: existing.name, added: false };
        await db.trust.put({ id: parsed.id, name: name.trim(), publicKey: base64.encode(parsed.spki), builtin, addedAt: now() });
        keyCache = null;
        if (!builtin) await log({ kind: "trust", message: "Trusted signing key added: " + name.trim() + " (" + parsed.id.slice(0, 8) + ")" });
        return { id: parsed.id, name: name.trim(), added: true };
      },
      /** Plugins that were signed by this key, and so will not run again once it is gone. */
      async signedBy(id) {
        return (await db.plugins.toArray()).filter((r) => r.signer === id).map((r) => r.id);
      },
      async remove(id, { confirm = false } = {}) {
        const row = await db.trust.get(id);
        if (!row) throw new PluginError("NOT_FOUND", "No such trusted key.");
        if (row.builtin) throw new PluginError("TRUST_BUILTIN", "This key comes with the app and cannot be removed here.");
        const affected = await trust.signedBy(id);
        if (affected.length && confirm !== true) throw new PluginError("TRUST_IN_USE", "These plugins were signed by this key and will stop working: " + affected.join(", ") + ".", { affected });
        await db.trust.delete(id);
        keyCache = null;
        await log({ kind: "trust", message: "Trusted signing key removed: " + row.name });
        for (const plugin of affected) {
          if (running.has(plugin)) {
            try {
              await disable(plugin, { cascade: true });
            } catch {
            }
          }
          await db.plugins.update(plugin, { error: "Its signing key was removed, so it will not run." });
        }
        return { removed: id, stopped: affected };
      }
    };
    function regsOf(id) {
      if (!regs.has(id)) regs.set(id, { navigation: [], settings: [], pages: [], components: /* @__PURE__ */ new Map(), tasks: /* @__PURE__ */ new Map(), services: /* @__PURE__ */ new Set(), listeners: /* @__PURE__ */ new Set(), urls: /* @__PURE__ */ new Set(), style: null });
      return regs.get(id);
    }
    function cleanup(id) {
      const reg = regs.get(id);
      if (!reg) return;
      for (const name of reg.services) {
        services.delete(name);
        events.emit("service:unregistered", { name, owner: id });
      }
      for (const off of reg.listeners) off();
      for (const handle of reg.tasks.values()) timers.clearInterval(handle);
      for (const url of reg.urls) {
        try {
          URL.revokeObjectURL(url);
        } catch {
        }
      }
      if (reg.style && reg.style.remove) reg.style.remove();
      regs.delete(id);
      events.emit("ui:changed");
    }
    function makeHost(record, files) {
      const id = record.id, manifest = record.manifest, reg = regsOf(id);
      const declared = manifest.navigation.map((n) => n.route);
      const routeOk = (route) => !declared.length || declared.some((d) => route === d || route.startsWith(d + "/"));
      const needRoute = (route) => {
        if (typeof route !== "string" || !route.startsWith("/")) throw new PluginError("BAD_ROUTE", "A route starts with /.");
        if (!routeOk(route)) throw new PluginError("NOT_DECLARED", id + " did not declare the route " + route + " in its manifest.");
      };
      const changed = () => events.emit("ui:changed");
      return Object.freeze({
        id,
        apiVersion: HOST_API_VERSION,
        app,
        Dexie,
        dexie,
        storage,
        services: Object.freeze({
          get: (name) => services.get(name) ? services.get(name).api : void 0,
          names: () => [...services.keys()],
          register(name, api) {
            if (!manifest.provides.includes(name)) throw new PluginError("NOT_DECLARED", id + " did not declare the service " + name + " in its manifest.");
            const taken = services.get(name);
            if (taken && taken.owner !== id) throw new PluginError("SERVICE_TAKEN", "Another plugin already provides " + name + ".");
            services.set(name, { api, owner: id });
            reg.services.add(name);
            events.emit("service:registered", { name, owner: id });
          },
          unregister(name) {
            const one = services.get(name);
            if (one && one.owner === id) {
              services.delete(name);
              reg.services.delete(name);
              events.emit("service:unregistered", { name, owner: id });
            }
          }
        }),
        events: Object.freeze({
          on(name, fn) {
            const off = events.on(name, fn);
            reg.listeners.add(off);
            return off;
          },
          emit: (name, detail) => events.emit(id + ":" + name, detail)
        }),
        ui: Object.freeze({
          registerNavigation(item) {
            if (!item || typeof item.label !== "string" || !item.label.trim()) throw new PluginError("BAD_UI", "A navigation item needs a label.");
            needRoute(item.route);
            reg.navigation.push({ label: item.label, route: item.route, icon: item.icon || "", order: Number(item.order) || 0 });
            changed();
          },
          registerSettings(section) {
            if (!section || typeof section.id !== "string" || typeof section.title !== "string" || typeof section.render !== "function") throw new PluginError("BAD_UI", "A settings section needs an id, a title and render(container).");
            reg.settings.push({ id: section.id, title: section.title, order: Number(section.order) || 0, render: section.render });
            changed();
          },
          registerPage(page) {
            if (!page || typeof page.render !== "function") throw new PluginError("BAD_UI", "A page needs render(container).");
            needRoute(page.route);
            reg.pages.push({ route: page.route, title: page.title || "", render: page.render });
            changed();
          },
          registerComponent(name, factory) {
            if (typeof name !== "string" || typeof factory !== "function") throw new PluginError("BAD_UI", "A component needs a name and a function.");
            reg.components.set(name, factory);
          },
          askPassword: (info) => options.askPassword ? options.askPassword(info) : Promise.reject(new PluginError("NO_PROMPT", "This app cannot ask for a password.")),
          kit: kit_exports,
          // h(), button(), confirmBox(), formBox()...: to build a screen in the host's own look
          notify: (message) => events.emit("ui:notify", { plugin: id, message: String(message).slice(0, 300) }),
          refresh: changed
        }),
        tasks: Object.freeze({
          /** Runs fn now and then every everyMs while the app is open and the plugin is enabled. */
          register(name, fn, { everyMs = 0 } = {}) {
            if (typeof fn !== "function") throw new PluginError("BAD_TASK", "A task is a function.");
            if (everyMs && reg.tasks.has(name)) timers.clearInterval(reg.tasks.get(name));
            const run = () => {
              try {
                const r = fn();
                if (r && r.catch) r.catch(() => {
                });
              } catch {
              }
            };
            if (everyMs > 0) {
              const handle = timers.setInterval(run, Math.max(1e3, everyMs));
              if (handle && handle.unref) handle.unref();
              reg.tasks.set(name, handle);
            }
            return run;
          }
        }),
        config: Object.freeze({
          get: async () => JSON.parse(JSON.stringify((await db.plugins.get(id) || {}).config || {})),
          set: (config) => setConfig(id, config)
        }),
        onBackground: (fn) => options.onBackground ? options.onBackground(fn) : () => {
        },
        asset(path2) {
          const bytes2 = files && files.get("assets/" + path2);
          if (!bytes2 || typeof URL === "undefined" || !URL.createObjectURL) return null;
          const url = URL.createObjectURL(new Blob([bytes2], { type: MIME[(path2.split(".").pop() || "").toLowerCase()] || "application/octet-stream" }));
          reg.urls.add(url);
          return url;
        }
      });
    }
    async function loadModule(record) {
      const stored = await db.bundles.get([record.id, record.version]);
      if (!stored) throw new PluginError("NO_BUNDLE", record.name + " " + record.version + " is not stored on this device.");
      const files = new Map(Object.entries(stored.files));
      const verified = await verifyRelease(files, await trustedKeys());
      if (verified.manifest.id !== record.id || verified.manifest.version !== record.version) throw new PluginError("MISMATCH", "The stored files are not " + record.id + " " + record.version + ".");
      let module;
      try {
        module = await importModule(td3.decode(files.get(verified.manifest.entry)));
      } catch (error) {
        throw new PluginError("LOAD_FAILED", record.name + " could not be loaded: " + messageOf(error));
      }
      const plugin = module && module.default;
      if (!plugin || typeof plugin !== "object") throw new PluginError("BAD_PLUGIN", record.name + " does not export a plugin as its default export.");
      return { plugin, files, manifest: verified.manifest };
    }
    function requireRunningDependencies(manifest) {
      for (const [dep, range] of Object.entries(manifest.dependencies)) {
        const one = running.get(dep);
        if (!one) throw new PluginError("DEPENDENCY_DISABLED", manifest.name + " needs " + dep + ", which is not installed and enabled.");
        if (!satisfies(one.version, range)) throw new PluginError("DEPENDENCY_VERSION", manifest.name + " needs " + dep + " " + range + ", and " + one.version + " is running.");
      }
    }
    async function start(id) {
      const record = await must(id);
      const { plugin, files, manifest } = await loadModule(record);
      requireRunningDependencies(manifest);
      const host = makeHost(record, files);
      const reg = regsOf(id);
      if (manifest.stylesheet && typeof document !== "undefined") {
        const style = document.createElement("style");
        style.setAttribute("data-plugin-style", id);
        style.textContent = td3.decode(files.get(manifest.stylesheet));
        document.head.appendChild(style);
        reg.style = style;
      }
      running.set(id, { plugin, host, version: record.version, manifest });
      try {
        await call(plugin, "initialize", host);
        await call(plugin, "enable", host);
      } catch (error) {
        try {
          await call(plugin, "disable", host);
        } catch {
        }
        cleanup(id);
        running.delete(id);
        throw error;
      }
      events.emit("plugin:started", { id, version: record.version });
      events.emit("ui:changed");
    }
    async function stop(id) {
      const one = running.get(id);
      if (!one) return;
      let failure = null;
      try {
        await call(one.plugin, "disable", one.host);
      } catch (error) {
        failure = error;
      }
      cleanup(id);
      running.delete(id);
      events.emit("plugin:stopped", { id });
      if (failure) await log({ pluginId: id, kind: "error", ok: false, message: "disable: " + messageOf(failure) });
    }
    function runningDependentsOf(id, out = []) {
      for (const [other, one] of running) {
        if (one.manifest.dependencies[id] !== void 0 && !out.includes(other)) {
          runningDependentsOf(other, out);
          out.push(other);
        }
      }
      return out;
    }
    async function installedDependentsOf(id) {
      return (await db.plugins.toArray()).filter((r) => r.id !== id && r.manifest.dependencies[id] !== void 0).map((r) => r.id);
    }
    function startOrder(records) {
      const byId = new Map(records.map((r) => [r.id, r]));
      const out = [], seen = /* @__PURE__ */ new Set(), visiting = /* @__PURE__ */ new Set();
      const visit = (r) => {
        if (seen.has(r.id)) return;
        if (visiting.has(r.id)) throw new PluginError("CYCLE", "Plugins depend on each other in a circle (" + r.id + ").");
        visiting.add(r.id);
        for (const dep of [...Object.keys(r.manifest.dependencies), ...Object.keys(r.manifest.optionalDependencies || {})]) if (byId.has(dep)) visit(byId.get(dep));
        visiting.delete(r.id);
        seen.add(r.id);
        out.push(r);
      };
      records.forEach(visit);
      return out;
    }
    async function init() {
      await db.open();
      for (const one of options.trustedKeys || []) await trust.add(one.name, one.publicKey, { builtin: true });
      const enabled = (await db.plugins.toArray()).filter((r) => r.enabled);
      let ordered;
      try {
        ordered = startOrder(enabled);
      } catch {
        ordered = enabled;
      }
      const failed = [];
      for (const record of ordered) {
        try {
          await start(record.id);
          await db.plugins.update(record.id, { error: null });
        } catch (error) {
          failed.push({ id: record.id, message: messageOf(error) });
          await db.plugins.update(record.id, { error: messageOf(error) });
          await log({ pluginId: record.id, kind: "error", ok: false, to: record.version, message: messageOf(error) });
        }
      }
      events.emit("core:ready", { failed });
      return { started: [...running.keys()], failed };
    }
    async function prepare(source) {
      let bytes2, repository = "";
      if (source && source.zip) bytes2 = source.zip;
      else if (source && source.repository) {
        repository = parseRepository(source.repository).url;
        const list2 = await github.releases(repository);
        const release = source.version ? list2.find((r) => r.version === source.version) : list2.filter((r) => !r.prerelease).sort((a, b) => compare(b.version, a.version))[0];
        if (!release) throw new PluginError("NO_VERSION", source.version ? "There is no release " + source.version + " in " + repository + "." : repository + " has no releases yet.");
        bytes2 = await github.bundle(release, repository);
      } else throw new PluginError("BAD_SOURCE", "Give a GitHub repository or a ZIP file.");
      const files = await readZip(bytes2);
      const verified = await verifyRelease(files, await trustedKeys());
      if (source.version && verified.manifest.version !== source.version) throw new PluginError("VERSION_MISMATCH", "That release contains " + verified.manifest.version + ", not " + source.version + ".");
      return { files, manifest: verified.manifest, signer: verified.signer, source: repository ? "github" : "zip", repository: repository || verified.manifest.repository };
    }
    async function planFor(prepared) {
      const m = prepared.manifest;
      const all = new Map((await db.plugins.toArray()).map((r) => [r.id, r]));
      const installed = all.get(m.id);
      const reasons = [], warnings = [];
      if (!satisfies(HOST_API_VERSION, m.hostApiVersion)) reasons.push("It needs host API " + m.hostApiVersion + ", and this app has " + HOST_API_VERSION + ".");
      const dependencies = Object.entries(m.dependencies).map(([id, range]) => {
        const have = all.get(id);
        return { id, range, installed: have ? have.version : null, status: !have ? "missing" : satisfies(have.version, range) ? "ok" : "incompatible" };
      });
      for (const d of dependencies) if (d.status === "incompatible") reasons.push("It needs " + d.id + " " + d.range + ", and " + d.installed + " is installed.");
      const optional = Object.entries(m.optionalDependencies).map(([id, range]) => {
        const have = all.get(id);
        return { id, range, installed: have ? have.version : null, status: !have ? "not installed" : satisfies(have.version, range) ? "ok" : "incompatible" };
      });
      for (const d of optional) if (d.status === "incompatible") warnings.push("It can use " + d.id + " " + d.range + ", and " + d.installed + " is installed, so that part will not work.");
      const breaks = [];
      for (const r of all.values()) {
        const range = r.id !== m.id && r.manifest.dependencies[m.id];
        if (range && !satisfies(m.version, range)) {
          breaks.push({ id: r.id, range });
          reasons.push(r.name + " needs " + m.id + " " + range + ", which this version is not.");
        }
      }
      const action = !installed ? "install" : compare(m.version, installed.version) > 0 ? "update" : compare(m.version, installed.version) < 0 ? "downgrade" : "reinstall";
      if (action === "downgrade") warnings.push("This is older than " + installed.version + ", which is installed.");
      if (prepared.repository && m.repository && prepared.repository.toLowerCase() !== m.repository.toLowerCase()) warnings.push("It was downloaded from " + prepared.repository + " but says it belongs to " + m.repository + ".");
      return {
        id: m.id,
        name: m.name,
        version: m.version,
        description: m.description,
        current: installed ? installed.version : null,
        action,
        compatible: reasons.length === 0,
        reasons,
        warnings,
        dependencies,
        optionalDependencies: optional,
        breaks,
        permissions: describePermissions(m),
        permissionNotice: PERMISSION_NOTICE,
        signer: prepared.signer,
        hostApiVersion: m.hostApiVersion,
        provides: m.provides,
        databases: m.databases
      };
    }
    async function preview(source) {
      return planFor(await prepare(source));
    }
    const repositories = {
      async list() {
        return db.repos.orderBy("url").toArray();
      },
      async add(input) {
        const repo = parseRepository(input);
        const list2 = await github.releases(repo.url);
        if (!list2.length) throw new PluginError("NO_VERSION", repo.url + " has no releases yet.");
        let manifest = null;
        for (const release of list2.slice(0, 3)) {
          manifest = await github.manifestOf(release);
          if (manifest) break;
        }
        if (!manifest) throw new PluginError("NO_MANIFEST", "None of the releases of " + repo.url + " carries a readable manifest.json.");
        const row = { url: repo.url, id: manifest.id, name: manifest.name, addedAt: now() };
        await db.repos.put(row);
        return row;
      },
      async remove(url) {
        await db.repos.delete(parseRepository(url).url);
      }
    };
    async function versions(target) {
      let url = target;
      const installed = await db.plugins.get(target);
      if (installed) url = installed.repository;
      if (!url) throw new PluginError("NO_REPOSITORY", "That plugin has no repository to look in.");
      const list2 = await github.releases(url);
      const kept = installed ? new Set((await db.bundles.where("id").equals(installed.id).toArray()).map((b) => b.version)) : /* @__PURE__ */ new Set();
      const out = [];
      for (const release of list2.slice(0, 10)) {
        out.push({
          version: release.version,
          tag: release.tag,
          prerelease: release.prerelease,
          publishedAt: release.publishedAt,
          manifest: await github.manifestOf(release).catch(() => null),
          // as published, not yet verified
          installed: !!installed && installed.version === release.version,
          stored: kept.has(release.version)
        });
      }
      return out;
    }
    async function findSource(id, range) {
      for (const repo of await db.repos.toArray()) {
        if (repo.id !== id) continue;
        const list2 = await github.releases(repo.url);
        const version = highest(list2.map((r) => r.version), range);
        if (version) return { repository: repo.url, version };
      }
      return null;
    }
    async function storeBundle(prepared) {
      const m = prepared.manifest;
      await db.bundles.put({
        id: m.id,
        version: m.version,
        files: Object.fromEntries(prepared.files),
        manifest: m,
        signer: prepared.signer.id,
        source: prepared.source,
        repository: prepared.repository,
        storedAt: now()
      });
    }
    async function pruneBundles(id) {
      const record = await db.plugins.get(id);
      const all = (await db.bundles.where("id").equals(id).toArray()).sort((a, b) => compare(b.version, a.version));
      const protect = /* @__PURE__ */ new Set([record && record.version, record && record.previousVersion]);
      for (const bundle of all.slice(KEEP_VERSIONS)) {
        if (!protect.has(bundle.version)) {
          await db.bundles.delete([id, bundle.version]);
          await db.snapshots.delete([id, bundle.version]);
        }
      }
    }
    async function install(source, o = {}) {
      return applyInstall(await prepare(source), o, 0);
    }
    async function applyInstall(prepared, o, depth) {
      const plan = await planFor(prepared);
      if (!plan.compatible) throw new PluginError("INCOMPATIBLE", plan.reasons.join(" "), plan);
      if (plan.action === "reinstall") throw new PluginError("ALREADY_INSTALLED", plan.name + " " + plan.version + " is already installed.");
      const missing = plan.dependencies.filter((d) => d.status === "missing");
      if (missing.length) {
        if (depth >= 5) throw new PluginError("DEPENDENCY_LOOP", plan.name + " needs plugins that need each other.");
        const found = [];
        for (const d of missing) {
          const there = await findSource(d.id, d.range);
          if (!there) throw new PluginError("DEPENDENCY_UNKNOWN", plan.name + " needs " + d.id + " (" + d.range + "), and no repository you added has it. Add its GitHub repository first.", { dependency: d });
          found.push({ ...d, ...there });
        }
        const approved = o.approve ? await o.approve({ kind: "dependencies", plugin: plan, dependencies: found }) : false;
        if (!approved) throw new PluginError("DEPENDENCY_DECLINED", plan.name + " needs " + found.map((f) => f.id).join(", ") + ", and installing that was not approved.");
        for (const f of found) await applyInstall(await prepare({ repository: f.repository, version: f.version }), { ...o, enable: true }, depth + 1);
      }
      if (plan.action === "update" || plan.action === "downgrade") return switchVersion(await must(prepared.manifest.id), prepared, plan.action, o);
      const m = prepared.manifest;
      await storeBundle(prepared);
      const record = {
        id: m.id,
        name: m.name,
        version: m.version,
        manifest: m,
        enabled: o.enable !== false,
        error: null,
        repository: prepared.repository || "",
        installedAt: now(),
        updatedAt: now(),
        pinned: false,
        previousVersion: null,
        config: {},
        signer: prepared.signer.id
      };
      await db.plugins.put(record);
      try {
        const { plugin, files } = await loadModule(record);
        try {
          await call(plugin, "install", makeHost(record, files));
        } finally {
          if (!running.has(m.id)) cleanup(m.id);
        }
      } catch (error) {
        await db.plugins.delete(m.id);
        await db.bundles.delete([m.id, m.version]);
        await log({ pluginId: m.id, kind: "install", ok: false, to: m.version, message: messageOf(error) });
        throw error;
      }
      await log({ pluginId: m.id, kind: "install", to: m.version, message: "Signed by " + prepared.signer.name });
      events.emit("plugin:installed", { id: m.id, version: m.version });
      if (o.enable !== false) await enable(m.id);
      return list().then((all) => all.find((r) => r.id === m.id));
    }
    async function switchVersion(existing, prepared, kind, o = {}) {
      const id = existing.id, from = existing.version, to = prepared.manifest.version;
      const wasRunning = running.has(id);
      const dependents = runningDependentsOf(id);
      const hadBundle = !!await db.bundles.get([id, to]);
      const wanted = existing.manifest.snapshotDatabases || [];
      let taken = false;
      if (o.restoreData && !await db.snapshots.get([id, to])) throw new PluginError("NO_SNAPSHOT", "No copy of the data from version " + to + " was kept.");
      try {
        for (const d of dependents) await stop(d);
        if (wasRunning) await stop(id);
        if (wanted.length) {
          await db.snapshots.put({ id, version: from, ...await dexie.snapshot(wanted) });
          taken = true;
        }
        if (!hadBundle) await storeBundle(prepared);
        if (o.restoreData) {
          await dexie.restore(await db.snapshots.get([id, to]));
        }
        const updated = { ...existing, version: to, name: prepared.manifest.name, manifest: prepared.manifest, previousVersion: from, updatedAt: now(), error: null, signer: prepared.signer.id };
        await db.plugins.put(updated);
        const { plugin, files } = await loadModule(updated);
        try {
          await call(plugin, "update", makeHost(updated, files), { from, to, kind });
        } finally {
          cleanup(id);
        }
        if (wasRunning) await start(id);
        for (const d of [...dependents].reverse()) {
          try {
            await start(d);
          } catch (error) {
            await db.plugins.update(d, { error: messageOf(error) });
          }
        }
      } catch (error) {
        cleanup(id);
        running.delete(id);
        await db.plugins.put(existing);
        if (taken && !o.restoreData) {
          try {
            await dexie.restore(await db.snapshots.get([id, from]));
          } catch {
          }
        }
        if (!hadBundle) await db.bundles.delete([id, to]);
        if (wasRunning) {
          try {
            await start(id);
          } catch (e) {
            await db.plugins.update(id, { error: messageOf(e) });
          }
        }
        for (const d of [...dependents].reverse()) {
          try {
            await start(d);
          } catch {
          }
        }
        await log({ pluginId: id, kind, ok: false, from, to, message: messageOf(error) });
        throw error instanceof PluginError ? error : new PluginError("UPDATE_FAILED", messageOf(error));
      }
      await pruneBundles(id);
      await log({ pluginId: id, kind, from, to, message: kind === "rollback" && o.restoreData ? "Data restored to how it was in " + to : "" });
      events.emit("plugin:updated", { id, from, to, kind });
      return list().then((all) => all.find((r) => r.id === id));
    }
    async function update(id, o = {}) {
      const record = await must(id);
      if (!record.repository) throw new PluginError("NO_REPOSITORY", record.name + " has no repository to update from.");
      let target = o.version;
      if (!target) {
        if (record.pinned) throw new PluginError("PINNED", record.name + " is pinned to " + record.version + ".");
        const list2 = await github.releases(record.repository);
        target = highest(list2.map((r) => r.version));
        if (!target || compare(target, record.version) <= 0) return { updated: false, version: record.version };
      }
      const prepared = await prepare({ repository: record.repository, version: target });
      if (prepared.manifest.id !== id) throw new PluginError("ID_MISMATCH", "That release is " + prepared.manifest.id + ", not " + id + ".");
      await applyInstall(prepared, o, 0);
      return { updated: true, version: target };
    }
    async function rollback(id, version, o = {}) {
      const record = await must(id);
      if (record.version === version) throw new PluginError("SAME_VERSION", version + " is already the installed version.");
      const stored = await db.bundles.get([id, version]);
      if (!stored) throw new PluginError("NO_BUNDLE", "Version " + version + " is no longer stored on this device.");
      const files = new Map(Object.entries(stored.files));
      const verified = await verifyRelease(files, await trustedKeys());
      const prepared = { files, manifest: verified.manifest, signer: verified.signer, source: stored.source, repository: stored.repository };
      const plan = await planFor(prepared);
      if (!plan.compatible) throw new PluginError("INCOMPATIBLE", plan.reasons.join(" "), plan);
      return switchVersion(record, prepared, "rollback", { restoreData: !!o.restoreData });
    }
    async function checkUpdates() {
      const out = [];
      for (const r of await db.plugins.toArray()) {
        const row = { id: r.id, name: r.name, current: r.version, latest: null, available: false, pinned: !!r.pinned, error: null };
        if (r.repository) {
          try {
            row.latest = highest((await github.releases(r.repository)).map((x) => x.version));
            row.available = !!row.latest && compare(row.latest, r.version) > 0;
          } catch (error) {
            row.error = messageOf(error);
          }
        } else row.error = "It has no repository to check.";
        out.push(row);
      }
      return out;
    }
    async function enable(id, { withDependencies = false } = {}) {
      const record = await must(id);
      if (running.has(id)) return record;
      for (const [dep, range] of Object.entries(record.manifest.dependencies)) {
        const have = await db.plugins.get(dep);
        if (!have || !satisfies(have.version, range)) throw new PluginError("DEPENDENCY", record.name + " needs " + dep + " " + range + ", which is not installed.");
        if (!running.has(dep)) {
          if (!withDependencies) throw new PluginError("DEPENDENCY_DISABLED", record.name + " needs " + have.name + ", which is turned off.");
          await enable(dep, { withDependencies: true });
        }
      }
      try {
        await start(id);
      } catch (error) {
        await db.plugins.update(id, { enabled: false, error: messageOf(error) });
        await log({ pluginId: id, kind: "error", ok: false, to: record.version, message: messageOf(error) });
        throw error;
      }
      await db.plugins.update(id, { enabled: true, error: null });
      await log({ pluginId: id, kind: "enable", to: record.version });
      events.emit("plugin:enabled", { id });
      return db.plugins.get(id);
    }
    async function disable(id, { cascade = false } = {}) {
      const record = await must(id);
      const dependents = runningDependentsOf(id);
      if (dependents.length && !cascade) throw new PluginError("REQUIRED_BY", record.name + " is needed by " + dependents.join(", ") + ". Turn those off first.", { dependents });
      for (const d of dependents) {
        await stop(d);
        await db.plugins.update(d, { enabled: false });
        await log({ pluginId: d, kind: "disable", message: "Turned off because " + id + " was." });
      }
      await stop(id);
      await db.plugins.update(id, { enabled: false });
      await log({ pluginId: id, kind: "disable", from: record.version });
      events.emit("plugin:disabled", { id });
      return db.plugins.get(id);
    }
    async function withTemporary(record, fn) {
      let loaded;
      try {
        loaded = await loadModule(record);
      } catch {
        return false;
      }
      try {
        await fn(loaded.plugin, makeHost(record, loaded.files));
      } finally {
        cleanup(record.id);
      }
      return true;
    }
    async function removeData(record, o) {
      await withTemporary(record, (plugin, host) => typeof plugin.removeData === "function" ? call(plugin, "removeData", host, { confirmLoss: true, confirmDelete: true }) : void 0);
      for (const name of record.manifest.databases) await dexie.remove(name);
      await db.snapshots.where("id").equals(record.id).delete();
      await log({ pluginId: record.id, kind: "data-deleted", message: "Deleted " + (record.manifest.databases.join(", ") || "nothing") });
      events.emit("plugin:data-deleted", { id: record.id, databases: record.manifest.databases });
      return record.manifest.databases;
    }
    async function deleteData(id, { confirm = false } = {}) {
      const record = await must(id);
      if (confirm !== true) throw new PluginError("NOT_CONFIRMED", "Deleting " + record.name + "'s data cannot be undone. Pass { confirm: true } to do it.");
      if (running.has(id)) throw new PluginError("PLUGIN_RUNNING", "Turn " + record.name + " off before deleting its data.");
      const needed = await installedDependentsOf(id);
      if (needed.length) throw new PluginError("REQUIRED_BY", record.name + "'s data is used by " + needed.join(", ") + ". Remove those first.", { dependents: needed });
      return removeData(record);
    }
    async function uninstall(id, { deleteData: wipe = false } = {}) {
      const record = await must(id);
      const needed = await installedDependentsOf(id);
      if (needed.length) throw new PluginError("REQUIRED_BY", record.name + " is needed by " + needed.join(", ") + ". Remove those first.", { dependents: needed });
      if (running.has(id)) await disable(id);
      await withTemporary(record, (plugin, host) => call(plugin, "uninstall", host)).catch((error) => log({ pluginId: id, kind: "error", ok: false, message: "uninstall: " + messageOf(error) }));
      let deleted = [];
      if (wipe) deleted = await removeData(record);
      await db.plugins.delete(id);
      await db.bundles.where("id").equals(id).delete();
      await db.snapshots.where("id").equals(id).delete();
      await log({ pluginId: id, kind: "uninstall", from: record.version, message: wipe ? "Its data was deleted." : record.manifest.databases.length ? "Its data was kept: " + record.manifest.databases.join(", ") : "" });
      events.emit("plugin:uninstalled", { id });
      return { id, dataKept: !wipe, databases: wipe ? [] : record.manifest.databases, deleted };
    }
    async function setPinned(id, pinned) {
      await must(id);
      await db.plugins.update(id, { pinned: !!pinned });
      await log({ pluginId: id, kind: pinned ? "pin" : "unpin" });
      return db.plugins.get(id);
    }
    async function setConfig(id, config) {
      await must(id);
      let text2;
      try {
        text2 = JSON.stringify(config);
      } catch {
        text2 = void 0;
      }
      if (text2 === void 0 || text2.length > MAX_CONFIG || !config || typeof config !== "object" || Array.isArray(config)) throw new PluginError("BAD_CONFIG", "A plugin's configuration is a small object of plain values.");
      await db.plugins.update(id, { config: JSON.parse(text2) });
      events.emit("plugin:config", { id });
    }
    async function list() {
      const rows = (await db.plugins.toArray()).sort((a, b) => a.name.localeCompare(b.name));
      const out = [];
      for (const r of rows) {
        const kept = (await db.bundles.where("id").equals(r.id).toArray()).map((b) => ({ version: b.version, storedAt: b.storedAt, current: b.version === r.version })).sort((a, b) => compare(b.version, a.version));
        const snaps = new Set((await db.snapshots.where("id").equals(r.id).toArray()).map((s) => s.version));
        out.push({ ...r, running: running.has(r.id), versions: kept.map((k) => ({ ...k, hasData: snaps.has(k.version) })), permissions: describePermissions(r.manifest) });
      }
      return out;
    }
    async function history({ pluginId, limit = 100 } = {}) {
      let rows = await db.history.orderBy("seq").reverse().toArray();
      if (pluginId) rows = rows.filter((r) => r.pluginId === pluginId);
      return rows.slice(0, limit);
    }
    async function exportConfig() {
      return {
        format: "pwa-plugins",
        version: 1,
        exportedAt: now(),
        hostApiVersion: HOST_API_VERSION,
        plugins: (await db.plugins.toArray()).map((r) => ({ id: r.id, name: r.name, version: r.version, repository: r.repository, enabled: r.enabled, pinned: !!r.pinned, config: r.config })),
        repositories: (await db.repos.toArray()).map(({ url, id, name }) => ({ url, id, name })),
        trustedKeys: (await db.trust.toArray()).filter((k) => !k.builtin).map((k) => ({ name: k.name, publicKey: k.publicKey }))
      };
    }
    async function importConfig(data, o = {}) {
      if (!data || data.format !== "pwa-plugins" || data.version !== 1 || !Array.isArray(data.plugins)) throw new PluginError("BAD_CONFIG", "This is not a plugin setup file.");
      const result = { repositories: 0, configured: [], missing: [], installed: [], skippedKeys: 0, addedKeys: 0, errors: [] };
      for (const key of data.trustedKeys || []) {
        if (o.trust === true) {
          try {
            if ((await trust.add(key.name, key.publicKey)).added) result.addedKeys++;
          } catch (error) {
            result.errors.push({ key: key.name, message: messageOf(error) });
          }
        } else result.skippedKeys++;
      }
      for (const r of data.repositories || []) {
        try {
          const repo = parseRepository(r.url);
          await db.repos.put({ url: repo.url, id: String(r.id || ""), name: String(r.name || ""), addedAt: now() });
          result.repositories++;
        } catch {
        }
      }
      for (const p of data.plugins) {
        const have = await db.plugins.get(p.id);
        if (!have && o.install === true && p.repository) {
          try {
            await install({ repository: p.repository, version: p.version }, { approve: o.approve, enable: p.enabled !== false });
            result.installed.push(p.id);
          } catch (error) {
            result.errors.push({ id: p.id, message: messageOf(error) });
            result.missing.push(p.id);
            continue;
          }
        } else if (!have) {
          result.missing.push(p.id);
          continue;
        }
        try {
          await setConfig(p.id, p.config || {});
          if (p.pinned) await setPinned(p.id, true);
          result.configured.push(p.id);
        } catch (error) {
          result.errors.push({ id: p.id, message: messageOf(error) });
        }
      }
      return result;
    }
    const sorted = (items) => items.sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));
    const gather = (key) => [...regs].filter(([id]) => running.has(id)).flatMap(([id, reg]) => reg[key].map((item) => ({ ...item, plugin: id })));
    const ui = {
      navigation: () => sorted(gather("navigation")),
      settings: () => gather("settings").sort((a, b) => a.order - b.order || a.title.localeCompare(b.title)),
      pages: () => gather("pages"),
      page: (route) => gather("pages").find((p) => p.route === route) || null,
      components: (name) => [...regs].filter(([id]) => running.has(id)).map(([, reg]) => reg.components.get(name)).filter(Boolean),
      onChange: (fn) => events.on("ui:changed", fn),
      kit: kit_exports
    };
    return {
      hostApiVersion: HOST_API_VERSION,
      init,
      events,
      storage,
      dexie,
      trust,
      repositories,
      ui,
      preview,
      install,
      update,
      rollback,
      checkUpdates,
      versions,
      enable,
      disable,
      uninstall,
      deleteData,
      setPinned,
      setConfig,
      list,
      history,
      exportConfig,
      importConfig,
      service: (name) => services.get(name) ? services.get(name).api : void 0,
      isRunning: (id) => running.has(id),
      close: async () => {
        for (const id of [...running.keys()].reverse()) await stop(id);
        db.close();
      }
    };
  }

  // src/ui/manager.mjs
  var TOKEN_SLOT = { module: "plugins", slot: "github" };
  function createTokenStore({ credentials } = {}) {
    let token = null;
    async function saved() {
      const service = credentials ? credentials() : null;
      if (!service) return null;
      const id = await service.bindingOf(TOKEN_SLOT.module, TOKEN_SLOT.slot);
      if (!id) return null;
      try {
        return (await service.reveal(id)).apiKey;
      } catch {
        return null;
      }
    }
    return {
      get: async () => token || saved(),
      set: (value) => {
        token = value && String(value).trim() ? String(value).trim() : null;
      },
      clear: () => {
        token = null;
      },
      has: () => !!token,
      credentials: credentials || null
    };
  }
  function mountPluginManager(container, core, options = {}) {
    const tokens = options.tokens || null;
    const state = { list: [], history: [], trust: [], repos: [], usage: null, open: /* @__PURE__ */ new Set(), updates: /* @__PURE__ */ new Map(), lookup: null, plan: null, ask: null };
    let working = Promise.resolve();
    const offChange = core.events.on("*", (detail, name) => {
      if (/^plugin:|^core:/.test(name)) schedule();
    });
    function schedule() {
      working = working.then(render).catch(() => {
      });
    }
    async function load() {
      state.list = await core.list();
      state.history = await core.history({ limit: 15 });
      state.trust = await core.trust.list();
      state.repos = await core.repositories.list();
      state.usage = await core.storage.usage();
      state.credential = null;
      const service = tokens && tokens.credentials ? tokens.credentials() : null;
      if (service) {
        service.declare(TOKEN_SLOT.module, [{ slot: TOKEN_SLOT.slot, label: "GitHub access token (plugin repositories)", provider: "github" }]);
        state.credential = { service, list: await service.candidates(TOKEN_SLOT.module, TOKEN_SLOT.slot), current: await service.bindingOf(TOKEN_SLOT.module, TOKEN_SLOT.slot) };
      }
    }
    async function render() {
      await load();
      clear(container);
      put(container, addSection(), installedSection(), settingsSection(), historySection());
    }
    function planView(plan, onInstall, onCancel) {
      const box = h("div", { class: "pc-plan" });
      put(
        box,
        h("div", { class: "setting" }, h("div", null, h("strong", { text: plan.name }), " ", h("b", { text: "v" + plan.version }), plan.description ? h("small", { class: "said", text: plan.description }) : null)),
        h("p", { class: "said", text: "Signed by " + plan.signer.name + " (key " + plan.signer.id.slice(0, 8) + ")." + (plan.current ? " Installed: " + plan.current + "." : "") })
      );
      for (const r of plan.reasons) put(box, h("p", { class: "said bad", text: r }));
      for (const w of plan.warnings) put(box, h("p", { class: "said", text: "\u26A0 " + w }));
      if (plan.dependencies.length || plan.optionalDependencies.length) {
        put(box, h("p", { class: "pc-sub", text: "Needs" }));
        for (const d of plan.dependencies) put(box, h("p", { class: "said", text: d.id + " " + d.range + " \u2014 " + (d.status === "ok" ? "installed (" + d.installed + ")" : d.status === "missing" ? "not installed: it will be installed with this" : "installed " + d.installed + ", which does not fit") }));
        for (const d of plan.optionalDependencies) put(box, h("p", { class: "said", text: "Can use " + d.id + " " + d.range + " \u2014 " + (d.status === "ok" ? "installed" : d.status) + " (optional)" }));
      }
      if (plan.permissions.length) {
        put(box, h("p", { class: "pc-sub", text: "Asks for" }));
        for (const p of plan.permissions) put(box, h("p", { class: "said", text: p.permission + ": " + p.meaning }));
      }
      put(box, h("p", { class: "said", text: PERMISSION_NOTICE }));
      const said = statusLine();
      put(
        box,
        h(
          "div",
          { class: "row" },
          button("Cancel", onCancel),
          plan.compatible ? button(plan.action === "update" ? "Update" : plan.action === "downgrade" ? "Install this older version" : "Install", onInstall, { flat: false, say: said.say }) : null
        ),
        said.el
      );
      return box;
    }
    const addSection = () => {
      const wrap = h("div", { class: "card" }, h("h2", { text: "Plugins" }));
      const area = h("div");
      const said = statusLine();
      const input = h("input", { type: "text", placeholder: "https://github.com/owner/plugin-name", "aria-label": "GitHub repository address", autocapitalize: "off", autocorrect: "off", spellcheck: "false", value: state.lookup ? state.lookup.repository : "" });
      const show = (node) => {
        clear(area);
        if (node) put(area, node);
      };
      async function offer(source) {
        const plan = await core.preview(source);
        const doInstall = async () => {
          await core.install(source, {
            approve: ({ plugin, dependencies }) => new Promise((resolve) => {
              const ask = h(
                "div",
                { class: "ask" },
                h("p", { text: plugin.name + " needs " + dependencies.map((d) => d.id + " " + d.version).join(", ") + ", which will be installed first (from " + dependencies.map((d) => d.repository.replace("https://github.com/", "")).join(", ") + ")." }),
                h("div", { class: "row" }, button("Cancel", () => {
                  ask.remove();
                  resolve(false);
                }), button("Install them too", () => {
                  ask.remove();
                  resolve(true);
                }, { flat: false }))
              );
              put(area, ask);
            })
          });
          state.lookup = null;
          show(null);
          said.say("Installed " + plan.name + " " + plan.version + ".");
          await render();
        };
        show(planView(plan, doInstall, () => show(null)));
      }
      const look = button("Look", async () => {
        const repository = input.value.trim();
        const versions = await core.versions(repository);
        state.lookup = { repository, versions };
        const select = h("select", { "aria-label": "Version" }, versions.map((v) => h("option", { value: v.version, text: v.version + (v.prerelease ? " (pre-release)" : "") + (v.installed ? " \u2014 installed" : "") })));
        const requirements = h("div");
        const describe = () => {
          const v = versions.find((x) => x.version === select.value);
          clear(requirements);
          if (!v) return;
          const m = v.manifest;
          requirements.append(h("p", { class: "said", text: m ? m.name + ": " + (m.description || "") + " \u2014 needs host API " + m.hostApiVersion + (Object.keys(m.dependencies).length ? "; needs " + Object.entries(m.dependencies).map(([k, r]) => k + " " + r).join(", ") : "") + (Object.keys(m.optionalDependencies).length ? "; can use " + Object.keys(m.optionalDependencies).join(", ") : "") + ". (From the release; checked when you install.)" : "No details were published with this version. It is checked when you install." }));
        };
        select.addEventListener("change", describe);
        describe();
        show(h("div", null, h("div", { class: "row" }, select, button("Install\u2026", () => offer({ repository, version: select.value }), { flat: false, say: said.say })), requirements));
        if (!versions.length) said.say("There are no releases there yet.", true);
      }, { say: said.say });
      const fromZip = button("Choose a ZIP file\u2026", async () => {
        const picked = await pickFile({ accept: ".zip,application/zip", kind: "bytes" });
        if (picked) await offer({ zip: picked.data });
      }, { say: said.say });
      put(
        wrap,
        h("p", { class: "said", text: "Add a plugin from its GitHub address, or from a release ZIP you downloaded. It is checked before anything runs." }),
        h("div", { class: "row" }, input, look),
        h("div", { class: "row" }, fromZip),
        tokenRow(said),
        said.el,
        area
      );
      return wrap;
    };
    function tokenRow(said) {
      if (!tokens) return null;
      const field = h("input", { type: "password", placeholder: "GitHub access token (private repositories only)", "aria-label": "GitHub access token", autocomplete: "off" });
      const note = h("p", { class: "said", text: tokens.has() ? "A token is set for this session." : "Only needed for private repositories. Kept in memory until the app is closed, and never saved." });
      const saved = state.credential;
      const choose = saved ? h(
        "label",
        null,
        h("span", { text: "Or use a saved credential (kept encrypted)" }),
        h(
          "select",
          { "aria-label": "Saved GitHub credential", onchange: async (event) => {
            try {
              if (event.target.value) await saved.service.bind(TOKEN_SLOT.module, TOKEN_SLOT.slot, event.target.value);
              else await saved.service.unbind(TOKEN_SLOT.module, TOKEN_SLOT.slot);
              said.say(event.target.value ? "It will be used for private repositories." : "No saved credential is used.");
            } catch (error) {
              said.say(error.message, true);
            }
          } },
          h("option", { value: "", text: "None" }),
          saved.list.map((c) => h("option", { value: c.id, selected: c.id === saved.current, text: c.name }))
        )
      ) : null;
      return h(
        "div",
        { class: "pc-token" },
        h(
          "div",
          { class: "row" },
          field,
          button("Use", () => {
            tokens.set(field.value);
            field.value = "";
            note.textContent = tokens.has() ? "A token is set for this session." : "No token set.";
          }),
          button("Forget", () => {
            tokens.clear();
            note.textContent = "No token set.";
          })
        ),
        note,
        choose,
        saved && !saved.list.length ? h("p", { class: "said", text: "To save one: Security \u2192 API credentials \u2192 Add, provider github, then choose it here." }) : null
      );
    }
    const installedSection = () => {
      const wrap = h("div", { class: "card" }, h("h2", { text: "Installed" }));
      const top = statusLine();
      put(wrap, h("div", { class: "row" }, button("Check for updates", async () => {
        top.say("Checking\u2026");
        const found = await core.checkUpdates();
        state.updates = new Map(found.map((u) => [u.id, u]));
        top.say(found.some((u) => u.available) ? found.filter((u) => u.available).length + " update(s) available." : found.some((u) => u.error) ? "Could not check some plugins." : "Everything is up to date.");
        await render();
      }, { say: top.say })), top.el);
      if (!state.list.length) put(wrap, h("p", { class: "said", text: "Nothing is installed yet." }));
      for (const p of state.list) put(wrap, pluginRow(p));
      return wrap;
    };
    function pluginRow(p) {
      const said = statusLine();
      const open = state.open.has(p.id);
      const update = state.updates.get(p.id);
      const row = h("div", { class: "data-table", "data-plugin": p.id });
      put(
        row,
        h("div", { class: "data-head" }, h("strong", { text: p.name }), h("b", { text: "v" + p.version })),
        p.description ? h("small", { text: p.description }) : null,
        h(
          "div",
          { class: "row" },
          pill(p.error ? "Error" : p.running ? "On" : "Off", p.error ? "failed" : p.running ? "running" : "idle"),
          update && update.available ? pill("Update " + update.latest, "pending") : null,
          p.pinned ? pill("Pinned", "blocked") : null
        ),
        p.error ? h("p", { class: "said bad", text: p.error }) : null,
        h(
          "div",
          { class: "data-actions" },
          button(p.running ? "Turn off" : "Turn on", async () => {
            if (p.running) {
              try {
                await core.disable(p.id);
              } catch (e) {
                if (e.code !== "REQUIRED_BY" || !await confirmBox({ title: "Turn off " + p.name + "?", message: "These need it and will be turned off too: " + e.detail.dependents.join(", ") + ".", confirm: "Turn them all off" })) throw e;
                await core.disable(p.id, { cascade: true });
              }
            } else {
              try {
                await core.enable(p.id);
              } catch (e) {
                if (e.code !== "DEPENDENCY_DISABLED" || !await confirmBox({ title: "Turn on " + p.name + "?", message: e.message + " Turn that on too?", confirm: "Turn both on" })) throw e;
                await core.enable(p.id, { withDependencies: true });
              }
            }
            await render();
          }, { say: said.say }),
          update && update.available && !p.pinned ? button("Update to " + update.latest, async () => {
            await core.update(p.id, { version: update.latest, approve: approveDeps });
            state.updates.delete(p.id);
            await render();
          }, { flat: false, say: said.say }) : null,
          button(open ? "Hide details" : "Details", () => {
            if (open) state.open.delete(p.id);
            else state.open.add(p.id);
            render();
          })
        ),
        said.el,
        open ? details(p, said) : null
      );
      return row;
    }
    const approveDeps = ({ plugin, dependencies }) => confirmBox({ title: "Install what " + plugin.name + " needs?", message: dependencies.map((d) => d.id + " " + d.version).join(", ") + " will be installed first.", confirm: "Install" });
    function details(p, said) {
      const box = h("div", { class: "pc-details" });
      put(
        box,
        h("p", { class: "said", text: "Repository: " + (p.repository || "none") + ". Signed by key " + (p.signer || "").slice(0, 8) + ". Installed " + when(p.installedAt) + (p.updatedAt !== p.installedAt ? ", updated " + when(p.updatedAt) : "") + "." })
      );
      const needs = Object.entries(p.manifest.dependencies).map(([k, r]) => k + " " + r);
      const optional = Object.entries(p.manifest.optionalDependencies || {}).map(([k, r]) => k + " " + r);
      if (needs.length || optional.length) put(box, h("p", { class: "said", text: (needs.length ? "Needs " + needs.join(", ") + ". " : "") + (optional.length ? "Can use " + optional.join(", ") + "." : "") }));
      if (p.manifest.provides.length) put(box, h("p", { class: "said", text: "Offers the services " + p.manifest.provides.join(", ") + "." }));
      if (p.permissions.length) put(box, h("p", { class: "said", text: "Asked for: " + p.permissions.map((x) => x.permission).join(", ") + ". " + PERMISSION_NOTICE }));
      if (p.manifest.databases.length) put(box, h("p", { class: "said", text: "Keeps its data in " + p.manifest.databases.join(", ") + " on this device." }));
      put(box, h("p", { class: "pc-sub", text: "Versions on this device" }));
      for (const v of p.versions) {
        const withData = h("input", { type: "checkbox", "aria-label": "Also restore its data" });
        put(box, h(
          "div",
          { class: "setting" },
          h("span", { text: v.version + (v.current ? " (current)" : "") }),
          v.current ? null : h(
            "div",
            { class: "row" },
            v.hasData ? h("label", { class: "check" }, withData, h("span", { text: "its data too" })) : null,
            button("Roll back", async () => {
              const ok = await confirmBox({ title: "Roll back " + p.name + "?", message: "Go back to " + v.version + "." + (v.hasData && withData.checked ? " Its data (" + p.manifest.databases.join(", ") + ") is put back as it was then: anything added since, such as keys, credentials or rows, is LOST for good." : ""), confirm: "Roll back", danger: v.hasData && withData.checked, typeToConfirm: v.hasData && withData.checked ? "RESTORE" : "" });
              if (!ok) return;
              await core.rollback(p.id, v.version, { restoreData: withData.checked });
              await render();
            }, { say: said.say })
          )
        ));
      }
      put(
        box,
        h(
          "div",
          { class: "data-actions" },
          button(p.pinned ? "Unpin version" : "Pin this version", async () => {
            await core.setPinned(p.id, !p.pinned);
            await render();
          }, { say: said.say }),
          p.repository ? button("Choose another version\u2026", async () => {
            const list = await core.versions(p.id);
            const picked = await formBox({ title: "Install a version of " + p.name, submit: "Install", fields: [{ name: "version", label: "Version", type: "select", value: p.version, options: list.map((v) => ({ value: v.version, label: v.version + (v.installed ? " (installed)" : "") })) }] });
            if (!picked || picked.version === p.version) return;
            await core.update(p.id, { version: picked.version, approve: approveDeps });
            await render();
          }, { say: said.say }) : null,
          button("Uninstall\u2026", async () => {
            const wipe = p.manifest.databases.length ? await formBox({ title: "Uninstall " + p.name, submit: "Uninstall", note: "Its data stays on this device unless you choose to delete it.", fields: [{ name: "deleteData", type: "checkbox", label: "Also delete its data (" + p.manifest.databases.join(", ") + ") for good" }] }) : await confirmBox({ title: "Uninstall " + p.name + "?", message: "It will be removed from this device.", confirm: "Uninstall" }) ? { deleteData: false } : null;
            if (!wipe) return;
            if (wipe.deleteData && !await confirmBox({ title: "Delete " + p.name + "\u2019s data?", message: "This deletes " + p.manifest.databases.join(", ") + " from this device. It cannot be undone.", confirm: "Delete the data", danger: true, typeToConfirm: "DELETE" })) return;
            const result = await core.uninstall(p.id, { deleteData: wipe.deleteData });
            said.say(result.dataKept && result.databases.length ? "Removed. Its data was kept: " + result.databases.join(", ") + "." : "Removed.");
            state.open.delete(p.id);
            await render();
          }, { danger: true, say: said.say }),
          p.manifest.databases.length && !p.running ? button("Delete its data\u2026", async () => {
            if (!await confirmBox({ title: "Delete " + p.name + "\u2019s data?", message: "This deletes " + p.manifest.databases.join(", ") + " from this device. It cannot be undone.", confirm: "Delete the data", danger: true, typeToConfirm: "DELETE" })) return;
            await core.deleteData(p.id, { confirm: true });
            said.say("Deleted: " + p.manifest.databases.join(", ") + ".");
          }, { danger: true, say: said.say }) : null
        )
      );
      return box;
    }
    const settingsSection = () => {
      const wrap = h("div", { class: "card" }, h("h2", { text: "Plugin settings" }));
      const said = statusLine();
      put(wrap, h("p", { class: "pc-sub", text: "Trusted signing keys" }), h("p", { class: "said", text: "A plugin only runs if it was signed by one of these. Removing a key stops what it signed." }));
      for (const k of state.trust) {
        put(wrap, h(
          "div",
          { class: "setting" },
          h("span", null, k.name, " ", h("b", { text: k.id.slice(0, 8) + (k.builtin ? " \xB7 comes with the app" : "") })),
          k.builtin ? null : button("Remove", async () => {
            try {
              await core.trust.remove(k.id);
            } catch (e) {
              if (e.code !== "TRUST_IN_USE" || !await confirmBox({ title: "Remove " + k.name + "?", message: e.message, confirm: "Remove and stop them", danger: true })) throw e;
              await core.trust.remove(k.id, { confirm: true });
            }
            await render();
          }, { danger: true, say: said.say })
        ));
      }
      put(wrap, h("div", { class: "row" }, button("Trust another key\u2026", async () => {
        const got = await formBox({ title: "Trust a signing key", submit: "Trust it", note: "Only add a key you got from whoever publishes the plugins, in person or from somewhere you trust.", fields: [{ name: "name", label: "Name", required: true }, { name: "publicKey", label: "Public key (base64 or PEM)", type: "textarea", required: true }] });
        if (!got) return;
        await core.trust.add(got.name, got.publicKey);
        await render();
      }, { say: said.say })));
      put(
        wrap,
        h("p", { class: "pc-sub", text: "Setup" }),
        h("p", { class: "said", text: "Which plugins are installed, their settings and the trusted keys\u2019 public halves. No plugin code and no secrets." }),
        h(
          "div",
          { class: "row" },
          button("Export\u2026", async () => {
            download("plugins-setup.json", JSON.stringify(await core.exportConfig(), null, 2));
            said.say("Exported.");
          }, { say: said.say }),
          button("Import\u2026", async () => {
            const file = await pickFile({ accept: ".json,application/json" });
            if (!file) return;
            let data;
            try {
              data = JSON.parse(file.data);
            } catch {
              throw new Error("That is not a plugin setup file.");
            }
            const withKeys = Array.isArray(data.trustedKeys) && data.trustedKeys.length ? await confirmBox({ title: "Trust the keys in this file?", message: "The file lists " + data.trustedKeys.length + " signing key(s). Trusting them lets anything they signed run. Only say yes if you made this file.", confirm: "Trust them", danger: true }) : false;
            const first = await core.importConfig(data, { trust: withKeys });
            let said2 = "Applied settings to " + first.configured.length + " plugin(s).";
            if (first.missing.length && await confirmBox({ title: "Install what is missing?", message: first.missing.join(", ") + " are in the file but not installed. Install them from their repositories?", confirm: "Install" })) {
              const second = await core.importConfig(data, { trust: withKeys, install: true, approve: approveDeps });
              said2 = "Installed " + second.installed.length + ", failed " + second.errors.length + (second.errors.length ? " (" + second.errors.map((e) => e.message).join("; ") + ")" : "") + ".";
            } else if (first.missing.length) said2 += " Not installed: " + first.missing.join(", ") + ".";
            said.say(said2, false);
            await render();
          }, { say: said.say })
        )
      );
      const u = state.usage;
      put(wrap, h("p", { class: "pc-sub", text: "Storage" }));
      if (u && u.supported) {
        const fill = h("i");
        fill.style.width = Math.max(1, Math.min(100, Math.round(u.percent * 100))) + "%";
        put(
          wrap,
          h("div", { class: "bar", role: "img", "aria-label": "Storage used" }, fill),
          h("p", { class: "said", text: bytes(u.usage) + " of " + bytes(u.quota) + " used. " + (u.persisted ? "The browser has been asked to keep this data, and agreed." : "The browser may remove this data if space runs short.") }),
          u.persisted ? null : h("div", { class: "row" }, button("Keep data on this device", async () => {
            const r = await core.storage.request();
            said.say(r.persisted ? "The browser will keep this data." : "The browser did not agree. Installing the app to the home screen often helps.", !r.persisted);
            await render();
          }, { say: said.say }))
        );
      } else put(wrap, h("p", { class: "said", text: "This browser does not say how much storage is used." }));
      put(wrap, said.el);
      return wrap;
    };
    const historySection = () => {
      const wrap = h("div", { class: "card" }, h("h2", { text: "Plugin history" }));
      if (!state.history.length) put(wrap, h("p", { class: "said", text: "Nothing yet." }));
      for (const e of state.history) {
        put(wrap, h("p", { class: "said" + (e.ok === false ? " bad" : ""), text: when(e.at) + " \xB7 " + (e.pluginId ? e.pluginId + " \xB7 " : "") + e.kind + (e.from && e.to ? " " + e.from + " \u2192 " + e.to : e.to ? " " + e.to : "") + (e.ok === false ? " failed" : "") + (e.message ? ": " + e.message : "") }));
      }
      return wrap;
    };
    schedule();
    return { refresh: schedule, destroy() {
      offChange();
      clear(container);
    } };
  }

  // src/ui/sections.mjs
  function mountPluginSections(container, core) {
    let controllers = [];
    let pending = null;
    let alive = true;
    function release() {
      for (const c of controllers) {
        try {
          if (c && typeof c.destroy === "function") c.destroy();
        } catch {
        }
      }
      controllers = [];
    }
    function draw() {
      pending = null;
      if (!alive) return;
      release();
      clear(container);
      for (const section of core.ui.settings()) {
        const box = h("div", { "data-plugin-section": section.id });
        container.appendChild(box);
        try {
          controllers.push(section.render(box));
        } catch (error) {
          box.appendChild(h("div", { class: "card" }, h("h2", { text: section.title }), h("p", { class: "said bad", text: "This section could not be shown: " + (error && error.message ? error.message : error) })));
        }
      }
    }
    const schedule = () => {
      if (!pending) pending = setTimeout(draw, 0);
    };
    const off = core.ui.onChange(schedule);
    draw();
    return { refresh: schedule, destroy() {
      alive = false;
      clearTimeout(pending);
      off();
      release();
      clear(container);
    } };
  }
  return __toCommonJS(index_exports);
})();
