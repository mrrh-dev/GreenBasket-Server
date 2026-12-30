<div align="center">

<h1 align="center">
  <img src="public/favicon.svg" alt="GreenBasket logo" width="48" height="48" align="text-center" />
  GreenBasket
</h1>

A full-stack grocery store platform for browsing products, managing stores and inventory, and placing orders — with secure authentication, online payments, and an AI shopping assistant.

Built with **Next.js** on the front end, **BetterAuth** for authentication, and an **Express + MongoDB** API on the back end.

---

## ✨ Features

### Customer

- Browse products by category with search, filtering, and detailed product pages
- Cart management and checkout with **Stripe** card payments or **Cash on Delivery**
- Order history, order status tracking, and cancellation of eligible orders
- Profile management, password reset via email, and Google sign-in
- AI shopping assistant for product recommendations and questions

### Store Manager

- Manage assigned store details and product catalog (create, edit, upload images)
- View and update order status for their store
- Track store sales and order statistics

### Admin

- Dashboard with platform-wide statistics (users, stores, products, orders, revenue)
- Manage users, assign roles, activate or deactivate accounts
- Create stores and assign managers
- Manage categories, products, and view transactions

### Platform

- Role-based access control (`customer`, `manager`, `admin`)
- Email/password and Google OAuth authentication
- Short-lived JWT access tokens verified with JWKS (EdDSA)
- Image uploads via ImgBB
- Rate limiting on authentication endpoints
- Responsive, modern UI with Tailwind CSS and Motion animations
- Data visualization with Recharts

---

## 🧱 Tech Stack

| Layer              | Technology                                                                              |
| ------------------ | --------------------------------------------------------------------------------------- |
| **Frontend**       | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, Motion, Lucide, Recharts |
| **Authentication** | BetterAuth (email/password, Google OAuth, JWT plugin, email verification/reset)         |
| **Backend**        | Node.js, Express 5, TypeScript, Zod validation                                          |
| **Database**       | MongoDB with Mongoose (API) and the official MongoDB driver (BetterAuth)                |
| **Payments**       | Stripe Checkout & webhooks                                                              |
| **Integrations**   | Google Gemini (AI assistant), ImgBB (image hosting), Nodemailer (email)                 |
| **Deployment**     | Vercel (client and API)                                                                 |

---

## 🏗️ Architecture

```text
┌─────────────────────┐        /api/auth/*        ┌──────────────────────────┐
│      Browser        │ ────────────────────────► │   Next.js (BetterAuth)   │
│  React / Next.js    │ ◄──────────────────────── │  sessions, JWT, emails   │
└─────────┬───────────┘                           └────────────┬─────────────┘
          │  /api/* (proxied via Next.js rewrite)               │
          ▼                                                     │
┌─────────────────────┐       Bearer JWT (JWKS verify)       ┌──▼───────────────────┐
│   Express REST API  │ ───────────────────────────────────► │      MongoDB         │
│  orders, catalog,   │                                     │  user/account/       │
│  stores, payments   │ ◄────────────────────────────────── │  carts/orders/stores │
└────┬───────────┬────┘                                     └──────────────────────┘
     │           │
     ▼           ▼
┌─────────┐ ┌──────────┐
│ Stripe  │ │ Gemini / │
│ webhook │ │  ImgBB   │
└─────────┘ └──────────┘
```

- The **Next.js app** handles BetterAuth (`/api/auth/*`) and proxies every other `/api/*` request to the Express API using `API_URL`.
- After sign-in, the client requests a short-lived JWT from `/api/auth/token` and sends it as `Authorization: Bearer <token>` to the API.
- The Express API verifies tokens against BetterAuth's JWKS endpoint (`${BETTER_AUTH_URL}/api/auth/jwks`) and always reads the user's current role and active status from the database.
- BetterAuth stores users in the `user` collection and credentials in `account`; the Express API shares the same database.

---

## 📁 Project Structure

