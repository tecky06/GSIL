import { loadDb, nextId, transaction } from "../store/fileStore.js";
import { addAudit } from "../services/audit.js";
import { getRequestUser, requirePermission } from "../services/auth.js";
import { ingestExternalSignal, runScheduledPull } from "../services/ingestion.js";
import { saveInternalInput } from "../services/internalGate.js";
import { applySignalImpact, createVendorId, normalizeVendor, prismLabels, scoreVendor, specialistWeights, standardWeights } from "../domain/prism.js";

export async function handleApi(req, res, url) {
  const db = await loadDb();
  const user = getRequestUser(req, db);
  const { pathname } = url;

  if (req.method === "GET" && pathname === "/api/health") {
    return json(res, 200, { ok: true, service: "GSIL Production MVP", time: new Date().toISOString() });
  }

  if (req.method === "GET" && pathname === "/api/state") {
    return json(res, 200, statePayload(db, user));
  }

  if (req.method === "POST" && pathname === "/api/scheduler/run-pull") {
    requirePermission(user, "signal:review");
    const result = await transaction((tx) => runScheduledPull(tx, user.name));
    return json(res, 200, { generated: result, state: statePayload(await loadDb(), user) });
  }

  if (req.method === "POST" && pathname === "/api/ingest/external-signal") {
    requirePermission(user, "signal:review");
    const body = await readJson(req);
    const result = await transaction((tx) => ingestExternalSignal(tx, body, user.name));
    return json(res, 201, { signal: result, state: statePayload(await loadDb(), user) });
  }

  if (req.method === "POST" && pathname.match(/^\/api\/connectors\/[^/]+\/sync$/)) {
    requirePermission(user, "signal:review");
    const connectorId = pathname.split("/")[3];
    const result = await transaction((tx) => syncDemoConnector(tx, connectorId, user.name));
    return json(res, 200, { ...result, state: statePayload(await loadDb(), user) });
  }

  if (req.method === "POST" && pathname === "/api/vendors") {
    requirePermission(user, "vendor:write");
    const body = await readJson(req);
    if (!body.name || !body.category) throw httpError(400, "Vendor name and category are required");
    const result = await transaction((tx) => {
      const vendor = normalizeVendor({
        id: createVendorId(body.name, tx.vendors.map((item) => item.id)),
        name: body.name.trim(),
        category: body.category.trim(),
        tier: body.tier || "Core",
        schedule: body.schedule || "Daily",
        lastPull: "Not pulled yet",
        nextPull: body.schedule === "Manual" ? "Manual only" : body.schedule === "Weekly" ? "Next week 02:00" : "Tomorrow 02:00",
        specialist: Boolean(body.specialist),
        dimensions: { P: 7, R: 7, I: body.specialist ? 8 : 7, S: 7, M: body.specialist ? 8 : 7 },
        history: []
      });
      vendor.history = [vendor.score];
      tx.vendors.unshift(vendor);
      addAudit(tx, `${vendor.name} added as a ${vendor.tier} vendor.`, user.name, { vendorId: vendor.id });
      return vendor;
    });
    return json(res, 201, { vendor: result, state: statePayload(await loadDb(), user) });
  }

  if (req.method === "PATCH" && pathname.startsWith("/api/vendors/")) {
    requirePermission(user, "vendor:write");
    const vendorId = pathname.split("/").at(-1);
    const body = await readJson(req);
    const result = await transaction((tx) => {
      const vendor = tx.vendors.find((item) => item.id === vendorId);
      if (!vendor) throw httpError(404, "Vendor not found");
      if (body.schedule) {
        vendor.schedule = body.schedule;
        vendor.nextPull = body.schedule === "Manual" ? "Manual only" : body.schedule === "Weekly" ? "Next week 02:00" : "Tomorrow 02:00";
        addAudit(tx, `${vendor.name} schedule changed to ${vendor.schedule}.`, user.name, { vendorId });
      }
      if (typeof body.specialist === "boolean") {
        vendor.specialist = body.specialist;
        normalizeVendor(vendor);
        vendor.history.push(vendor.score);
        addAudit(tx, `${vendor.name} ${vendor.specialist ? "marked as" : "removed from"} Specialist Partner override.`, user.name, { vendorId });
      }
      return vendor;
    });
    return json(res, 200, { vendor: result, state: statePayload(await loadDb(), user) });
  }

  if (req.method === "POST" && pathname.match(/^\/api\/signals\/\d+\/approve$/)) {
    requirePermission(user, "signal:review");
    const signalId = Number(pathname.split("/")[3]);
    const body = await readJson(req);
    const result = await transaction((tx) => {
      const signal = tx.signals.find((item) => item.id === signalId && item.status === "pending");
      if (!signal) throw httpError(404, "Pending signal not found");
      const vendor = tx.vendors.find((item) => item.id === signal.vendorId);
      if (!vendor) throw httpError(404, "Vendor not found");
      signal.summary = body.summary || signal.summary;
      signal.dimension = body.dimension || signal.dimension;
      signal.impact = Number(body.impact || signal.impact);
      signal.status = "approved";
      signal.reviewedAt = new Date().toISOString();
      signal.reviewedBy = user.name;
      applySignalImpact(vendor, signal);
      addAudit(tx, `${vendor.name}: approved "${signal.title}" with impact ${signal.impact} on ${prismLabels[signal.dimension]}.`, user.name, { signalId, vendorId: vendor.id });
      return { signal, vendor };
    });
    return json(res, 200, { ...result, state: statePayload(await loadDb(), user) });
  }

  if (req.method === "POST" && pathname.match(/^\/api\/signals\/\d+\/reject$/)) {
    requirePermission(user, "signal:review");
    const signalId = Number(pathname.split("/")[3]);
    const body = await readJson(req);
    const result = await transaction((tx) => {
      const signal = tx.signals.find((item) => item.id === signalId && item.status === "pending");
      if (!signal) throw httpError(404, "Pending signal not found");
      const vendor = tx.vendors.find((item) => item.id === signal.vendorId);
      signal.status = "rejected";
      signal.rejectionReason = body.reason || "Rejected by reviewer";
      signal.reviewedAt = new Date().toISOString();
      signal.reviewedBy = user.name;
      addAudit(tx, `${vendor?.name || "Vendor"}: rejected "${signal.title}". Reason: ${signal.rejectionReason}`, user.name, { signalId });
      return signal;
    });
    return json(res, 200, { signal: result, state: statePayload(await loadDb(), user) });
  }

  if (req.method === "POST" && pathname === "/api/signals/bulk") {
    requirePermission(user, "signal:review");
    const body = await readJson(req);
    const result = await transaction((tx) => {
      const affected = [];
      if (body.action === "approve-high") {
        tx.signals.filter((signal) => signal.status === "pending" && signal.confidence >= 70).forEach((signal) => {
          const vendor = tx.vendors.find((item) => item.id === signal.vendorId);
          if (vendor) applySignalImpact(vendor, signal);
          signal.status = "approved";
          signal.reviewedAt = new Date().toISOString();
          signal.reviewedBy = user.name;
          affected.push(signal);
        });
        addAudit(tx, `Bulk approved ${affected.length} high confidence signals.`, user.name);
      } else if (body.action === "reject-low") {
        tx.signals.filter((signal) => signal.status === "pending" && signal.confidence < 45).forEach((signal) => {
          signal.status = "rejected";
          signal.rejectionReason = "Low confidence source";
          signal.reviewedAt = new Date().toISOString();
          signal.reviewedBy = user.name;
          affected.push(signal);
        });
        addAudit(tx, `Bulk rejected ${affected.length} low confidence signals.`, user.name);
      } else {
        throw httpError(400, "Unsupported bulk action");
      }
      return affected;
    });
    return json(res, 200, { affected: result, state: statePayload(await loadDb(), user) });
  }

  if (req.method === "POST" && pathname === "/api/sources") {
    requirePermission(user, "source:write");
    const body = await readJson(req);
    if (!body.name || !body.url) throw httpError(400, "Source name and URL are required");
    const result = await transaction((tx) => {
      const source = {
        id: nextId(tx),
        name: body.name.trim(),
        url: body.url.trim(),
        category: body.category || "Business News",
        confidence: body.confidence || "Medium",
        active: true
      };
      tx.sources.unshift(source);
      addAudit(tx, `${source.name} added to source library as ${source.confidence} confidence.`, user.name, { sourceId: source.id });
      return source;
    });
    return json(res, 201, { source: result, state: statePayload(await loadDb(), user) });
  }

  if (req.method === "PATCH" && pathname.startsWith("/api/sources/")) {
    requirePermission(user, "source:write");
    const sourceId = Number(pathname.split("/").at(-1));
    const body = await readJson(req);
    const result = await transaction((tx) => {
      const source = tx.sources.find((item) => item.id === sourceId);
      if (!source) throw httpError(404, "Source not found");
      if (typeof body.active === "boolean") source.active = body.active;
      if (body.confidence) source.confidence = body.confidence;
      addAudit(tx, `${source.name} source toggled ${source.active ? "on" : "off"}.`, user.name, { sourceId });
      return source;
    });
    return json(res, 200, { source: result, state: statePayload(await loadDb(), user) });
  }

  if (req.method === "POST" && pathname === "/api/internal-inputs") {
    requirePermission(user, "internal:write");
    const body = await readJson(req);
    const result = await transaction((tx) => saveInternalInput(tx, body, user.name));
    return json(res, 201, { ...result, state: statePayload(await loadDb(), user) });
  }

  if (req.method === "POST" && pathname === "/api/qbr") {
    requirePermission(user, "qbr:write");
    const body = await readJson(req);
    const result = await transaction((tx) => {
      const vendor = tx.vendors.find((item) => item.id === body.vendorId) || tx.vendors[0];
      const snapshot = {
        id: nextId(tx),
        vendor: vendor.name,
        score: scoreVendor(vendor),
        status: vendor.status,
        generatedAt: new Date().toISOString(),
        dimensions: vendor.dimensions,
        recentAudit: tx.audit.slice(0, 5)
      };
      addAudit(tx, `${vendor.name} QBR snapshot generated.`, user.name, { snapshotId: snapshot.id });
      return snapshot;
    });
    return json(res, 200, { snapshot: result, state: statePayload(await loadDb(), user) });
  }

  throw httpError(404, "Not found");
}

