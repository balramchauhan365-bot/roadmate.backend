# Roadmate API reference

Base URL: `/api/v1`. Send `Authorization: Bearer <token>` on every call except login, register and refresh.

Roles: `ADMIN`, `TRANSPORTER`, `BROKER`, `DRIVER`. Every record is scoped to the caller's own company or driver profile; other tenants get `403`/`404`.

Responses are JSON: `{ "success": true, "data": ... }` or `{ "success": false, "message": "..." }`. List endpoints accept `page`, `limit`, `search` and `status` style filters.

## Auth flow

1. `POST /auth/register` or `POST /auth/login` returns `token` (24h) and `refresh_token` (30 days).
2. When the token expires call `POST /auth/refresh` with `{ "refresh_token": "..." }` for a new pair.

## Key business flows

- **Own freight:** `POST /freights` > `PATCH /freights/:id/publish` > `GET /freights/:id/matches` > `POST /assignments` (offer) > driver `PATCH /assignments/:id/accept` > owner `PATCH /assignments/:id/status {"status":"ASSIGNED"}` > `POST /trips` > trip status updates > `POST /trips/:id/pod` > close.
- **Driver request:** driver `POST /assignments/request {"freight_id"}` creates a `REQUESTED` assignment; transporter accepts and confirms.
- **Broker load:** broker publishes; a linked transporter calls `GET /vendors/loads` then `POST /vendors/loads/:id/take {driver_id, vehicle_id}`; broker follows `GET /vendors/progress/:id`.
- **Notifications and audit logs** are written automatically for assignments, trips, POD, freight, bilty and verification events.

## Authentication

| Method | Path |
|---|---|
| POST | `/api/v1/auth/login` |
| POST | `/api/v1/auth/register` |

## Users

| Method | Path |
|---|---|
| GET | `/api/v1/users` |
| DELETE | `/api/v1/users/:id` |
| GET | `/api/v1/users/:id` |
| PUT | `/api/v1/users/:id` |
| PATCH | `/api/v1/users/:id/status` |
| GET | `/api/v1/users/me/profile` |
| PUT | `/api/v1/users/me/profile` |

## Companies

| Method | Path |
|---|---|
| GET | `/api/v1/companies` |
| POST | `/api/v1/companies` |
| GET | `/api/v1/companies/:id` |
| PUT | `/api/v1/companies/:id` |
| PATCH | `/api/v1/companies/:id/status` |
| PATCH | `/api/v1/companies/:id/verify` |
| GET | `/api/v1/companies/my` |

## Audit logs

| Method | Path |
|---|---|
| GET | `/api/v1/audit-logs` |

## Drivers

| Method | Path |
|---|---|
| GET | `/api/v1/drivers` |
| POST | `/api/v1/drivers` |
| DELETE | `/api/v1/drivers/:id` |
| GET | `/api/v1/drivers/:id` |
| PUT | `/api/v1/drivers/:id` |
| PATCH | `/api/v1/drivers/:id/availability` |
| PATCH | `/api/v1/drivers/:id/status` |
| PATCH | `/api/v1/drivers/:id/verification` |
| GET | `/api/v1/drivers/lookup` |
| GET | `/api/v1/drivers/me` |

## Vehicles

| Method | Path |
|---|---|
| GET | `/api/v1/vehicles` |
| POST | `/api/v1/vehicles` |
| DELETE | `/api/v1/vehicles/:id` |
| GET | `/api/v1/vehicles/:id` |
| PUT | `/api/v1/vehicles/:id` |
| PATCH | `/api/v1/vehicles/:id/active` |
| PATCH | `/api/v1/vehicles/:id/status` |
| PATCH | `/api/v1/vehicles/:id/verify` |

## Documents

| Method | Path |
|---|---|
| GET | `/api/v1/documents` |
| POST | `/api/v1/documents` |
| DELETE | `/api/v1/documents/:id` |
| GET | `/api/v1/documents/:id` |
| PATCH | `/api/v1/documents/:id/verify` |

## Freight

| Method | Path |
|---|---|
| GET | `/api/v1/freights` |
| POST | `/api/v1/freights` |
| DELETE | `/api/v1/freights/:id` |
| GET | `/api/v1/freights/:id` |
| PUT | `/api/v1/freights/:id` |
| PATCH | `/api/v1/freights/:id/cancel` |
| PATCH | `/api/v1/freights/:id/publish` |
| PATCH | `/api/v1/freights/:id/status` |

## Bilty

| Method | Path |
|---|---|
| GET | `/api/v1/bilties` |
| POST | `/api/v1/bilties` |
| DELETE | `/api/v1/bilties/:id` |
| GET | `/api/v1/bilties/:id` |
| PUT | `/api/v1/bilties/:id` |
| PATCH | `/api/v1/bilties/:id/status` |

## Assignments

