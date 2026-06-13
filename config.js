import { fileURLToPath } from "node:url";
import { join } from "node:path";

export const rootDir = fileURLToPath(new URL("..", import.meta.url));
export const appRoot = fileURLToPath(new URL(".", new URL("../", import.meta.url)));

export const config = {
  port: Number(process.env.PORT || 4180),
  host: process.env.HOST || "0.0.0.0",
  publicDir: join(appRoot, "public"),
  dataDir: join(appRoot, "data"),
  databasePath: process.env.GSIL_DB_PATH || join(appRoot, "data", "gsil-db.json"),
  databaseUrl: process.env.DATABASE_URL || "",
  storeMode: process.env.GSIL_STORE || (process.env.DATABASE_URL ? "postgres" : "json"),
  authMode: process.env.GSIL_AUTH_MODE || "demo",
  aiProvider: process.env.GSIL_AI_PROVIDER || "rules",
  environment: process.env.NODE_ENV || "development"
};
