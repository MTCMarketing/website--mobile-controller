/* ===========================================================================
 *  The reduce: the step between a job's scrape and its verify.   (MBC-029)
 *
 *  The reduce script on a machine cuts the scraped data down to the subset the verify takes, and says how far it has got in the project's `job_step_progress`
 *  (step "reduce"), which is what the planner reads (lib/jobtable/steps.ts). This reads the same rows. When a job has no row (older jobs, or the table not there) the
 *  verify's note still says what the reduce came to ("...; reduced 648 to 0; complete"), so that is used instead. Plain data, no screens: index.html draws it.
 *
 *  The Reduced bar counts the businesses the reduce has gone through; what it kept for the verify is said under it. A reduce that kept nothing is said plainly: the
 *  verify then has nothing to check, which is a result to look at, not a phone error.
 * ======================================================================== */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.MCJobSteps = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
  const whole = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null);
  const count = (n) => Number(n).toLocaleString("en-US");
  const completion = (done, total) => ({ done, total, percent: total === 0 ? 0 : Math.min(100, Math.round((done / total) * 100)) });
  const pair = (v) => {
    if (!isRecord(v)) return null;
    const a = whole(Number(v.done !== undefined ? v.done : v.kept)), b = whole(Number(v.total));
    return a === null || b === null ? null : { a, b };
  };

  /** Rows of job_step_progress as the phone uses them; anything that is not a row of a job's step is left out. */
  function parseRows(rows) {
    if (!Array.isArray(rows)) return [];
    const out = [];
    for (const r of rows) {
      if (!isRecord(r)) continue;
      const id = whole(r.id);
      if (id === null || typeof r.machine !== "string" || typeof r.source !== "string" || typeof r.step !== "string" || !/^[a-z][a-z0-9-]{1,30}$/.test(r.step)) continue;
      const state = r.state === "running" || r.state === "done" || r.state === "failed" ? r.state : null;
      if (!state) continue;
      const progress = pair(r.progress), result = pair(r.result);
      out.push({
        machine: r.machine, id, source: r.source, step: r.step, state,
        progress: progress ? completion(progress.a, progress.b) : null,
        result: result ? { kept: result.a, total: result.b } : null,
        message: typeof r.message === "string" ? r.message.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 300) : "",
        updated: typeof r.updated_at === "string" ? r.updated_at : "",
      });
    }
    return out;
  }

  /** The reduce's last row for a job (on its machine), or null. */
  function reduceOf(steps, job) {
    if (!Array.isArray(steps) || !job) return null;
    return steps.find((s) => s.step === "reduce" && s.machine === job.machine && String(s.id) === String(job.id) && s.source === job.source) || null;
  }

  const NOTE = /reduced\s+(\d[\d,]{0,9})\s+to\s+(\d[\d,]{0,9})/i;
  const num = (s) => Number(String(s).replace(/,/g, ""));

  /**
   * What to show for a job's reduce: { value, said, problem, state } or null when there is nothing to say about one (no row, and the note does not mention it).
   *   value    the bar: the businesses gone through, of all of them
   *   said     what it came to, in words
   *   problem  set when it kept nothing (or failed): said plainly, in the warning style
   */
  function reduceView(row, note) {
    const fromNote = NOTE.exec(typeof note === "string" ? note : "");
    if (!row && !fromNote) return null;
    let kept = null, total = null, state = row ? row.state : "done", value = null, said = "", problem = "";
    if (row && row.result) { kept = row.result.kept; total = row.result.total; }
    else if (fromNote) { total = num(fromNote[1]); kept = num(fromNote[2]); }

    if (row && row.progress && state !== "done") value = row.progress;
    else if (row && row.progress && kept === null) value = row.progress;
    else if (total !== null) value = completion(total, total);      // done: it went through every business it looked at

    if (state === "running") said = value ? "Reducing: " + count(value.done) + " of " + count(value.total) + " businesses gone through." : "Reducing.";
    else if (state === "failed") { said = "The reduce did not finish." + (row && row.message ? " It said: " + row.message : ""); problem = said; }
    else if (kept !== null && total !== null) said = "Kept " + count(kept) + " of " + count(total) + " businesses for the verify.";
    else said = "The reduce is done.";

    if (state === "done" && kept === 0 && total !== null && total > 0) {
      problem = "The reduce kept 0 of " + count(total) + " businesses, so the verify has nothing to check. That is the reduce's result, not a phone error: look at its filter in the planner or on the machine.";
    }
    return { value, said, problem, state, kept, total };
  }

  return { parseRows, reduceOf, reduceView, completion };
});
