# QCU Events Management System

A full-stack university event management system built with Node.js, Express, SQLite, and vanilla HTML/CSS/JS.

---

## Quick Start

### 1. Install dependencies
```bash
cd qcu-events
npm install
```

### 2. Create the admin account
```bash
node seed.js
```
This prints:
```
Email:    admin@qcu.edu.ph
Password: admin1234
```
Change this password after first login.

### 3. Start the server
```bash
npm start
```
Open your browser at: **http://localhost:3000**

For development with auto-restart:
```bash
npm run dev
```

---

## Project Structure

```
qcu-events/
├── package.json
├── seed.js                     ← Run once to create the first admin
├── server/
│   ├── index.js                ← Express server (entry point)
│   ├── db.js                   ← SQLite database + table setup
│   └── routes/
│       ├── auth.js             ← POST /api/auth/login, /register, /logout, GET /me
│       ├── events.js           ← GET/POST /api/events, /register, /ticket, /pay, /attend
│       └── admin.js            ← GET/PATCH /api/admin/users, /events, /finance
├── db/
│   └── qcu_events.db           ← Auto-created SQLite file
└── public/
    ├── index.html              ← Home page
    ├── css/main.css            ← All shared styles
    ├── js/
    │   ├── app.js              ← API helper, toast(), formatters
    │   └── header.js           ← Shared nav bar
    └── pages/
        ├── login.html
        ├── register.html
        ├── events.html         ← Browse with category filters
        ├── event-detail.html   ← Register, pay, QR ticket
        ├── submit-event.html   ← Submit event for admin approval
        ├── profile.html        ← My registrations and tickets
        └── admin.html          ← Full admin dashboard
```

---

## API Reference

### Auth
| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/auth/register` | Create student account |
| POST | `/api/auth/login` | Login, returns session cookie |
| POST | `/api/auth/logout` | Clear session |
| GET  | `/api/auth/me` | Get current logged-in user |

### Events (public + students)
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET    | `/api/events` | List all approved events |
| GET    | `/api/events/:id` | Single event details |
| POST   | `/api/events` | Submit a new event (verified users only) |
| POST   | `/api/events/:id/register` | Register for an event |
| GET    | `/api/events/:id/ticket` | Get your QR ticket |
| POST   | `/api/events/:id/pay` | Record payment for ticketed event |
| PATCH  | `/api/events/:id/attend` | Mark attendance via ticket code (admin) |

### Admin
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET    | `/api/admin/users` | List all users |
| PATCH  | `/api/admin/users/:id/verify` | Approve or revoke user |
| PATCH  | `/api/admin/users/:id/role` | Change role (student / admin) |
| GET    | `/api/admin/events/pending` | List pending event submissions |
| PATCH  | `/api/admin/events/:id/status` | Approve or reject an event |
| GET    | `/api/admin/events/:id/registrations` | All registrations for an event |
| GET    | `/api/admin/events/:id/attendance` | Attendance summary + list |
| GET    | `/api/admin/finance` | Revenue summary across all ticketed events |
| GET    | `/api/admin/finance/:eventId` | Individual payment records |

---

## How Frontend Connects to Backend

The HTML pages make `fetch()` calls to `/api/...` routes. Because the frontend
is **served by the same Express server**, there are no CORS issues.

Example (from event-detail.html):
```js
// 1. Student clicks "Register"
const res = await fetch('/api/events/5/register', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({})
});
const data = await res.json();
// data = { ok: true, ticketCode: "AB12CD34EF56..." }

// 2. After payment, fetch the QR ticket
const ticket = await fetch('/api/events/5/ticket').then(r => r.json());
// ticket.qrImage = "data:image/png;base64,..." (render as <img>)
```

The session cookie is handled automatically by the browser — no tokens to manage.

---

## User Roles

| Role | Can do |
|------|--------|
| Unverified student | Browse events only |
| Verified student | Register, pay, get tickets, submit events |
| Admin | Everything above + verify users, approve events, scan attendance, view finance |

---

## Database Tables

- **users** — student accounts with roles and verification status
- **events** — event details with approval workflow
- **registrations** — links users to events, holds ticket code + attendance
- **payments** — individual payment records with method and reference number
