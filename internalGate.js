import { nextId } from "../store/fileStore.js";
import { applyInternalImpact, prismLabels } from "../domain/prism.js";
import { addAudit } from "./audit.js";

export function saveInternalInput(db, payload, actor = "Integration Terminal") {
  const vendor = db.vendors.find((item) => item.id === payload.vendorId);
  if (!vendor) {
    const error = new Error("Vendor not found");
    error.statusCode = 404;
    throw error;
  }
  const input = {
    id: nextId(db),
    vendorId: vendor.id,
    dimension: payload.dimension || "P",
    weight: Number(payload.weight || 30),
    period: payload.period || new Date().toISOString().slice(0, 7),
    evidence: payload.evidence || "",
    feedType: payload.feedType || "Manual Input",
    status: "approved",
    createdAt: new Date().toISOString(),
    createdBy: actor,
    when: "Just now"
  };
  db.internalInputs.unshift(input);
  applyInternalImpact(vendor, input);
  addAudit(db, `${vendor.name}: internal ${prismLabels[input.dimension]} evidence saved at ${input.weight}% weighting.`, actor, { inputId: input.id });
  return { input, vendor };
}
