import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { config } from "../config.js";
import { normalizeDatabase } from "../domain/prism.js";

let cachedDb = null;
let pool = null;

export async function loadDb() {
  if (cachedDb) return cachedDb;
  if (usePostgres()) {
    cachedDb = await loadPostgresDb();
    normalizeDatabase(cachedDb);
    return cachedDb;
  }
  await mkdir(dirname(config.databasePath), { recursive: true });
  try {
    cachedDb = JSON.parse(await readFile(config.databasePath, "utf8"));
  } catch {
    cachedDb = createSeedDb();
    normalizeDatabase(cachedDb);
    await saveDb();
  }
  normalizeDatabase(cachedDb);
  return cachedDb;
}

export async function saveDb() {
  if (usePostgres()) {
    await savePostgresDb(cachedDb);
    return;
  }
  await mkdir(dirname(config.databasePath), { recursive: true });
  await writeFile(config.databasePath, `${JSON.stringify(cachedDb, null, 2)}\n`);
}

export async function transaction(callback) {
  const db = await loadDb();
  const result = await callback(db);
  normalizeDatabase(db);
  await saveDb();
  return result;
}

export function nextId(db) {
  db.meta ||= {};
  db.meta.nextId = Number(db.meta.nextId || 1000) + 1;
  return db.meta.nextId;
}

function usePostgres() {
  return config.storeMode === "postgres" && Boolean(config.databaseUrl);
}

async function getPool() {
  if (pool) return pool;
  let pg;
  try {
    pg = await import("pg");
  } catch {
    throw new Error("PostgreSQL mode requires the `pg` package. Run `npm install` before starting with DATABASE_URL.");
  }
  pool = new pg.Pool({ connectionString: config.databaseUrl });
  return pool;
}

async function loadPostgresDb() {
  const client = await (await getPool()).connect();
  try {
    await ensurePostgresSchema(client);
    const metaRows = await queryRows(client, "SELECT value FROM settings WHERE key = 'meta'");
    const vendors = await queryRows(client, "SELECT * FROM vendors ORDER BY created_at ASC");
    if (!vendors.length) {
      const seed = createSeedDb();
      normalizeDatabase(seed);
      await savePostgresDb(seed, client);
      return seed;
    }
    const sources = await queryRows(client, "SELECT * FROM sources ORDER BY created_at ASC");
    const signals = await queryRows(client, "SELECT * FROM signals ORDER BY created_at DESC");
    const internalInputs = await queryRows(client, "SELECT * FROM internal_inputs ORDER BY created_at DESC");
    const audit = await queryRows(client, "SELECT * FROM audit_logs ORDER BY created_at DESC");
    const history = await queryRows(client, "SELECT * FROM score_history ORDER BY created_at ASC");
    const dimensions = await queryRows(client, "SELECT * FROM prism_scores ORDER BY vendor_id, dimension");
    const users = await queryRows(client, "SELECT * FROM users ORDER BY created_at ASC");
    const db = {
      meta: metaRows[0]?.value || { nextId: 1000, schemaVersion: 1 },
      vendors: vendors.map((vendor) => mapVendorFromPg(vendor, dimensions, history)),
      sources: sources.map(mapSourceFromPg),
      signals: signals.map(mapSignalFromPg),
      internalInputs: internalInputs.map(mapInternalInputFromPg),
      audit: audit.map(mapAuditFromPg),
      users: users.map(mapUserFromPg)
    };
    normalizeDatabase(db);
    return db;
  } finally {
    client.release();
  }
}

