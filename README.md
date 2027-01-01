# PIKO: Purchasing, Inventory & Kitchen Operation

Piko is a standalone, online-only F&B inventory management web app built for single-outlet cafe operations. It runs independently from your POS to handle purchasing, stock tracking, and kitchen usage.

## User Roles

Operations are split into three internal roles, keeping cost and valuation data isolated from floor staff:

| Role | Responsibilities |
| :--- | :--- |
| **Management** (`management`) | Manages master items and categories, opening balances, user accounts, final stock count approvals, valuation adjustments, and operational reports. |
| **Barista** (`barista`) | Logs manual usage (`NON_SALE_USAGE`, `WASTE`, `SALE_FALLBACK`), submits purchase requests, receives deliveries (without seeing prices or valuations), and performs physical stock counts. |
| **Purchaser** (`purchaser`) | Reviews purchase request line items and creates purchase orders. |

## Architecture & Security

* **Modular Monolith & BFF (`/api/v1/*`):** All reads and writes go through a single API Gateway at `src/app/api/v1/[...path]/route.ts`. It enforces `HttpOnly` cookie sessions (`SameSite=Strict`), `Origin` validation, strict payload allowlists, and UUID `Idempotency-Key` headers for write operations.
* **Database Security (Defense-in-Depth):** All tables live inside the `piko_private` schema with RLS enabled (default-deny for `anon` and `authenticated`). The app accesses data strictly through `SECURITY DEFINER` RPC functions that validate the acting user and strip cost columns at both the server and database layers.
* **Ledger & Valuation:** Stock movements are recorded in an append-only ledger using perpetual Weighted Average Cost (WAC). Quantities and monetary values are processed as decimal strings to avoid JavaScript floating-point precision issues.

## Tech Stack

* **Frontend:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, Radix UI / shadcn primitives
* **Backend & Auth:** PostgreSQL, Supabase (`Supabase Auth` + PostgreSQL RPC)
* **Utilities:** `pg`, JsBarcode, ZXing, Motion, Lucide Icons
* **Testing:** Node Test Runner (unit & integration), Playwright (browser)

## Project Structure

| Path | Description |
| :--- | :--- |
| `src/` | Next.js app source code (App Router, API Gateway, feature modules, and domain helpers). |
| `supabase/migrations/` | SQL migrations for schemas, `piko_private` tables, RLS policies, and RPC functions (`0001` to `0033`). |
| `scripts/` | Operational CLI scripts and Supabase verification tools (`cloud.mjs`, `users-create.mjs`, etc.). |
| `tests/` | Unit (`tests/unit/`), integration (`tests/integration/`), and Playwright browser tests (`tests/browser/`). |
| `deploy/vps/` | Sample VPS deployment configs (`nginx.conf.example`, `piko.service.example`, `web.env.example`). |

## Getting Started

1. Install dependencies:
   ```bash
   npm install
