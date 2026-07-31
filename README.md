# Event Creation & Booking System — Backend API

A production-ready REST API for creating events and booking seats, built with
**Node.js, Express, and MongoDB (Mongoose)**. Includes JWT auth, role-based
access control, atomic overbooking prevention, request validation, structured
logging, security hardening, and an admin dashboard.

---

## Table of Contents
1. [Features](#features)
2. [Tech Stack](#tech-stack)
3. [Project Structure](#project-structure)
4. [Getting Started](#getting-started)
5. [Environment Variables](#environment-variables)
6. [Seeding the Admin](#seeding-the-admin)
7. [Response Format](#response-format)
8. [API Reference](#api-reference)
9. [Overbooking Prevention](#overbooking-prevention)
10. [Testing with curl](#testing-with-curl)

---

## Features
- JWT authentication (register / login / profile)
- Role-based access control: `user` vs `admin`
- Event CRUD (admin), public listing with pagination, filters & search
- Seat booking with **atomic overbooking prevention** (transactions when a
  replica set is available, atomic conditional `$inc` otherwise)
- Booking cancellation that releases seats back to the event
- Admin panel: all events with stats, all bookings, all users, activate/deactivate
  users, and a dashboard stats endpoint (revenue, occupancy %, etc.)
- Centralized validation (Zod) and a consistent error handler
- Security: Helmet, CORS, rate limiting, NoSQL-injection sanitization, bcrypt
- Winston logging (console + rotating error/combined files)
- Graceful shutdown on SIGINT/SIGTERM

---

## Tech Stack
Node.js · Express.js · MongoDB · Mongoose · JWT (jsonwebtoken) · bcryptjs · Zod ·
Winston · Helmet · cors · express-rate-limit · express-mongo-sanitize · dotenv

---

## Project Structure
```
src/
  config/        env.js, db.js, logger.js
  models/        User.js, Event.js, Booking.js
  controllers/   authController, eventController, bookingController, adminController
  routes/        authRoutes, eventRoutes, bookingRoutes, adminRoutes
  middlewares/   authMiddleware (protect + restrictTo), validate, errorHandler
  validators/    authValidator, eventValidator, bookingValidator, adminValidator
  utils/         ApiError, ApiResponse, generateToken, asyncHandler,
                 buildPagination, seedAdmin
  app.js         Express app factory (middleware + routes + error handling)
  server.js      Entrypoint (DB connect, listen, graceful shutdown)
```

---

## Getting Started

### Prerequisites
- Node.js >= 18
- MongoDB (local or Atlas). Booking uses transactions when available; on a
  single-node local Mongo the app automatically falls back to atomic updates.

### Install & run
```bash
# 1. install dependencies
npm install

# 2. create your env file
cp .env.example .env
#    then edit .env — at minimum set JWT_SECRET and MONGO_URI

# 3. seed the default admin user
npm run seed:admin

# 4. start
npm run dev      # development (nodemon)
npm start        # production
```
The server listens on `http://localhost:5000` by default. Health check: `GET /health`.

---

## Environment Variables

| Variable | Description | Example |
|---|---|---|
| `NODE_ENV` | Runtime mode | `development` / `production` |
| `PORT` | HTTP port | `5000` |
| `MONGO_URI` | MongoDB connection string | `mongodb://127.0.0.1:27017/event_booking` |
| `JWT_SECRET` | Secret used to sign JWTs (**required**) | a long random string |
| `JWT_EXPIRES_IN` | Token lifetime | `7d`, `1h`, `3600` |
| `CORS_ORIGIN` | Allowed origin(s), comma-separated, or `*` | `http://localhost:3000` |
| `RATE_LIMIT_WINDOW_MS` | Auth rate-limit window (ms) | `900000` |
| `RATE_LIMIT_MAX` | Max auth requests per window | `20` |
| `BCRYPT_SALT_ROUNDS` | bcrypt cost factor (>= 10) | `12` |
| `ADMIN_NAME` | Default admin name (seed) | `Super Admin` |
| `ADMIN_EMAIL` | Default admin email (seed) | `admin@example.com` |
| `ADMIN_PASSWORD` | Default admin password (seed) | `Admin@12345` |
| `LOG_LEVEL` | Winston log level | `info` |

No secrets are hardcoded — everything comes from `.env`.

---

## Seeding the Admin
```bash
npm run seed:admin
```
Creates (or upgrades) a user with `role: admin` from the `ADMIN_*` env vars.
The script is idempotent.

---

## Response Format

**Success**
```json
{ "success": true, "message": "…", "data": { }, "meta": { } }
```
`data` and `meta` (pagination) are included where relevant.

**Error**
```json
{ "success": false, "message": "…", "details": [ ] }
```
`details` is included for validation errors and duplicate keys. Mongoose
`CastError`, `ValidationError`, and duplicate-key (`11000`) errors are all
normalized to this shape.

**Pagination meta**
```json
{ "page": 1, "limit": 10, "total": 42, "totalPages": 5,
  "hasNextPage": true, "hasPrevPage": false }
```
List endpoints accept `?page=`, `?limit=` (max 100), and `?sort=` (e.g.
`sort=-startsAt,price`).

---

## API Reference

Base URL: `http://localhost:5000/api`
Protected routes require header: `Authorization: Bearer <token>`

### Auth

#### `POST /api/auth/register` (public)
Request:
```json
{ "name": "Jane Doe", "email": "jane@example.com", "password": "secret123" }
```
Response `201`:
```json
{
  "success": true,
  "message": "Registration successful",
  "data": {
    "user": { "id": "665…", "name": "Jane Doe", "email": "jane@example.com", "role": "user", "isActive": true },
    "token": "eyJhbGciOi…"
  }
}
```

#### `POST /api/auth/login` (public)
Request:
```json
{ "email": "jane@example.com", "password": "secret123" }
```
Response `200`: same shape as register (`user` + `token`).

#### `GET /api/auth/me` (protected)
Response `200`:
```json
{ "success": true, "message": "Profile fetched", "data": { "user": { "id": "665…", "role": "user" } } }
```

---

### Events

#### `POST /api/events` (admin)
Request:
```json
{
  "title": "Tech Conference 2026",
  "description": "A full day of talks and workshops.",
  "category": "conference",
  "venue": "Grand Hall",
  "startsAt": "2026-09-01T09:00:00.000Z",
  "endsAt": "2026-09-01T18:00:00.000Z",
  "totalSeats": 200,
  "price": 49.99,
  "status": "upcoming"
}
```
Response `201`: `{ "success": true, "message": "Event created", "data": { "event": { …, "availableSeats": 200 } } }`

#### `GET /api/events` (public)
Query params: `page`, `limit`, `sort`, `category`, `status`, `search` (title),
`from`, `to` (ISO dates, filter on `startsAt`).
Example: `/api/events?category=conference&status=upcoming&search=tech&page=1&limit=10`
Response `200`: `{ "success": true, "message": "Events fetched", "data": { "events": [ … ] }, "meta": { … } }`

#### `GET /api/events/:id` (public)
Response `200`: single event including `availableSeats` and populated `createdBy`.

#### `PATCH /api/events/:id` (admin)
Request (any subset of event fields):
```json
{ "price": 59.99, "status": "ongoing" }
```
Response `200`: updated event. `totalSeats` cannot be reduced below `bookedSeats`.

#### `DELETE /api/events/:id` (admin)
If the event has bookings it is marked `cancelled` (history preserved);
otherwise it is hard-deleted.
Response `200`.

---

### Bookings

#### `POST /api/bookings` (user)
Request:
```json
{ "event": "665f1a…", "seats": 2 }
```
`totalPrice = event.price * seats`. Overbooking is prevented atomically.
Response `201`:
```json
{
  "success": true,
  "message": "Booking confirmed",
  "data": { "booking": { "id": "…", "event": { "title": "Tech Conference 2026" }, "seats": 2, "totalPrice": 99.98, "status": "confirmed" } }
}
```
Errors: `404` event not found, `400` event not bookable, `409` not enough seats.

#### `GET /api/bookings/my` (user)
Paginated list of the caller's bookings with populated event.

#### `GET /api/bookings/:id` (owner or admin)
Response `200`: single booking. `403` if you are neither the owner nor an admin.

#### `PATCH /api/bookings/:id/cancel` (owner or admin)
Cancels the booking and releases its seats back to the event.
Response `200`. `400` if already cancelled.

---

### Admin (admin only)

#### `GET /api/admin/events`
All events, each with a `stats` object: `confirmedBookings`, `seatsBooked`,
`revenue`, `occupancyPct`.

#### `GET /api/admin/bookings`
All bookings across users/events. Filters: `event`, `user`, `status`. Paginated.

#### `GET /api/admin/users`
All registered users. Paginated.

#### `PATCH /api/admin/users/:id/status`
Request:
```json
{ "isActive": false }
```
Activates/deactivates a user. An admin cannot deactivate their own account.

#### `GET /api/admin/stats`
Dashboard summary:
```json
{
  "success": true,
  "message": "Dashboard stats",
  "data": {
    "totals": { "events": 12, "users": 340, "bookings": 890, "confirmedBookings": 812, "cancelledBookings": 78, "revenue": 40567.5, "seatsBooked": 1520 },
    "seats": { "totalSeats": 4000, "bookedSeats": 1520, "availableSeats": 2480, "occupancyPct": 38 },
    "eventsByStatus": { "upcoming": 6, "ongoing": 2, "completed": 3, "cancelled": 1 }
  }
}
```

---

## Overbooking Prevention

The critical section is *"reserve N seats if and only if N seats remain."* It is
implemented as a single **atomic** `findOneAndUpdate`:

```js
Event.findOneAndUpdate(
  { _id, status: { $in: ['upcoming', 'ongoing'] },
    $expr: { $lte: [ { $add: ['$bookedSeats', seats] }, '$totalSeats' ] } },
  { $inc: { bookedSeats: seats } },
  { new: true }
)
```

Because the check-and-increment happens in one atomic MongoDB operation, two
concurrent requests can never both succeed past capacity. When the deployment is
a **replica set**, the event update and the booking insert are additionally
wrapped in a **transaction** so both writes commit together (or roll back
together). On a single-node Mongo the app detects the lack of transaction
support and uses the atomic update with a compensating action if the booking
insert fails. Cancellation releases seats with a guarded `$inc` so `bookedSeats`
never goes negative.

---

## Testing with curl

```bash
# Register
curl -X POST http://localhost:5000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"name":"Jane","email":"jane@example.com","password":"secret123"}'

# Login (capture the token)
TOKEN=$(curl -s -X POST http://localhost:5000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com","password":"Admin@12345"}' \
  | node -pe 'JSON.parse(require("fs").readFileSync(0)).data.token')

# Create an event (admin token)
curl -X POST http://localhost:5000/api/events \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"title":"Tech Conf","description":"All-day event","category":"conference","venue":"Hall A","startsAt":"2026-09-01T09:00:00Z","endsAt":"2026-09-01T18:00:00Z","totalSeats":100,"price":25}'

# List events
curl "http://localhost:5000/api/events?status=upcoming&page=1&limit=10"

# Book seats
curl -X POST http://localhost:5000/api/bookings \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"event":"<EVENT_ID>","seats":2}'

# Admin dashboard stats
curl http://localhost:5000/api/admin/stats -H "Authorization: Bearer $TOKEN"
```

A ready-to-import **Postman collection** is included: `postman_collection.json`.
It uses collection variables `{{baseUrl}}` and `{{token}}`; the login request
auto-saves the token via a test script.

---

## License
MIT

---

## Web UI (Handlebars views)

In addition to the JSON API, the server renders an animated web interface with
**express-handlebars** (server-side rendered). Start the app and open
`http://localhost:5000`.

| Route | Access | Description |
|---|---|---|
| `GET /events` | Public | Animated event grid with search + category/status filters and pagination |
| `GET /events/:id` | Public | Event detail with live seat-availability bar and a booking form (live total) |
| `GET /login`, `POST /login` | Public | Log in (stores JWT in an httpOnly cookie) |
| `GET /register`, `POST /register` | Public | Create an account |
| `POST /logout` | — | Clears the auth cookie |
| `POST /events/:id/book` | User | Atomic seat booking from the detail page |
| `GET /bookings` | User | My bookings table with cancel action |
| `POST /bookings/:id/cancel` | User | Cancel a booking (releases seats) |
| `GET /admin` | Admin | Dashboard: count-up stat cards, occupancy gauge, status bars, recent events/bookings/users |

**How it works**
- Views live in `src/views/` (`layouts/`, `partials/`, and one folder per section);
  static CSS/JS in `src/public/` served under `/static`.
- Web auth is cookie-based (httpOnly JWT) via `middlewares/webAuth.js`, separate
  from the `Authorization: Bearer` header used by the API.
- Animations are CSS-driven (aurora background, staggered card/row entrances,
  seat/occupancy bars, hover spotlight, button pulse) with a small vanilla-JS
  file for scroll-reveal, number count-up, and the live booking total. All
  animation respects `prefers-reduced-motion`.
- To see the dashboard, log in with the seeded admin (`npm run seed:admin`).

---

## Event images (upload)

Admins can attach an image when creating or editing an event.

- Uploads are handled by **multer** (`src/middlewares/upload.js`): JPG/PNG/WEBP/GIF, max 3 MB.
- Files are stored on disk under `src/public/uploads/` and served at `/static/uploads/<file>`.
- The image field is optional; events without one show an animated gradient placeholder.
- On the event form, editing without choosing a new file keeps the existing image.
- For production, swap the disk storage for object storage (S3/GCS) in `upload.js`.

---

## Payments, tickets & profile

### Razorpay checkout
Paid events go through Razorpay Checkout.

- Set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` in `.env` (test keys from the Razorpay dashboard, Test Mode).
- If keys are **absent**, the app runs in **free/mock mode**: bookings confirm immediately without payment (great for local dev). Free events (price 0) always skip payment.
- Flow: `POST /events/:id/book` reserves seats atomically, creates a Razorpay order + a `pending` booking, and renders the checkout page → on success the signature is verified server-side (`POST /bookings/verify`) and the booking becomes `confirmed` → dismissing checkout releases the held seats.
- Cancelling a paid booking issues an automatic **refund** via Razorpay and marks it `refunded`.

### QR + PDF tickets
- After booking you land on a **confirmation page** with a QR code and details.
- `GET /bookings/:id/confirmation` — confirmation view (owner/admin).
- `GET /bookings/:id/ticket.pdf` — downloadable PDF e-ticket (pdfkit) with an embedded QR.
- `GET /verify/:id` — public gate-scan page the QR points to; shows whether the ticket is valid.

### Profile
- `GET /profile` — account details + booking stats.
- `POST /profile/password` — change password (verifies current password).
- `POST /profile/avatar` — upload a profile photo (shown in the navbar).

New env vars: `APP_BASE_URL`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_CURRENCY`.
