# Ilhamat Tailors & Fabrics — Tailoring Customer Manager

A private, single-owner customer and measurement-record management application built with Vanilla HTML, CSS and JavaScript. It uses Supabase Auth + PostgreSQL + Row Level Security (RLS) for application data and Cloudinary for customer photos. It is designed for deployment to Vercel as a static frontend with small serverless API routes.

## Release scope

This package is a branded and deployment-prepared refresh of the supplied customer-management application. It retains the existing working customer, measurement-field, settings and backup workflows while updating the business identity, local cache namespace, loading experience, accessibility and deployment hygiene.

**Order Management is not included in this release.** There are no order creation, order-item, payment, delivery-date, configurable order-status or order-status-history screens/tables in this package. Those require a separate database design and implementation phase. The existing nested customer measurement fields are not a versioned measurement-history system.

## Included features

- Login-only Admin interface; no public registration or staff-management UI.
- Customer create, edit, delete, search and date filtering.
- Customer profile information, serial number, notes and photo upload.
- Nested custom garment and measurement fields on customer records.
- Admin-managed garment and measurement dropdown options in Settings.
- Dashboard customer counts and recent customer records.
- JSON backup and PDF customer report export.
- Customer pagination, IndexedDB offline cache and pending mutation queue.
- Bangla/English interface preference, themes and font preference.
- Responsive interface with laptop/desktop layouts and mobile navigation.
- Branded startup/loading animation, reduced-motion support and visible busy states.
- Server-side Cloudinary upload signing; Cloudinary API Secret is not returned to the browser.
- Security headers in `vercel.json` and `.env.example` for environment setup.

## Project structure

```text
index.html                 Main app entry
customer.html              Same app entry with Customers view selected by default
style.css                  UI, responsive layout, loading states and themes
script.js                  Supabase client, customer workflows and preferences
logo.svg                   Ilhamat brand mark
api/config.js              Returns Supabase URL + publishable key only
api/cloudinary-sign.js     Authenticated server-side Cloudinary upload signature
api/cloudinary-check.js    Verifies Cloudinary key/secret pair without exposing it
lib/verify-owner.js        Verifies active Owner session
 tests/                    Node built-in tests
.env.example               Environment variable names only; no credentials
.gitignore                 Excludes local secrets and deployment folders
vercel.json                Security response headers
robots.txt                 Blocks search-engine indexing
VERSION                    Package version
```

## Important database prerequisite

The supplied ZIP did **not** contain the SQL schema (the database schema is not included in this source package) or the migration files referenced by its original README (`supabase/schema.sql`, `004_single_admin_only.sql` and `005_measurement_dropdown_options.sql`). Therefore this package deliberately does not invent or include a database schema or claim that the new Supabase project is ready.

Before production use, prepare and review a fresh SQL migration for the new Supabase project. It must match the actual queries in `script.js` and provide at minimum the expected `shops`, `profiles`, `customers`, `shop_settings` and `shop_field_options` structures, required constraints/triggers, and correctly scoped RLS policies. The new project must also have its first Owner provisioned deliberately. Do not enable public sign-up as a workaround.

The application expects these database behaviours:

- A signed-in user must have an active `owner` profile associated with a shop.
- Customer records and shop settings must be restricted to that shop's active Owner.
- `shop_field_options` must support the `garment` and `measurement` option groups used by Settings.
- Customer records must support the fields queried/updated by `script.js`, including `custom_fields`, serial number and photo metadata.

Do not deploy for real customer use until the schema, Auth configuration and RLS policies have been implemented and tested against the new project.

## Local development

1. Copy `.env.example` to `.env.local`.
2. Fill in the new Supabase and Cloudinary values locally.
3. Run `vercel dev` after installing the Vercel CLI, or deploy through the Vercel Git integration.
4. Do not commit `.env.local` or any real keys.

## Vercel deployment

This is a plain HTML/CSS/JS project with serverless API routes under `/api`. No React, Next.js, package installation or frontend build command is required.

Recommended Vercel settings:

- Framework Preset: `Other`
- Root Directory: `./`
- Build Command: empty
- Install Command: empty
- Output Directory: `.`

Environment Variables:

| Name | Purpose | Exposure |
|---|---|---|
| `SUPABASE_URL` | Supabase project URL | Returned by `/api/config` |
| `SUPABASE_PUBLISHABLE_KEY` | Supabase browser connection and session verification | Publishable key only |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary account identifier | Server configuration |
| `CLOUDINARY_API_KEY` | Cloudinary upload signing | Server configuration; signing response includes key as required by Cloudinary |
| `CLOUDINARY_API_SECRET` | Creates upload signature | Server-only secret |
| `CLOUDINARY_UPLOAD_FOLDER` | Cloudinary folder root | `ilhamat-tailors` |

Never put Supabase Secret/Service Role keys or the Cloudinary API Secret in HTML, browser JavaScript, GitHub or any `NEXT_PUBLIC_` variable. The app does not require a Supabase secret key in its current design.

After deployment, set Supabase Authentication → URL Configuration to the exact Vercel production URL and its redirect allow-list. In Authentication → Sign In / Providers → Email, keep Email enabled and disable public user sign-up after the first Owner has been provisioned.

## GitHub upload

Extract the ZIP and upload its **contents** to the root of the empty repository (do not upload the ZIP as a single file). Include `.env.example`; never include `.env.local` or real credentials. Keep the repository Private because this is business software handling customer information.

## Verification

Run:

```bash
node --check script.js
node --check api/config.js
node --check api/cloudinary-sign.js
node --check api/cloudinary-check.js
node --check lib/verify-owner.js
node --test tests/*.test.js
```

Passing these tests verifies source structure and selected API security behaviour; it does not replace integration testing against the new Supabase database.