export async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw httpError(400, "Invalid JSON body");
  }
}

export function json(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(payload));
}

export function sendError(res, error) {
  json(res, error.statusCode || 500, {
    error: error.statusCode ? error.message : "Internal server error"
  });
}

export function httpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function statePayload(db, user) {
  const pendingSignals = db.signals.filter((signal) => signal.status === "pending");
  const connectors = buildConnectors(db);
  const failedFeeds = connectors
    .filter((connector) => connector.status === "failed" || connector.status === "degraded")
    .map((connector) => ({
      id: connector.id,
      name: connector.name,
      owner: connector.owner,
      status: connector.status,
      error: connector.lastError,
      nextRetry: connector.nextRetry
    }));
  return {
    meta: db.meta,
    currentUser: user,
    vendors: db.vendors.map((vendor) => ({ ...vendor, score: scoreVendor(vendor) })),
    sources: db.sources,
    signals: pendingSignals,
    internalInputs: db.internalInputs,
    audit: db.audit,
    connectors,
    failedFeeds,
    uploadHistory: buildUploadHistory(db),
    monitoring: buildMonitoring(db, pendingSignals, connectors, failedFeeds),
    roles: buildRoles(),
    prismLabels,
    standardWeights,
    specialistWeights
  };
}

function buildConnectors(db) {
  const sourceConnectors = db.sources.map((source, index) => {
    const status = !source.active ? "paused" : source.confidence === "Low" ? "degraded" : "healthy";
    return {
      id: `source-${source.id}`,
      name: source.name,
      type: "External Source",
      category: source.category,
      status,
      confidence: source.confidence,
      lastSync: source.active ? `${index + 1}h ago` : "Paused",
      nextSync: source.active ? "02:00 IST" : "Manual resume",
      owner: "Source Admin",
      lastError: status === "degraded" ? "Low confidence source requires manual review." : "",
      nextRetry: status === "degraded" ? "Next scheduler run" : ""
    };
  });
  const internalConnectors = [
    { id: "coupa", name: "Coupa Spend Management", type: "Enterprise System", category: "Procurement / Spend", status: "healthy", confidence: "High", lastSync: "Demo ready", nextSync: "On demand", owner: "Procurement Systems", lastError: "", nextRetry: "", demoIntegration: true, description: "Pulls suppliers, POs, invoices, contracts, approvals, and supplier risk signals into GSIL." },
    { id: "littlebig", name: "LittleBig Connection", type: "Enterprise System", category: "Talent / Services Marketplace", status: "healthy", confidence: "Medium", lastSync: "Demo ready", nextSync: "On demand", owner: "Services Procurement", lastError: "", nextRetry: "", demoIntegration: true, description: "Pulls project missions, expert skills, contract status, and delivery activity into GSIL." },
    { id: "internal-sla", name: "Internal SLA Feed", type: "Internal Data", category: "Performance", status: "healthy", confidence: "High", lastSync: "Today 09:14", nextSync: "Daily 07:30 IST", owner: "Operations PMO", lastError: "", nextRetry: "" },
    { id: "internal-invoice", name: "Invoice / PO Feed", type: "Internal Data", category: "Score & Value", status: "degraded", confidence: "High", lastSync: "Yesterday 19:40", nextSync: "Daily 20:00 IST", owner: "Finance Controller", lastError: "2 records missing vendor tags.", nextRetry: "Today 20:15 IST" },
    { id: "internal-audit", name: "Audit Findings Feed", type: "Internal Data", category: "Risk", status: "failed", confidence: "High", lastSync: "2 days ago", nextSync: "Retry queued", owner: "Risk Office", lastError: "Schema mismatch: control_area column missing.", nextRetry: "Manual mapping required" }
  ];
  return [...sourceConnectors, ...internalConnectors];
}

