# Gatherly – India (Backend API)

Node.js, Express, MongoDB (Mongoose), and JWT backend API for **Gatherly – India**.

## Setup

1. Copy `.env.example` to `.env` in `server/` and configure:
   - `MONGODB_URI` — MongoDB connection string (for example `mongodb://127.0.0.1:27017/gatherly`)
   - `JWT_SECRET` — Random secret string (minimum 32 characters)
   - `FRONTEND_ORIGIN` — Allowed CORS origin(s), comma-separated (default `http://localhost:5173`)
   - `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` — Required for Event Manager email/password sign-in on `/admin`
   - `CHECKOUT_HOLD_MINUTES` — Optional checkout seat hold time (default `10`)
   - `REFUND_POLICY_DAYS` — Optional refund policy in calendar days (default `7`)
   - `AGENTMAIL_API_KEY` — Optional AgentMail API key for the Gatherly agent inbox (leave empty to disable)
   - `AGENTMAIL_WEBHOOK_SECRET` — Optional Svix signing secret (`whsec_...`) for `POST /api/agentmail/webhook`

   **Simulation notice:** Payments and refunds are processed by a local simulated processor. No payment gateway keys are needed and no real money is collected or refunded. Card, CVV and UPI details are never stored.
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
- `npm run agentmail:demo` — Create/read the AgentMail inbox and send one test email (needs `AGENTMAIL_API_KEY`)

## Key Endpoints

- `GET /api/health` — Database readiness check (`200` when connected, `503` when disconnected)
- `GET /api/events` & `GET /api/events/:id` — Published event listings with live seat counts
- `POST /api/bookings` — Idempotent direct guest seat registration (`Idempotency-Key` header)
- `POST /api/bookings/lookup` & `POST /api/bookings/cancel` — Guest booking lookup and cancellation by Reference ID + email
- `GET /api/bookings/mine` & `DELETE /api/bookings/:id` — Authenticated booking history and cancellation
- `POST /api/contact` — Submit contact enquiries
- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout` — User and Event Manager authentication with JWT session via `HttpOnly` cookie (`SameSite=Lax` in development, `SameSite=None; Secure` in production)
- `POST /api/payments/checkout`, `POST /api/payments/confirm`, `GET /api/payments/status/:checkoutRef`, `POST /api/payments/cancel` — Local simulated payment flow with UPI, Card and Net Banking validation (no real money)
- `GET /api/admin/events`, `POST /api/admin/events`, `PUT /api/admin/events/:id`, `DELETE /api/admin/events/:id` — Event management with soft delete
- `POST /api/agentmail/webhook` — AgentMail webhook (Svix signature verified) that replies to received email; `GET /api/agentmail/status` reports whether `AGENTMAIL_API_KEY` is set
- `GET /api/admin/registrations`, `POST /api/admin/registrations/:id/cancel`, `POST /api/admin/registrations/:id/refund/advance`, `GET /api/admin/payments` — Protected Event Manager dashboard endpoints, including search, filters, and simulated refund progression
