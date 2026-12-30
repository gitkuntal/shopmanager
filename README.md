# JewelLedger — Shop Manager

A responsive jewellery-shop management application built with React,
TypeScript, Vite and a Node.js API. MySQL stores shops, accounts, customers,
staff, products, location-specific metal rates, invoices, payments and
follow-ups.

## Run locally

```sh
npm install
npm run dev
```

Set the local MySQL and superadmin credentials in `.env` (see `.env.example`).
For a fresh setup, copy `.env.example` to `.env` and replace its placeholder
values; never commit `.env`.
The API initializes the application tables and creates the configured
superadmin account on first start. `npm run dev` starts the API on port 3001
and Vite on port 5173. Create a production build with `npm run build`; `npm start`
serves that build and the API.

## Login URLs

- Superadmin portal: <http://localhost:5173/superadmin/login>
- Shop-admin portal: <http://localhost:5173/shop-admin/login>

Use the same paths on the production server's origin (for example,
`https://your-domain/superadmin/login` and
`https://your-domain/shop-admin/login`). Each URL has its own role-specific
login page; the server verifies the account role and shop-admin assignment.

## Included workflows

- Create and edit shops, assign one shop-admin account per shop, and enable or
  disable shops. Shops, customers, and staff have a first-class, optional
  six-digit Indian PIN code field.
- Upload a PNG, JPEG, or WebP shop logo up to 2 MB from shop settings. The logo
  appears in the shop-admin portal and printed tax invoices.
- Configure customer, staff and billing fields per shop.
- Sign in to separate superadmin and shop-admin portals; shop-admin access is
  restricted to its assigned shop.
- Search and maintain customer and staff records.
- Import up to 500 customers or products per CSV batch using downloadable
  templates. Customer templates include the optional `pinCode` column. Imports
  are validated and saved atomically; custom-attribute columns can be included
  by field key.
- Open a customer from the filtered directory to review profile details,
  purchase invoices, line items, payments and outstanding balances.
- Maintain a shop product catalogue with default weight in grams/milligrams,
  purity, HSN, making charges and GST.
- Store gold and silver rates by shop state and city, with source and live or
  manual status. The default free Gold-API.com integration uses
  `METAL_RATES_URL=https://api.gold-api.com/price` and needs no API key. It
  provides global INR spot quotes converted from troy ounces to grams, not
  city-specific retail rates or premiums; enter manual rates for local pricing.
  See [Gold-API.com docs](https://gold-api.com/docs) and
  [free-plan limits](https://gold-api.com/pricing). Other providers can use the
  generic response format `{ "rates": { "Gold": <INR/g>, "Silver": <INR/g> },
  "source": "..." }`; an optional key is sent as a Bearer token.
- Add and delete typed, shop-specific custom attributes. Adding applies a MySQL
  migration; deleting drops the corresponding column and saved values after
  confirmation.
- Generate and print invoices with per-item calculations, CGST, SGST and an
  amount-in-words total.
- Record full or partial invoice payments, track balances and payment methods,
  schedule customer follow-ups, and review payment history.

## Using the app

1. Start MySQL, configure `.env`, and run `npm run dev`.
2. Sign in to the **Superadmin portal** using `SUPERADMIN_USERNAME` and
   `SUPERADMIN_PASSWORD` from `.env`.
3. In **Shops**, add a shop, enter its state and city, set its shop-admin
   username and initial password, and configure its customer, staff and billing
   fields. The shop admin signs in separately to the shop-admin portal.
4. Use **Customers** and **Staff** to maintain records for the selected shop.
   In **Customers**, click a search result to see that customer's purchases and
   payment history. Use **Bulk import** to download a CSV template and import
   up to 500 validated customer rows.
5. In **Products & rates**, maintain product defaults and enter gold/silver
   INR-per-gram rates for the shop's location. Use **Bulk import** for product
   CSV files. Live refresh uses global spot benchmarks by default; manually
   enter rates when you need to include local premiums.
6. In **Tax invoices**, select a customer and add one or more line items. The
   server validates and calculates the invoice totals. Use the print preview
   for paper or PDF output.
7. In **Payments**, record payments, schedule follow-ups, review history and
   mark follow-ups complete. Paid status and balance are derived from payments.
8. In **Shop settings**, shop admins can upload or remove their shop logo;
   superadmins can also add or delete entity-specific custom attributes.
   Adding an attribute creates its MySQL column; deleting it permanently drops
   that column and its saved values after confirmation.

## Production readiness

Authentication uses hashed passwords, server-side authorization, shop-scoped
checks and HttpOnly session cookies. Use HTTPS in production, replace the local
root database account with a least-privilege MySQL account, protect and rotate
secrets, and configure secure backups and retention. `npm run backup` writes a
database dump under the ignored `backups/` directory and requires `mysqldump`
to be installed; protect backup files as sensitive business data. Audit events
are recorded for successful authenticated write operations. Verify metal-rate
provider terms, request quotas and suitability before relying on live rates.

Confirm GST rates and invoice compliance for each shop's jurisdiction before
production use. See [`claude.md`](./claude.md) for the data model and
production considerations.

For Azure cloud deployment, see the [Azure deployment plan](./azure-deployment.md).
The Azure GitHub Actions workflow runs tests and a production build on pull
requests and deploys commits merged to `main` using Azure OIDC.

####
Client ID	d8635f33-5de3-4c18-b648-f20a638f31b3
Service Principal Object ID	99948e5e-e016-440b-b131-f033555eba0a
Subscription ID	4fc067c7-62f5-4088-b313-7814599b75a4
AZURE_TENANT_ID = 8016bfeb-0c10-489c-9011-f0003a01c648