function syncDemoConnector(db, connectorId, actor) {
  if (connectorId === "coupa") return syncCoupaDemo(db, actor);
  if (connectorId === "littlebig") return syncLittleBigDemo(db, actor);
  throw httpError(404, "Connector sync is available for Coupa and LittleBig demo connectors");
}

function syncCoupaDemo(db, actor) {
  const signals = [
    {
      id: nextId(db),
      vendorId: "tcs",
      source: "Coupa",
      sourceName: "Coupa",
      title: "PO savings variance above target",
      summary: "Coupa purchase order data shows realized savings 6.8% above contracted baseline for Strategic Technology Partner A managed services.",
      type: "Financial",
      signalType: "Financial",
      sentiment: "Positive",
      dimension: "S",
      confidence: 91,
      impact: 8,
      status: "pending",
      aiProvider: "rules",
      aiExplanation: "Coupa PO and invoice data maps to Score & Value because it measures realized savings against contract baseline.",
      createdAt: new Date().toISOString()
    },
    {
      id: nextId(db),
      vendorId: "globex",
      source: "Coupa",
      sourceName: "Coupa",
      title: "Invoice exception rate exceeds threshold",
      summary: "Coupa invoice records show a 12% exception rate for Operations BPO Partner D, driven by missing PO references and tolerance failures.",
      type: "Financial",
      signalType: "Financial",
      sentiment: "Negative",
      dimension: "R",
      confidence: 88,
      impact: 7,
      status: "pending",
      aiProvider: "rules",
      aiExplanation: "Invoice exception and tolerance failures increase Risk Profile and should be reviewed before PRISM update.",
      createdAt: new Date().toISOString()
    }
  ];
  db.signals.unshift(...signals);
  addAudit(db, "Coupa demo sync completed: 2 procurement signals generated.", actor, { connectorId: "coupa", generatedSignals: signals.map((signal) => signal.id) });
  return { connectorId: "coupa", generated: signals };
}

