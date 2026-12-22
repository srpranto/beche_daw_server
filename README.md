# Bechedaw.com API (beche_daw_server)

> The backend that powers Bechedaw — a trusted pre-owned marketplace for Bangladesh.

This server handles the behind-the-scenes work: checking who you are, serving listings, managing orders and payments, and supporting the buyer, seller, and admin flows.

## Live links

- Live API: https://beche-daw-shahil-server.vercel.app
- Health check: https://beche-daw-shahil-server.vercel.app/api/health
- Client app: https://beche-daw-shahil-client.vercel.app
- Client repo: https://github.com/srpranto/beche_daw_client

## Key features

- Better Auth JWT/JWKS verification with role-based access (admin, seller, buyer)
- Listings API with search, filters, sorting, and pagination
- Seller application and admin review flow
- Orders with status updates
- Stripe Checkout, payment confirmation, and webhook handling
- Reviews, wishlist, and notifications
- Admin endpoints for users, sellers, listings, categories, orders, transactions, and stats
- PDF receipt generation
- AI shopping assistant endpoint (Gemini)

## Test credentials

| Role | Email | Password |
|---|---|---|
| Admin | admin@bechedaw.com | Admin123 |
| Seller | seller@bechedaw.com | Seller123 |
| Buyer | buyer@bechedaw.com | Buyer123 |

## npm packages used

- `express`, `cors`, `helmet`, `express-rate-limit`
- `mongodb`, `jose`
- `zod`
- `stripe`
- `@google/genai`
- `pdfkit`, `resend`
- `typescript`, `tsx`
- `@types/node`, `@types/express`, `@types/cors`, `@types/pdfkit`
- `mongodb-memory-server` (dev)
