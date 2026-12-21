/* ===========================================================================
 *  Which jobs are in which view of the Jobs screen.   (MBC-025, MBC-026)
 *
 *  Plain data, no screens: index.html asks this which jobs make up the main list, Pending, Planned and Flagged.
 *
 *    flagged   a job somebody flagged by hand (kept on this phone, by machine and job id) is out of the main flow: it is not in the main list,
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
   * @param flagged  the keys flagged by hand
   * @param tests    { pending(job), planned(job), quiet(job) } -- what each view asks of a job
   */
  function views(jobs, flagged, tests) {
    const set = new Set(Array.isArray(flagged) ? flagged : []);
    const isFlagged = (job) => set.has(keyOf(job));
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

  return { keyOf, toggled, ordered, views, campaigns, inCampaign, NONE };
});
