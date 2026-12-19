# Gatherly – India

A full-stack Event Management System built for discovering curated Indian events, registering seats directly without mandatory account creation, looking up or cancelling bookings with a reference ID, and managing event registrations through a role-protected Event Manager dashboard.

**Repository:** [https://github.com/snehajaiswal0854-ux/Gatherly-Event-Management-System](https://github.com/snehajaiswal0854-ux/Gatherly-Event-Management-System)

---

## Features

- **Public Event Discovery**: Browse live published events fetched from MongoDB across *Featured*, *Upcoming*, *Currently Available*, and *Popular* sections.
- **Multi-Filter Search & Geolocation**: Filter events by keyword, category (*Music & Concerts*, *Technology*, *Business*, *Art & Culture*, *Workshops*, *Weddings*), city/venue, seat availability, or browser geolocation (*Find Events Near Me* matched via Haversine distance).
- **Direct Guest Seat Registration**: Register 1–20 tickets without creating an account. Uses `Idempotency-Key` headers to prevent duplicate bookings on retries, performs atomic MongoDB capacity updates to prevent overbooking, and issues a unique `GI-...` booking reference ID.
- **My Events & Self-Service Cancellation**: Look up bookings securely using the Booking Reference ID and registrant email address, view ticket summaries, and cancel registrations with automatic seat restoration.
- **Contact & Enquiry Form**: Submit enquiries stored in MongoDB (`Enquiry` collection), with optional verified support email, phone, WhatsApp, and business address configured via environment variables.
- **Event Manager Portal (`/admin`)**: Protected via Google Sign-In (`@react-oauth/google` + `google-auth-library`), `ADMIN_EMAILS` allowlist, and `HttpOnly`, `SameSite=Lax` JWT session cookies. Managers can view live capacity across all events, filter registrations by event or status, and cancel bookings.
- **Responsive Design**: Desktop, tablet, and mobile layouts with a mobile navigation drawer and accessible form states.

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, Vite 8, CSS3, `@react-oauth/google`, ESLint |
| **Backend** | Node.js, Express 4, Mongoose 9, `helmet`, `cors`, `cookie-parser`, `express-rate-limit` |
| **Database** | MongoDB |
| **Authentication** | JSON Web Tokens (`jsonwebtoken` in `HttpOnly` cookies), Google OAuth ID Token verification (`google-auth-library`) |
| **Testing** | Node.js built-in test runner (`node --test`) |

---

## Project Structure

```text
Event-Management-System/
├── client/                         # React + Vite frontend
│   ├── public/images/              # Event and hero collage images
│   ├── src/
│   │   ├── components/
│   │   │   ├── AdminDashboard.jsx  # Event Manager registrations & capacity view
│   │   │   ├── AuthModal.jsx       # Google Sign-In panel for Event Managers
│   │   │   ├── Categories.jsx      # 3×2 category browser
│   │   │   ├── ContactPage.jsx     # Enquiry form and verified contact details
│   │   │   ├── Dashboard.jsx       # My Events & booking reference lookup/cancel
│   │   │   ├── EventCard.jsx       # Event summary card with live seats badge
│   │   │   ├── EventModal.jsx      # Event details & direct ticket booking modal
│   │   │   ├── FeaturedEvents.jsx  # Filterable event grid & discovery toolbar
│   │   │   ├── Footer.jsx          # Navigation and management footer
│   │   │   ├── Hero.jsx            # Search bar, enquiry CTA, and 2×2 collage
│   │   │   ├── Icons.jsx           # Inline SVG icons and brand mark
│   │   │   ├── Navbar.jsx          # Responsive navbar and mobile drawer
│   │   │   └── WhyChooseUs.jsx     # Platform value pillars
│   │   ├── data/events.js          # Category definitions and platform pillars
│   │   ├── lib/
│   │   │   ├── api.js              # API URL helper, INR formatter, validation, JSON reader
│   │   │   └── location.js         # Haversine city matching for geolocation
│   │   ├── App.css                 # Responsive styles
│   │   ├── App.jsx                 # Client-side routing and global state
│   │   ├── index.css               # Base resets and typography tokens
│   │   └── main.jsx                # React root mount
│   ├── test/api.test.js            # Frontend helper unit tests
│   ├── .env.example                # Frontend environment variable template
│   ├── package.json
│   └── vite.config.js              # Local `/api` proxy to `127.0.0.1:5000`
├── server/                         # Express + MongoDB backend API
│   ├── src/
│   │   ├── middleware/
│   │   │   ├── requireAuth.js      # JWT cookie verification & `requireAdmin` guard
│   │   │   └── requireDatabase.js  # MongoDB readiness guard (HTTP 503 JSON fallback)
│   │   ├── models/
│   │   │   ├── Booking.js          # Ticket registrations with unique `bookingRef`
│   │   │   ├── Enquiry.js          # Contact form enquiries
│   │   │   ├── Event.js            # Event catalogue & capacity tracking
│   │   │   └── User.js             # User & Event Manager accounts
│   │   ├── routes/
│   │   │   ├── admin.js            # Manager registration overview & cancellations
│   │   │   ├── auth.js             # Google Sign-In, `/me` session, and logout
│   │   │   ├── bookings.js         # Booking creation, lookup, cancel, and `/mine`
│   │   │   └── contact.js          # Public enquiry submission
│   │   ├── seed/
│   │   │   ├── createAdmin.js      # Optional CLI utility to seed a manager record
│   │   │   └── seedEvents.js       # Idempotent seeder for 7 sample Indian events
│   │   ├── utils/
│   │   │   ├── bookingHelpers.js   # Validation, serialization, atomic cancellation
│   │   │   └── eventLookup.js      # Event ID/ObjectId lookup & seat calculation
│   │   ├── app.js                  # Express app, security headers, CORS, error handler
│   │   └── index.js                # Env validation, MongoDB connection, HTTP server
│   ├── test/
│   │   ├── api-endpoints.test.js   # End-to-end API tests with in-memory model stubs
│   │   └── api-responses.test.js   # DB-disconnected 503 & malformed JSON tests
│   ├── .env.example                # Backend environment variable template
│   └── package.json
├── docs/screenshots/               # Application screenshots
├── .gitignore
└── README.md
```

---

## Setup & Installation

### Prerequisites

- **Node.js** v18+ (tested on v26)
- **MongoDB** (local `mongod` instance or MongoDB Atlas URI)
- *(Optional)* A **Google OAuth 2.0 Web Client ID** if you want to sign in to the `/admin` Event Manager portal

### 1. Clone the repository

```sh
git clone https://github.com/snehajaiswal0854-ux/Gatherly-Event-Management-System.git
cd Gatherly-Event-Management-System
```

### 2. Configure the Backend (`server/`)

```sh
cd server
npm install
cp .env.example .env
```

Edit `server/.env` with your local values (never commit `.env` files):

- `PORT=5000`
- `NODE_ENV=development`
- `FRONTEND_ORIGIN=http://localhost:5173`
- `MONGODB_URI=mongodb://127.0.0.1:27017/gatherly`
- `JWT_SECRET=<at-least-32-random-characters>`
- `JWT_EXPIRES_IN=1d`
- `GOOGLE_CLIENT_ID=<your-google-oauth-client-id>` *(optional for public browsing; required for `/admin`)*
- `ADMIN_EMAILS=<comma-separated-manager-google-emails>` *(required for `/admin`)*

Seed the sample Indian event catalogue and start the backend:

```sh
npm run seed
npm run dev
```

### 3. Configure & Start the Frontend (`client/`)

Open a new terminal from the project root:

```sh
cd client
npm install
cp .env.example .env
```

In `client/.env`:
- Leave `VITE_API_BASE_URL` blank for local development (Vite automatically proxies `/api` to `http://127.0.0.1:5000`).
- Set `VITE_GOOGLE_CLIENT_ID` to match your backend `GOOGLE_CLIENT_ID` to enable Google Sign-In on `/admin`.
- Optionally set `VITE_SUPPORT_EMAIL`, `VITE_SUPPORT_PHONE`, `VITE_WHATSAPP_NUMBER`, and `VITE_BUSINESS_ADDRESS`.

Start the Vite dev server:

```sh
npm run dev
```

Open [http://localhost:5173](http://localhost:5173) in your browser.

---

## API Overview

| Method & Endpoint | Access | Purpose |
| --- | --- | --- |
| `GET /api/health` | Public | Database readiness check (`200` connected, `503` disconnected) |
| `GET /api/events` | Public | List published events with live `availableSeats` / `seatsLeft` |
| `GET /api/events/:id` | Public | Fetch single published event by custom `id` or Mongo `_id` |
| `POST /api/bookings` | Public (rate-limited) | Create idempotent booking (`Idempotency-Key` header) & reserve seats |
| `POST /api/bookings/lookup` | Public (rate-limited) | Look up booking by `bookingRef` + `email` |
| `POST /api/bookings/cancel` | Public (rate-limited) | Cancel booking by `bookingRef` + `email` and restore seats |
| `GET /api/bookings/mine` | Authenticated | List bookings belonging to the signed-in user |
| `DELETE /api/bookings/:id` | Authenticated | Cancel user's booking and restore seats |
| `POST /api/contact` | Public (rate-limited) | Record a contact enquiry in MongoDB |
| `POST /api/auth/google` | Public (rate-limited) | Verify Google ID token against `ADMIN_EMAILS` & set JWT cookie |
| `GET /api/auth/me` | Authenticated | Return current signed-in user from JWT cookie |
| `POST /api/auth/logout` | Public | Clear the `gatherly_session` cookie |
| `GET /api/admin/registrations` | Admin | Filterable list of all registrations, events, and seat summary |
| `POST /api/admin/registrations/:id/cancel` | Admin | Cancel a registration and restore event seats |

---

## Tests, Linting & Build

Run backend tests (`server/`):

```sh
cd server
npm test
```

Run frontend tests, ESLint, and production build (`client/`):

```sh
cd client
npm test
npm run lint
npm run build
```

---

## Screenshots

### Desktop — Home & Curated Events
![Gatherly Home Desktop](docs/screenshots/home-desktop.png)

### Desktop — Event Cards & 3×2 Category Grid
![Gatherly Categories Grid](docs/screenshots/categories-desktop.png)

### Direct Guest Registration Confirmation
![Registration Confirmation Modal](docs/screenshots/registration-confirmation.png)

### My Events — Booking Lookup
![My Events Lookup](docs/screenshots/my-events.png)

### Contact & Enquiry Page
![Contact Gatherly](docs/screenshots/contact-page.png)

### Mobile Responsive Views (390×844)
| Hero & Collage | Stacked Event Cards |
| :---: | :---: |
| ![Mobile Hero](docs/screenshots/home-mobile.png) | ![Mobile Events](docs/screenshots/events-mobile.png) |
