# Object Recognition API

Express 5 + TypeScript + Prisma 7 + PostgreSQL backend for Smart Sight.

## Deploy on Render Free

1. Push this backend repository, including `render.yaml` and Prisma migrations,
   to GitHub. Do not push `.env` or database credentials.
2. Create a hosted PostgreSQL database reachable from Render. Neon Free is an
   option: https://neon.com/pricing. Copy its connection string with TLS enabled
   (`sslmode=require`). Never use `localhost` for the deployed database.
3. In https://dashboard.render.com select **New > Blueprint**, connect this
   repository and use its root `render.yaml`.
4. Supply `DATABASE_URL` when requested. The Blueprint chooses **Free**, pins
   Node 24, and generates a private `JWT_SECRET` automatically.
5. Wait for deployment and open `https://<assigned-name>.onrender.com/health`.
   It must return `{"status":"ok"}` before building the APK.
6. Put the assigned HTTPS origin (without `/api`) into the mobile app's
   `EXPO_PUBLIC_API_URL`. See the mobile README for local and EAS cloud builds.

Build: `npm ci --include=dev && npm run build`.
Start: `npm run start:render`.
Prisma Client is generated during build. Pending migrations are applied before
starting the server, including on Free where a separate pre-deploy command is
not available. Database credentials and JWT secrets belong only in Render's
environment settings, never in mobile code.

## Persistent images

New avatars and recognition photos are stored as binary data in PostgreSQL and
served from the existing `/uploads/...` URLs. They survive Render sleeping,
restarting and redeploying. This avoids requiring a paid disk or another storage
account for a small demo. Images count against the database's storage quota;
for a large photo library, move them to object storage.

Existing local `uploads/` files are still served when running locally. Neither
local users/history nor old files are automatically transferred into a new cloud
database. Export/import the existing database and images separately if needed.

## Free plan limits

Render Free sleeps after 15 idle minutes and can take about a minute to wake.
It includes 750 instance hours per workspace each month and has usage limits.
Its local filesystem is temporary. Render's own **Free Postgres expires after
30 days**, so use an external database for ongoing free use.
See https://render.com/docs/free and the chosen database provider's current limits.
A Free plan is suitable for demos and testing, with no uptime guarantee.

## Local development

```bash
npm ci
# Create .env from .env.example, then supply your local DATABASE_URL and JWT_SECRET.
npm run db:deploy
npm run build
npm run dev
```

`PORT` defaults to 3000; the server binds to `0.0.0.0` and honors Render's `PORT`.
`GET /` reports the process is running; `GET /health` also checks PostgreSQL.

## Verification

```bash
npm test
```

The service regression tests use an in-memory database stub and do not change
any real database. Deployment still needs a live `/health` check and an APK
smoke test against the actual hosted database.
