# GSIL Hosting Steps

Use this path first to get a shareable team-demo URL. After the URL works, switch the same app to PostgreSQL.

## Step 1: Put This Folder On GitHub

Project folder:

```text
/Users/navneetsharma/Documents/Codex/2026-06-04/files-mentioned-by-the-user-gsil/work/gsil-production
```

Create a new GitHub repository named:

```text
gsil-production
```

Upload every file from the project folder to that repository.

## Step 2: Create A Render Web Service

Go to Render and choose:

```text
New > Web Service
```

Connect the GitHub repository:

```text
gsil-production
```

Use these settings:

```text
Runtime: Node
Build Command: npm install
Start Command: npm start
Health Check Path: /api/health
```

Add these environment variables:

```text
NODE_ENV=production
GSIL_AUTH_MODE=demo
GSIL_AI_PROVIDER=rules
GSIL_STORE=json
```

Deploy it.

## Step 3: Confirm The App Works

Open the Render URL and check:

```text
/api/health
```

Expected result:

```json
{"ok":true}
```

Then open the base URL. You should see the GSIL dashboard.

## Step 4: Share With Your Team

Share the Render URL. This mode is good for demos and approval conversations.

Important note: `GSIL_STORE=json` is not permanent production storage. It is the fastest way to get a working hosted demo URL.

## Step 5: Upgrade To PostgreSQL

After the hosted demo is working:

1. Create a PostgreSQL database on Render.
2. Copy its external or internal connection string.
3. Change environment variables:

```text
GSIL_STORE=postgres
DATABASE_URL=<your-render-postgres-connection-string>
```

4. Redeploy the app.
5. Open `/api/health` and the dashboard again.

That becomes the production-shaped version with database-backed storage.
