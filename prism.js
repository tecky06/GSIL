export const prismLabels = {
  P: "Performance",
  R: "Risk Profile",
  I: "Integration",
  S: "Score & Value",
  M: "Market Fit"
};

export const standardWeights = { P: 0.25, R: 0.15, I: 0.2, S: 0.25, M: 0.15 };
export const specialistWeights = { P: 0.15, R: 0.1, I: 0.35, S: 0.15, M: 0.25 };

export function scoreVendor(vendor) {
  const weights = vendor.specialist ? specialistWeights : standardWeights;
  return Number(Object.entries(vendor.dimensions).reduce((sum, [key, value]) => sum + Number(value || 0) * weights[key], 0).toFixed(2));
}

export function scoreClass(score) {
  if (score >= 7.8) return "green";
  if (score >= 6.6) return "amber";
  return "red";
}

export function normalizeVendor(vendor) {
  vendor.dimensions ||= { P: 7, R: 7, I: 7, S: 7, M: 7 };
  for (const key of Object.keys(prismLabels)) {
    vendor.dimensions[key] = Number(vendor.dimensions[key] ?? 7);
  }
  vendor.score = scoreVendor(vendor);
  vendor.status = scoreClass(vendor.score);
  vendor.history ||= [vendor.score];
  return vendor;
}

export function normalizeDatabase(db) {
  db.meta ||= {};
  db.meta.schemaVersion ||= 1;
  db.vendors ||= [];
  db.sources ||= [];
  db.signals ||= [];
  db.internalInputs ||= [];
  db.audit ||= [];
  db.users ||= [];
  db.vendors.forEach(normalizeVendor);
  return db;
}

export function applySignalImpact(vendor, signal) {
  const direction = signal.sentiment === "Positive" ? 1 : -1;
  const delta = direction * (Number(signal.impact || 0) / 20);
  vendor.dimensions[signal.dimension] = clampDimension(Number(vendor.dimensions[signal.dimension] || 7) + delta);
  normalizeVendor(vendor);
  vendor.history.push(vendor.score);
  return vendor;
}

export function applyInternalImpact(vendor, input) {
  const negative = /breach|risk|issue|delay|audit|failure|penalty|non-compliance|variance/i.test(input.evidence || "");
  const delta = (negative ? -0.35 : 0.35) * (Number(input.weight || 30) / 30);
  vendor.dimensions[input.dimension] = clampDimension(Number(vendor.dimensions[input.dimension] || 7) + delta);
  normalizeVendor(vendor);
  vendor.history.push(vendor.score);
  return vendor;
}

export function createVendorId(name, existingIds = []) {
  const base = String(name || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || `vendor-${Date.now()}`;
  let candidate = base;
  let suffix = 2;
  while (existingIds.includes(candidate)) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  return candidate;
}

function clampDimension(value) {
  return Number(Math.max(1, Math.min(10, value)).toFixed(2));
}
