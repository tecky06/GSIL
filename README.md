# GSIL Production MVP

Global Signal Intelligence Layer for Amadeus GCC vendor intelligence.

This is the production-shaped implementation started from the GSIL prototype. It has real API boundaries, role/permission scaffolding, PRISM scoring modules, ingestion services, internal data gate services, audit logging, and a web UI.

## Run Locally

```sh
npm install
npm start
```

Open:

```text
http://localhost:4180
```

By default, the app can still run in offline JSON mode. To run with PostgreSQL, set `DATABASE_URL` and `GSIL_STORE=postgres`.

```sh
docker compose up -d postgres
npm install
GSIL_STORE=postgres DATABASE_URL="postgresql://gsil:gsil_dev_password@localhost:5433/gsil?schema=public" npm start
```

## What Is Working

- Vendor management
- Source library management
- Scheduled signal pull simulation
- AI relevance service boundary
- Human approval gate
- Internal data gate
- PRISM score recalculation
- Specialist Partner override
- Audit trail
- QBR snapshot API
- Demo RBAC permissions
- Health endpoint at `/api/health`
- PostgreSQL schema and migration files
- Prisma schema for the production data model

## What Is Still Mocked

- Authentication uses demo headers, not Amadeus SSO yet
- AI relevance uses deterministic rules, not an LLM provider yet
- JSON storage is now only the offline fallback. PostgreSQL is used when `DATABASE_URL` and `GSIL_STORE=postgres` are set
- External ingestion uses generated demo signals, not licensed/live feeds yet
- Amadeus internal feeds are manual/API-ready, not connected to Amadeus systems yet

## API Examples

```sh
curl http://localhost:4180/api/health
curl http://localhost:4180/api/state
```

Run auto-pull:

```sh
curl -X POST http://localhost:4180/api/scheduler/run-pull
```

Ingest an external signal:

```sh
curl -X POST http://localhost:4180/api/ingest/external-signal \
  -H "Content-Type: application/json" \
  -d '{"vendorId":"tcs","source":"Economic Times","title":"Revenue growth improves","summary":"Revenue growth and margin discipline improved.","type":"Financial"}'
```

## Architecture Docs

- `docs/ARCHITECTURE.md`
- `docs/AMADEUS_INTEGRATION_PLAN.md`
- `docs/DATABASE_PLAN.md`

## Hosting

For the easiest first deployment, use `DEPLOY_STEP_BY_STEP.md`.

Recommended path:

1. Deploy with `GSIL_STORE=json` to get a working team-demo URL.
2. Add PostgreSQL after the URL works.
3. Switch `GSIL_STORE=postgres` and add `DATABASE_URL`.
