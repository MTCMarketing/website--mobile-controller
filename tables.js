/* ===========================================================================
 *  The tables the Mobile Controller uses.   (MBC-010)
 *
 *  This app's part of the database plugin's configuration: the plugin (pwa--plugin-database) works on whatever list
 *  it is given. For each table:
 *    table, key          its name and primary key, in the order the table declares it (required)
 *    canPush             whether Local to remote may write it (default false)
 *    omitOnPush          columns the database makes itself and refuses to be given
 *    area, what, filter  how the Data card describes it and counts its live rows
 *  Not written back: the ones the project writes itself (notifications go in through notify(), devices through the
 *  subscription), the password check (replacing it would lock what it sealed), and the screen switches.
 * ======================================================================== */
const MBC_TABLES = [
  { table: "jobs", area: "Scraper", what: "The scrape and verify jobs", filter: "", key: ["machine", "id", "source"], canPush: true, omitOnPush: ["title"] },
  { table: "archived_jobs", area: "Scraper", what: "Jobs put away", filter: "", key: ["machine", "id", "source"], canPush: true, omitOnPush: [] },
  { table: "job_ingest_progress", area: "Scraper", what: "How far each job's data has moved into the planner", filter: "", key: ["machine", "id", "source", "kind"], canPush: true, omitOnPush: [] },
  { table: "planner_docs", area: "Scraper", what: "The planner's campaigns, which name a job's region", filter: "", key: ["collection", "id"], canPush: true, omitOnPush: [] },
  { table: "notifications", area: "Notifications", what: "What has been sent here", filter: "", key: ["id"], canPush: false, omitOnPush: [] },
  { table: "notify_tags", area: "Notifications", what: "The colour each tag was first sent with", filter: "", key: ["tag"], canPush: false, omitOnPush: [] },
  { table: "pwa_subscribers", area: "Notifications", what: "The devices that get a push, and their names", filter: "", key: ["worker", "sub_id"], canPush: false, omitOnPush: [] },
  { table: "mobile_features", area: "Settings", what: "Which screens the project switched on for this phone", filter: "", key: ["feature"], canPush: false, omitOnPush: [] },
  { table: "tracker_topics", area: "Goals", what: "The topics (Time, Cost and the ones made here)", filter: "&archived_at=is.null", key: ["id"], canPush: true, omitOnPush: [] },
  { table: "tracker_buttons", area: "Goals", what: "The buttons under each topic, Goal Manager activities among them", filter: "&archived_at=is.null", key: ["id"], canPush: true, omitOnPush: [] },
  { table: "tracker_entries", area: "Goals", what: "What was logged", filter: "", key: ["id"], canPush: true, omitOnPush: [] },
  { table: "tracker_vault", area: "Goals", what: "The check for the trackers' password", filter: "", key: ["id"], canPush: false, omitOnPush: [] },
  { table: "tasks", area: "Goals", what: "Recurring and one-off tasks, Goal Manager goals among them", filter: "&archived_at=is.null", key: ["id"], canPush: true, omitOnPush: [] },
  { table: "task_done", area: "Goals", what: "Which task was ticked off, and on which day", filter: "", key: ["id"], canPush: true, omitOnPush: [] },
];
