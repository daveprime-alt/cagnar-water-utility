# Cagnar Water Utility

The Railway deployment is a single Node.js service built from the repository root. Its Docker image builds the React frontend and runs the Express API, which serves both the API and the frontend. A separate Railway PostgreSQL service stores application data.

## Local development

Install each application's dependencies once, configure the backend's ignored `.env` file, and start both apps from the repository root:

```bash
npm --prefix water-billing-backend ci
npm --prefix water-billing-frontend ci
npm run dev
```

The frontend runs at the Vite URL (normally `http://localhost:5173`) and the API at `http://localhost:4000`. The backend watches for file changes; Vite provides frontend hot reload. PostgreSQL must be running and configured in `water-billing-backend/.env`.

## Deploy to Railway

### Dashboard setup

1. Create a Railway project and add this GitHub repository as a service. Set the service root directory to `/` (the repository root). Railway detects the root [Dockerfile](./Dockerfile); leave the start command unset so the image's `CMD` runs.
2. Add a Railway PostgreSQL service. In the examples below its service name is `Postgres`; substitute the exact name shown on your project canvas.
3. In the app service's **Variables**, set:

   | Variable | Value |
   | --- | --- |
   | `NODE_ENV` | `production` |
   | `POSTGRES_URL` | `${{Postgres.DATABASE_URL}}` |
   | `DIRECT_URL` | `${{Postgres.DATABASE_URL}}` |
   | `JWT_SECRET` | A newly generated, long random secret |
   | `MPESA_ENABLED` | `false` |
   | `SMS_ENABLED` | `false` |
   | `SMS_LIVE_ENABLED` | `false` |

   Use Railway's **Generate Value** for `JWT_SECRET`. Do not put a database URL, token, password, or provider key in the repository or Docker build arguments. `PORT` is injected by Railway; do not hard-code it. Same-origin requests need no `CORS_ORIGINS` value. Do not set a production `VITE_API_BASE_URL`.
4. In the app service's **Settings → Deploy**, set **Pre-deploy Command** to exactly `prisma migrate deploy`. Set a sensible timeout (for example, 600 seconds). The command runs from the backend working directory with the image's Prisma CLI and schema/migrations available. Railway does not activate the new deployment when this command exits unsuccessfully.
5. Set the **Healthcheck Path** to `/health`. This endpoint responds without requiring a database query.
6. Set the app service to **one replica**. The database-backed SMS worker starts once inside that process; do not add a second worker service or increase replicas unless you later redesign queue ownership and send pacing.
7. Under **Settings → Networking**, generate a public domain or add your custom domain. Railway terminates HTTPS and forwards requests to the port provided as `PORT`.
8. Confirm the service has one active replica and that `/health` returns HTTP 200 after deployment. Check deployment logs for the SMS worker's disabled status.

