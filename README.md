# Gatherly · India — Event Management System

Gatherly · India is a full-stack event discovery and booking platform for Indian concerts, college fests, cultural festivals, workshops, summits and meetups. Guests can browse published events, filter by keyword, category, city or nearby location, register for free events, complete a **simulated** payment for paid events, download a PDF confirmation, manage bookings, cancel eligible bookings and track **simulated** refunds. Event Managers get a protected dashboard for events, bookings, payments and refunds.

> **Simulation notice:** Payments and refunds are processed by a local simulated payment processor. Gatherly does **not** collect, transfer or refund real money. It does not use a real payment gateway and never stores card, CVV or UPI credentials. No real payment gateway keys are needed.

- **Repository:** [github.com/snehajaiswal0854-ux/Gatherly-Event-Management-System](https://github.com/snehajaiswal0854-ux/Gatherly-Event-Management-System)
- **Live website:** [gatherly-client-mu.vercel.app](https://gatherly-client-mu.vercel.app)
- **Backend health check:** [gatherly-event-management-system.onrender.com/api/health](https://gatherly-event-management-system.onrender.com/api/health)

---

## Table of Contents

1. [Project Introduction and Purpose](#1-project-introduction-and-purpose)
2. [Live Website](#2-live-website)
3. [Main Features](#3-main-features)
4. [Homepage and Event Discovery](#4-homepage-and-event-discovery)
5. [Event Details and Filtering](#5-event-details-and-filtering)
6. [User Registration and Login](#6-user-registration-and-login)
7. [Booking Workflow](#7-booking-workflow)
8. [Simulated Payment and Refund Process](#8-simulated-payment-and-refund-process)
9. [My Bookings](#9-my-bookings)
10. [Booking Cancellation](#10-booking-cancellation)
11. [Archive and Restore Bookings](#11-archive-and-restore-bookings)
12. [Admin Dashboard](#12-admin-dashboard)
13. [Technology Stack](#13-technology-stack)
14. [Frontend/Backend Architecture](#14-frontendbackend-architecture)
15. [Project Folder Structure](#15-project-folder-structure)
16. [Local Installation Instructions](#16-local-installation-instructions)
17. [Environment Variable Setup](#17-environment-variable-setup)
18. [API Overview](#18-api-overview)
19. [Deployment Information](#19-deployment-information)
20. [Technical Learning Outcomes](#20-technical-learning-outcomes)
21. [Screenshots](#21-screenshots)
22. [Tests, Linting & Build](#22-tests-linting--build)

---

## 1. Project Introduction and Purpose

Gatherly · India is built as a realistic event management system with an Indian look and feel, rupee (INR) pricing, Indian cities and venues, and local payment method choices such as UPI, cards and net banking.

The project demonstrates an end-to-end booking platform:

- public event discovery backed by MongoDB,
- user accounts with secure password hashing and HTTP-only cookie sessions,
- a multi-step booking flow with seat holds and simulated payments,
- cancellation with one-time seat restoration and simulated refund tracking,
- personal booking management with archive and restore,
- a role-protected Event Manager dashboard,
- PDF ticket/confirmation generation,
- automated API and frontend tests.

The design keeps existing users, events, bookings, references, payments, cancellations and refunds intact. Database changes are backward-compatible.

---

## 2. Live Website

| Environment | URL |
| --- | --- |
| Frontend (Vercel) | [https://gatherly-client-mu.vercel.app](https://gatherly-client-mu.vercel.app) |
| Backend API (Render) | [https://gatherly-event-management-system.onrender.com](https://gatherly-event-management-system.onrender.com) |
| API health | [https://gatherly-event-management-system.onrender.com/api/health](https://gatherly-event-management-system.onrender.com/api/health) |

The backend runs on a free hosting plan and may need a short warm-up after a period of inactivity.

---

## 3. Main Features

- **Indian event discovery** with live events from MongoDB, rupee prices and seat availability.
- **Keyword, category, city and nearby filters**, including browser geolocation matched to the nearest event city.
- **User accounts** with bcrypt password hashing, HTTP-only JWT session cookies and 12-hour or 30-day "Remember me" sessions.
- **Security-question password recovery** with four predefined questions, hashed answers, attempt lockout and one-time reset tokens.
- **Free event registration** with idempotent booking requests.
- **Paid event booking** with attendee details, booking review, simulated payment and receipt.
- **Simulated payment processor** supporting UPI, Credit/Debit Card and Net Banking with field validation, success and failure paths, retry, seat holds and seat release.
- **Simulated refunds** with a configurable 7-calendar-day policy and status tracking from Initiated to Processing to Completed.
- **My Bookings** for signed-in users and guest booking lookup by booking reference and email.
- **Booking cancellation** with a 24-hour cancellation window and one-time seat restoration.
- **Archive and restore bookings**: remove eligible bookings from My Bookings without deleting records, view them in Archived Bookings, and restore them later.
- **PDF ticket / confirmation download** generated by the backend.
- **Contact enquiry form** stored in MongoDB.
- **Event Manager dashboard** for event CRUD, booking search and filters, cancellations, payment history and refund advancement.
- **Responsive design** with desktop and mobile layouts.

---

## 4. Homepage and Event Discovery

The homepage is the public landing page (`/`) and event explorer (`/events`).

- **Hero section**: "Make room for a little magic" with a search box for event or keyword, a location field, an **Explore Events** button and a collage of Indian event photographs.
- **Featured Events**: live published events from the database, each card showing category, seats left, date and time, city, venue, rupee ticket price and a **Register Now** / **View Details** button.
- **Discovery toolbar**: **Find Events Near Me** (browser geolocation matched to the nearest city in the catalogue), a city dropdown, an **Available seats only** checkbox and active filter pills.
- **Additional sections**: Upcoming Events, Currently Available Events, Popular Events in India, Browse by Category and The Gatherly Standard.
- **Responsive navbar**: Home, Explore Events, Categories, Contact Us, My Bookings, Sign In / Sign Up, or Logout when signed in. Mobile shows a drawer menu.
- **Contact page** (`/contact`) with an enquiry form and optional verified contact details from environment variables.

Event data is fetched from `GET /api/events`. The frontend keeps a local cache and uses ETag revalidation, with retries for transient errors. If the API cannot be reached, the page shows an error state and keeps cached events when available.

---

## 5. Event Details and Filtering

Clicking **Register Now** or **View Details** opens the event modal with:

- event image, category, title, host, date/time, venue and city,
- full description,
- ticket price and total price for the selected quantity,
- remaining seat count or a sold-out message.

**Filtering and search** work on the public event listing:

| Filter | Behaviour |
| --- | --- |
| Keyword | Matches event title, category, description or host |
| Category | Music & Concerts, Technology, Business, Art & Culture, Workshops, Weddings |
| Location | Matches event city or venue from the search field, city dropdown or geolocation |
| Available seats only | Hides sold-out events |
| Clear filters | Resets keyword, city, category, availability and nearby status |

Category cards show live counts from the loaded events and scroll to the filtered listing.

---

## 6. User Registration and Login

### Registration (`/register`)

A user provides:

- full name,
- email address,
- password (8–72 characters) and confirmation,
- a security question from four predefined options,
- a security answer (at least 2 characters).

Passwords are hashed with bcrypt. Security answers are trimmed, lowercased and stored as a bcrypt hash, never as plain text. Admin email addresses configured in the environment cannot be registered as normal user accounts.

### Login (`/login`)

- Email and password are validated against the stored bcrypt hash.
- A signed JWT is stored in an **HTTP-only** cookie named `gatherly_session`; it is not kept in local storage.
- Without "Remember me", the session lasts **24 hours**. With **Remember me / Stay logged in**, it lasts **30 days**.
- Multiple devices can stay signed in independently. Each login creates a session record on the user, and logout revokes that device's session and clears the cookie.
- The login form supports password-manager autofill (`autocomplete` attributes).
- Session refresh rotates the session ID and keeps the original lifetime.

### Security-question recovery (`/forgot-password`)

1. Enter the account email to display the account's selected security question.
2. Submit the security answer for verification.
3. Set a new password using the one-time reset token.

Recovery safeguards:

- 5 incorrect answers lock security-answer verification for 15 minutes.
- Reset tokens are random, stored only as SHA-256 hashes, expire after 15 minutes and can be used once.
- A successful password reset revokes existing sessions.
- Existing accounts without a valid security question see a setup prompt after login and can set one later.

---

## 7. Booking Workflow

### Free events

1. Open the event details modal.
2. Enter full name, email address, phone number and number of tickets (1–20, limited by available seats).
3. Submit the registration. An `Idempotency-Key` prevents duplicate submissions.
4. The backend atomically checks capacity, reserves the seats and creates a confirmed booking with:
   - Booking Reference (`GI-...`),
   - Registration ID (`REG-...`),
   - Payment Status **No Payment Required**,
   - Booking Status **Confirmed**.

### Paid events

1. **Attendee Details**: full name, email, phone number and ticket quantity.
2. **Booking Review**: event, date, venue, quantity, price per ticket, total amount and attendee details.
3. **Continue to Payment** creates a checkout session and temporarily holds seats.
4. **Payment**: choose UPI, Credit/Debit Card or Net Banking, enter the required fields and pay.
5. **Booking Confirmation / Receipt**: on success, the booking is confirmed and the receipt shows Booking Reference, Registration ID, Transaction ID (`TXN-...`), event details, quantity, total, payment method, Payment Status **Successful** and Booking Status **Confirmed**.

Paid and free confirmations can be downloaded as a PDF. The PDF is generated on the backend with `pdfkit` and is available only for confirmed bookings.

Seat holds for pending checkouts expire after `CHECKOUT_HOLD_MINUTES` (default 10 minutes). Closing or abandoning a checkout releases held seats.

---

## 8. Simulated Payment and Refund Process

### Simulated payments

The backend validates payment fields before simulating a result:

- **UPI**: a valid UPI ID in the form `name@bank`.
- **Credit/Debit Card**: cardholder name, valid card number (Luhn check), future expiry (MM/YY) and 3–4 digit CVV.
- **Net Banking**: a bank selected from the supported Indian bank list.

For demonstration and testing, the simulated processor can return a decline when a UPI ID starts with `fail` or a card number ends with `0002`. On failure:

- no booking is confirmed,
- the held seats are released,
- a failure message and transaction ID are shown,
- the user can correct the details and retry.

Only the payment method and generated transaction ID are stored. Card numbers, CVV and UPI IDs are never stored in the database.

### Simulated refunds

When an eligible paid booking is cancelled, the backend starts a simulated refund:

| Refund status | Meaning |
| --- | --- |
| **Not Applicable** | No payment was taken (free event or failed payment) |
| **Refund Initiated** | Simulated refund started after cancellation |
| **Refund Processing** | Simulated refund is in progress |
| **Refund Completed** | Simulated refund is marked complete |
| **Refund Not Eligible** | Booking does not qualify for a refund |

- The expected refund date is calculated from `REFUND_POLICY_DAYS` (default **7 calendar days**) after cancellation.
- Refund details show the original amount, refund amount, cancellation date, expected refund date, refund transaction ID and status.
- A cancelled booking cannot be refunded twice.
- Event Managers can advance a refund from **Initiated → Processing → Completed**.
- **No real money is transferred or refunded at any step.**

---

## 9. My Bookings

The **My Bookings** page (`/my-bookings`, also reachable from the footer as Find My Registration) supports two modes:

### Signed-in users

- Lists the user's own bookings, newest first.
- Each card shows event, status, booking reference, registration ID, registrant details, ticket count, total, payment status, payment method, transaction ID, booking date and refund tracking for cancelled bookings.
- Actions: **View Details**, **View Event**, **Download Ticket** / **View Confirmation**, **Cancel Booking**, **Remove from My Bookings** (when eligible) and **Restore to My Bookings** in the archived list.
- A **Remove All Eligible Bookings** action archives all eligible bookings at once after confirmation and reports how many were removed.

### Guest lookup

- Guests can find a booking using the Booking Reference ID (`GI-...`) and the booking email address.
- Both are required for privacy.
- Guests can view details and download a confirmation for a confirmed booking.

Users can only view and manage their own bookings by authentication or by providing both the booking reference and the matching email address.

---

## 10. Booking Cancellation

- A confirmed booking can be cancelled only within **24 hours** of its creation.
- Cancellation requires confirmation and shows the cancellation policy first.
- Duplicate cancellation requests are blocked.
- Seats are restored exactly once and live seat availability updates.
- Original booking reference and registration ID are preserved.
- The booking status becomes **Cancelled** and cannot be cancelled again.
- For paid bookings, a simulated refund starts when eligible. Unpaid bookings show **Refund Not Applicable – Payment Not Completed**.
- Event Managers can also cancel bookings from the dashboard.

---

## 11. Archive and Restore Bookings

Removing a booking from My Bookings is a personal-list action. It **does not cancel or delete the booking**.

- Eligible bookings: cancelled bookings, confirmed bookings whose 24-hour cancellation window has expired, and past-event bookings. Active confirmed bookings inside the cancellation window cannot be removed.
- **Remove from My Bookings** hides the booking from the main list and stores `hiddenFromMyBookings` and `removedFromMyBookingsAt`.
- The confirmation dialog explains that the booking remains valid and confirmed and that removal only hides it from the personal bookings list. It offers **Keep Booking** and **Remove Booking**.
- **Remove All Eligible Bookings** archives all eligible bookings in one action, excluding active bookings inside the cancellation window.
- The **Archived Bookings** section lists removed bookings. Each archived booking can be restored with **Restore to My Bookings**, which clears the hidden flag and returns it to the main list.
- Booking records, references, payment details, cancellation history and admin visibility are preserved while archived.
- Removing or restoring a booking never restores seats, refunds money or cancels a registration.

The backend endpoints are owner-verified: a signed-in user can only archive or restore bookings tied to their account or email.

---

## 12. Admin Dashboard

The Event Manager dashboard is available at `/admin`.

- Requires a signed-in account with the `admin` role. Non-admin users see a 403 unauthorized page.
- Admin credentials come from environment variables (`ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`); the admin email cannot be registered as a normal user.
- Shows a simulation notice: all payments and refunds are simulated.

Dashboard sections:

1. **Summary cards**: total registrations, confirmed registrations, cancelled / refund active, tickets booked.
2. **Event Management**: create, edit and delete events. Deleting an event is a soft delete (`deletedAt`, `published: false`) that preserves existing bookings and references. Archived events cannot be edited. Capacity cannot be reduced below already-booked seats.
3. **All Bookings**: search by name, email, mobile, booking reference or registration ID; filter by event, booking status and payment status; view transaction IDs, refund status and dates; cancel confirmed bookings; advance simulated refunds.
4. **Payment History**: transaction ID, order ID, booking reference, registration ID, event, email, amount, method, payment status, refund status and date.

---

## 13. Technology Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, Vite 8, CSS3, ESLint |
| **Backend** | Node.js, Express 4, Mongoose 9, `bcryptjs`, `helmet`, `cors`, `cookie-parser`, `express-rate-limit`, `pdfkit`, `jsonwebtoken` |
| **Database** | MongoDB |
| **Authentication** | JWT in HTTP-only cookies, bcrypt password and security-answer hashing, per-device sessions |
| **Payments** | Local simulated processor (UPI, Card, Net Banking); no real gateway |
| **PDF** | `pdfkit` on the backend |
| **Testing** | Node.js built-in test runner (`node --test`) |
| **Hosting** | Vercel (frontend), Render (backend API), MongoDB (database) |
| **Optional** | AgentMail inbox integration via environment variables (disabled when blank) |

---

## 14. Frontend/Backend Architecture

```text
┌──────────────────────────────┐        HTTPS + JSON + HttpOnly cookie
│  React SPA (Vercel)          │  ─────────────────────────────────────┐
│  client/                     │                                       │
│  • App.jsx routing/state     │                                       ▼
│  • Components (UI)           │                         ┌────────────────────────────┐
│  • lib/api.js, payments.js   │                         │  Express API (Render)      │
└──────────────────────────────┘                         │  server/                   │
                                                         │  • routes: auth, bookings, │
                                                         │    payments, admin, contact│
                                                         │  • middleware: auth, DB,   │
                                                         │    rate limits             │
                                                         │  • services: simulated     │
                                                         │    payments, refunds, PDF  │
                                                         │  • models: Event, Booking, │
                                                         │    User, Payment,          │
                                                         │    CheckoutSession,Enquiry │
                                                         └─────────────┬──────────────┘
                                                                       │ Mongoose
                                                                       ▼
                                                              ┌─────────────────┐
                                                              │    MongoDB      │
                                                              └─────────────────┘
```

**Frontend**

- A single-page React app using History API routing in `App.jsx` (no external router).
- Global state in `App.jsx` for events, filters, session user, selected event modal and logout.
- `src/lib/api.js` handles API base URL selection, JSON error parsing, retries, INR formatting and validation helpers.
- `src/lib/payments.js` holds payment/refund labels, payment methods, cancellation policy text and PDF helpers.
- `src/lib/location.js` matches browser geolocation to the nearest city using Haversine distance.
- Vite proxies `/api` to `http://127.0.0.1:5000` in local development. In production, `VITE_API_BASE_URL` is used, or the deployed Render URL by default.

**Backend**

- Express app in `server/src/app.js` with Helmet, CORS restricted to allowed origins, cookie parsing, JSON body limits and central error handling.
- Routes: `/api/auth`, `/api/bookings`, `/api/payments`, `/api/admin`, `/api/contact`, plus `/api/health` and optional `/api/agentmail`.
- Middleware: database readiness guards, JWT auth, optional auth and admin-role checks.
- Services: simulated checkout/payment confirmation, simulated refund creation/advancement, ticket PDF generation and optional AgentMail service.
- Utilities: booking helpers, ID generation, event lookup, event cache and payment helpers.
- Rate limits protect auth, booking, payment, lookup and contact endpoints.
- `GET /api/events` returns ETag-validated JSON and keeps an in-memory cache that is invalidated when seats or events change.

---

## 15. Project Folder Structure

```text
Event-Management-System/
├── README.md                          # Project documentation (this file)
├── render.yaml                        # Render blueprint for API and static client
├── docs/
│   └── screenshots/                   # Real screenshots of the live website
├── client/                            # React + Vite frontend
│   ├── public/images/                 # Event and hero images
│   ├── src/
│   │   ├── components/
│   │   │   ├── AdminDashboard.jsx     # Events, bookings, payments, refunds
│   │   │   ├── AuthModal.jsx          # Sign in / create account
│   │   │   ├── Dashboard.jsx          # My Bookings, lookup, archive/restore, cancel
│   │   │   ├── EventModal.jsx         # Details → review → payment → receipt
│   │   │   ├── FeaturedEvents.jsx     # Event listing and discovery filters
│   │   │   ├── EventCard.jsx          # Event card
│   │   │   ├── Hero.jsx               # Homepage hero and search
│   │   │   ├── Navbar.jsx             # Desktop and mobile navigation
│   │   │   ├── ForgotPassword.jsx     # Security-question password recovery
│   │   │   ├── SecurityQuestionSetup.jsx
│   │   │   ├── ContactPage.jsx        # Enquiry form
│   │   │   ├── Categories.jsx         # Category cards
│   │   │   ├── WhyChooseUs.jsx        # Gatherly Standard pillars
│   │   │   ├── Footer.jsx
│   │   │   └── Icons.jsx
│   │   ├── data/events.js             # Category and pillar content
│   │   ├── lib/
│   │   │   ├── api.js                 # API URL, INR, validation, retries
│   │   │   ├── payments.js            # Payment/refund labels and PDF helpers
│   │   │   └── location.js            # Nearest-city geolocation matching
│   │   ├── App.css                    # Responsive styles
│   │   ├── index.css
│   │   ├── App.jsx                    # Routing and global state
│   │   └── main.jsx
│   ├── test/api.test.js               # Frontend helper tests
│   ├── .env.example
│   ├── vercel.json                    # SPA rewrites for Vercel
│   └── vite.config.js                 # Local /api proxy
└── server/                            # Express + MongoDB backend
    ├── src/
    │   ├── app.js                     # Express app and public event routes
    │   ├── index.js                   # Server startup and env validation
    │   ├── middleware/                # Authentication and database guards
    │   ├── models/                    # Event, Booking, User, Payment, CheckoutSession, Enquiry
    │   ├── routes/                    # auth, bookings, payments, admin, contact, agentmail
    │   ├── services/
    │   │   ├── payments/              # Simulated checkout, refund and payment config
    │   │   ├── tickets/               # PDFKit ticket/confirmation generator
    │   │   └── agentmail/             # Optional AgentMail integration
    │   ├── seed/                      # Seed events and create admin scripts
    │   ├── scripts/                   # Demo/helper scripts
    │   ├── migrations/                # One-off data migrations
    │   └── utils/                     # Booking/event/payment helpers, cache, IDs
    ├── test/                          # API, payment, refund, auth and manager tests
    └── .env.example
```

---

## 16. Local Installation Instructions

### Prerequisites

- Node.js (with npm)
- MongoDB (local or a MongoDB Atlas connection string)

### 1. Clone the repository

```sh
git clone https://github.com/snehajaiswal0854-ux/Gatherly-Event-Management-System.git
cd Gatherly-Event-Management-System
```

### 2. Start the backend

```sh
cd server
npm install
cp .env.example .env
```

Edit `server/.env` with your own values (see [Environment Variable Setup](#17-environment-variable-setup)).

Seed sample Indian events (optional, but useful for local testing):

```sh
npm run seed
```

Start the API:

```sh
npm run dev
```

The API runs on `http://127.0.0.1:5000`. Check `http://127.0.0.1:5000/api/health`.

### 3. Start the frontend

Open a second terminal:

```sh
cd client
npm install
cp .env.example .env
npm run dev
```

For local development, leave `VITE_API_BASE_URL` blank. Vite proxies `/api` requests to `http://127.0.0.1:5000`. Open the URL printed by Vite (usually `http://localhost:5173`).

### Optional scripts

| Location | Command | Purpose |
| --- | --- | --- |
| `server/` | `npm run seed` | Seed published Indian events |
| `server/` | `npm run create-admin` | Create an admin account from environment values |
| `server/` | `npm run dev` | Start API with file watching |
| `client/` | `npm run dev` | Start Vite development server |
| `client/` | `npm run build` | Production build |
| `client/` | `npm run preview` | Preview the production build locally |

---

## 17. Environment Variable Setup

Use example placeholders only. Never commit real `.env` files, secrets, passwords or connection strings.

### Backend — `server/.env`

Copy `server/.env.example` and replace the placeholders:

```env
PORT=5000
NODE_ENV=development
FRONTEND_ORIGIN=http://localhost:5173
MONGODB_URI=mongodb://127.0.0.1:27017/gatherly
JWT_SECRET=replace-with-a-long-random-secret
JWT_EXPIRES_IN=1d

# Event Manager (/admin) credentials
ADMIN_EMAIL=manager@example.com
ADMIN_PASSWORD=replace-with-a-strong-manager-password
ADMIN_NAME=Event Manager

# Simulated payment/refund settings (no real gateway keys needed)
CHECKOUT_HOLD_MINUTES=10
REFUND_POLICY_DAYS=7

# Optional AgentMail inbox integration; leave blank to disable
AGENTMAIL_API_KEY=
AGENTMAIL_WEBHOOK_SECRET=
```

| Variable | Required | Purpose |
| --- | --- | --- |
| `PORT` | No | API port (default `5000`) |
| `NODE_ENV` | No | `development` or `production`; production enables secure cross-site cookies |
| `FRONTEND_ORIGIN` | Yes | Allowed CORS origin(s), comma-separated |
| `MONGODB_URI` | Yes | MongoDB connection string |
| `JWT_SECRET` | Yes | Secret for signing session tokens; use a long random value |
| `JWT_EXPIRES_IN` | No | Token expiry fallback (`1d`) |
| `ADMIN_EMAIL` | Yes for `/admin` | Event Manager email |
| `ADMIN_PASSWORD` | Yes for `/admin` | Event Manager password |
| `ADMIN_NAME` | No | Display name for the Event Manager |
| `CHECKOUT_HOLD_MINUTES` | No | Pending checkout seat hold time in minutes (default `10`) |
| `REFUND_POLICY_DAYS` | No | Simulated refund policy in calendar days (default `7`) |
| `AGENTMAIL_API_KEY` | No | Optional AgentMail inbox key |
| `AGENTMAIL_WEBHOOK_SECRET` | No | Optional Svix signing secret for AgentMail webhook |

No payment gateway keys are needed. Do not add real payment credentials.

### Frontend — `client/.env`

```env
# Leave blank for local Vite proxy. Set your API URL for separate hosting.
VITE_API_BASE_URL=

# Optional verified public contact details; leave blank to hide them
VITE_SUPPORT_EMAIL=
VITE_SUPPORT_PHONE=
VITE_WHATSAPP_NUMBER=
VITE_BUSINESS_ADDRESS=
```

For production, set `VITE_API_BASE_URL=https://your-backend.example.com` (the deployed frontend uses the Render API URL by default when the variable is not set).

---

## 18. API Overview

Base URL locally: `http://127.0.0.1:5000`. All responses are JSON except the PDF ticket endpoint.

| Method & Endpoint | Access | Purpose |
| --- | --- | --- |
| `GET /api/health` | Public | Database readiness check |
| `GET /api/events` | Public | List published events with live seat counts (ETag supported) |
| `GET /api/events/:id` | Public | Fetch a single published event |
| `POST /api/auth/register` | Public (rate-limited) | Create a user account with security question |
| `POST /api/auth/login` | Public (rate-limited) | Sign in as user or Event Manager; sets HTTP-only session cookie |
| `GET /api/auth/me` | Authenticated | Return current signed-in user |
| `POST /api/auth/logout` | Public | Revoke current device session and clear cookie |
| `POST /api/auth/refresh` | Authenticated | Rotate and refresh the current session |
| `POST /api/auth/forgot-password` | Public (rate-limited) | Return the account's security question |
| `POST /api/auth/verify-security-answer` | Public (rate-limited) | Verify answer and return a one-time reset token |
| `POST /api/auth/reset-password` | Public (rate-limited) | Set a new password using a valid reset token |
| `POST /api/auth/set-security-question` | Authenticated | Set or update the account's security question |
| `POST /api/bookings` | Public (rate-limited) | Direct registration for free events (`Idempotency-Key`); returns `402` for paid events |
| `POST /api/bookings/lookup` | Public (rate-limited) | Look up a booking by booking reference + email |
| `POST /api/bookings/ticket` | Public (rate-limited) | Download PDF ticket/confirmation for a confirmed booking |
| `POST /api/bookings/cancel` | Public (rate-limited) | Cancel by booking reference + email, restore seats and start simulated refund when eligible |
| `GET /api/bookings/mine` | Authenticated | List the signed-in user's active bookings |
| `GET /api/bookings/archived` | Authenticated | List the signed-in user's archived bookings |
| `PATCH /api/bookings/:id/remove` | Authenticated | Archive/hide an eligible booking from My Bookings (no deletion or cancellation) |
| `POST /api/bookings/remove-all` | Authenticated | Archive all eligible bookings for the user |
| `PATCH /api/bookings/:id/restore` | Authenticated | Restore an archived booking to My Bookings |
| `DELETE /api/bookings/:id` | Authenticated | Cancel own booking, restore seats and start simulated refund when eligible |
| `POST /api/payments/checkout` | Public (rate-limited) | Create a simulated checkout and hold seats |
| `POST /api/payments/confirm` | Public (rate-limited) | Validate payment fields, simulate success/failure and confirm booking on success |
| `GET /api/payments/status/:checkoutRef` | Public (rate-limited) | Check simulated checkout status |
| `POST /api/payments/cancel` | Public (rate-limited) | Release seats for a pending checkout |
| `POST /api/contact` | Public (rate-limited) | Record a contact enquiry |
| `GET /api/admin/events` | Admin | List all events, including archived |
| `POST /api/admin/events` | Admin | Create an event |
| `PUT /api/admin/events/:id` | Admin | Edit an event safely |
| `DELETE /api/admin/events/:id` | Admin | Soft-delete an event (preserves bookings) |
| `GET /api/admin/registrations` | Admin | Search/filter bookings, events and summary counts |
| `POST /api/admin/registrations/:id/cancel` | Admin | Cancel a booking and start simulated refund when eligible |
| `POST /api/admin/registrations/:id/refund/advance` | Admin | Advance a simulated refund status |
| `GET /api/admin/payments` | Admin | Payment history with transaction IDs and refund statuses |

Some auth, archive and restore routes also accept alias paths for backward compatibility. The frontend uses the primary routes listed above.

---

## 19. Deployment Information

| Part | Platform | Details |
| --- | --- | --- |
| **Frontend** | Vercel | Root directory `client`, build command `npm run build`, output `dist`; `client/vercel.json` rewrites all routes to `index.html` for SPA routing |
| **Backend** | Render | Configured in `render.yaml` as the web service `gatherly-api`, root directory `server`, start command `npm start`, health check `/api/health` |
| **Database** | MongoDB | Connection string stored in the backend's `MONGODB_URI` environment variable |

Deployment notes:

- The frontend calls the API over HTTPS with `credentials: 'include'`.
- In production, cookies are `HttpOnly`, `Secure` and `SameSite=None` so the Vercel frontend can send them to the Render API.
- `FRONTEND_ORIGIN` on the backend must include the deployed frontend origin(s).
- `render.yaml` also contains an optional static client service definition; the live public frontend is hosted on Vercel.
- The live backend is available at [https://gatherly-event-management-system.onrender.com](https://gatherly-event-management-system.onrender.com).

---

## 20. Technical Learning Outcomes

This project demonstrates practical experience with:

- designing a relational-style booking flow on MongoDB with Mongoose models, indexes and unique constraints;
- preventing double booking with atomic seat updates, temporary reserved seats and idempotency keys;
- building a simulated payment lifecycle with pending, processing, paid, failed, expired and cancelled states;
- implementing cancellations that restore seats exactly once and simulate refunds with status tracking;
- designing backward-compatible schema extensions for archiving and restoring bookings without deleting data;
- implementing authentication with bcrypt hashing, JWT cookies, per-device sessions, session revocation and "Remember me" lifetimes;
- building security-question account recovery with hashed answers, lockout after failed attempts, one-time expiring reset tokens and session revocation;
- protecting routes with authentication and role-based authorization;
- hardening an Express API with Helmet, CORS allow-lists, rate limiting, input validation and centralized error handling;
- generating PDF tickets on the server;
- building a responsive React interface with client-side routing, cached API data, ETag revalidation and graceful error states;
- writing automated backend and frontend tests with the Node.js test runner;
- deploying a split frontend/backend application with Vercel and Render and debugging production configuration issues.

---

## 21. Screenshots

All screenshots below are captured from the live deployed website at [https://gatherly-client-mu.vercel.app](https://gatherly-client-mu.vercel.app).

### Homepage

![Gatherly homepage with hero and featured events](docs/screenshots/home.png)

### Event Discovery and Filtering

![Featured events with city, category, availability filters and event cards](docs/screenshots/events.png)

### Event Details

![Event details modal with date, venue, price and description](docs/screenshots/event-details.png)

### Booking Form

![Attendee details form inside the event modal](docs/screenshots/event-registration.png)

### Sign In

![Gatherly sign in page with Remember me option](docs/screenshots/login.png)

### Create Account

![Gatherly registration page with security question fields](docs/screenshots/register.png)

### Password Recovery

![Reset your password page using a security question](docs/screenshots/forgot-password.png)

### My Bookings (Guest View)

![My Bookings page with guest booking lookup](docs/screenshots/my-bookings.png)

### Event Manager Sign In

![Event Manager sign in page](docs/screenshots/admin-login.png)

### Contact Page

![Contact Gatherly enquiry form](docs/screenshots/contact.png)

### Mobile Homepage

<img src="docs/screenshots/home-mobile.png" alt="Gatherly homepage on mobile" width="320" />

---

## 22. Tests, Linting & Build

Backend (`server/`):

```sh
cd server
npm test
```

Frontend (`client/`):

```sh
cd client
npm run lint
npm test
npm run build
```

The test suites cover API endpoints, simulated payments, refunds, booking cancellation, booking archive/restore, authentication, manager access and frontend helper functions.

---

## Disclaimer

Gatherly · India is a demonstration project. Event registrations are stored in MongoDB, but all payments and refunds are simulated by the application itself. No real money is charged, collected, transferred or refunded, and no real payment gateway is connected.
