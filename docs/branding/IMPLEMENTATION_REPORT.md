# RM Hospital branding: implementation report

Branch `feature/rm-branding`. Status uses the project's classification.

Assets are from package **v2.0** ("refined vector identity"): v1 had auto-traced contours and detached stray pixels, v2 redraws the emblem as clean vector shapes. All 421 v1 paths and dimensions are preserved, so the replacement was a drop-in (checksums verified, 71 SVGs rescanned, runtime files re-copied and re-checked by eye at logo, footer and 512 px icon size).

## Architecture found

pnpm and Turborepo monorepo. Next.js 16 and React 19: `apps/website` (public) and `apps/portal` (PWA, staff and patient flows). Shared UI, locale and styles are in `packages/ui`. Supabase backs both apps (separate release lanes). EN and Hindi use a client-side language switch. Roles are patient, doctor, staff (reception, billing, nurse, content) and admin.

## Status by area

| Area                                            | Status                               | Notes |
| ----------------------------------------------- | ------------------------------------ | ----- |
| Asset audit, de-duplication, SVG safety scan    | COMPLETED AND VERIFIED               | 421 files reviewed; 71 SVGs scanned; duplicates removed |
| Runtime asset organisation                      | COMPLETED AND VERIFIED               | `public/branding/` per app; see `ASSET_MAPPING.md` |
| Central branding config                         | COMPLETED AND VERIFIED               | `packages/ui/brand.ts`; contact details are not defaulted |
| Website logo placement (header, footer)         | IMPLEMENTED, NOT FULLY VERIFIED      | Checked in a browser at 1440 px (website) and 390 px (portal login) only |
| Portal logo placement (login, sidebar)          | IMPLEMENTED, NOT FULLY VERIFIED      | Demo mode only; the live login form is unchecked in a browser |
| Colour tokens and legacy-green migration        | IMPLEMENTED, NOT FULLY VERIFIED      | No automated contrast or visual-regression run; derived shades documented in `brand.ts` |
| Favicons and browser metadata                   | IMPLEMENTED, NOT FULLY VERIFIED      | Links and MIME types checked on a local server; no browser-tab check |
| Open Graph image and metadata                   | IMPLEMENTED, NOT FULLY VERIFIED      | `og:image` present; not run through a sharing debugger |
| Portal PWA manifest, icons, branded offline page | IMPLEMENTED, NOT FULLY VERIFIED     | Manifest served; no install test on devices; existing PWA tests pass |
| Hindi logo variant per language                 | PARTIALLY IMPLEMENTED                | Bilingual logo copied but not placed; no Hindi horizontal logo exists in the package |
| Structured data, sitemap, robots                | NOT STARTED                          | Existing SEO untouched |
| Branded emails, WhatsApp text                   | NOT STARTED                          | |
| Prescription, invoice, receipt, appointment card, report PDFs | NOT STARTED            | Need approved clinical and tax content first |
| Operational assets (ID card, stamp, signage)    | NOT APPLICABLE TO RUNTIME            | Kept outside the repository |
| Lighthouse before and after                     | NOT RUN                              | |

## Tests actually run

- `pnpm typecheck`: pass (2 of 2 tasks).
- `pnpm lint`: 0 errors, 22 warnings (pre-existing hook rules).
- `pnpm test:contracts`: 9 of 9 pass. `pnpm test:security`: 11 of 11 pass.
- `pnpm build`: pass.
- `pnpm test` (Playwright, after the v2.0 asset swap, 90 s timeout, 2 workers): 57 of 57 pass. An earlier run with the default 30 s timeout had 9 cold-start timeouts and no assertion failures.

## Remaining work and blockers

Document generation (PDF) and the SEO, email and WhatsApp slices are separate pieces of work and should follow after the brand placement is reviewed on staging. Production use needs the items in `CONFIGURATION_REQUIRED.md`.
