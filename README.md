# Gatherly – India Event Management System

A full-stack Event Management System for discovering curated Indian events, registering users, completing a **simulated payment**, managing bookings and cancellations, tracking **simulated refunds**, and running an Event Manager dashboard.

> **SIMULATION NOTICE:** Payments and refunds are processed by a local simulated payment processor. Gatherly does **not** collect, transfer, or refund real money, and it does not use a real payment gateway or store card, CVV or UPI credentials.

**Repository:** [https://github.com/snehajaiswal0854-ux/Gatherly-Event-Management-System](https://github.com/snehajaiswal0854-ux/Gatherly-Event-Management-System)

---

## Features

- **Public Event Discovery**: Browse published events from MongoDB, including event name, description, date, time, venue, ticket price, and available seats. Filter by keyword, category, city/venue, seat availability, or browser geolocation.
- **User Registration & Login**: Users can create an account and sign in with a bcrypt-hashed password and an `HttpOnly` JWT cookie. Users see only their own booking history and cannot view or cancel another user's bookings. Existing user accounts and bookings are preserved.
- **Complete Booking Flow**:
  1. Registration form: full name, email, phone number, and number of tickets.
  2. Booking summary: event name, date, venue, quantity, price per ticket, and total amount.
  3. Payment page with UPI, Credit/Debit Card and Net Banking options, method-specific validated fields, a processing state, success/failure handling and retry.
  4. Payment receipt and booking confirmation with unique Transaction ID (`TXN-...`), Registration ID (`REG-...`), Booking Reference (`GI-...`), event details, quantity, total, payment status **Successful**, and booking status **Confirmed**.
- **Local Simulated Payment Processor**: The backend holds seats temporarily, validates payment inputs, simulates success or failure, stores only the payment method and transaction ID (never card, CVV or UPI credentials), confirms the booking on success, releases seats on failure, and blocks duplicate bookings. Free events use direct registration.
- **My Bookings**: Signed-in users and guest lookups can view booking details, payment and booking statuses, download a PDF confirmation/ticket, and access cancelled bookings with refund information.
- **Cancellation Policy & Seat Restoration**: Users can cancel only their own eligible bookings. A confirmation step shows the cancellation policy before cancelling. Duplicate cancellation requests are blocked, seats are restored exactly once, and original booking/registration IDs are preserved.
- **Simulated Refunds**: Eligible cancelled paid bookings start a simulated refund with a configurable **7-calendar-day** policy. The expected refund date is calculated automatically. Statuses are:
  - Not Applicable
  - Refund Initiated
  - Refund Processing
  - Refund Completed
  - Refund Not Eligible

  Refund details show the original amount, refund amount, cancellation date, expected refund date, and refund status. Refunds are simulated and no real money is transferred. A cancelled booking cannot be refunded twice.
- **Event Manager Dashboard (`/admin`)**: Manager email/password login with role protection. Managers can create, edit, and safely delete events (soft delete preserves booking history), view event capacity, search and filter all bookings, view booking/registration references and transaction IDs, cancelled bookings, payment statuses, refund statuses, and advance refunds from Initiated → Processing → Completed.
- **Contact & Enquiry Form**: Submit enquiries stored in MongoDB (`Enquiry` collection).
- **Responsive Design**: Preserves the existing Gatherly colour theme, fonts, navbar/footer, hero, event cards, layouts, buttons, animations, and mobile navigation.

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, Vite 8, CSS3, ESLint |
| **Backend** | Node.js, Express 4, Mongoose 9, `bcryptjs`, `helmet`, `cors`, `cookie-parser`, `express-rate-limit`, `pdfkit` |
| **Database** | MongoDB |
| **Authentication** | JSON Web Tokens (`jsonwebtoken` in `HttpOnly` cookies) with bcrypt password hashing and environment-configured Event Manager credentials |
| **Testing** | Node.js built-in test runner (`node --test`) |

---

## Project Structure

```text
Event-Management-System/
├── client/                         # React + Vite frontend
│   ├── public/images/              # Event and hero collage images
│   ├── src/
│   │   ├── components/
│   │   │   ├── AdminDashboard.jsx  # Event CRUD, bookings, payments & refunds
│   │   │   ├── AuthModal.jsx       # User sign-up/sign-in panel
│   │   │   ├── Dashboard.jsx       # My Bookings, details, cancellation & refunds
│   │   │   ├── EventModal.jsx      # Attendee details → review → payment → receipt
│   │   │   ├── Navbar.jsx          # Responsive navbar, auth links, and mobile drawer
│   │   │   └── ...                 # Hero, event cards, filters, footer, contact
│   │   ├── lib/
│   │   │   ├── api.js              # API URL helper, INR formatter, validation, JSON reader
│   │   │   ├── payments.js         # Payment/refund labels, payment methods, policy text, PDF helpers
│   │   │   └── location.js         # Haversine city matching for geolocation
│   │   ├── App.css                 # Existing responsive styles
│   │   ├── App.jsx                 # Client-side routing and global state
│   │   └── main.jsx                # React root mount
│   ├── test/api.test.js            # Frontend helper unit tests
│   └── vite.config.js              # Local `/api` proxy to `127.0.0.1:5000`
└── server/                         # Express + MongoDB backend API
    ├── src/
    │   ├── middleware/             # JWT auth and database readiness guards
    │   ├── models/                 # Event, Booking, Payment, CheckoutSession, User, Enquiry
    │   ├── routes/                 # auth, bookings, payments (simulated), admin, contact
    │   ├── services/
    │   │   ├── payments/           # Demo checkout, simulated refund, payment config
    │   │   └── tickets/            # PDFKit ticket/confirmation generator
    │   ├── seed/                   # Event seeder and optional admin creator
    │   └── utils/                  # Booking/event/payment helpers
    └── test/                       # API, simulated payment, refund, auth & manager tests
```

---

## Local Setup

### Backend (`server/`)

1. Copy `server/.env.example` to `server/.env` and set:
   - `MONGODB_URI` — MongoDB connection string
   - `JWT_SECRET` — random secret (minimum 32 characters)
   - `FRONTEND_ORIGIN` — allowed frontend origin (for example `http://localhost:5173`)
   - `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` — Event Manager sign-in
   - `CHECKOUT_HOLD_MINUTES` — optional seat hold time in minutes, default `10`
   - `REFUND_POLICY_DAYS` — optional refund policy in calendar days, default `7`

   No payment gateway keys are needed. Do not add real payment credentials.

2. Install dependencies and start the API:

```sh
cd server
npm install
npm run seed
npm run dev
```

### Frontend (`client/`)

In `client/.env`, leave `VITE_API_BASE_URL` blank for local development (Vite proxies `/api` to `http://127.0.0.1:5000`). Optionally set the support contact variables.

```sh
cd client
npm install
npm run dev
```

---

## API Overview

| Method & Endpoint | Access | Purpose |
| --- | --- | --- |
| `GET /api/health` | Public | Database readiness check |
| `GET /api/events` | Public | List published events with live seat counts |
| `GET /api/events/:id` | Public | Fetch single published event |
| `POST /api/bookings` | Public (rate-limited) | Direct registration for free events (`Idempotency-Key`); returns `402` for paid events |
| `POST /api/bookings/lookup` | Public (rate-limited) | Look up booking by `bookingRef` + `email` |
| `POST /api/bookings/ticket` | Public (rate-limited) | Download PDF ticket/confirmation for a confirmed booking |
| `POST /api/bookings/cancel` | Public (rate-limited) | Cancel booking by `bookingRef` + `email`, restore seats, and start simulated refund when eligible |
| `GET /api/bookings/mine` | Authenticated | List the signed-in user's own bookings |
| `DELETE /api/bookings/:id` | Authenticated | Cancel own booking, restore seats, and start simulated refund when eligible |
| `POST /api/auth/register` | Public (rate-limited) | Create a user account |
| `POST /api/auth/login` | Public (rate-limited) | Sign in as user or Event Manager and set `HttpOnly` JWT cookie |
| `GET /api/auth/me` | Authenticated | Return current signed-in user |
| `POST /api/auth/logout` | Public | Clear session cookie |
| `POST /api/payments/checkout` | Public (rate-limited) | Create a demo checkout, hold seats, and return demo order details |
| `POST /api/payments/confirm` | Public (rate-limited) | Local simulated processor validates UPI/Card/Net Banking details, returns success or failure, and confirms the booking on success |
| `GET /api/payments/status/:checkoutRef` | Public (rate-limited) | Check demo checkout status |
| `POST /api/payments/cancel` | Public (rate-limited) | Release seats for a pending demo checkout |
| `POST /api/contact` | Public (rate-limited) | Record a contact enquiry |
| `GET /api/admin/events` | Admin | List all events (including archived) |
| `POST /api/admin/events` | Admin | Create an event |
| `PUT /api/admin/events/:id` | Admin | Edit an event safely |
| `DELETE /api/admin/events/:id` | Admin | Soft-delete an event (preserves bookings) |
| `GET /api/admin/registrations` | Admin | Search/filter bookings, events, and summary counts |
| `POST /api/admin/registrations/:id/cancel` | Admin | Cancel a booking and start simulated refund when eligible |
| `POST /api/admin/registrations/:id/refund/advance` | Admin | Advance a demo refund status |
| `GET /api/admin/payments` | Admin | Payment history with transaction IDs and refund statuses |

---

## Tests, Linting & Build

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
