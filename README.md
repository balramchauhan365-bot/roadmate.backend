# Roadmate Backend (v1.1.0)

Node.js + Express + MySQL / TiDB backend for Roadmate. API base: `/api/v1`

## Setup
1. `npm install`
2. Copy `.env.example` to `.env` and fill your real DB credentials and a strong `JWT_SECRET`.
3. `npm start` (or `npm run dev`).
4. Check the deployment: open `/api/v1/health` in a browser. It must show `"version":"1.1.0"` and `"db":"ok"`.

## What was fixed in this version
- **Locations, Payments and Notifications lists failed** ("Failed to fetch ...") on TiDB because paginated `LIMIT ? OFFSET ?` queries used `pool.execute`. They now use `pool.query`, which works on TiDB and MySQL.
- **Users module crashed**: `userController` called model functions that did not exist (`getAllUsers`, `findUserById`, `updateUser`, `updateUserStatus`, `deleteUser`). Added them. Passwords hashes are never returned, normal users cannot change their own role, and delete is a soft delete (deactivate).
- **Freight could not be created** unless every optional number (packages, rate, fare, radius...) was filled. Omitted optional numbers are now accepted.
- **Audit logs**: added the missing `getAuditLogs` model function.
- **Drivers can be added by mobile number**: `POST /drivers` accepts `mobile` instead of `user_id`; new `GET /drivers/lookup?mobile=...`.
- **Trips and Assignments lists** now include driver name, goods type and source/destination city.
- **Vendors / brokers** API: `/api/v1/vendors` (GET, POST, PATCH, DELETE).
- **Health check** at `/api/v1/health` (shows DB status and which pagination style works).
- `.gitignore` now excludes `.env`, `node_modules` and `uploads/`.

## One-time database migration (Vendors only)
Run `migrations/001_vendor_relationships.sql` once on your database.

## Notes
- Never commit `.env`. If your old `.env` was ever pushed to GitHub, rotate the database password and `JWT_SECRET`.
- POD files are stored in `uploads/pod`. Free hosting (Render free plan) wipes local files on every restart or redeploy, so uploaded PODs can disappear. Use a persistent disk or object storage for production.

## Database setup and migrations
The server creates any missing tables and columns on start (`src/config/ensureSchema.js`, files in `migrations/`). It never drops or rewrites data. You can also run the SQL files in `migrations/` by hand, in order.

## API reference and tests
- Endpoint list: `docs/API.md`
- With a local database and an admin created (`node scripts/createAdmin.js`), start the server and run `npm run test:api`.
  Use `API_URL`, `ADMIN_MOBILE` and `ADMIN_PASSWORD` environment variables to point the tests at another server.
  Run tests against a throw-away database only, because they create users and records.

## Phone notifications
Every in-app notification is also sent as a push to the user's devices:
- the Roadmate phone app (Expo push service), and
- the website added to the phone's Home Screen (Web Push).

Website push needs two server variables. Create them once with `npx web-push generate-vapid-keys` and set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (for example `mailto:you@example.com`). Without them the website switch is hidden and app push still works.
Endpoints: `POST/DELETE /notifications/push-token`, `GET /notifications/web-push/key`, `POST /notifications/web-push/subscribe`, `POST /notifications/web-push/unsubscribe`, `POST /notifications/test-push`.