```text
GreenBasket/
├── client/                       # Next.js front end + BetterAuth
│   ├── src/
│   │   ├── app/                  # App Router pages, layouts, /api/auth route
│   │   ├── components/           # Reusable UI components
│   │   ├── context/              # Auth and cart contexts
│   │   ├── hooks/                # Custom React hooks
│   │   ├── layouts/              # Page layouts
│   │   ├── lib/                  # auth.ts, auth-client.ts, api.ts, validation, format
│   │   ├── views/                # Pages by domain (admin, customer, auth, etc.)
│   │   └── types.ts
│   ├── next.config.ts            # /api/* rewrite to the Express API
│   └── .env                      # Client environment variables
│
└── server/                       # Express REST API
    ├── api/
    │   └── index.ts              # Vercel serverless entry (exports Express app)
    ├── src/
    │   ├── app.ts                # Express app, routes, middleware
    │   ├── server.ts             # Local server entry
    │   ├── config/db.ts          # MongoDB connection (cached)
    │   ├── middleware/           # auth (JWT/JWKS), error handler
    │   ├── models/               # Mongoose models (User, Store, Product, Cart, Order, ...)
    │   ├── routes/               # admin, manager, customer, catalog, payments, profile, assets
    │   ├── services/             # business logic (orders, cart, payments, stripe, stats, assistant)
    │   └── utils/                # HTTP helpers, pricing
    ├── vercel.json               # Catch-all rewrite to /api
    └── .env                      # Server environment variables
```

---

## 🚀 Getting Started

### Prerequisites

- **Node.js 20+**
- **MongoDB** (local or MongoDB Atlas)
- **Stripe** account (test mode is fine)
- Optional: Google Cloud OAuth client, Google AI Studio (Gemini) API key, ImgBB API key, SMTP credentials
- **Stripe CLI** for local webhook testing

### 1. Clone the repository

```bash
git clone <repository-url>
cd GreenBasket
```

### 2. Set up the API (`server`)

```bash
cd server
npm install
cp .env.example .env     # if present, otherwise create .env
# fill in the values from the table below
npm run dev              # http://localhost:5000
```

### 3. Set up the website (`client`)

In a second terminal:

```bash
cd client
npm install
cp .env.example .env     # if present, otherwise create .env
# fill in the values from the table below
npm run dev              # http://localhost:3000
```

The website runs on **http://localhost:3000** and proxies `/api/*` to the API (except `/api/auth/*`, handled by Next.js).

### 4. Local Stripe webhooks

```bash
stripe listen --forward-to localhost:5000/api/payments/webhook
```

Use the printed `whsec_...` value as `STRIPE_WEBHOOK_SECRET` in `server/.env`.

---

## 🔐 Environment Variables

### `server/.env`

| Variable                        | Description                                                                            |
| ------------------------------- | -------------------------------------------------------------------------------------- |
| `MONGODB_URI`                   | MongoDB Atlas (or local) connection string                                             |
| `MONGODB_DB`                    | Database name; defaults to `grocerybasket` (must match the client)                     |
| `CLIENT_URL`                    | Website URL, `http://localhost:3000` locally                                           |
| `SERVER_URL`                    | Optional: base URL for Stripe success/cancel redirects (defaults to `BETTER_AUTH_URL`) |
| `BETTER_AUTH_URL`               | URL where the Next.js app runs (JWT issuer and JWKS host)                              |
| `BETTER_AUTH_SECRET`            | Same value as `client/.env`                                                            |
| `STRIPE_SECRET_KEY`             | Stripe secret key                                                                      |
| `STRIPE_WEBHOOK_SECRET`         | Stripe webhook signing secret                                                          |
| `GEMINI_API_KEY`                | Google AI Studio API key (AI assistant)                                                |
| `GEMINI_MODEL`                  | Optional: Gemini model name                                                            |
| `IMGBB_API_KEY`                 | ImgBB API key for image uploads                                                        |
| `DELIVERY_CHARGE`               | Fixed delivery fee                                                                     |
| `FREE_DELIVERY_MIN`             | Order subtotal for free delivery                                                       |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Admin account configuration (password 8+ characters)                                   |

### `client/.env`

> Server-side only — never exposed to the browser.

| Variable                                           | Description                                                              |
| -------------------------------------------------- | ------------------------------------------------------------------------ |
| `MONGODB_URI`                                      | Same database as the API                                                 |
| `MONGODB_DB`                                       | Same database name as the API                                            |
| `BETTER_AUTH_URL`                                  | Public URL of the site, `http://localhost:3000` locally                  |
| `BETTER_AUTH_SECRET`                               | At least 32 random characters; must match `server/.env`                  |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`         | Google OAuth credentials (leave blank to hide Google sign-in)            |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | SMTP settings for password reset emails (Gmail requires an app password) |
| `API_URL`                                          | Express API base URL, `http://localhost:5000` locally                    |

### Google OAuth

In Google Cloud Console, add to your OAuth web client:

- **Authorised redirect URI:** `http://localhost:3000/api/auth/callback/google`
  (and `https://<site>/api/auth/callback/google` in production)
- **Authorised JavaScript origin:** `http://localhost:3000`
  (and `https://<site>` in production)

---

## 🌐 Deployment

### 1. Website + BetterAuth (Vercel)