No `railway.json` or `railway.toml` is used. Railway documents automatic Dockerfile detection and service dashboard settings in its [Dockerfile guide](https://docs.railway.com/guides/dockerfiles), [pre-deploy command guide](https://docs.railway.com/deployments/pre-deploy-command), and [healthcheck guide](https://docs.railway.com/deployments/healthchecks).

The frontend uses same-origin `/api/...` paths in production. Express serves built frontend assets, returns `index.html` for non-API browser routes, and retains JSON 404 responses for unknown `/api/*` requests. Express trusts one Railway proxy hop in production so rate limiting uses the forwarded client address rather than grouping users under the proxy IP. Review [Express's proxy guidance](https://expressjs.com/en/guide/behind-proxies/) if the network topology changes; do not blindly set trust proxy to `true`.

### Environment variables

See [`water-billing-backend/.env.example`](./water-billing-backend/.env.example) for every application, build-time, bootstrap, and optional test variable. In short:

- Required at runtime: `POSTGRES_URL`, `DIRECT_URL`, `JWT_SECRET`. Map both database URLs to the Railway Postgres service's private `DATABASE_URL` reference.
- Railway-managed: `PORT`. `NODE_ENV=production` and the three disabled integration flags should be explicit service variables.
- M-Pesa: `MPESA_ENABLED`, `MPESA_ENV`, `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_BUSINESS_SHORTCODE`, `MPESA_PASSKEY`, `MPESA_CALLBACK_URL`, `MPESA_CALLBACK_SECRET`. Keep disabled until deliberately configured and approved.
- SMS: `SMS_ENABLED`, `SMS_LIVE_ENABLED`, `SMS_POLL_INTERVAL_MS`, `SMS_SEND_INTERVAL_MS`, `CUSTOMER_PORTAL_URL`, `AFRICASTALKING_ENV`, `AFRICASTALKING_USERNAME`, `AFRICASTALKING_API_KEY`, `AFRICASTALKING_SENDER_ID`, `AFRICASTALKING_SANDBOX_URL`, `AFRICASTALKING_PRODUCTION_URL`. Sending is off by default; live SMS also requires separate explicit live approval in configuration.
- Optional: `CORS_ORIGINS` for other browser origins; `VITE_API_BASE_URL` for local frontend development; `VITE_MPESA_ENABLED` is a public Vite build-time UI flag, not a secret; `BOOTSTRAP_ADMIN_FIRST_NAME`, `BOOTSTRAP_ADMIN_LAST_NAME`, `BOOTSTRAP_ADMIN_PHONE`, and `BOOTSTRAP_ADMIN_PASSWORD` are temporary first-admin inputs; `TEST_POSTGRES_URL` is only for the PostgreSQL integration test.

### Create the first administrator

After the app is deployed and healthy:

1. Temporarily add `BOOTSTRAP_ADMIN_FIRST_NAME`, `BOOTSTRAP_ADMIN_LAST_NAME`, `BOOTSTRAP_ADMIN_PHONE`, and a unique strong `BOOTSTRAP_ADMIN_PASSWORD` (at least 12 characters) to the app service's variables.
2. Use Railway CLI SSH to run the one-time command inside the running app container, where its private database reference is reachable:

   ```sh
   railway ssh --service <app-service-name> --environment <environment-name> -- node scripts/bootstrap-admin.js
   ```

   Install/authenticate the [Railway CLI](https://docs.railway.com/cli/ssh) and register an SSH key if prompted. The script refuses to create another admin once one exists.
3. Remove all four bootstrap variables from the app service immediately. Sign in with the new admin account and change the password. Do not place the password in a shell command, source file, or image.

### Backups and recovery

In the Postgres service's **Backups** tab, enable and verify a daily schedule, and add a weekly schedule with retention appropriate to your plan. Railway's automatic schedules differ by workspace plan and existing database; verify rather than assuming backups are enabled. Consider enabling Railway [point-in-time recovery](https://docs.railway.com/volumes/point-in-time-recovery) if available for your plan. Before any migration or data move, take a fresh backup.

Practice restores by restoring a backup **into a new Postgres service**, not over the source. Point a non-production app environment at that restored service and validate logins, readings, invoices, payment totals, and migrations. Delete the test copy only after the rehearsal is documented.

Railway's [deployment rollback](https://docs.railway.com/deployments/deployment-actions) reverts code and service variables; it does **not** reverse database migrations. For a bad migration or damaged data:

1. Pause writes and preserve the current database state.
2. Restore the known-good backup or a PITR point into a **new** Postgres service.
3. Validate the restored copy and select compatible application code before changing the app's `POSTGRES_URL` and `DIRECT_URL` references.
4. Switch traffic only after validation; keep the original database untouched until recovery is confirmed.

Do not assume an old binary can run safely against a newer schema. Prefer forward-compatible expand/migrate/contract database changes and a tested backup restore over ad hoc reverse SQL.

### Moving existing data safely

There is no existing data to move at this time. If that changes, do not point the new app at an empty database and do not overwrite the source. First take a source backup and rehearse the full restore on a separate Railway Postgres copy. Then:

1. Identify the source PostgreSQL version, schema, extensions, row counts, and current Prisma migration status. Confirm that the application's code and migration history match that source.
2. Arrange a maintenance window and stop writes. Take a final source backup/dump.
3. Restore the dump to a separate Railway Postgres service using `pg_restore --no-owner --no-privileges --dbname="$NEW_DATABASE_URL" "$DUMP_FILE"`; store the dump and database URLs securely, never in the repository.
4. On the copy, compare key row counts and financial totals, test login/readings/invoices, and run `prisma migrate deploy` only after verifying that the migration history is consistent.
5. Point the app service's `POSTGRES_URL` and `DIRECT_URL` at the verified target, deploy and validate, and keep the source read-only until the new service is accepted.

For this initial deployment, use a fresh Railway database and the normal pre-deploy migration command; do not fabricate/import sample customer or payment data.

## Local checks

Build the production image from the repository root with `docker build -t cagnar-water-utility .`. Run the backend tests with `cd water-billing-backend && npm test`, and the frontend tests with `cd water-billing-frontend && npm test`. The migration command requires a reachable PostgreSQL database; do not run it against production as a local validation step.
