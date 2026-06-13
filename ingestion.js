import { nextId } from "../store/fileStore.js";
import { classifySignal } from "./aiRelevance.js";
import { addAudit } from "./audit.js";

const demoSignalTemplates = [
  { title: "Margin expansion in managed services", summary: "Recent coverage points to improving margin discipline and healthier large-deal execution.", type: "Financial" },
  { title: "Delivery delay noted by account team", summary: "A delivery milestone slipped and the account team requested a tighter weekly remediation cadence.", type: "Operational" },
  { title: "Cloud integration certification renewed", summary: "The vendor renewed a cloud delivery and API integration certification for travel technology workloads.", type: "Operational" },
  { title: "Workforce churn rising in delivery unit", summary: "Public workforce data suggests rising attrition in a delivery-heavy function.", type: "People" },
  { title: "Compliance process improvement disclosed", summary: "The vendor disclosed investments in compliance automation and governance controls.", type: "Risk" }
];

export function runScheduledPull(db, actor = "Scheduler") {
  const activeSources = db.sources.filter((source) => source.active);
  const generated = [];
  db.vendors
    .filter((vendor) => vendor.schedule !== "Manual")
    .forEach((vendor, index) => {
      const template = demoSignalTemplates[(Date.now() + index) % demoSignalTemplates.length];
      const source = activeSources[index % Math.max(activeSources.length, 1)];
      vendor.lastPull = "Just now";
      vendor.nextPull = vendor.schedule === "Weekly" ? "Next week 02:00" : "Tomorrow 02:00";
      const rawSignal = {
        id: nextId(db),
        vendorId: vendor.id,
        title: template.title,
        source: source?.name || "Configured source",
        summary: `${vendor.name}: ${template.summary}`,
        type: template.type
      };
      const signal = classifySignal(rawSignal, source);
      db.signals.unshift(signal);
      generated.push(signal);
    });
  db.meta.lastSchedulerRun = new Date().toISOString();
  addAudit(db, `Scheduled pull generated ${generated.length} pending signals.`, actor, { generated: generated.length });
  return generated;
}

export function ingestExternalSignal(db, rawSignal, actor = "Signal API") {
  const source = db.sources.find((item) => item.name === rawSignal.source);
  const signal = classifySignal({ ...rawSignal, id: nextId(db) }, source);
  db.signals.unshift(signal);
  addAudit(db, `External signal ingested for ${rawSignal.vendorId}.`, actor, { signalId: signal.id });
  return signal;
}