function syncLittleBigDemo(db, actor) {
  const signals = [
    {
      id: nextId(db),
      vendorId: "sabrelink",
      source: "LittleBig Connection",
      sourceName: "LittleBig Connection",
      title: "Specialist GDS talent availability improved",
      summary: "LittleBig project marketplace data shows stronger availability of GDS integration profiles aligned to GDS Integration Specialist C delivery needs.",
      type: "Strategic",
      signalType: "Strategic",
      sentiment: "Positive",
      dimension: "M",
      confidence: 83,
      impact: 7,
      status: "pending",
      aiProvider: "rules",
      aiExplanation: "Talent availability and niche capability signals map to Market Fit for specialist vendors.",
      createdAt: new Date().toISOString()
    },
    {
      id: nextId(db),
      vendorId: "infosys",
      source: "LittleBig Connection",
      sourceName: "LittleBig Connection",
      title: "Mission delivery delay on cloud migration profile",
      summary: "LittleBig mission activity indicates a delayed cloud migration staffing milestone linked to Digital Services Partner B delivery scope.",
      type: "Operational",
      signalType: "Operational",
      sentiment: "Negative",
      dimension: "P",
      confidence: 76,
      impact: 6,
      status: "pending",
      aiProvider: "rules",
      aiExplanation: "Mission delay affects delivery performance and maps to PRISM Performance.",
      createdAt: new Date().toISOString()
    }
  ];
  db.signals.unshift(...signals);
  addAudit(db, "LittleBig Connection demo sync completed: 2 talent/service signals generated.", actor, { connectorId: "littlebig", generatedSignals: signals.map((signal) => signal.id) });
  return { connectorId: "littlebig", generated: signals };
}

