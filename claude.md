# Shop Manager Application

## Goal

Build a responsive shop-management application for jewellery retailers, with
separate superadmin and shop-admin portals. The superadmin manages multiple
shops; each shop administrator manages exactly one assigned shop.

## Roles and workflows

- **Superadmin:** create and edit shops, enable or disable them, and assign shop
  administrators. Maintain customer, staff, and billing field configuration for
  each shop, including adding and deleting custom attributes for supported
  entities.
- **Login portals:** provide separate superadmin and shop-admin login URLs at
  `/superadmin/login` and `/shop-admin/login`. Each login page accepts only its
  respective role; shop-admin sessions remain limited to the single assigned
  shop.
- **Shop admin:** sign in to the portal for their single assigned enabled shop,
  manage and search that shop's customers, view a customer's profile and
  purchase/payment transactions, bulk add customers and products, maintain
  product and rate details, create invoices, track payments and follow-ups,
  and print buyer copies.
- **Invoice:** include shop and customer details; invoice number and date; item
  description, purity, weight, rate, metal value, making and other charges,
  HSN/SAC code, CGST, SGST, total, payment history, remaining balance,
  follow-up history, and amount in words.

## Data model

- **Shop:** name, description, address, optional six-digit Indian PIN code,
  owner, phone, email, GSTIN, PAN, state, city, country, enabled state, and
  configurable customer/staff/billing fields. Allow an authorized shop user to
  upload a shop logo for the shop portal and printed tax invoices.
- **Custom attribute:** superadmin-defined attribute associated with a shop and
  entity, including its name, data type, and applicable validation rules.
  Attribute values are stored with the corresponding entity records. Deleting
  an attribute removes its database column and stored values after confirmation.
- **Shop admin:** one-to-one shop association, username, securely hashed
  password credential, contact details, and address. A shop admin may access
  and manage only their assigned shop.
- **Superadmin:** separate privileged account and portal for managing shops
  and assigning shop administrators.
- **Customer:** shop association, name, address, optional six-digit Indian PIN
  code, phone, email, PAN, GSTIN, and date of birth. PIN code is a first-class
  field rather than a custom attribute. Support validated bulk CSV import and a
  customer detail view with their purchase invoices, line items, payments,
  balances, and follow-ups.
- **Staff:** shop association, name, address, optional six-digit Indian PIN
  code, phone, email, role, joining date, and salary.
- **Product/line item:** metal type, item name, description, purity, weight
  entered in grams and milligrams and converted to grams for pricing, applicable
  metal rate, making charge percentage, other charge percentage, HSN/SAC code,
  and tax rates. Support validated bulk CSV import of shop products.
- **Metal rate:** gold and silver rates identified by metal, Indian state and
  city, effective date/time, and source or manual-entry status. Use the rate for
  the shop's location; do not assume one nationwide rate, since rates vary by
  state and city.
- **Invoice:** shop and customer snapshots, unique shop-scoped invoice number,
  date, line items, tax breakdown, grand total, payment records (date, amount,
  method, reference and note), and scheduled/completed follow-ups. Paid amount,
  balance, and Pending / Partially paid / Paid status are derived from payments.

## Implementation approach

Use Node.js for the application backend and MySQL as the persistent database
for shops, accounts, customers, products, metal rates, invoices, payments, and
follow-ups. Build on the existing project stack and conventions (currently
TypeScript with Vite); do not introduce Python/Flask or an unrelated framework.
Do not use browser storage as the source of truth. Provide distinct superadmin
and shop-admin portals, with server-side authentication, authorization, and
shop-scoped access checks on every shop-admin operation. Enforce that each
shop-admin account is assigned to only one shop.

Provide CSV templates and bulk customer/product imports. Preview and validate
rows before saving; reject invalid rows with row-specific errors and apply each
import atomically to the selected shop. Clicking a search result in the customer
directory opens that customer's details and shop-scoped purchase/payment
history.

Allow superadmins to add custom attributes to supported entities for a shop.
Adding an attribute must persist its definition and apply a safe MySQL schema
migration so the entity table can store its typed values. Validate attribute
names and data types, and preserve existing records when the schema changes.
Allow superadmins to delete a custom attribute with explicit confirmation;
remove its corresponding MySQL column and values from that entity.

Allow authorized shop users to upload a PNG, JPEG, or WebP shop logo up to 2 MB.
Validate its media type and file signature server-side, store it with the
shop's MySQL data, and display it in the shop-admin portal and printed tax
invoices. Shop admins may access only the logo for their assigned shop.

Persist invoice payment and follow-up histories with invoices, and derive paid
status and outstanding balances from recorded payments. Metal rates must be
specific to the applicable Indian state and city and identify whether they are
live or manually entered, with source and timestamp. Printing should produce a
clean tax invoice suitable for paper/PDF output.

## Production considerations

Use server-side session or token authentication and enforce role-based
authorization and shop-level tenant isolation in the Node.js backend. Passwords
must be securely hashed and never stored in browser storage. A production
deployment also needs audit history, database backups, and validated tax/invoice rules.
Live metal pricing needs a reliable provider capable of supplying rates for
the relevant state and city, currency conversion where applicable,
timestamp/source display, error handling, and any necessary server-side
credentials. GST rates and invoice compliance should be confirmed for the
shop's jurisdiction before production use.