- Root directory: `client`
- Framework preset: **Next.js**
- Build command: `npm run build`
- Set every variable from `client/.env` in the Vercel project, with:
  - `BETTER_AUTH_URL` = your deployed site URL (no trailing slash)
  - `API_URL` = your deployed API URL
  - the same `MONGODB_URI`, `MONGODB_DB`, and `BETTER_AUTH_SECRET` as the API

### 2. API (Vercel serverless)

The repository includes `server/api/index.ts` and `server/vercel.json` so the Express app runs as a Vercel function.

- Root directory: `server`
- Framework preset: **Other**
- Set every variable from `server/.env` in the Vercel project, with:
  - `BETTER_AUTH_URL` = your deployed site URL
  - `CLIENT_URL` = your deployed site URL
  - `NODE_ENV=production`

> **Important:** Vercel environment variable changes only apply to _new_ deployments — redeploy after updating them.

### 3. Google OAuth

Add the production redirect URI and JavaScript origin to your Google OAuth client.

### 4. Stripe webhook

Add `https://<api-host>/api/payments/webhook` in the Stripe dashboard with these events:

- `checkout.session.completed`
- `checkout.session.expired`
- `checkout.session.async_payment_succeeded`
- `checkout.session.async_payment_failed`

Store the signing secret as `STRIPE_WEBHOOK_SECRET` on the API project.

### 5. First use

1. Sign in with the admin account.
2. Register a second account as **Store manager**.
3. As admin, open **Stores**, create a store, and assign the manager.
4. As the manager, add products.
5. Register a customer and place an order.

> Free hosting tiers may sleep when idle, making the first request slow or time out.

---

## 🛠️ API Overview

All API routes are prefixed with `/api`.

| Route group       | Purpose                                                        |
| ----------------- | -------------------------------------------------------------- |
| `/api/health`     | Health check (`{ "ok": true }`)                                |
| `/api/auth/*`     | BetterAuth endpoints (handled by Next.js, not Express)         |
| `/api` (catalog)  | Public catalog: products, categories, stores, product details  |
| `/api` (customer) | Cart, checkout, customer orders                                |
| `/api/me`         | Authenticated user profile                                     |
| `/api/admin`      | Admin stats, users, stores, categories, products, transactions |
| `/api/manager`    | Manager store, products, orders, and stats                     |
| `/api/payments`   | Stripe checkout sessions, webhooks, payment status             |
| `/api/assets`     | Image upload (ImgBB)                                           |
| `/api/assistant`  | AI shopping assistant                                          |

API authentication uses `Authorization: Bearer <token>`, where the token is a short-lived JWT obtained from `/api/auth/token`.

---

## 🧪 Testing Checklist

- [ ] Register as customer and manager; sign in with email/password and Google
- [ ] Forgot/reset password email works
- [ ] Reload a private page while signed in; profile updates persist
- [ ] Deactivated accounts are signed out and cannot sign in again
- [ ] Card payment with `4242 4242 4242 4242`; cancellation from Stripe checkout
- [ ] Cash-on-delivery order through to Delivered; admin revenue updates
- [ ] Cancel a paid order and confirm the refund in Stripe
- [ ] Manager can only manage their assigned store
- [ ] Admin can create stores, assign managers, and manage categories

---

## 🩺 Troubleshooting

| Problem                                                                  | Cause / Fix                                                                                                                                                     |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **404 NOT_FOUND** on the API deployment                                  | `vercel.json` must use the catch-all rewrite to `/api` and the entry must be `server/api/index.ts` with a default export.                                       |
| **500 FUNCTION_INVOCATION_FAILED** — "default export must be a function" | `src/app.ts` must export the Express app as default (`export default app`).                                                                                     |
| **Invalid origin** on sign-in or register                                | `BETTER_AUTH_URL` on the client must exactly match the deployed site origin (e.g. `https://your-site.vercel.app`), not `localhost`. Redeploy after changing it. |
| API calls hitting localhost in production                                | `API_URL` on the client still points to `http://localhost:5000`. Set it to the deployed API URL and redeploy.                                                   |
| Stripe webhooks failing                                                  | Verify the webhook URL, events, and `STRIPE_WEBHOOK_SECRET`; ensure the raw request body is preserved for the webhook route.                                    |
| First request slow or timing out                                         | Serverless/Free-tier cold start — wake the API or use an always-on plan.                                                                                        |

---

## 🤝 Contributing

1. Create a feature branch from `main`.
2. Follow the existing code style and naming conventions.
3. Test your changes locally before opening a pull request.
4. Keep secrets and `.env` files out of version control.

---

## 📄 License

This project is provided for educational and personal use.
