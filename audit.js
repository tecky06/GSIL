import { nextId } from "../store/fileStore.js";

export function addAudit(db, message, actor = "GSIL", metadata = {}) {
  const event = {
    id: nextId(db),
    message,
    actor,
    metadata,
    createdAt: new Date().toISOString()
  };
  db.audit.unshift(event);
  return event;
}
