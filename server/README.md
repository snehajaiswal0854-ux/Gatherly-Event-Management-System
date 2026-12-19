# Gatherly API

The original workspace contained a Vite/React client only. This API adds MongoDB-backed registration and login under the existing project root.

## Configuration

1. Copy `.env.example` to `.env` in this folder and fill in `MONGODB_URI`, a random `JWT_SECRET` with at least 32 characters, and `FRONTEND_ORIGIN`.
2. Email verification is required by default. Configure a working SMTP account and `MAIL_FROM`; the server refuses to start if these values are missing. Set `REQUIRE_EMAIL_VERIFICATION=false` only when the product owner intentionally chooses not to require email verification.
3. Install and run:

```sh
npm install
npm run dev
```

Run the client separately with `cd ../client && npm run dev`. Vite proxies `/api` to port 5000. The browser session is a signed JWT in an HttpOnly, SameSite=Lax cookie; passwords are bcrypt hashed. The API includes registration, verification, login, session inspection and logout routes.

The API cannot be fully exercised until MongoDB and SMTP are configured. Never commit `.env` or use production secrets in local development.
`GET /api/health` is a readiness check: it returns HTTP 200 only while MongoDB is connected and HTTP 503 with JSON when the database is disconnected. Startup connects to MongoDB before opening the HTTP port; missing configuration or a failed connection is logged without secret values and stops startup.