function buildUploadHistory(db) {
  return db.internalInputs.slice(0, 10).map((input) => ({
    id: input.id,
    vendor: db.vendors.find((vendor) => vendor.id === input.vendorId)?.name || "Unknown vendor",
    feedType: input.feedType || "Manual Input",
    dimension: input.dimension,
    weight: input.weight,
    status: input.status || "approved",
    period: input.period,
    submittedBy: input.createdBy || "Demo user",
    createdAt: input.createdAt || new Date().toISOString(),
    evidence: input.evidence
  }));
}

function buildMonitoring(db, pendingSignals, connectors, failedFeeds) {
  return {
    apiStatus: "healthy",
    schedulerStatus: db.meta.lastSchedulerRun ? "active" : "not run",
    pendingReviews: pendingSignals.length,
    failedConnectors: failedFeeds.filter((feed) => feed.status === "failed").length,
    degradedConnectors: failedFeeds.filter((feed) => feed.status === "degraded").length,
    lastBackup: "Demo backup pending",
    auditVolume: db.audit.length,
    activeConnectors: connectors.filter((connector) => connector.status === "healthy").length
  };
}

function buildRoles() {
  return [
    { role: "admin", label: "Admin", permissions: ["Manage users", "Manage sources", "Run ingestion", "Review signals", "View audit"] },
    { role: "procurement_head", label: "Procurement Head", permissions: ["Approve score changes", "Override impact", "Mark Specialist", "Generate QBR"] },
    { role: "analyst", label: "Analyst", permissions: ["Review signals", "Upload internal evidence", "Manage sources"] },
    { role: "viewer", label: "Viewer", permissions: ["View dashboards", "View audit", "No score-changing actions"] }
  ];
}
