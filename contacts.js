/* ===========================================================================
 *  Contacts: the kinds of communication, and which notifications are one.   (MBC-027)
 *
 *  Contacts is a bucket for missed calls and messages. Each arrives as a NOTIFICATION with one of these tags, so a sender (the dialer, or the Cloudflare Worker
 *  that Google Voice's forwarded emails end at) only has to call the project's notify() with the right tag; nothing else has to exist for it to show up here.
 *  Plain data, no screens: index.html draws what this works out.
 *
 *    dialer-missed-call   a call the dialer missed
 *    dialer-sms           an SMS the dialer received
 *    gv-missed-call       a Google Voice call that was missed
 *    gv-sms               a Google Voice SMS
 *    message              a message from the messages component of the mockup (later)
 *    contact-<anything>   a kind somebody defined later (a rule in the email intake Worker, say): shown as its own filter, named from the tag
 * ======================================================================== */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.MCContacts = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const KINDS = [
    { tag: "dialer-missed-call", label: "Missed call", source: "Dialer", type: "call", short: "Dialer calls", color: "#c0462f" },
    { tag: "dialer-sms", label: "SMS", source: "Dialer", type: "sms", short: "Dialer SMS", color: "#1d4ed8" },
    { tag: "gv-missed-call", label: "Missed call", source: "Google Voice", type: "call", short: "Voice calls", color: "#b45309" },
    { tag: "gv-sms", label: "SMS", source: "Google Voice", type: "sms", short: "Voice SMS", color: "#1f8a5b" },
    { tag: "message", label: "Message", source: "Messages", type: "message", short: "Messages", color: "#6d4bd8" },
  ];
  /** The four kinds that are always offered as a filter; the last one (Messages) only once there is one. */
  const ALWAYS = 4;

  const byTag = new Map(KINDS.map((kind) => [kind.tag, kind]));
  const tags = () => KINDS.map((kind) => kind.tag);
  const DYNAMIC = /^contact-[a-z0-9][a-z0-9-]{0,39}$/;

  /** The kind of a notification: one of the five, or one defined later by a "contact-" tag, or null when it is not a contact. */
  function kindOf(row) {
    if (!row || typeof row.tag !== "string") return null;
    const known = byTag.get(row.tag);
    if (known) return known;
    if (!DYNAMIC.test(row.tag)) return null;
    const words = row.tag.slice("contact-".length).replace(/-/g, " ");
    const label = words.charAt(0).toUpperCase() + words.slice(1);
    return { tag: row.tag, label, source: typeof row.source === "string" ? row.source : "", type: "message", short: label, color: "#6d4bd8", dynamic: true };
  }

  /** The PostgREST filter for the contacts' notifications: the five tags, and any that start with "contact-". */
  const queryFilter = () => "or=(tag.in.(" + tags().join(",") + "),tag.like.contact-*)";
  const isContact = (row) => kindOf(row) !== null;
  const newestFirst = (a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0);

  /** The contact rows among `rows`, newest first. */
  const contactsOf = (rows) => (Array.isArray(rows) ? rows : []).filter(isContact).sort(newestFirst);

  /** The rows for one filter: "all" or a tag. Archived ones are only included when asked for. */
  function select(rows, key, archived) {
    return contactsOf(rows).filter((row) => (archived ? !!row.archived_at : !row.archived_at) && (!key || key === "all" || row.tag === key));
  }

  /** How many there are, how many are unread (not archived), and the same for each kind. */
  function counts(rows) {
    const live = contactsOf(rows).filter((row) => !row.archived_at);
    const per = {};
    for (const kind of KINDS) per[kind.tag] = { all: 0, unread: 0 };
    for (const row of live) {
      const at = per[row.tag] || (per[row.tag] = { all: 0, unread: 0 });
      at.all += 1;
      if (!row.seen_at) at.unread += 1;
    }
    return { all: live.length, unread: live.filter((row) => !row.seen_at).length, per };
  }

  /** The filters to offer: All, the four main kinds, and Messages once one has arrived. */
  function filters(rows) {
    const c = counts(rows);
    const known = KINDS.filter((kind, at) => at < ALWAYS || c.per[kind.tag].all > 0).map((kind) => ({ key: kind.tag, label: kind.short, count: c.per[kind.tag].all, unread: c.per[kind.tag].unread }));
    const later = Object.keys(c.per).filter((tag) => !byTag.has(tag) && c.per[tag].all > 0).sort()
      .map((tag) => ({ key: tag, label: kindOf({ tag }).short, count: c.per[tag].all, unread: c.per[tag].unread }));
    return [{ key: "all", label: "All", count: c.all, unread: c.unread }].concat(known, later);
  }

  return { KINDS, tags, kindOf, isContact, contactsOf, select, counts, filters, queryFilter };
});
