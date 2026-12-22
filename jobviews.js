/* ===========================================================================
 *  Which jobs are in which view of the Jobs screen.   (MBC-025, MBC-026)
 *
 *  Plain data, no screens: index.html asks this which jobs make up the main list, Pending, Planned and Flagged.
 *
 *    flagged   a job somebody flagged by hand is out of the main flow: it is not in the main list,
 *              Pending or Planned, and it is in Flagged. Flagged also holds the jobs that have gone quiet (running, no update for a while),
 *              which stay in the main list as well: they are not moved, only listed.
 *    planned   made and not started yet (status "new"), not flagged: the list a job is started from.
 *    pending   as before (made, and nothing scraped or verified), not flagged.
 * ======================================================================== */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.MCJobViews = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const keyOf = (job) => job.machine + "|" + job.id;

  /* ---------------------------------------------------------------------------
   *  SPT-207. The flags are the planner's own list, not this phone's: the planner's shared setting "scraper-planner:flagged-jobs:v1" (a row of
   *  planner_docs, collection "setting"), whose value is the flagged jobs' titles as JSON. The desktop and every phone read and write the same list,
   *  so a job flagged here is flagged on the desktop too. Written through the project's store function, as the planner writes it.
   * ------------------------------------------------------------------------ */
  const FLAGGED_KEY = "scraper-planner:flagged-jobs:v1";
  const TITLE = /^job--(\d{1,15})--([\w.-]{1,220})$/;
  const MAX_FLAGS = 500;

  /** A job's title (job--<id>--<source>), as the planner names it. */
  const titleOf = (job) => (job && typeof job.title === "string" && job.title ? job.title : "job--" + job.id + "--" + job.source);

  /** The titles in a stored list, checked: job titles only, each once. */
  function cleanTitles(list) {
    const out = [];
    for (const t of Array.isArray(list) ? list : []) if (typeof t === "string" && TITLE.test(t) && !out.includes(t)) out.push(t);
    return out.slice(0, MAX_FLAGS);
  }

  /** The flagged titles of the shared setting's row ({ data, deleted }), or [] for none. */
  function flagsOfRow(row) {
    if (!row || row.deleted || !row.data || typeof row.data.value !== "string") return [];
    try { return cleanTitles(JSON.parse(row.data.value)); } catch { return []; }
  }

  /** The planner_docs document that says these titles are flagged, as the store function takes it (`{ action: "put", docs: [it] }`). */
  function flagsDoc(titles, now) {
    const at = new Date(now === undefined ? Date.now() : now).toISOString();
    return {
      collection: "setting",
      id: FLAGGED_KEY,
      data: { key: FLAGGED_KEY, value: JSON.stringify(cleanTitles(titles)), updatedAt: at },
      deleted: false,
      updated_at: at,
    };
  }

  /**
   * The time to date a write with. The project keeps a document only if its updated_at is NEWER than the stored one (the newest write wins), and answers success either way,
   * so a write dated by a phone clock that is a little behind is thrown away without a word. This is never earlier than a moment after what is stored.
   */
  function stampAfter(storedMs, now) {
    const at = now === undefined ? Date.now() : now;
    return Math.max(at, (Number.isFinite(storedMs) ? storedMs : 0) + 1);
  }

  /** Whether the project's answer to a put says the document was written (not "ignored"). */
  function wasWritten(body) {
    return !!body && typeof body === "object" && Number(body.written) >= 1;
  }

  /** The titles with the job flagged or not. Never changes the list it is given. */
  function withFlag(titles, job, on) {
    const title = titleOf(job);
    const rest = cleanTitles(titles).filter((t) => t !== title);
    return on && TITLE.test(title) ? [...rest, title].slice(-MAX_FLAGS) : rest;
  }

  /** The flags this phone kept before (machine|id keys) as titles of the jobs it knows, for moving them into the shared list once. */
  function titlesOfOldKeys(keys, jobs) {
    const wanted = new Set(Array.isArray(keys) ? keys : []);
    return cleanTitles(jobs.filter((job) => wanted.has(keyOf(job))).map(titleOf));
  }

  /* ---------------------------------------------------------------------------
   *  SPT-207. A verify is going when the job's note says so ("Split verify (3 workers): ...; running"), as the planner's Jobs screen reads it
   *  (lib/scrapejobs/job.ts noteSaysVerifyGoing / verifyGoingNow). Without this the phone called such a job "scraping", and after Verify was pressed it
   *  waited for a verify it could not see and said Failed.
   * ------------------------------------------------------------------------ */
  function noteSaysVerifyGoing(note) {
    const text = String(note || "").trim();
    return /\bverif(?:y|ier|ying)\b/i.test(text) && /[;:]\s*(?:running|preparing)$/i.test(text);
  }
  const STOPPED = new Set(["break", "killed", "stopped"]);
  /** The job is marked running and its note says the verify is what runs. */
  const verifyGoingNow = (job) => !!job && job.status === "running" && noteSaysVerifyGoing(job.note);
  /** The note says the verify goes, and no status written since says it was stopped (for Break verify). */
  const verifyNoteGoing = (job) => !!job && noteSaysVerifyGoing(job.note) && !STOPPED.has(job.status);

  /**
   * SPT-207. Which verify button a job gets, as the planner's Jobs screen decides it (mayBreakVerify / canVerify): Break verify whenever anything says its
   * verify may be going (its status, or its note, whatever the job's own status is), else Verify when one can start, else none. The phone offered Verify for
   * a job whose note said its verify was running, and sent a second start-verify to a machine that was already verifying it.
   * @param tests { isVerifying(job), canVerify(job) } -- the phone's own reading of the job's status
   */
  function verifyAction(job, tests) {
    if (tests.isVerifying(job) || verifyNoteGoing(job)) return "break";
    if (tests.canVerify(job)) return "verify";
    return null;
  }

  /** The flagged keys with the job's key added, or taken away if it was there. Never changes the list it is given. */
  function toggled(list, job) {
    const flagged = Array.isArray(list) ? list.filter((k) => typeof k === "string") : [];
    const key = keyOf(job);
    return flagged.includes(key) ? flagged.filter((k) => k !== key) : [...flagged, key];
  }

  /** Machine by machine, job by job (by number). */
  function ordered(jobs) {
    return jobs.slice().sort((a, b) => (a.machine < b.machine ? -1 : a.machine > b.machine ? 1 : Number(a.id) - Number(b.id)));
  }

  /**
   * @param jobs     every job
   * @param flagged  the titles flagged by hand (the shared list)
   * @param tests    { pending(job), planned(job), quiet(job) } -- what each view asks of a job
   */
  function views(jobs, flagged, tests) {
    const set = new Set(cleanTitles(flagged));
    const isFlagged = (job) => set.has(titleOf(job));
    const rest = jobs.filter((job) => !isFlagged(job));
    return {
      isFlagged,
      main: rest,
      pending: rest.filter(tests.pending),
      planned: ordered(rest.filter(tests.planned)),
      flagged: jobs.filter((job) => isFlagged(job) || tests.quiet(job)),
      byHand: jobs.filter(isFlagged),
    };
  }

  const NONE = "No campaign";

  /** The campaigns among these jobs, by name, each with how many jobs it has: [{ name, count }]. A job with no campaign is counted under "No campaign". */
  function campaigns(jobs, nameOf) {
    const counts = new Map();
    for (const job of jobs) { const name = nameOf(job) || NONE; counts.set(name, (counts.get(name) || 0) + 1); }
    return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => (a.name === NONE ? 1 : b.name === NONE ? -1 : a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }

  /** The jobs of one campaign ("all" is every one). */
  function inCampaign(jobs, name, nameOf) {
    return !name || name === "all" ? jobs : jobs.filter((job) => (nameOf(job) || NONE) === name);
  }

  return {
    keyOf, toggled, ordered, views, campaigns, inCampaign, NONE,
    FLAGGED_KEY, titleOf, cleanTitles, flagsOfRow, flagsDoc, withFlag, titlesOfOldKeys, stampAfter, wasWritten,
    noteSaysVerifyGoing, verifyGoingNow, verifyNoteGoing, verifyAction,
  };
});