| Method | Path |
|---|---|
| GET | `/api/v1/assignments` |
| POST | `/api/v1/assignments` |
| GET | `/api/v1/assignments/:id` |
| PATCH | `/api/v1/assignments/:id/accept` |
| POST | `/api/v1/assignments/:id/accept` |
| PATCH | `/api/v1/assignments/:id/cancel` |
| POST | `/api/v1/assignments/:id/cancel` |
| PATCH | `/api/v1/assignments/:id/reject` |
| POST | `/api/v1/assignments/:id/reject` |
| PATCH | `/api/v1/assignments/:id/status` |
| GET | `/api/v1/assignments/matching/:freightId` |
| GET | `/api/v1/assignments/matching/freights` |
| POST | `/api/v1/assignments/request` |

## Trips

| Method | Path |
|---|---|
| GET | `/api/v1/trips` |
| POST | `/api/v1/trips` |
| GET | `/api/v1/trips/:id` |
| PATCH | `/api/v1/trips/:id/cancel` |
| PATCH | `/api/v1/trips/:id/close` |
| PATCH | `/api/v1/trips/:id/delivered` |
| PATCH | `/api/v1/trips/:id/in-transit` |
| PATCH | `/api/v1/trips/:id/notes` |
| PATCH | `/api/v1/trips/:id/picked-up` |
| PATCH | `/api/v1/trips/:id/pickup-start` |
| GET | `/api/v1/trips/:id/pod` |
| POST | `/api/v1/trips/:id/pod` |
| GET | `/api/v1/trips/:id/pod/:documentId/file` |
| PATCH | `/api/v1/trips/:id/status` |

## Admin

| Method | Path |
|---|---|
| GET | `/api/v1/admin/assignments` |
| GET | `/api/v1/admin/audit-logs` |
| GET | `/api/v1/admin/bilties` |
| GET | `/api/v1/admin/companies` |
| PATCH | `/api/v1/admin/companies/:id/verify` |
| GET | `/api/v1/admin/dashboard` |
| GET | `/api/v1/admin/drivers` |
| PATCH | `/api/v1/admin/drivers/:id/verify` |
| GET | `/api/v1/admin/freights` |
| GET | `/api/v1/admin/reports` |
| GET | `/api/v1/admin/users` |
| GET | `/api/v1/admin/vehicles` |
| PATCH | `/api/v1/admin/vehicles/:id/verify` |

## Locations

| Method | Path |
|---|---|
| GET | `/api/v1/locations` |
| POST | `/api/v1/locations` |
| DELETE | `/api/v1/locations/:id` |
| GET | `/api/v1/locations/:id` |
| PUT | `/api/v1/locations/:id` |

## Payments

| Method | Path |
|---|---|
| GET | `/api/v1/payments` |
| POST | `/api/v1/payments` |
| GET | `/api/v1/payments/:id` |

## Notifications

| Method | Path |
|---|---|
| GET | `/api/v1/notifications` |
| DELETE | `/api/v1/notifications/:id` |
| PATCH | `/api/v1/notifications/:id/read` |
| PATCH | `/api/v1/notifications/read-all` |

## Vendors

| Method | Path |
|---|---|
| GET | `/api/v1/vendors` |
| POST | `/api/v1/vendors` |
| DELETE | `/api/v1/vendors/:id` |
| PATCH | `/api/v1/vendors/:id` |

## Dashboard, reports, masters, config, push and aliases

| Method | Path |
|---|---|
| GET | `/api/v1/admin/notification-templates` |
| PUT | `/api/v1/admin/notification-templates/:key` |
| GET | `/api/v1/admin/settings` |
| PUT | `/api/v1/admin/settings/:key` |
| POST | `/api/v1/auth/refresh` |
| GET | `/api/v1/bilties/:id/pdf` |
| GET | `/api/v1/config` |
| GET | `/api/v1/dashboard/alerts` |
| GET | `/api/v1/dashboard/summary` |
| GET | `/api/v1/driver/freights` |
| GET | `/api/v1/drivers/:id/trips` |
| GET | `/api/v1/freights/:id/matches` |
| GET | `/api/v1/masters` |
| POST | `/api/v1/masters` |
| DELETE | `/api/v1/masters/:id` |
| PATCH | `/api/v1/masters/:id` |
| GET | `/api/v1/masters/:type` |
| POST | `/api/v1/notifications/:id/read` |
| DELETE | `/api/v1/notifications/push-token` |
| POST | `/api/v1/notifications/push-token` |
| POST | `/api/v1/notifications/test-push` |
| GET | `/api/v1/notifications/web-push/key` |
| POST | `/api/v1/notifications/web-push/subscribe` |
| POST | `/api/v1/notifications/web-push/unsubscribe` |
| GET | `/api/v1/reports/summary` |
| POST | `/api/v1/trips/:id/status` |
| GET | `/api/v1/users/me` |
| PUT | `/api/v1/users/me` |
| GET | `/api/v1/vehicles/:id/documents` |

## Broker to transporter load sharing

| Method | Path |
|---|---|
| GET | `/api/v1/vendors/loads` |
| POST | `/api/v1/vendors/loads/:freightId/take` |
| GET | `/api/v1/vendors/progress/:freightId` |
