const api = {
  async request(path, options = {}) {
    const response = await fetch(path, {
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      ...options
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Request failed");
    return payload;
  },
  getState() {
    return this.request("/api/state", { headers: roleHeaders() });
  },
  runPull() {
    return this.request("/api/scheduler/run-pull", { method: "POST", body: "{}", headers: roleHeaders() });
  },
  addVendor(vendor) {
    return this.request("/api/vendors", { method: "POST", body: JSON.stringify(vendor), headers: roleHeaders() });
  },
  updateVendor(id, patch) {
    return this.request(`/api/vendors/${id}`, { method: "PATCH", body: JSON.stringify(patch), headers: roleHeaders() });
  },
  approveSignal(id, body) {
    return this.request(`/api/signals/${id}/approve`, { method: "POST", body: JSON.stringify(body), headers: roleHeaders() });
  },
  rejectSignal(id, reason) {
    return this.request(`/api/signals/${id}/reject`, { method: "POST", body: JSON.stringify({ reason }), headers: roleHeaders() });
  },
  bulkSignals(action) {
    return this.request("/api/signals/bulk", { method: "POST", body: JSON.stringify({ action }), headers: roleHeaders() });
  },
  addSource(source) {
    return this.request("/api/sources", { method: "POST", body: JSON.stringify(source), headers: roleHeaders() });
  },
  updateSource(id, patch) {
    return this.request(`/api/sources/${id}`, { method: "PATCH", body: JSON.stringify(patch), headers: roleHeaders() });
  },
  addInternalInput(input) {
    return this.request("/api/internal-inputs", { method: "POST", body: JSON.stringify(input), headers: roleHeaders() });
  },
  syncConnector(id) {
    return this.request(`/api/connectors/${id}/sync`, { method: "POST", body: "{}", headers: roleHeaders() });
  },
  qbr(vendorId) {
    return this.request("/api/qbr", { method: "POST", body: JSON.stringify({ vendorId }), headers: roleHeaders() });
  }
};

const prismLabels = {
  P: "Performance",
  R: "Risk",
  I: "Integration",
  S: "Score & Value",
  M: "Market Fit"
};

const statusTerms = {
  green: { label: "Strategic Advantage", metric: "Advantage Vendors", action: "Scale partnership", tone: "Strength" },
  amber: { label: "Performance Watch", metric: "Watchlist Vendors", action: "Review next QBR", tone: "Monitor" },
  red: { label: "Executive Attention", metric: "Attention Vendors", action: "Escalate owner action", tone: "Intervene" }
};

const connectorTerms = {
  healthy: "Operational Ready",
  degraded: "Data Watch",
  failed: "Owner Escalation",
  paused: "Paused"
};

let state = {
  activeFilter: "all",
  vendors: [],
  sources: [],
  signals: [],
  internalInputs: [],
  audit: [],
  meta: {},
  connectors: [],
  failedFeeds: [],
  uploadHistory: [],
  monitoring: {},
  roles: [],
  currentUser: null
};

let autoPullTimer = null;
let autoPullInFlight = false;
const autoPullIntervalMs = 90000;

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => Array.from(document.querySelectorAll(selector));

function roleHeaders() {
  const role = localStorage.getItem("gsil-demo-role") || "procurement_head";
  return {
    "x-gsil-role": role,
    "x-gsil-user": `${role}@amadeus.example`
  };
}

function vendorById(id) {
  return state.vendors.find((vendor) => vendor.id === id);
}

function scoreVendor(vendor) {
  return Number(vendor.score || 0);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function statusLabel(status) {
  return statusTerms[status]?.label || String(status || "Unclassified");
}

function connectorLabel(status) {
  return connectorTerms[status] || String(status || "Unknown");
}

function sourceTrustScore(source) {
  const base = source.confidence === "High" ? 88 : source.confidence === "Medium" ? 70 : 46;
  const activeBoost = source.active ? 6 : -12;
  const categoryBoost = /Regulatory|Industry|Financial/.test(source.category || "") ? 5 : 0;
  return Math.max(20, Math.min(98, base + activeBoost + categoryBoost));
}

function connectorTrustScore(connector) {
  const confidence = connector.confidence === "High" ? 90 : connector.confidence === "Medium" ? 76 : 55;
  const status = connector.status === "healthy" ? 6 : connector.status === "degraded" ? -8 : connector.status === "failed" ? -20 : -12;
  return Math.max(20, Math.min(98, confidence + status));
}

function nextLowerConfidence(confidence) {
  if (confidence === "High") return "Medium";
  if (confidence === "Medium") return "Low";
  return "Low";
}

function nextHigherConfidence(confidence) {
  if (confidence === "Low") return "Medium";
  if (confidence === "Medium") return "High";
  return "High";
}

function playbookForSignal(signal) {
  const playbooks = {
    P: "Operations remediation playbook: validate SLA data, assign delivery owner, set weekly recovery checkpoint.",
    R: "Risk office review playbook: confirm control impact, inspect contract exposure, document mitigation owner.",
    I: "Integration readiness playbook: validate API/system dependency, confirm certification, create technical action plan.",
    S: "Finance validation playbook: reconcile PO/invoice data, confirm savings or variance, align commercial owner.",
    M: "Strategic fit playbook: review capability depth, talent availability, roadmap fit, and expansion case."
  };
  return playbooks[signal.dimension] || playbooks.P;
}

function generatedTasks() {
  const signalTasks = state.signals.slice(0, 8).map((signal) => ({
    id: `signal-${signal.id}`,
    title: signal.title,
    vendor: vendorById(signal.vendorId)?.name || "Vendor",
    stage: signal.confidence >= 85 ? "Ready For Approval" : signal.confidence >= 70 ? "To Review" : "Waiting For Evidence",
    owner: signal.dimension === "R" ? "Risk Office" : signal.dimension === "S" ? "Finance Controller" : "Procurement Analyst",
    due: signal.confidence >= 85 ? "Today" : "This week",
    action: playbookForSignal(signal),
    signalId: signal.id,
    vendorId: signal.vendorId
  }));
  const connectorTasks = (state.failedFeeds || []).map((feed) => ({
    id: `connector-${feed.id}`,
    title: `${feed.name} remediation`,
    vendor: "Connector",
    stage: feed.status === "failed" ? "Owner Assigned" : "Waiting For Evidence",
    owner: feed.owner,
    due: feed.nextRetry || "Next sync",
    action: feed.error || "Review connector health.",
    connectorId: feed.id
  }));
  return [...signalTasks, ...connectorTasks];
}

function recommendedAction(vendor) {
  const pending = state.signals.filter((signal) => signal.vendorId === vendor.id);
  const negative = pending.filter((signal) => signal.sentiment === "Negative").length;
  const strongest = pending.slice().sort((a, b) => b.impact - a.impact)[0];
  if (vendor.status === "red") return "Assign executive owner and resolve open risk signals before next sourcing decision.";
  if (negative >= 2) return "Move into weekly procurement review until repeated negative signals clear.";
  if (strongest?.confidence >= 85) return "Review high-confidence signal and approve or reject score movement.";
  if (vendor.specialist) return "Validate specialist capability fit and convert evidence into QBR discussion points.";
  if (vendor.status === "green") return "Protect as a preferred partner and look for expansion opportunities.";
  return "Monitor next connector sync and request supporting evidence where confidence is low.";
}

function toast(message) {
  const toastEl = $("#toast");
  toastEl.textContent = message;
  toastEl.classList.add("show");
  window.clearTimeout(toastEl._timer);
  toastEl._timer = window.setTimeout(() => toastEl.classList.remove("show"), 2800);
}

function autoPullEnabled() {
  return localStorage.getItem("gsil-auto-pull") !== "paused";
}

function updateAutoPullStatus() {
  const enabled = autoPullEnabled();
  $("#autoPullStatus").textContent = enabled ? "Auto-pull active" : "Auto-pull paused";
  $("#autoPullDetail").textContent = enabled ? "Runs every 90s while page is open" : "Manual pull only";
  $("#autoPullToggle").textContent = enabled ? "Pause" : "Resume";
}

async function runAutoPullIfDue(force = false) {
  if (!autoPullEnabled() || autoPullInFlight) return;
  const lastRun = Number(localStorage.getItem("gsil-last-auto-pull") || 0);
  if (!force && Date.now() - lastRun < autoPullIntervalMs) return;
  try {
    autoPullInFlight = true;
    const result = await api.runPull();
    localStorage.setItem("gsil-last-auto-pull", String(Date.now()));
    if (result?.state) await refresh(result.state);
    toast(`Auto-pull generated ${result.generated.length} new signals`);
  } catch (error) {
    toast(`Auto-pull paused: ${error.message || "check permissions"}`);
  } finally {
    autoPullInFlight = false;
    updateAutoPullStatus();
  }
}

function startAutoPullLoop() {
  updateAutoPullStatus();
  if (autoPullTimer) window.clearInterval(autoPullTimer);
  autoPullTimer = window.setInterval(() => runAutoPullIfDue(false), 15000);
  window.setTimeout(() => runAutoPullIfDue(false), 8000);
}

function setActiveView(viewId) {
  $$(".nav-item").forEach((item) => item.classList.toggle("active", item.dataset.view === viewId));
  $$(".view").forEach((view) => view.classList.toggle("active", view.id === viewId));
}

function openActionModal(title, html) {
  $("#actionModalTitle").textContent = title;
  $("#actionModalContent").innerHTML = html;
  $("#actionModal").hidden = false;
  document.body.classList.add("modal-open");
}

function closeActionModal() {
  $("#actionModal").hidden = true;
  $("#actionModalContent").innerHTML = "";
  document.body.classList.remove("modal-open");
}

function actionButton(action, id, label, style = "secondary-btn") {
  return `<button class="${style}" data-modal-action="${action}" data-action-id="${id}" type="button">${label}</button>`;
}

function dimensionRows(vendor) {
  return Object.entries(vendor.dimensions).map(([key, value]) => `
    <div class="modal-kv">
      <span>${prismLabels[key]}</span>
      <strong>${Number(value).toFixed(1)}</strong>
    </div>
  `).join("");
}

function openVendorWorkspace(vendorId) {
  const vendor = vendorById(vendorId);
  if (!vendor) return;
  const pending = state.signals.filter((signal) => signal.vendorId === vendor.id);
  const lastAudit = state.audit.find((entry) => entry.metadata?.vendorId === vendor.id || entry.message?.includes(vendor.name));
  openActionModal(`${vendor.name} workspace`, `
    <div class="modal-summary-grid">
      <article>
        <span>Current posture</span>
        <strong>${statusLabel(vendor.status)}</strong>
      </article>
      <article>
        <span>PRISM score</span>
        <strong>${scoreVendor(vendor).toFixed(1)}</strong>
      </article>
      <article>
        <span>Pending evidence</span>
        <strong>${pending.length} signals</strong>
      </article>
    </div>
    <div class="modal-section">
      <h3>PRISM validation checklist</h3>
      <div class="modal-kv-grid">${dimensionRows(vendor)}</div>
    </div>
    <div class="modal-section">
      <h3>Recommended procurement action</h3>
      <p>${recommendedAction(vendor)}</p>
      <p class="muted">${lastAudit ? `Latest audit: ${escapeHtml(lastAudit.message)}` : "No recent audit item found for this vendor."}</p>
    </div>
    <div class="modal-actions">
      ${actionButton("reviewVendorSignals", vendor.id, "Review pending signals", "primary-btn")}
      ${actionButton("validateEvidence", vendor.id, "Validate evidence")}
      ${actionButton("requestClarification", vendor.id, "Request clarification")}
      ${actionButton("generateQbr", vendor.id, "Generate QBR")}
      ${actionButton("compareAlternatives", vendor.id, "Compare alternatives")}
    </div>
  `);
}

function openSignalWorkspace(signalId) {
  const signal = state.signals.find((item) => item.id === Number(signalId));
  if (!signal) return;
  const vendor = vendorById(signal.vendorId);
  openActionModal(`Validate signal`, `
    <div class="modal-section">
      <h3>${escapeHtml(signal.title)}</h3>
      <p>${escapeHtml(signal.summary)}</p>
    </div>
    <div class="modal-summary-grid">
      <article><span>Vendor</span><strong>${escapeHtml(vendor?.name || "Vendor")}</strong></article>
      <article><span>AI relevance</span><strong>${signal.confidence}%</strong></article>
      <article><span>PRISM dimension</span><strong>${prismLabels[signal.dimension]}</strong></article>
    </div>
    <div class="modal-section">
      <h3>Validation steps</h3>
      <ul class="modal-checklist">
        <li>Confirm vendor/entity match.</li>
        <li>Check source reliability and recency.</li>
        <li>Validate PRISM dimension mapping.</li>
        <li>Confirm suggested impact before approval.</li>
      </ul>
    </div>
    <div class="modal-section evidence-locker">
      <h3>Evidence locker</h3>
      <div class="modal-kv-grid">
        <div class="modal-kv"><span>Source system</span><strong>${escapeHtml(signal.source)}</strong></div>
        <div class="modal-kv"><span>Evidence ID</span><strong>GSIL-${signal.id}</strong></div>
        <div class="modal-kv"><span>Created</span><strong>${signal.createdAt ? new Date(signal.createdAt).toLocaleDateString() : "Demo"}</strong></div>
      </div>
      <p class="muted">Attach Coupa transaction ID, LittleBig mission ID, source URL, reviewer note, or internal document reference during production integration.</p>
    </div>
    <div class="modal-section">
      <h3>Recommended playbook</h3>
      <p>${playbookForSignal(signal)}</p>
    </div>
    <div class="modal-actions">
      ${actionButton("openApprovalGate", signal.id, "Open in Approval Gate", "primary-btn")}
      ${actionButton("validateSignal", signal.id, "Mark evidence validated")}
      ${actionButton("requestSignalClarification", signal.id, "Request clarification")}
    </div>
  `);
}

function openConnectorWorkspace(connectorId) {
  const connector = (state.connectors || []).find((item) => item.id === connectorId);
  if (!connector) return;
  openActionModal(`${connector.name}`, `
    <div class="modal-summary-grid">
      <article><span>Operational posture</span><strong>${connectorLabel(connector.status)}</strong></article>
      <article><span>Trust score</span><strong>${connectorTrustScore(connector)}</strong></article>
      <article><span>Owner</span><strong>${connector.owner}</strong></article>
    </div>
    <div class="modal-section">
      <h3>Connector details</h3>
      <p>${escapeHtml(connector.description || `${connector.type} feed for ${connector.category}.`)}</p>
      <p class="muted">Last sync: ${connector.lastSync}. Next: ${connector.nextSync}.</p>
      ${connector.lastError ? `<p class="error-note">${escapeHtml(connector.lastError)}</p>` : ""}
    </div>
    <div class="modal-actions">
      ${connector.demoIntegration ? actionButton("syncConnector", connector.id, "Sync demo data", "primary-btn") : ""}
      ${actionButton("inspectConnector", connector.id, "Inspect mapping")}
      ${actionButton("routeConnectorOwner", connector.id, "Route to owner")}
      ${actionButton("openMonitoring", connector.id, "Open monitoring")}
    </div>
  `);
}

function openSourceWorkspace(sourceId) {
  const source = state.sources.find((item) => item.id === Number(sourceId));
  if (!source) return;
  openActionModal(`${source.name}`, `
    <div class="modal-summary-grid">
      <article><span>Source trust score</span><strong>${sourceTrustScore(source)}</strong></article>
      <article><span>Status</span><strong>${source.active ? "Active" : "Paused"}</strong></article>
      <article><span>Category</span><strong>${source.category}</strong></article>
    </div>
    <div class="modal-section">
      <h3>Source review</h3>
      <p>${escapeHtml(source.url)}</p>
      <p class="muted">Procurement can validate whether this source should influence AI relevance and PRISM movement.</p>
    </div>
    <div class="modal-actions">
      ${actionButton("toggleSource", source.id, source.active ? "Pause source" : "Activate source", "primary-btn")}
      ${actionButton("sourceIncreaseTrust", source.id, "Increase trust")}
      ${actionButton("sourceDecreaseTrust", source.id, "Reduce trust")}
      ${actionButton("sourceReview", source.id, "Schedule source review")}
    </div>
  `);
}

function openAuditWorkspace(auditId) {
  const entry = state.audit.find((item) => item.id === Number(auditId));
  if (!entry) return;
  openActionModal(`Audit event`, `
    <div class="modal-section">
      <h3>${escapeHtml(entry.message)}</h3>
      <p class="muted">${escapeHtml(entry.actor || "GSIL")} · ${entry.createdAt ? new Date(entry.createdAt).toLocaleString() : "Logged"}</p>
    </div>
    <div class="modal-actions">
      ${actionButton("copyAudit", entry.id, "Copy audit note", "primary-btn")}
      ${actionButton("openAuditTrail", entry.id, "Open Audit Trail")}
    </div>
  `);
}

function openPortfolioWorkspace(status) {
  const vendors = state.vendors.filter((vendor) => vendor.status === status);
  const pending = state.signals.filter((signal) => vendors.some((vendor) => vendor.id === signal.vendorId));
  const weakest = vendors
    .flatMap((vendor) => Object.entries(vendor.dimensions).map(([dimension, value]) => ({ vendor, dimension, value: Number(value) })))
    .sort((a, b) => a.value - b.value)[0];
  openActionModal(`${statusLabel(status)} portfolio`, `
    <div class="modal-summary-grid">
      <article><span>Vendors</span><strong>${vendors.length}</strong></article>
      <article><span>Pending signals</span><strong>${pending.length}</strong></article>
      <article><span>Lowest PRISM area</span><strong>${weakest ? `${prismLabels[weakest.dimension]} ${weakest.value.toFixed(1)}` : "N/A"}</strong></article>
    </div>
    <div class="modal-section">
      <h3>Vendors in this posture</h3>
      <div class="portfolio-vendor-list">
        ${vendors.map((vendor) => `
          <button class="portfolio-vendor-link" data-modal-action="openVendorWorkspace" data-action-id="${vendor.id}" type="button">
            <strong>${vendor.name}</strong>
            <span>${vendor.category} · PRISM ${scoreVendor(vendor).toFixed(1)}</span>
          </button>
        `).join("") || `<p class="muted">No vendors currently in this posture.</p>`}
      </div>
    </div>
    <div class="modal-section">
      <h3>Recommended portfolio action</h3>
      <p>${status === "red" ? "Prioritize executive owner assignment, resolve pending negative signals, and validate remediation dates." : status === "amber" ? "Use QBR and evidence validation to prevent drift into executive attention." : "Protect high-performing relationships and look for expansion or consolidation opportunities."}</p>
    </div>
    <div class="modal-actions">
      ${actionButton("filterPortfolio", status, "Filter scorecards", "primary-btn")}
      ${actionButton("openTasks", status, "Open task board")}
      ${actionButton("openCompare", status, "Compare vendors")}
    </div>
  `);
}

async function handleModalAction(button) {
  const actionName = button.dataset.modalAction;
  const id = button.dataset.actionId;
  if (actionName === "openVendorWorkspace") {
    openVendorWorkspace(id);
    return;
  }
  if (actionName === "filterPortfolio") {
    state.activeFilter = id;
    $$(".segmented button").forEach((item) => item.classList.toggle("active", item.dataset.filter === id));
    renderVendorCards();
    closeActionModal();
    toast(`Filtered scorecards to ${statusLabel(id)}`);
    return;
  }
  if (actionName === "openTasks") {
    setActiveView("tasks");
    closeActionModal();
    toast("Opened task board");
    return;
  }
  if (actionName === "openCompare") {
    setActiveView("compare");
    closeActionModal();
    toast("Opened vendor comparison");
    return;
  }
  if (actionName === "reviewVendorSignals") {
    $("#signalVendorFilter").value = id;
    setActiveView("signals");
    renderSignals();
    closeActionModal();
    toast("Filtered Approval Gate for selected vendor");
    return;
  }
  if (actionName === "openApprovalGate") {
    const signal = state.signals.find((item) => item.id === Number(id));
    if (signal) $("#signalVendorFilter").value = signal.vendorId;
    setActiveView("signals");
    renderSignals();
    closeActionModal();
    toast("Opened signal in Approval Gate");
    return;
  }
  if (actionName === "generateQbr") {
    const result = await action("", () => api.qbr(id));
    closeActionModal();
    toast(`QBR snapshot ready for ${result.snapshot.vendor}`);
    return;
  }
  if (actionName === "syncConnector") {
    const result = await action("", () => api.syncConnector(id));
    closeActionModal();
    toast(`${result.connectorId === "coupa" ? "Coupa" : "LittleBig"} sync generated ${result.generated.length} signals`);
    return;
  }
  if (actionName === "toggleSource") {
    const source = state.sources.find((item) => item.id === Number(id));
    if (source) await action("", () => api.updateSource(source.id, { active: !source.active }));
    closeActionModal();
    toast("Source status updated");
    return;
  }
  if (actionName === "sourceIncreaseTrust") {
    const source = state.sources.find((item) => item.id === Number(id));
    if (source) await action("", () => api.updateSource(Number(id), { confidence: nextHigherConfidence(source.confidence) }));
    closeActionModal();
    toast("Source trust increased");
    return;
  }
  if (actionName === "sourceDecreaseTrust") {
    const source = state.sources.find((item) => item.id === Number(id));
    if (source) await action("", () => api.updateSource(Number(id), { confidence: nextLowerConfidence(source.confidence) }));
    closeActionModal();
    toast("Source trust reduced");
    return;
  }
  if (actionName === "openMonitoring") {
    setActiveView("monitoring");
    closeActionModal();
    toast("Opened Monitoring");
    return;
  }
  if (actionName === "openAuditTrail") {
    setActiveView("audit");
    closeActionModal();
    toast("Opened Audit Trail");
    return;
  }
  if (actionName === "compareAlternatives") {
    setActiveView("compare");
    const target = vendorById(id);
    if (target && $("#compareVendorA")) $("#compareVendorA").value = target.id;
    renderCompareMatrix();
    closeActionModal();
    toast("Opened vendor comparison");
    return;
  }
  const actionLabels = {
    validateEvidence: "Evidence validation task created for procurement review",
    requestClarification: "Clarification request drafted for vendor owner",
    compareAlternatives: "Alternative supplier comparison queued for roadmap demo",
    validateSignal: "Signal evidence marked validated for demo review",
    requestSignalClarification: "Signal clarification request routed to source owner",
    inspectConnector: "Connector mapping inspection opened for demo review",
    routeConnectorOwner: "Connector owner routing task created",
    sourceReview: "Source review task added to governance queue",
    copyAudit: "Audit note copied to approval pack"
  };
  toast(actionLabels[actionName] || "Action captured");
}

function handleInteractiveOpen(target) {
  const interactive = target.closest(".interactive-item");
  if (!interactive || target.closest("button,input,select,textarea,[contenteditable='true']")) return;
  if (interactive.dataset.openPortfolio) openPortfolioWorkspace(interactive.dataset.openPortfolio);
  if (interactive.dataset.openVendor) openVendorWorkspace(interactive.dataset.openVendor);
  if (interactive.dataset.openSignal) openSignalWorkspace(interactive.dataset.openSignal);
  if (interactive.dataset.openConnector) openConnectorWorkspace(interactive.dataset.openConnector);
  if (interactive.dataset.openSource) openSourceWorkspace(interactive.dataset.openSource);
  if (interactive.dataset.openAudit) openAuditWorkspace(interactive.dataset.openAudit);
}

function openNotificationCenter() {
  const notifications = [
    ...state.signals.slice(0, 5).map((signal) => ({
      title: signal.confidence >= 85 ? "High-confidence signal ready" : "Signal awaiting review",
      body: `${vendorById(signal.vendorId)?.name || "Vendor"} · ${signal.title}`,
      action: actionButton("openApprovalGate", signal.id, "Open signal", "primary-btn")
    })),
    ...state.failedFeeds.map((feed) => ({
      title: "Connector owner action needed",
      body: `${feed.name}: ${feed.error || "Review failed feed"}`,
      action: actionButton("openMonitoring", feed.id, "Open monitoring")
    }))
  ].slice(0, 7);
  openActionModal("Notification center", `
    ${notifications.map((item) => `
      <article class="notification-item">
        <strong>${escapeHtml(item.title)}</strong>
        <p>${escapeHtml(item.body)}</p>
        <div class="modal-actions">${item.action}</div>
      </article>
    `).join("") || `<article class="notification-item"><strong>No notifications</strong><p>Everything is clear right now.</p></article>`}
  `);
}

function setBusy(isBusy) {
  document.body.classList.toggle("busy", isBusy);
}

async function refresh(nextState) {
  if (nextState) {
    state = { ...state, ...nextState };
  } else {
    const payload = await api.getState();
    state = { ...state, ...payload };
  }
  const roleSwitcher = $("#roleSwitcher");
  if (roleSwitcher && state.currentUser?.role) roleSwitcher.value = state.currentUser.role;
  renderSelects();
  renderAll();
}

async function action(label, fn) {
  try {
    setBusy(true);
    const result = await fn();
    if (result?.state) await refresh(result.state);
    return result;
  } catch (error) {
    toast(error.message || "Something went wrong");
    throw error;
  } finally {
    setBusy(false);
    if (label) toast(label);
  }
}

function renderMetrics() {
  const pending = state.signals.length;
  const attention = state.vendors.filter((vendor) => vendor.status === "red").length;
  const activeSources = state.sources.filter((source) => source.active).length;
  const avgScore = state.vendors.length
    ? state.vendors.reduce((sum, vendor) => sum + scoreVendor(vendor), 0) / state.vendors.length
    : 0;
  $("#metricGrid").innerHTML = [
    ["Portfolio PRISM", avgScore.toFixed(1), "Weighted across all vendors"],
    ["Pending Gate", pending, "Signals awaiting human action"],
    ["Executive Attention", attention, "Need procurement action"],
    ["Active Sources", activeSources, "Client-approved monitors"]
  ].map(([label, value, note]) => `<article class="metric"><span>${label}</span><strong>${value}</strong><small>${note}</small></article>`).join("");
}

function renderPortfolio() {
  const counts = {
    green: state.vendors.filter((vendor) => vendor.status === "green").length,
    amber: state.vendors.filter((vendor) => vendor.status === "amber").length,
    red: state.vendors.filter((vendor) => vendor.status === "red").length
  };
  const total = Math.max(1, state.vendors.length);
  const avgScore = state.vendors.length
    ? state.vendors.reduce((sum, vendor) => sum + scoreVendor(vendor), 0) / state.vendors.length
    : 0;
  const priorAvg = state.vendors.length
    ? state.vendors.reduce((sum, vendor) => sum + Number(vendor.history?.at(-2) || vendor.score || 0), 0) / state.vendors.length
    : avgScore;
  const drift = avgScore - priorAvg;
  const pendingNegative = state.signals.filter((signal) => signal.sentiment === "Negative").length;
  const highConfidence = state.signals.filter((signal) => signal.confidence >= 85).length;
  const openFeedIssues = state.failedFeeds.length;
  $("#portfolioBars").innerHTML = Object.entries(counts).map(([key, count]) => {
    const width = (count / total) * 100;
    const vendors = state.vendors.filter((vendor) => vendor.status === key);
    const avg = vendors.length ? vendors.reduce((sum, vendor) => sum + scoreVendor(vendor), 0) / vendors.length : 0;
    return `
      <article class="portfolio-row interactive-item" role="button" tabindex="0" data-open-portfolio="${key}">
        <div class="portfolio-row-head">
          <strong>${statusLabel(key)}</strong>
          <span>${count} vendors · ${Math.round(width)}%</span>
        </div>
        <div class="bar-track portfolio-track">
          <span class="bar-fill" style="width:${Math.max(4, width)}%;background:var(--${key})"></span>
          <span class="bar-ghost"></span>
        </div>
        <div class="portfolio-row-foot">
          <span>Avg PRISM ${avg ? avg.toFixed(1) : "0.0"}</span>
          <span>${vendors.slice(0, 3).map((vendor) => vendor.name).join(" · ") || "No vendors"}</span>
        </div>
      </article>
    `;
  }).join("");
  $("#portfolioInsights").innerHTML = `
    <article class="portfolio-insight">
      <span>Portfolio drift</span>
      <strong class="${drift >= 0 ? "positive" : "negative"}">${drift >= 0 ? "+" : ""}${drift.toFixed(2)}</strong>
      <small>Since last score point</small>
    </article>
    <article class="portfolio-insight">
      <span>Negative signals</span>
      <strong>${pendingNegative}</strong>
      <small>Need validation or rejection</small>
    </article>
    <article class="portfolio-insight">
      <span>High-confidence items</span>
      <strong>${highConfidence}</strong>
      <small>Ready for decision</small>
    </article>
    <article class="portfolio-insight">
      <span>Feed escalations</span>
      <strong>${openFeedIssues}</strong>
      <small>Connector owner follow-up</small>
    </article>
  `;
  $("#portfolioActions").innerHTML = `
    <button class="secondary-btn" data-portfolio-nav="signals" type="button">Open Approval Gate</button>
    <button class="secondary-btn" data-portfolio-nav="tasks" type="button">Open Task Board</button>
    <button class="secondary-btn" data-portfolio-nav="compare" type="button">Compare Vendors</button>
  `;
  const lastRun = state.meta?.lastSchedulerRun ? new Date(state.meta.lastSchedulerRun).toLocaleString() : "Live";
  $("#portfolioUpdated").textContent = lastRun;
}

function renderRisks() {
  const risks = state.signals
    .filter((signal) => signal.sentiment === "Negative")
    .sort((a, b) => b.impact - a.impact)
    .slice(0, 3);
  $("#riskList").innerHTML = risks.map((signal) => `
    <article class="risk-item interactive-item" role="button" tabindex="0" data-open-signal="${signal.id}">
      <strong>${vendorById(signal.vendorId)?.name || "Vendor"}: ${signal.title}</strong>
      <p>${signal.summary}</p>
    </article>
  `).join("") || `<article class="risk-item"><strong>No active risk signals</strong><p>The current pending queue has no negative high-impact signals.</p></article>`;
}

function renderActionCockpit() {
  const ranked = state.vendors
    .map((vendor) => {
      const pending = state.signals.filter((signal) => signal.vendorId === vendor.id);
      const negativeImpact = pending.filter((signal) => signal.sentiment === "Negative").reduce((sum, signal) => sum + Number(signal.impact || 0), 0);
      const positiveImpact = pending.filter((signal) => signal.sentiment === "Positive").reduce((sum, signal) => sum + Number(signal.impact || 0), 0);
      const urgency = (vendor.status === "red" ? 30 : vendor.status === "amber" ? 15 : 4) + negativeImpact + pending.length * 2 - positiveImpact / 3;
      return { vendor, pending, urgency };
    })
    .sort((a, b) => b.urgency - a.urgency)
    .slice(0, 4);
  $("#actionCockpit").innerHTML = ranked.map(({ vendor, pending }) => {
    const topSignal = pending.slice().sort((a, b) => b.impact - a.impact)[0];
    return `
      <article class="action-card interactive-item" role="button" tabindex="0" data-open-vendor="${vendor.id}">
        <div class="card-top">
          <div>
            <h4>${vendor.name}</h4>
            <span class="muted">${statusLabel(vendor.status)} · PRISM ${scoreVendor(vendor).toFixed(1)}</span>
          </div>
          <span class="badge ${vendor.status}">${statusTerms[vendor.status]?.tone || "Review"}</span>
        </div>
        <p>${recommendedAction(vendor)}</p>
        <small>${topSignal ? `Trigger: ${topSignal.title} (${topSignal.confidence}% confidence)` : "No pending trigger. Use latest score trend and QBR context."}</small>
      </article>
    `;
  }).join("");
}

function renderVendor360() {
  const vendor = vendorById($("#vendor360Select").value) || state.vendors[0];
  if (!vendor) return;
  const pending = state.signals.filter((signal) => signal.vendorId === vendor.id);
  const topDimension = Object.entries(vendor.dimensions).sort((a, b) => Number(b[1]) - Number(a[1]))[0];
  const weakDimension = Object.entries(vendor.dimensions).sort((a, b) => Number(a[1]) - Number(b[1]))[0];
  $("#vendor360Panel").innerHTML = `
    <div class="vendor360-summary">
      <div>
        <span class="muted">${vendor.category}</span>
        <h4>${vendor.name}</h4>
        <p>${statusLabel(vendor.status)} · ${vendor.tier}${vendor.specialist ? " · Specialist Partner" : ""}</p>
      </div>
      <div class="score-pill">${scoreVendor(vendor).toFixed(1)}</div>
    </div>
    <div class="insight-grid">
      <article>
        <span>Primary strength</span>
        <strong>${prismLabels[topDimension[0]]} ${Number(topDimension[1]).toFixed(1)}</strong>
      </article>
      <article>
        <span>Improvement area</span>
        <strong>${prismLabels[weakDimension[0]]} ${Number(weakDimension[1]).toFixed(1)}</strong>
      </article>
      <article>
        <span>Pending evidence</span>
        <strong>${pending.length} signals</strong>
      </article>
    </div>
    <div class="recommendation-box">
      <strong>GSIL recommended action</strong>
      <p>${recommendedAction(vendor)}</p>
    </div>
    <div class="dimension-list vendor360-dimensions">
      ${Object.entries(vendor.dimensions).map(([key, value]) => `
        <div class="dimension" title="${prismLabels[key]}">
          <span>${key}</span>
          <strong>${Number(value).toFixed(1)}</strong>
        </div>
      `).join("")}
    </div>
  `;
}

function renderScenarioSimulator() {
  const vendor = vendorById($("#scenarioVendor").value) || state.vendors[0];
  if (!vendor) return;
  const scenarios = {
    "sla-delay": { label: "Delivery SLA pressure", dimension: "P", movement: -0.55, rationale: "SLA or milestone pressure reduces delivery confidence." },
    "coupa-savings": { label: "Coupa savings improvement", dimension: "S", movement: 0.6, rationale: "Verified PO savings improves Score & Value." },
    "invoice-risk": { label: "Invoice exception spike", dimension: "R", movement: -0.5, rationale: "Invoice tolerance failures increase commercial and process risk." },
    "specialist-capacity": { label: "Specialist capacity improvement", dimension: "M", movement: 0.45, rationale: "LittleBig capacity signal improves capability and market fit." }
  };
  const scenario = scenarios[$("#scenarioType").value] || scenarios["sla-delay"];
  const beforeDimension = Number(vendor.dimensions[scenario.dimension] || 0);
  const afterDimension = Math.max(1, Math.min(10, beforeDimension + scenario.movement));
  const weights = vendor.specialist
    ? { P: 0.15, R: 0.1, I: 0.35, S: 0.15, M: 0.25 }
    : { P: 0.25, R: 0.15, I: 0.2, S: 0.25, M: 0.15 };
  const beforeScore = scoreVendor(vendor);
  const afterScore = beforeScore + (afterDimension - beforeDimension) * weights[scenario.dimension];
  const afterStatus = afterScore >= 7.8 ? "green" : afterScore >= 6.6 ? "amber" : "red";
  $("#scenarioResult").innerHTML = `
    <article>
      <span class="muted">${scenario.label}</span>
      <h4>${beforeScore.toFixed(1)} → ${afterScore.toFixed(1)}</h4>
      <p>${prismLabels[scenario.dimension]} moves ${beforeDimension.toFixed(1)} → ${afterDimension.toFixed(1)}. ${scenario.rationale}</p>
      <span class="badge ${afterStatus}">${statusLabel(afterStatus)}</span>
    </article>
  `;
}

function renderVendorCards() {
  const query = $("#globalSearch").value.trim().toLowerCase();
  const vendors = state.vendors.filter((vendor) => {
    const matchesFilter = state.activeFilter === "all" || vendor.status === state.activeFilter;
    const matchesQuery = !query || `${vendor.name} ${vendor.category} ${vendor.tier}`.toLowerCase().includes(query);
    return matchesFilter && matchesQuery;
  });
  $("#vendorGrid").innerHTML = vendors.map((vendor) => {
    const score = scoreVendor(vendor);
    const degrees = Math.round((score / 10) * 360);
    const dimensions = Object.entries(vendor.dimensions).map(([key, value]) => `
      <div class="dimension" title="${prismLabels[key]}">
        <span>${key}</span>
        <strong>${Number(value).toFixed(1)}</strong>
      </div>
    `).join("");
    return `
      <article class="vendor-card interactive-item" role="button" tabindex="0" data-open-vendor="${vendor.id}">
        <div class="card-top">
          <div>
            <h4>${vendor.specialist ? "★ " : ""}${vendor.name}</h4>
            <span class="muted">${vendor.category}</span>
          </div>
          <span class="badge ${vendor.status}">${statusLabel(vendor.status)}</span>
        </div>
        <div class="score-row">
          <div>
            <p class="muted">${vendor.tier}</p>
            ${vendor.specialist ? '<span class="badge specialist">Specialist Partner</span>' : ""}
          </div>
          <div class="donut" style="background:conic-gradient(var(--${vendor.status}) 0deg ${degrees}deg,#e7ecef ${degrees}deg 360deg)"><span>${score.toFixed(1)}</span></div>
        </div>
        <div class="dimension-list">${dimensions}</div>
        <div class="vendor-meta">
          <span>Last pull: ${vendor.lastPull}</span>
          <span>Next: ${vendor.nextPull}</span>
        </div>
      </article>
    `;
  }).join("") || `<article class="risk-item"><strong>No matches</strong><p>Try a different search or status filter.</p></article>`;
}

function renderVendorTable() {
  $("#vendorTable").innerHTML = state.vendors.map((vendor) => `
    <article class="table-row interactive-item" role="button" tabindex="0" data-open-vendor="${vendor.id}">
      <div>
        <strong>${vendor.name}</strong>
        <div class="muted">${vendor.category}</div>
      </div>
      <span class="badge ${vendor.status}">${statusLabel(vendor.status)}</span>
      <select data-schedule="${vendor.id}" aria-label="${vendor.name} schedule">
        ${["Daily", "Weekly", "Manual"].map((option) => `<option ${option === vendor.schedule ? "selected" : ""}>${option}</option>`).join("")}
      </select>
      <label class="toggle">
        <input type="checkbox" data-specialist="${vendor.id}" ${vendor.specialist ? "checked" : ""}>
        Specialist
      </label>
      <strong>${scoreVendor(vendor).toFixed(1)}</strong>
    </article>
  `).join("");
  $$("[data-schedule]").forEach((select) => {
    select.addEventListener("change", () => {
      action("Schedule updated", () => api.updateVendor(select.dataset.schedule, { schedule: select.value }));
    });
  });
  $$("[data-specialist]").forEach((checkbox) => {
    checkbox.addEventListener("change", () => {
      action("Specialist override updated", () => api.updateVendor(checkbox.dataset.specialist, { specialist: checkbox.checked }));
    });
  });
}

function renderSelects() {
  const vendorOptions = state.vendors.map((vendor) => `<option value="${vendor.id}">${vendor.name}</option>`).join("");
  const currentSignalVendor = $("#signalVendorFilter").value || "all";
  const currentInternalVendor = $("#internalVendor").value;
  const currentHistoryVendor = $("#historyVendor").value;
  const currentVendor360 = $("#vendor360Select")?.value;
  const currentScenarioVendor = $("#scenarioVendor")?.value;
  const currentCompare = ["#compareVendorA", "#compareVendorB", "#compareVendorC"].map((selector) => $(selector)?.value);
  $("#signalVendorFilter").innerHTML = `<option value="all">All vendors</option>${vendorOptions}`;
  $("#internalVendor").innerHTML = vendorOptions;
  $("#historyVendor").innerHTML = vendorOptions;
  if ($("#vendor360Select")) $("#vendor360Select").innerHTML = vendorOptions;
  if ($("#scenarioVendor")) $("#scenarioVendor").innerHTML = vendorOptions;
  ["#compareVendorA", "#compareVendorB", "#compareVendorC"].forEach((selector) => {
    if ($(selector)) $(selector).innerHTML = vendorOptions;
  });
  if ([...$("#signalVendorFilter").options].some((option) => option.value === currentSignalVendor)) $("#signalVendorFilter").value = currentSignalVendor;
  if ([...$("#internalVendor").options].some((option) => option.value === currentInternalVendor)) $("#internalVendor").value = currentInternalVendor;
  if ([...$("#historyVendor").options].some((option) => option.value === currentHistoryVendor)) $("#historyVendor").value = currentHistoryVendor;
  if ($("#vendor360Select") && [...$("#vendor360Select").options].some((option) => option.value === currentVendor360)) $("#vendor360Select").value = currentVendor360;
  if ($("#scenarioVendor") && [...$("#scenarioVendor").options].some((option) => option.value === currentScenarioVendor)) $("#scenarioVendor").value = currentScenarioVendor;
  ["#compareVendorA", "#compareVendorB", "#compareVendorC"].forEach((selector, index) => {
    const select = $(selector);
    const fallback = state.vendors[index]?.id;
    const wanted = currentCompare[index] || fallback;
    if (select && [...select.options].some((option) => option.value === wanted)) select.value = wanted;
  });
}

function renderSignals() {
  const type = $("#signalTypeFilter").value;
  const sentiment = $("#signalSentimentFilter").value;
  const vendorFilter = $("#signalVendorFilter").value;
  const query = $("#globalSearch").value.trim().toLowerCase();
  const signals = state.signals.filter((signal) => {
    const vendor = vendorById(signal.vendorId);
    const matchesQuery = !query || `${signal.title} ${signal.source} ${signal.summary} ${vendor?.name || ""}`.toLowerCase().includes(query);
    return (type === "all" || signal.type === type) && (sentiment === "all" || signal.sentiment === sentiment) && (vendorFilter === "all" || signal.vendorId === vendorFilter) && matchesQuery;
  });
  $("#signalList").innerHTML = signals.map((signal) => {
    const vendor = vendorById(signal.vendorId);
    const confClass = signal.confidence >= 70 ? "green" : signal.confidence >= 45 ? "amber" : "red";
    return `
      <article class="signal-card interactive-item" role="button" tabindex="0" data-signal-card="${signal.id}" data-open-signal="${signal.id}">
        <div class="signal-top">
          <div>
            <h4>${signal.title}</h4>
            <span class="muted">${vendor?.name || "Vendor"} · ${signal.source} · ${signal.type} · ${signal.sentiment}</span>
          </div>
          <span class="badge ${confClass}">${signal.confidence}%</span>
        </div>
        <p contenteditable="true" data-summary="${signal.id}">${signal.summary}</p>
        <div class="signal-controls">
          <label>
            Impact: <strong data-impact-value="${signal.id}">${signal.impact}/10</strong>
            <input type="range" min="1" max="10" value="${signal.impact}" data-impact="${signal.id}">
          </label>
          <label>
            Dimension
            <select data-dimension="${signal.id}">
              ${Object.keys(prismLabels).map((key) => `<option value="${key}" ${key === signal.dimension ? "selected" : ""}>${key} - ${prismLabels[key]}</option>`).join("")}
            </select>
          </label>
          <div class="signal-actions">
            <button class="primary-btn" data-approve="${signal.id}" type="button">Approve</button>
            <button class="secondary-btn" data-edit-approve="${signal.id}" type="button">Edit & approve</button>
            <button class="secondary-btn" data-reject="${signal.id}" type="button">Reject</button>
          </div>
        </div>
      </article>
    `;
  }).join("") || `<article class="risk-item"><strong>No pending signals</strong><p>The human gate is clear for the selected filters.</p></article>`;
  bindSignalEvents();
}

function signalPayload(signalId) {
  const card = document.querySelector(`[data-signal-card="${signalId}"]`);
  const signal = state.signals.find((item) => item.id === Number(signalId));
  return {
    summary: card?.querySelector("[data-summary]")?.textContent.trim() || signal?.summary,
    dimension: card?.querySelector("[data-dimension]")?.value || signal?.dimension,
    impact: Number(card?.querySelector("[data-impact]")?.value || signal?.impact)
  };
}

function bindSignalEvents() {
  $$("[data-impact]").forEach((input) => {
    input.addEventListener("input", () => {
      const value = $(`[data-impact-value="${input.dataset.impact}"]`);
      if (value) value.textContent = `${input.value}/10`;
    });
  });
  $$("[data-approve]").forEach((button) => {
    button.addEventListener("click", () => {
      action("Signal approved and PRISM recalculated", () => api.approveSignal(button.dataset.approve, signalPayload(button.dataset.approve)));
    });
  });
  $$("[data-edit-approve]").forEach((button) => {
    button.addEventListener("click", () => {
      action("Edited signal approved", () => api.approveSignal(button.dataset.editApprove, signalPayload(button.dataset.editApprove)));
    });
  });
  $$("[data-reject]").forEach((button) => {
    button.addEventListener("click", () => {
      const reason = "Reviewer rejected signal during gate review.";
      action("Signal rejected", () => api.rejectSignal(button.dataset.reject, reason));
    });
  });
}

function renderSources() {
  $("#sourceList").innerHTML = state.sources.map((source) => `
    <article class="source-card interactive-item" role="button" tabindex="0" data-open-source="${source.id}">
      <div>
        <h4>${source.name}</h4>
        <span class="muted">${source.url}</span>
      </div>
      <span>${source.category}</span>
      <span class="badge ${source.confidence === "High" ? "green" : source.confidence === "Medium" ? "amber" : "red"}">Trust ${sourceTrustScore(source)}</span>
      <button class="switch-btn ${source.active ? "on" : ""}" data-source-toggle="${source.id}" type="button">${source.active ? "ON" : "OFF"}</button>
    </article>
  `).join("");
  $$("[data-source-toggle]").forEach((button) => {
    button.addEventListener("click", () => {
      const source = state.sources.find((item) => item.id === Number(button.dataset.sourceToggle));
      action("Source library updated", () => api.updateSource(source.id, { active: !source.active }));
    });
  });
}

function renderInternalFeed() {
  $("#internalFeed").innerHTML = state.internalInputs.map((input) => `
    <article class="audit-item interactive-item" role="button" tabindex="0" data-open-vendor="${input.vendorId}">
      <strong>${vendorById(input.vendorId)?.name || "Vendor"} · ${prismLabels[input.dimension]} · ${input.period}</strong>
      <p>${input.evidence} Internal weighting: ${input.weight}%.</p>
    </article>
  `).join("");
}

function renderAudit() {
  $("#auditCount").textContent = `${state.audit.length} events`;
  $("#auditList").innerHTML = state.audit.map((entry) => `
    <article class="audit-item interactive-item" role="button" tabindex="0" data-open-audit="${entry.id}">
      <strong>${entry.message}</strong>
      <p>${entry.actor || "GSIL"} · ${entry.createdAt ? new Date(entry.createdAt).toLocaleString() : "Logged"}</p>
    </article>
  `).join("");
}

function renderConnectors() {
  const connectors = state.connectors || [];
  const healthy = connectors.filter((connector) => connector.status === "healthy").length;
  const failed = connectors.filter((connector) => connector.status === "failed").length;
  const degraded = connectors.filter((connector) => connector.status === "degraded").length;
  const paused = connectors.filter((connector) => connector.status === "paused").length;
  $("#connectorMetrics").innerHTML = [
    ["Operational Ready", healthy, "Feeds running normally"],
    ["Data Watch", degraded, "Needs review"],
    ["Owner Escalation", failed, "Action required"],
    ["Paused", paused, "Disabled by admin"]
  ].map(([label, value, note]) => `<article class="metric"><span>${label}</span><strong>${value}</strong><small>${note}</small></article>`).join("");
  $("#connectorGrid").innerHTML = connectors.map((connector) => `
    <article class="connector-card interactive-item" role="button" tabindex="0" data-open-connector="${connector.id}">
      <div class="card-top">
        <div>
          <h4>${connector.name}</h4>
          <span class="muted">${connector.type} · ${connector.category}</span>
        </div>
        <span class="badge ${statusClass(connector.status)}">${connectorLabel(connector.status)}</span>
      </div>
      <div class="connector-meta">
        <span>Owner: ${connector.owner}</span>
        <span>Trust score: ${connectorTrustScore(connector)}</span>
        <span>Last sync: ${connector.lastSync}</span>
        <span>Next: ${connector.nextSync}</span>
      </div>
      ${connector.description ? `<p class="muted connector-description">${connector.description}</p>` : ""}
      ${connector.lastError ? `<p class="error-note">${connector.lastError}</p>` : ""}
      ${connector.demoIntegration ? `<button class="secondary-btn connector-sync" data-sync-connector="${connector.id}" type="button">Sync demo data</button>` : ""}
    </article>
  `).join("");
  $("#failedFeedList").innerHTML = (state.failedFeeds || []).map((feed) => `
    <article class="audit-item interactive-item" role="button" tabindex="0" data-open-connector="${feed.id}">
      <strong>${feed.name} · ${connectorLabel(feed.status)}</strong>
      <p>${feed.error || "No error detail"} Owner: ${feed.owner}. Next retry: ${feed.nextRetry || "Not scheduled"}.</p>
    </article>
  `).join("") || `<article class="audit-item"><strong>No failed feeds</strong><p>All configured feeds are currently healthy or paused.</p></article>`;
  $$("[data-sync-connector]").forEach((button) => {
    button.addEventListener("click", async () => {
      const result = await action("", () => api.syncConnector(button.dataset.syncConnector));
      toast(`${result.connectorId === "coupa" ? "Coupa" : "LittleBig"} sync generated ${result.generated.length} signals`);
    });
  });
}

function renderSettings() {
  const role = state.currentUser?.role || "procurement_head";
  $("#currentRoleLabel").textContent = `Current: ${state.currentUser?.name || "Demo user"} · ${role}`;
  $("#roleGrid").innerHTML = (state.roles || []).map((item) => `
    <article class="role-card ${item.role === role ? "active" : ""}">
      <strong>${item.label}</strong>
      <p>${item.permissions.join(" · ")}</p>
    </article>
  `).join("");
}

function renderMonitoring() {
  const monitoring = state.monitoring || {};
  $("#monitoringMetrics").innerHTML = [
    ["API", connectorLabel(monitoring.apiStatus) || "unknown", "Health endpoint available"],
    ["Scheduler", monitoring.schedulerStatus === "active" ? "Operational Ready" : "Not started", "Signal pull status"],
    ["Pending Reviews", monitoring.pendingReviews || 0, "Human gate workload"],
    ["Failed Connectors", monitoring.failedConnectors || 0, "Needs owner action"]
  ].map(([label, value, note]) => `<article class="metric"><span>${label}</span><strong>${value}</strong><small>${note}</small></article>`).join("");
  $("#aiExplanationList").innerHTML = state.signals.slice(0, 8).map((signal) => `
    <article class="audit-item interactive-item" role="button" tabindex="0" data-open-signal="${signal.id}">
      <strong>${signal.title} · ${signal.confidence}% · ${signal.dimension}</strong>
      <p>${signal.aiExplanation || `Mapped from ${signal.source} using source confidence, sentiment cues, and PRISM keyword matching.`}</p>
    </article>
  `).join("") || `<article class="audit-item"><strong>No pending AI explanations</strong><p>Run auto-pull or ingest a signal to populate this panel.</p></article>`;
  $("#uploadHistoryList").innerHTML = (state.uploadHistory || []).map((upload) => `
    <article class="audit-item interactive-item" role="button" tabindex="0" data-open-vendor="${state.vendors.find((vendor) => vendor.name === upload.vendor)?.id || ""}">
      <strong>${upload.vendor} · ${upload.feedType} · ${upload.status}</strong>
      <p>${upload.period} · ${prismLabels[upload.dimension] || upload.dimension} · ${upload.weight}% weight · ${upload.evidence}</p>
    </article>
  `).join("") || `<article class="audit-item"><strong>No uploads yet</strong><p>Internal gate submissions will appear here.</p></article>`;
}

function renderRiskHeatmap() {
  const keys = Object.keys(prismLabels);
  $("#riskHeatmap").innerHTML = `
    <div class="heatmap-head">
      <span>Vendor</span>
      ${keys.map((key) => `<span>${key}</span>`).join("")}
    </div>
    ${state.vendors.map((vendor) => `
      <div class="heatmap-row interactive-item" role="button" tabindex="0" data-open-vendor="${vendor.id}">
        <strong>${vendor.name}</strong>
        ${keys.map((key) => {
          const value = Number(vendor.dimensions[key] || 0);
          const cls = value >= 7.8 ? "green" : value >= 6.6 ? "amber" : "red";
          return `<span class="heat-cell ${cls}" title="${prismLabels[key]} ${value.toFixed(1)}">${value.toFixed(1)}</span>`;
        }).join("")}
      </div>
    `).join("")}
  `;
}

function renderBusinessValueTracker() {
  const processed = state.audit.filter((entry) => /approved|rejected|generated|sync/i.test(entry.message || "")).length;
  const risks = state.signals.filter((signal) => signal.sentiment === "Negative").length + state.failedFeeds.length;
  const savingsSignals = state.signals.filter((signal) => signal.dimension === "S" || /saving|invoice|PO|purchase/i.test(signal.summary || "")).length;
  $("#businessValueTracker").innerHTML = [
    ["Review hours saved", `${Math.max(6, processed * 0.4).toFixed(1)}h`, "Estimated from automated signal triage"],
    ["Risks surfaced", risks, "Pending negative signals and feed escalations"],
    ["Value signals found", savingsSignals, "Savings, invoice, and commercial indicators"],
    ["QBR prep reduced", "45%", "Demo estimate from auto-briefing"]
  ].map(([label, value, note]) => `
    <article class="value-card">
      <span>${label}</span>
      <strong>${value}</strong>
      <p>${note}</p>
    </article>
  `).join("");
}

function renderTaskBoard() {
  const stages = ["To Review", "Waiting For Evidence", "Owner Assigned", "Ready For Approval", "Closed"];
  const tasks = generatedTasks();
  $("#taskBoard").innerHTML = stages.map((stage) => {
    const stageTasks = tasks.filter((task) => task.stage === stage).slice(0, 5);
    return `
      <section class="task-column">
        <div class="task-column-title">
          <h3>${stage}</h3>
          <span>${stageTasks.length}</span>
        </div>
        ${stageTasks.map((task) => `
          <article class="task-card interactive-item" role="button" tabindex="0" ${task.signalId ? `data-open-signal="${task.signalId}"` : task.connectorId ? `data-open-connector="${task.connectorId}"` : `data-open-vendor="${task.vendorId}"`}>
            <strong>${task.title}</strong>
            <p>${task.vendor} · ${task.owner}</p>
            <small>Due: ${task.due}</small>
          </article>
        `).join("") || `<article class="task-card empty"><strong>No tasks</strong><p>Nothing waiting in this stage.</p></article>`}
      </section>
    `;
  }).join("");
}

function renderCompareControls() {
  const options = state.vendors.map((vendor) => `<option value="${vendor.id}">${vendor.name}</option>`).join("");
  ["#compareVendorA", "#compareVendorB", "#compareVendorC"].forEach((selector, index) => {
    const select = $(selector);
    if (!select) return;
    const current = select.value || state.vendors[index]?.id;
    select.innerHTML = options;
    if ([...select.options].some((option) => option.value === current)) select.value = current;
  });
}

function renderCompareMatrix() {
  const selected = ["#compareVendorA", "#compareVendorB", "#compareVendorC"]
    .map((selector) => vendorById($(selector)?.value))
    .filter(Boolean);
  $("#compareMatrix").innerHTML = selected.map((vendor) => {
    const strongest = Object.entries(vendor.dimensions).sort((a, b) => Number(b[1]) - Number(a[1]))[0];
    const weakest = Object.entries(vendor.dimensions).sort((a, b) => Number(a[1]) - Number(b[1]))[0];
    return `
      <article class="compare-card interactive-item" role="button" tabindex="0" data-open-vendor="${vendor.id}">
        <div class="card-top">
          <div>
            <h3>${vendor.name}</h3>
            <span class="muted">${vendor.category}</span>
          </div>
          <span class="badge ${vendor.status}">${statusLabel(vendor.status)}</span>
        </div>
        <strong class="compare-score">${scoreVendor(vendor).toFixed(1)}</strong>
        <div class="modal-kv-grid">
          <div class="modal-kv"><span>Strength</span><strong>${prismLabels[strongest[0]]} ${Number(strongest[1]).toFixed(1)}</strong></div>
          <div class="modal-kv"><span>Watch area</span><strong>${prismLabels[weakest[0]]} ${Number(weakest[1]).toFixed(1)}</strong></div>
          <div class="modal-kv"><span>Pending</span><strong>${state.signals.filter((signal) => signal.vendorId === vendor.id).length} signals</strong></div>
        </div>
        <p>${recommendedAction(vendor)}</p>
      </article>
    `;
  }).join("");
}

function renderApprovalPack() {
  const avgScore = state.vendors.length
    ? state.vendors.reduce((sum, vendor) => sum + scoreVendor(vendor), 0) / state.vendors.length
    : 0;
  const attention = state.vendors.filter((vendor) => vendor.status === "red");
  const tasks = generatedTasks();
  $("#approvalNarrative").innerHTML = `
    <article class="approval-block">
      <h3>Why GSIL</h3>
      <p>GSIL gives procurement a governed signal layer for vendor intelligence across internal systems, external sources, Coupa, and LittleBig Connection.</p>
    </article>
    <article class="approval-block">
      <h3>Current demo capabilities</h3>
      <p>Executive cockpit, PRISM scoring, approval gate, connector monitoring, Vendor 360, scenario simulation, task board, evidence locker, source trust scoring, and audit trail.</p>
    </article>
    <article class="approval-block">
      <h3>Current portfolio readout</h3>
      <p>Average PRISM score is ${avgScore.toFixed(1)} with ${state.signals.length} pending signals and ${attention.length} vendor requiring executive attention.</p>
    </article>
  `;
  $("#approvalAsk").innerHTML = `
    <div class="modal-summary-grid">
      <article><span>Approval requested</span><strong>Production discovery</strong></article>
      <article><span>Integrations</span><strong>Coupa, LittleBig, Amadeus SSO</strong></article>
      <article><span>Open actions</span><strong>${tasks.length} tasks</strong></article>
    </div>
    <div class="modal-section">
      <h3>Recommended approval ask</h3>
      <p>Approve a production discovery phase to connect real enterprise data, validate scoring governance, define data ownership, and run a pilot with selected strategic vendors.</p>
    </div>
    <div class="modal-actions">
      <button class="primary-btn" id="copyApprovalPackBtn" type="button">Copy approval summary</button>
      <button class="secondary-btn" id="approvalOpenTasksBtn" type="button">Open task board</button>
      <button class="secondary-btn" id="approvalOpenConnectorsBtn" type="button">Open connectors</button>
    </div>
  `;
}

function statusClass(status) {
  if (status === "healthy") return "green";
  if (status === "failed") return "red";
  return "amber";
}

function renderHistoryChart() {
  const vendor = vendorById($("#historyVendor").value) || state.vendors[0];
  if (!vendor) return;
  const values = vendor.history.slice(-8);
  const width = 720;
  const height = 260;
  const pad = 48;
  const step = (width - pad * 2) / Math.max(1, values.length - 1);
  const point = (value, index) => {
    const x = pad + index * step;
    const y = height - pad - ((value - 4) / 6) * (height - pad * 2);
    return [x, Math.max(pad, Math.min(height - pad, y))];
  };
  const points = values.map(point);
  const path = points.map(([x, y], index) => `${index === 0 ? "M" : "L"} ${x} ${y}`).join(" ");
  const yTicks = [10, 8, 6, 4];
  const xLabels = values.map((_, index) => `P${index + 1}`);
  $("#historyChart").innerHTML = `
    <text x="${pad}" y="24" class="chart-title">${vendor.name} PRISM trend</text>
    <text x="12" y="${height / 2}" class="chart-axis-label" transform="rotate(-90 12 ${height / 2})">Y: PRISM score</text>
    <text x="${width / 2 - 44}" y="${height - 4}" class="chart-axis-label">X: score period</text>
    ${yTicks.map((tick) => {
      const y = height - pad - ((tick - 4) / 6) * (height - pad * 2);
      return `
        <line class="chart-grid" x1="${pad}" y1="${y}" x2="${width - pad}" y2="${y}"></line>
        <text x="${pad - 30}" y="${y + 4}" class="chart-tick">${tick}</text>
      `;
    }).join("")}
    <line class="chart-axis" x1="${pad}" y1="${pad}" x2="${pad}" y2="${height - pad}"></line>
    <line class="chart-axis" x1="${pad}" y1="${height - pad}" x2="${width - pad}" y2="${height - pad}"></line>
    <path class="chart-line" d="${path}"></path>
    ${points.map(([x, y], index) => `
      <circle class="chart-dot" cx="${x}" cy="${y}" r="6"><title>${xLabels[index]} · ${Number(values[index]).toFixed(1)}</title></circle>
      <text x="${x - 8}" y="${height - pad + 18}" class="chart-tick">${xLabels[index]}</text>
    `).join("")}
    <text x="${width - 112}" y="24" class="chart-title">Now ${Number(values[values.length - 1]).toFixed(1)}</text>
  `;
}

function renderQbrSnapshot(snapshot) {
  const vendor = state.vendors.find((item) => item.name === snapshot.vendor) || vendorById($("#historyVendor").value) || state.vendors[0];
  $("#qbrSnapshotPanel").innerHTML = `
    <article class="qbr-card">
      <div class="card-top">
        <div>
          <h3>${snapshot.vendor} QBR Snapshot</h3>
          <span class="muted">${new Date(snapshot.generatedAt).toLocaleString()}</span>
        </div>
        <span class="badge ${vendor?.status || "amber"}">${statusLabel(vendor?.status)}</span>
      </div>
      <div class="modal-summary-grid">
        <article><span>PRISM score</span><strong>${Number(snapshot.score).toFixed(1)}</strong></article>
        <article><span>Pending signals</span><strong>${state.signals.filter((signal) => signal.vendorId === vendor?.id).length}</strong></article>
        <article><span>Recommended action</span><strong>${vendor ? statusTerms[vendor.status]?.action : "Review"}</strong></article>
      </div>
      <p>${vendor ? recommendedAction(vendor) : "Review latest score movement and open evidence items."}</p>
    </article>
  `;
}

function buildReport(period) {
  const title = period === "fy" ? "GSIL Financial Year Vendor Intelligence Report" : "GSIL Quarterly Vendor Intelligence Report";
  const rows = state.vendors.map((vendor) => ({
    vendor: vendor.name,
    posture: statusLabel(vendor.status),
    score: scoreVendor(vendor).toFixed(1),
    performance: Number(vendor.dimensions.P).toFixed(1),
    risk: Number(vendor.dimensions.R).toFixed(1),
    integration: Number(vendor.dimensions.I).toFixed(1),
    value: Number(vendor.dimensions.S).toFixed(1),
    marketFit: Number(vendor.dimensions.M).toFixed(1),
    pendingSignals: state.signals.filter((signal) => signal.vendorId === vendor.id).length,
    action: recommendedAction(vendor)
  }));
  const headers = ["Vendor", "Posture", "PRISM Score", "Performance", "Risk", "Integration", "Score & Value", "Market Fit", "Pending Signals", "Recommended Action"];
  const csv = [
    title,
    `Generated,${new Date().toLocaleString()}`,
    `Period,${period === "fy" ? "Financial Year" : "Quarterly"}`,
    "",
    headers.join(","),
    ...rows.map((row) => [
      row.vendor,
      row.posture,
      row.score,
      row.performance,
      row.risk,
      row.integration,
      row.value,
      row.marketFit,
      row.pendingSignals,
      row.action
    ].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(","))
  ].join("\n");
  return csv;
}

function downloadReport(period) {
  const csv = buildReport(period);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = period === "fy" ? "gsil-financial-year-report.csv" : "gsil-quarterly-report.csv";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  toast(period === "fy" ? "Financial year report downloaded" : "Quarterly report downloaded");
}

function renderAll() {
  renderMetrics();
  renderPortfolio();
  renderRisks();
  renderActionCockpit();
  renderVendor360();
  renderScenarioSimulator();
  renderRiskHeatmap();
  renderBusinessValueTracker();
  renderVendorCards();
  renderVendorTable();
  renderSignals();
  renderTaskBoard();
  renderSources();
  renderInternalFeed();
  renderAudit();
  renderConnectors();
  renderSettings();
  renderMonitoring();
  renderCompareMatrix();
  renderApprovalPack();
  renderHistoryChart();
  $("#notificationCount").textContent = state.signals.length;
}

function bindNavigation() {
  $$(".nav-item").forEach((button) => {
    button.addEventListener("click", () => {
      setActiveView(button.dataset.view);
    });
  });
}

function bindGlobalEvents() {
  document.addEventListener("click", (event) => {
    const portfolioNav = event.target.closest("[data-portfolio-nav]");
    if (portfolioNav) {
      setActiveView(portfolioNav.dataset.portfolioNav);
      toast(`Opened ${portfolioNav.textContent.trim()}`);
      return;
    }
    const modalAction = event.target.closest("[data-modal-action]");
    if (modalAction) {
      handleModalAction(modalAction);
      return;
    }
    handleInteractiveOpen(event.target);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !$("#actionModal").hidden) closeActionModal();
    if ((event.key === "Enter" || event.key === " ") && event.target.classList?.contains("interactive-item")) {
      event.preventDefault();
      handleInteractiveOpen(event.target);
    }
  });
  $("#closeActionModal").addEventListener("click", closeActionModal);
  $("#actionModal").addEventListener("click", (event) => {
    if (event.target.id === "actionModal") closeActionModal();
  });
  $("#roleSwitcher").addEventListener("change", () => {
    localStorage.setItem("gsil-demo-role", $("#roleSwitcher").value);
    refresh().then(() => toast("Demo role switched"));
  });
  $("#globalSearch").addEventListener("input", () => {
    renderVendorCards();
    renderSignals();
  });
  $$(".segmented button").forEach((button) => {
    button.addEventListener("click", () => {
      $$(".segmented button").forEach((item) => item.classList.remove("active"));
      button.classList.add("active");
      state.activeFilter = button.dataset.filter;
      renderVendorCards();
    });
  });
  ["#signalTypeFilter", "#signalSentimentFilter", "#signalVendorFilter"].forEach((selector) => {
    $(selector).addEventListener("change", renderSignals);
  });
  $("#historyVendor").addEventListener("change", renderHistoryChart);
  $("#downloadQuarterBtn").addEventListener("click", () => downloadReport("quarter"));
  $("#downloadFyBtn").addEventListener("click", () => downloadReport("fy"));
  $("#vendor360Select").addEventListener("change", renderVendor360);
  $("#scenarioVendor").addEventListener("change", renderScenarioSimulator);
  $("#scenarioType").addEventListener("change", renderScenarioSimulator);
  $("#runScenarioBtn").addEventListener("click", () => {
    renderScenarioSimulator();
    toast("Scenario simulation refreshed");
  });
  ["#compareVendorA", "#compareVendorB", "#compareVendorC"].forEach((selector) => {
    $(selector).addEventListener("change", renderCompareMatrix);
  });
  $("#addDemoTaskBtn").addEventListener("click", () => {
    setActiveView("signals");
    toast("Demo task flow starts from a signal or connector card");
  });
  $("#generateApprovalPackBtn").addEventListener("click", () => {
    renderApprovalPack();
    toast("Approval pack refreshed from live demo data");
  });
  $("#internalWeight").addEventListener("input", () => {
    const value = Number($("#internalWeight").value);
    $("#internalWeightValue").textContent = `${value}% internal / ${100 - value}% external`;
  });
  [
    ["#fastTrackConfidence", "#fastTrackValue", "%"],
    ["#lowConfidenceThreshold", "#lowConfidenceValue", "%"],
    ["#scoreDropThreshold", "#scoreDropValue", ""]
  ].forEach(([inputSelector, valueSelector, suffix]) => {
    $(inputSelector).addEventListener("input", () => {
      const raw = Number($(inputSelector).value);
      $(valueSelector).textContent = inputSelector === "#scoreDropThreshold" ? (raw / 10).toFixed(1) : `${raw}${suffix}`;
    });
  });
  $("#saveSettingsBtn").addEventListener("click", () => toast("Settings shell saved for demo policy"));
  $("#simulateFailureBtn").addEventListener("click", () => toast("Demo failure already visible in Failed Feed Queue"));
  $("#runPullBtn").addEventListener("click", async () => {
    const result = await action("", () => api.runPull());
    localStorage.setItem("gsil-last-auto-pull", String(Date.now()));
    updateAutoPullStatus();
    toast(`Auto-pull generated ${result.generated.length} new signals`);
  });
  $("#autoPullToggle").addEventListener("click", () => {
    const paused = autoPullEnabled();
    localStorage.setItem("gsil-auto-pull", paused ? "paused" : "active");
    updateAutoPullStatus();
    if (!paused) runAutoPullIfDue(true);
  });
  $("#bulkApproveBtn").addEventListener("click", () => {
    action("High confidence signals approved", () => api.bulkSignals("approve-high"));
  });
  $("#bulkRejectBtn").addEventListener("click", () => {
    action("Low confidence signals rejected", () => api.bulkSignals("reject-low"));
  });
  $("#vendorForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const vendor = {
      name: $("#vendorName").value.trim(),
      category: $("#vendorCategory").value.trim(),
      tier: $("#vendorTier").value,
      schedule: $("#vendorSchedule").value,
      specialist: $("#vendorSpecialist").checked
    };
    action("New vendor added", () => api.addVendor(vendor)).then(() => event.target.reset());
  });
  $("#sourceForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const source = {
      name: $("#sourceName").value.trim(),
      url: $("#sourceUrl").value.trim(),
      category: $("#sourceCategory").value,
      confidence: $("#sourceConfidence").value
    };
    action("New source added", () => api.addSource(source)).then(() => event.target.reset());
  });
  $("#internalForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const input = {
      vendorId: $("#internalVendor").value,
      dimension: $("#internalDimension").value,
      weight: Number($("#internalWeight").value),
      period: $("#internalPeriod").value,
      evidence: $("#internalEvidence").value.trim()
    };
    action("Internal input saved and score recalculated", () => api.addInternalInput(input)).then(() => {
      $("#internalEvidence").value = "";
    });
  });
  $("#qbrBtn").addEventListener("click", async () => {
    const vendorId = $("#historyVendor").value || state.vendors[0]?.id;
    const result = await action("", () => api.qbr(vendorId));
    renderQbrSnapshot(result.snapshot);
    toast(`QBR snapshot ready for ${result.snapshot.vendor} at ${result.snapshot.score.toFixed(1)}`);
  });
  document.addEventListener("click", (event) => {
    if (event.target.id === "copyApprovalPackBtn") {
      toast("Approval summary copied for leadership readout");
    }
    if (event.target.id === "approvalOpenTasksBtn") {
      setActiveView("tasks");
      toast("Opened task board");
    }
    if (event.target.id === "approvalOpenConnectorsBtn") {
      setActiveView("connectors");
      toast("Opened connectors");
    }
  });
  $("#notifyBtn").addEventListener("click", openNotificationCenter);
}

bindNavigation();
bindGlobalEvents();
refresh().catch((error) => {
  toast(`Could not load GSIL: ${error.message}`);
});
startAutoPullLoop();
