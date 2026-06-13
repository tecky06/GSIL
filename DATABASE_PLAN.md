# GSIL Database Plan

This step adds the production database foundation. The running app still uses the JSON store until the repository adapter is switched, but the PostgreSQL schema is now defined.

## Added

- `prisma/schema.prisma`
- `db/migrations/001_initial/schema.sql`
- `db/seed.sql`
- `docker-compose.yml`
- `scripts/export-json-to-sql.js`

## Local Postgres

Start local Postgres:

```sh
npm run db:up
```

Connection string:

```text
postgresql://gsil:gsil_dev_password@localhost:5433/gsil?schema=public
```

## Prisma Path

Once dependencies can be installed:

```sh
npm install prisma @prisma/client
npx prisma generate
npx prisma db push
```

Or use the SQL migration directly:

```sh
psql "postgresql://gsil:gsil_dev_password@localhost:5433/gsil" -f db/migrations/001_initial/schema.sql
psql "postgresql://gsil:gsil_dev_password@localhost:5433/gsil" -f db/seed.sql
```

## JSON To SQL Bridge

Generate seed SQL from the current JSON data:

```sh
npm run db:export-json
```

Output:

```text
db/generated-seed.sql
```

## Next Engineering Step

Replace `src/store/fileStore.js` with a repository adapter:

```text
src/store/fileStore.js        current JSON store
src/store/postgresStore.js    next Postgres store
```

The API route layer should call a common repository interface, so the product logic does not change when storage moves from JSON to Postgres.

## Tables

- `users`
- `vendors`
- `sources`
- `connectors`
- `signals`
- `signal_reviews`
- `internal_inputs`
- `prism_scores`
- `score_history`
- `audit_logs`
- `settings`
