# beche_daw_server

Backend API for Bechedaw, a community marketplace for pre-owned goods in Bangladesh.

## Purpose

This server handles auth verification, listings, orders, payments, reviews, seller applications, notifications, and the AI shopping assistant for the Bechedaw app.

## Live URL

- Live API: https://beche-daw-shahil-server.vercel.app
- Client app: https://beche-daw-shahil-client.vercel.app`n- Client repo: https://github.com/srpranto/beche_daw_client

## Key features

- JWT auth verification with Better Auth JWKS
- Role-based access for admin, seller, and buyer
- Listing browse API with search, filters, sorting, and pagination
- Seller application and admin approval flow
- Order flow with status updates
- Stripe Checkout, payment verification, and webhook handling
- Reviews, wishlist, and notifications
- Admin dashboard analytics and management endpoints
- PDF receipt generation
- AI shopping assistant endpoint

## Test credentials

| Role | Email | Password |
|---|---|---|
| Admin | admin@bechedaw.com | Admin123 |
| Seller | seller@bechedaw.com | Seller123 |
| Buyer | buyer@bechedaw.com | Buyer123 |

## npm packages used

- express
- cors
- helmet
- express-rate-limit
- mongodb
- jose
- zod
- stripe
- @google/genai
- pdfkit
- resend
- typescript
- tsx
- @types/node
- @types/express
- @types/cors
- @types/pdfkit

## Run locally

1. Install dependencies: `npm install`
2. Add your environment variables in `.env`
3. Start dev server: `npm run dev`

