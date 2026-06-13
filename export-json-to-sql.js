import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const appRoot = fileURLToPath(new URL("..", import.meta.url));
const inputPath = process.argv[2] || join(appRoot, "data", "gsil-db.json");
const outputPath = process.argv[3] || join(appRoot, "db", "generated-seed.sql");

const db = JSON.parse(await readFile(inputPath, "utf8"));

const lines = [
  "-- Generated from data/gsil-db.json",
  "-- Review before applying to production.",
  ""
];

for (const vendor of db.vendors || []) {
  lines.push(`INSERT INTO vendors (id, name, category, tier, schedule, status, specialist, current_score) VALUES (${sql(vendor.id)}, ${sql(vendor.name)}, ${sql(vendor.category)}, ${sql(vendor.tier)}, ${sql(enumValue(vendor.schedule))}, ${sql(statusValue(vendor.status))}, ${vendor.specialist ? "true" : "false"}, ${Number(vendor.score || 0).toFixed(2)}) ON CONFLICT (id) DO NOTHING;`);
  for (const [dimension, value] of Object.entries(vendor.dimensions || {})) {
    lines.push(`INSERT INTO prism_scores (id, vendor_id, dimension, value, weight) VALUES (${sql(`${vendor.id}-${dimension}`)}, ${sql(vendor.id)}, ${sql(dimension)}, ${Number(value).toFixed(2)}, 0.20) ON CONFLICT (vendor_id, dimension) DO NOTHING;`);
  }
  for (const [index, score] of (vendor.history || []).entries()) {
    lines.push(`INSERT INTO score_history (id, vendor_id, score, trigger_type, explanation) VALUES (${sql(`${vendor.id}-history-${index}`)}, ${sql(vendor.id)}, ${Number(score).toFixed(2)}, 'json_import', 'Imported from JSON history') ON CONFLICT (id) DO NOTHING;`);
  }
}

for (const source of db.sources || []) {
  lines.push(`INSERT INTO sources (id, name, url, category, confidence, active) VALUES (${sql(`src-${source.id}`)}, ${sql(source.name)}, ${sql(source.url)}, ${sql(source.category)}, ${sql(enumValue(source.confidence))}, ${source.active ? "true" : "false"}) ON CONFLICT (id) DO NOTHING;`);
}

for (const signal of db.signals || []) {
  lines.push(`INSERT INTO signals (id, vendor_id, source_name, title, summary, signal_type, sentiment, dimension, confidence, impact, status, ai_provider, ai_explanation) VALUES (${sql(String(signal.id))}, ${sql(signal.vendorId)}, ${sql(signal.source || "Unknown")}, ${sql(signal.title)}, ${sql(signal.summary)}, ${sql(signal.type || "Operational")}, ${sql(enumValue(signal.sentiment || "NEUTRAL"))}, ${sql(signal.dimension || "P")}, ${Number(signal.confidence || 0)}, ${Number(signal.impact || 1)}, ${sql(enumValue(signal.status || "PENDING"))}, ${sql(signal.aiProvider || "rules")}, ${sql(signal.aiExplanation || "")}) ON CONFLICT (id) DO NOTHING;`);
}

for (const input of db.internalInputs || []) {
  lines.push(`INSERT INTO internal_inputs (id, vendor_id, period, feed_type, dimension, evidence, weight, status) VALUES (${sql(String(input.id))}, ${sql(input.vendorId)}, ${sql(input.period || "unknown")}, ${sql(input.feedType || "Manual Input")}, ${sql(input.dimension || "P")}, ${sql(input.evidence || "")}, ${Number(input.weight || 30)}, ${sql(enumValue(input.status || "APPROVED"))}) ON CONFLICT (id) DO NOTHING;`);
}

for (const event of db.audit || []) {
  lines.push(`INSERT INTO audit_logs (id, actor_name, action, metadata, created_at) VALUES (${sql(String(event.id))}, ${sql(event.actor || "GSIL")}, ${sql(event.message || "Imported audit event")}, ${sql(JSON.stringify(event.metadata || {}))}::jsonb, ${sql(event.createdAt || new Date().toISOString())}) ON CONFLICT (id) DO NOTHING;`);
}

await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, `${lines.join("\n")}\n`);
console.log(`Wrote ${outputPath}`);

function sql(value) {
  if (value === null || value === undefined) return "NULL";
  return `'${String(value).replace(/'/g, "''")}'`;
}

function enumValue(value) {
  return String(value || "").replace(/([a-z])([A-Z])/g, "$1_$2").replace(/[\s-]+/g, "_").toUpperCase();
}

function statusValue(value) {
  if (value === "green") return "HEALTHY";
  if (value === "amber") return "DEGRADED";
  if (value === "red") return "FAILED";
  return enumValue(value || "HEALTHY");
}
