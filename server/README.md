# Gatherly – India (Backend API)

Node.js, Express, MongoDB (Mongoose), and JWT backend API for **Gatherly – India**.

## Setup

1. Copy `.env.example` to `.env` in `server/` and configure:
   - `MONGODB_URI` — MongoDB connection string (for example `mongodb://127.0.0.1:27017/gatherly`)
   - `JWT_SECRET` — Random secret string (minimum 32 characters)
   - `FRONTEND_ORIGIN` — Allowed CORS origin(s), comma-separated (default `http://localhost:5173`)
   - `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` — Required for Event Manager email/password sign-in on `/admin`
2. Install dependencies, seed sample events, and start the API:

```sh
npm install
npm run seed
npm run dev
```

## Scripts

- `npm run dev` — Start Express API with file watching (`PORT=5000` by default)
- `npm start` — Start Express API
- `npm run seed` — Upsert the 7 sample Indian events into MongoDB (`src/seed/seedEvents.js`)
- `npm test` — Run API endpoint and error-handling tests (`node --test`)

## Key Endpoints

- `GET /api/health` — Database readiness check (`200` when connected, `503` when disconnected)
- `GET /api/events` & `GET /api/events/:id` — Published event listings with live seat counts
- `POST /api/bookings` — Idempotent direct guest seat registration (`Idempotency-Key` header)
- `POST /api/bookings/lookup` & `POST /api/bookings/cancel` — Guest booking lookup and cancellation by Reference ID + email
- `GET /api/bookings/mine` & `DELETE /api/bookings/:id` — Authenticated booking history and cancellation
- `POST /api/contact` — Submit contact enquiries
- `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout` — Event Manager email/password login and JWT session via `HttpOnly` cookie (`SameSite=Lax` in development, `SameSite=None; Secure` in production)
- `GET /api/admin/registrations` & `POST /api/admin/registrations/:id/cancel` — Protected Event Manager dashboard endpoints
