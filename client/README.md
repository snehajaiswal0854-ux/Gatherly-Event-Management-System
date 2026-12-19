# Gatherly – India (Frontend)

React 19 + Vite 8 frontend for **Gatherly – India**, an editorial event discovery and direct seat-registration web application.

## Setup

1. Copy `.env.example` to `.env` if you need custom environment values:
   - Leave `VITE_API_BASE_URL` blank for local development — Vite proxies `/api` requests to `http://127.0.0.1:5000` (configured in `vite.config.js`). For separate-origin production deployments (such as Render), set `VITE_API_BASE_URL` to your deployed backend URL.
   - Optionally set `VITE_SUPPORT_EMAIL`, `VITE_SUPPORT_PHONE`, `VITE_WHATSAPP_NUMBER`, and `VITE_BUSINESS_ADDRESS` to display public contact details.
2. Install dependencies and start the development server:

```sh
npm install
npm run dev
```

## Scripts

- `npm run dev` — Start Vite development server (`http://localhost:5173`)
- `npm run build` — Build production bundle to `dist/`
- `npm run preview` — Preview the production build locally
- `npm run lint` — Run ESLint across `src/`
- `npm test` — Run unit tests (`node --test`)