async function savePostgresDb(db, existingClient = null) {
  const client = existingClient || await (await getPool()).connect();
  const ownClient = !existingClient;
  try {
    await ensurePostgresSchema(client);
    await client.query("BEGIN");
    await client.query("TRUNCATE signal_reviews, internal_inputs, signals, score_history, prism_scores, connectors, sources, audit_logs, vendors, users, settings CASCADE");
    await upsertSettings(client, db.meta || {});
    for (const user of db.users || []) await insertUser(client, user);
    for (const vendor of db.vendors || []) await insertVendor(client, vendor);
    for (const source of db.sources || []) await insertSource(client, source);
    for (const vendor of db.vendors || []) {
      for (const [dimension, value] of Object.entries(vendor.dimensions || {})) {
        await insertPrismScore(client, vendor, dimension, value);
      }
      for (const score of vendor.history || []) await insertScoreHistory(client, vendor.id, score);
    }
    for (const signal of db.signals || []) await insertSignal(client, signal);
    for (const input of db.internalInputs || []) await insertInternalInput(client, input);
    for (const entry of db.audit || []) await insertAudit(client, entry);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    if (ownClient) client.release();
  }
}

async function ensurePostgresSchema(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'VIEWER',
      active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS vendors (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      tier TEXT NOT NULL,
      schedule TEXT NOT NULL DEFAULT 'DAILY',
      last_pull_at TIMESTAMPTZ,
      next_pull_at TIMESTAMPTZ,
      status TEXT NOT NULL DEFAULT 'HEALTHY',
      specialist BOOLEAN NOT NULL DEFAULT FALSE,
      current_score NUMERIC(4, 2) NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS sources (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      url TEXT NOT NULL,
      category TEXT NOT NULL,
      confidence TEXT NOT NULL DEFAULT 'MEDIUM',
      active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS signals (
      id TEXT PRIMARY KEY,
      vendor_id TEXT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
      source_id TEXT REFERENCES sources(id) ON DELETE SET NULL,
      source_name TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      signal_type TEXT NOT NULL,
      sentiment TEXT NOT NULL,
      dimension TEXT NOT NULL,
      confidence INTEGER NOT NULL,
      impact INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      ai_provider TEXT,
      ai_explanation TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      reviewed_at TIMESTAMPTZ
    );
    CREATE TABLE IF NOT EXISTS internal_inputs (
      id TEXT PRIMARY KEY,
      vendor_id TEXT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
      created_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      period TEXT NOT NULL,
      feed_type TEXT NOT NULL,
      dimension TEXT NOT NULL,
      evidence TEXT NOT NULL,
      metric_name TEXT,
      metric_value TEXT,
      weight INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'APPROVED',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS prism_scores (
      id TEXT PRIMARY KEY,
      vendor_id TEXT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
      dimension TEXT NOT NULL,
      value NUMERIC(4, 2) NOT NULL,
      weight NUMERIC(4, 2) NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (vendor_id, dimension)
    );
    CREATE TABLE IF NOT EXISTS score_history (
      id TEXT PRIMARY KEY,
      vendor_id TEXT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
      score NUMERIC(4, 2) NOT NULL,
      trigger_type TEXT NOT NULL,
      trigger_id TEXT,
      explanation TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS connectors (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      category TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'HEALTHY',
      owner TEXT NOT NULL,
      last_sync_at TIMESTAMPTZ,
      next_sync_at TIMESTAMPTZ,
      last_error TEXT,
      retry_count INTEGER NOT NULL DEFAULT 0,
      source_id TEXT UNIQUE REFERENCES sources(id) ON DELETE SET NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS signal_reviews (
      id TEXT PRIMARY KEY,
      signal_id TEXT NOT NULL REFERENCES signals(id) ON DELETE CASCADE,
      reviewer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      decision TEXT NOT NULL,
      adjusted_impact INTEGER,
      adjusted_dimension TEXT,
      edited_summary TEXT,
      rejection_reason TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      actor_name TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT,
      entity_id TEXT,
      metadata JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
}

async function queryRows(client, sql, values = []) {
  return (await client.query(sql, values)).rows;
}

function mapVendorFromPg(row, dimensions, history) {
  const vendorDimensions = Object.fromEntries(dimensions.filter((item) => item.vendor_id === row.id).map((item) => [item.dimension, Number(item.value)]));
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    tier: row.tier,
    schedule: titleCase(row.schedule),
    lastPull: row.last_pull_at ? new Date(row.last_pull_at).toLocaleString() : "Not pulled yet",
    nextPull: row.next_pull_at ? new Date(row.next_pull_at).toLocaleString() : row.schedule === "MANUAL" ? "Manual only" : "Scheduled",
    status: mapStatusFromPg(row.status),
    specialist: row.specialist,
    dimensions: vendorDimensions,
    history: history.filter((item) => item.vendor_id === row.id).map((item) => Number(item.score)),
    score: Number(row.current_score)
  };
}

function mapSourceFromPg(row) {
  return { id: numericId(row.id), name: row.name, url: row.url, category: row.category, confidence: titleCase(row.confidence), active: row.active };
}

function mapSignalFromPg(row) {
  return {
    id: numericId(row.id),
    vendorId: row.vendor_id,
    sourceId: row.source_id ? numericId(row.source_id) : undefined,
    source: row.source_name,
    sourceName: row.source_name,
    title: row.title,
    summary: row.summary,
    type: row.signal_type,
    signalType: row.signal_type,
    sentiment: titleCase(row.sentiment),
    dimension: row.dimension,
    confidence: row.confidence,
    impact: row.impact,
    status: String(row.status).toLowerCase(),
    createdAt: row.created_at?.toISOString?.() || row.created_at,
    reviewedAt: row.reviewed_at?.toISOString?.() || row.reviewed_at,
    aiProvider: row.ai_provider,
    aiExplanation: row.ai_explanation
  };
}

function mapInternalInputFromPg(row) {
  return {
    id: numericId(row.id),
    vendorId: row.vendor_id,
    dimension: row.dimension,
    weight: row.weight,
    period: row.period,
    evidence: row.evidence,
    feedType: row.feed_type,
    status: String(row.status).toLowerCase(),
    createdAt: row.created_at?.toISOString?.() || row.created_at,
    createdBy: "Postgres"
  };
}

function mapAuditFromPg(row) {
  return { id: numericId(row.id), message: row.action, actor: row.actor_name, metadata: row.metadata || {}, createdAt: row.created_at?.toISOString?.() || row.created_at };
}

function mapUserFromPg(row) {
  return { id: row.id, name: row.name, email: row.email, role: String(row.role).toLowerCase() };
}

async function upsertSettings(client, meta) {
  await client.query("INSERT INTO settings (key, value) VALUES ('meta', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()", [JSON.stringify(meta || {})]);
}

async function insertUser(client, user) {
  await client.query(
    "INSERT INTO users (id, email, name, role, active) VALUES ($1,$2,$3,$4,TRUE)",
    [String(user.id), user.email || `${user.id}@amadeus.example`, user.name || user.id, mapRoleToPg(user.role)]
  );
}

async function insertVendor(client, vendor) {
  await client.query(
    "INSERT INTO vendors (id, name, category, tier, schedule, status, specialist, current_score) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
    [vendor.id, vendor.name, vendor.category, vendor.tier, mapScheduleToPg(vendor.schedule), mapStatusToPg(vendor.status), Boolean(vendor.specialist), Number(vendor.score || 0)]
  );
}

async function insertSource(client, source) {
  await client.query(
    "INSERT INTO sources (id, name, url, category, confidence, active) VALUES ($1,$2,$3,$4,$5,$6)",
    [String(source.id), source.name, source.url, source.category, mapConfidenceToPg(source.confidence), Boolean(source.active)]
  );
}

async function insertPrismScore(client, vendor, dimension, value) {
  const weights = vendor.specialist ? { P: 0.15, R: 0.1, I: 0.35, S: 0.15, M: 0.25 } : { P: 0.25, R: 0.15, I: 0.2, S: 0.25, M: 0.15 };
  await client.query(
    "INSERT INTO prism_scores (id, vendor_id, dimension, value, weight) VALUES ($1,$2,$3,$4,$5)",
    [`${vendor.id}-${dimension}`, vendor.id, dimension, Number(value), weights[dimension] || 0.2]
  );
}

async function insertScoreHistory(client, vendorId, score) {
  await client.query(
    "INSERT INTO score_history (id, vendor_id, score, trigger_type) VALUES ($1,$2,$3,'state-sync')",
    [`${vendorId}-${Date.now()}-${Math.random().toString(16).slice(2)}`, vendorId, Number(score)]
  );
}

async function insertSignal(client, signal) {
  await client.query(
    "INSERT INTO signals (id, vendor_id, source_id, source_name, title, summary, signal_type, sentiment, dimension, confidence, impact, status, ai_provider, ai_explanation, created_at, reviewed_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)",
    [String(signal.id), signal.vendorId, signal.sourceId ? String(signal.sourceId) : null, signal.sourceName || signal.source || "GSIL", signal.title, signal.summary, signal.signalType || signal.type || "Operational", mapSentimentToPg(signal.sentiment), signal.dimension, Number(signal.confidence || 50), Number(signal.impact || 1), mapSignalStatusToPg(signal.status), signal.aiProvider || "rules", signal.aiExplanation || "", signal.createdAt || new Date().toISOString(), signal.reviewedAt || null]
  );
}

async function insertInternalInput(client, input) {
  await client.query(
    "INSERT INTO internal_inputs (id, vendor_id, period, feed_type, dimension, evidence, weight, status, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
    [String(input.id), input.vendorId, input.period || new Date().toISOString().slice(0, 7), input.feedType || "Manual Input", input.dimension || "P", input.evidence || "", Number(input.weight || 30), "APPROVED", input.createdAt || new Date().toISOString()]
  );
}

async function insertAudit(client, entry) {
  await client.query(
    "INSERT INTO audit_logs (id, actor_name, action, metadata, created_at) VALUES ($1,$2,$3,$4,$5)",
    [String(entry.id), entry.actor || "GSIL", entry.message || entry.action || "Audit event", JSON.stringify(entry.metadata || {}), entry.createdAt || new Date().toISOString()]
  );
}

function numericId(value) {
  return /^\d+$/.test(String(value)) ? Number(value) : value;
}

function titleCase(value) {
  return String(value || "").toLowerCase().replace(/(^|_)([a-z])/g, (_, space, char) => `${space ? " " : ""}${char.toUpperCase()}`);
}

function mapRoleToPg(value) {
  return String(value || "VIEWER").toUpperCase();
}

function mapScheduleToPg(value) {
  return String(value || "Daily").toUpperCase();
}

function mapStatusToPg(value) {
  return { green: "HEALTHY", amber: "DEGRADED", red: "FAILED", healthy: "HEALTHY", degraded: "DEGRADED", failed: "FAILED", paused: "PAUSED" }[String(value).toLowerCase()] || "HEALTHY";
}

function mapStatusFromPg(value) {
  return { HEALTHY: "green", DEGRADED: "amber", FAILED: "red", PAUSED: "amber" }[String(value).toUpperCase()] || "amber";
}

function mapConfidenceToPg(value) {
  return String(value || "Medium").toUpperCase();
}

function mapSentimentToPg(value) {
  return String(value || "Neutral").toUpperCase();
}

function mapSignalStatusToPg(value) {
  return String(value || "pending").toUpperCase();
}

function createSeedDb() {
  const now = new Date().toISOString();
  return {
    meta: {
      nextId: 1000,
      lastSchedulerRun: null,
      createdAt: now,
      schemaVersion: 1
    },
    vendors: [
      { id: "tcs", name: "Strategic Technology Partner A", category: "Strategic Technology", tier: "Strategic", schedule: "Daily", lastPull: "Today 02:01", nextPull: "Tomorrow 02:00", status: "green", specialist: false, dimensions: { P: 8.6, R: 7.4, I: 8.1, S: 8.8, M: 8.0 }, history: [8.1, 8.2, 8.4, 8.3, 8.5, 8.4] },
      { id: "infosys", name: "Digital Services Partner B", category: "Digital Services", tier: "Core", schedule: "Weekly", lastPull: "Yesterday 02:00", nextPull: "Monday 02:00", status: "amber", specialist: false, dimensions: { P: 7.8, R: 6.9, I: 7.5, S: 7.7, M: 7.3 }, history: [7.9, 7.8, 7.7, 7.6, 7.5, 7.4] },
      { id: "sabrelink", name: "GDS Integration Specialist C", category: "GDS Integration Specialist", tier: "Specialist", schedule: "Daily", lastPull: "Today 02:03", nextPull: "Tomorrow 02:00", status: "green", specialist: true, dimensions: { P: 6.9, R: 6.6, I: 9.2, S: 6.8, M: 8.9 }, history: [7.2, 7.4, 7.5, 7.7, 7.9, 8.2] },
      { id: "globex", name: "Operations BPO Partner D", category: "Operations Partner", tier: "Watchlist", schedule: "Daily", lastPull: "3 days ago", nextPull: "Tomorrow 02:00", status: "red", specialist: false, dimensions: { P: 5.9, R: 5.7, I: 6.1, S: 6.5, M: 6.2 }, history: [7.2, 6.9, 6.7, 6.5, 6.2, 6.0] },
      { id: "cloud-engineering", name: "Cloud Engineering Partner E", category: "Cloud Engineering", tier: "Core", schedule: "Weekly", lastPull: "Today 02:00", nextPull: "Next week 02:00", status: "amber", specialist: false, dimensions: { P: 7.5, R: 7.0, I: 8.4, S: 7.2, M: 7.6 }, history: [7.1, 7.2, 7.3, 7.4, 7.5, 7.6] },
      { id: "facilities", name: "Facilities Partner F", category: "Facilities & Workplace", tier: "Tactical", schedule: "Manual", lastPull: "Manual only", nextPull: "Manual only", status: "amber", specialist: false, dimensions: { P: 7.0, R: 6.8, I: 6.2, S: 7.4, M: 6.5 }, history: [6.8, 6.9, 7.0, 7.1, 7.0, 7.0] },
      { id: "talent-marketplace", name: "Talent Marketplace Partner G", category: "Talent Marketplace", tier: "Specialist", schedule: "Weekly", lastPull: "Today 02:00", nextPull: "Next week 02:00", status: "amber", specialist: true, dimensions: { P: 7.2, R: 6.7, I: 7.8, S: 7.0, M: 8.6 }, history: [7.0, 7.1, 7.2, 7.4, 7.5, 7.7] },
      { id: "procurement-platform", name: "Procurement Platform Partner H", category: "Procurement Platform", tier: "Strategic", schedule: "Daily", lastPull: "Today 02:00", nextPull: "Tomorrow 02:00", status: "green", specialist: false, dimensions: { P: 8.0, R: 7.6, I: 8.2, S: 8.5, M: 7.8 }, history: [7.7, 7.8, 7.9, 8.0, 8.1, 8.0] }
    ],
    sources: [
      { id: 1, name: "Economic Times", url: "https://economictimes.indiatimes.com", category: "Financial News", confidence: "High", active: true },
      { id: 2, name: "NASSCOM Reports", url: "https://nasscom.in", category: "Industry Data", confidence: "High", active: true },
      { id: 3, name: "Moneycontrol", url: "https://moneycontrol.com", category: "Financial News", confidence: "High", active: true },
      { id: 4, name: "LinkedIn Workforce", url: "https://linkedin.com", category: "People Data", confidence: "Medium", active: true },
      { id: 5, name: "EPFO Data", url: "https://epfindia.gov.in", category: "Regulatory", confidence: "High", active: false },
      { id: 6, name: "Business Standard", url: "https://business-standard.com", category: "Business News", confidence: "Medium", active: true }
    ],
    signals: [],
    internalInputs: [],
    audit: [
      { id: 301, message: "Production MVP database initialized.", actor: "System", createdAt: now }
    ],
    users: [
      { id: "u-proc-head", name: "Procurement Head", email: "procurement.head@amadeus.example", role: "procurement_head" },
      { id: "u-analyst", name: "Vendor Analyst", email: "vendor.analyst@amadeus.example", role: "analyst" },
      { id: "u-admin", name: "Platform Admin", email: "platform.admin@amadeus.example", role: "admin" }
    ]
  };
}
