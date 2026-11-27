# RM Hospital brand assets: mapping and policy

Source package: `RM_Hospital_Media_Assets` (version 2.0 "refined vector identity", 424 files, `CHECKSUMS.sha256` verified, kept outside the repository).
Only runtime assets are committed. Print masters, editable document templates, stamps, ID cards, source boards and raster size variants stay in the package (or an internal drive) and are **not** served publicly.

## Committed runtime assets

Each app serves its own copy because the website and portal deploy as separate Vercel projects. There are no other duplicates.

| Package file                                                     | Repo path (both apps unless noted)                    | Used for                                                    |
| ---------------------------------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------- |
| `01_logos/rm-horizontal-no-tagline.svg`                          | `public/branding/logos/rm-horizontal-no-tagline.svg`  | Default horizontal logo: website header, portal sidebar     |
| `01_logos/rm-primary-horizontal.svg`                             | `public/branding/logos/rm-primary-horizontal.svg`     | Full logo with tagline (`<Brand tagline>`): website footer  |
| `01_logos/rm-horizontal-white.svg`                               | `public/branding/logos/rm-horizontal-white.svg`       | Dark backgrounds: portal login panel                        |
| `01_logos/rm-symbol.svg`, `rm-symbol-white.svg`                  | `public/branding/logos/`                              | Symbol-only (`<Brand variant="symbol">`), small spaces      |
| `01_logos/rm-original-layout.svg`, `rm-reverse-white.svg`        | `public/branding/logos/`                              | Stacked logo (`variant="stacked"`), large layouts           |
| `01_logos/rm-bilingual.svg`                                      | `public/branding/logos/rm-bilingual.svg`              | English + Hindi stacked logo (available, not yet placed)    |
| `02_favicons/favicon.svg`, `favicon.ico`, `favicon-{16,32,48}x*.png` | `public/branding/favicons/`                       | Browser tab icons (`faviconLinks` in `packages/ui/brand.ts`) |
| `03_pwa/icon-{192,512}x*.png`, `maskable-{192,512}x*.png`        | `apps/portal/public/branding/pwa/`                    | Portal PWA manifest icons                                   |
| `03_pwa/apple-touch-icon.png`                                    | `apps/portal/public/branding/pwa/`                    | iOS home-screen icon (portal only)                          |
| `03_pwa/notification-icon-96x96.png`, `notification-badge-96x96.png` | `apps/portal/public/branding/pwa/`                | Reserved for push notifications (not used yet)              |
| `04_social_media/open-graph-1200x630.png`                        | `apps/website/public/branding/social/`                | Open Graph / Twitter card image (the portal copy is unused) |

`07_website_portal/*.svg` were checked byte-for-byte: they are copies of the `01_logos` files, so the `01_logos` names are used.
Removed (framework placeholders): `app/icon.svg` in both apps, `apps/portal/public/icons/*`, `apps/website/public/og.svg`.

## Intentionally not committed

Splash screens (`03_pwa/splash-*`, optional and OS-dependent; iOS needs per-device `apple-touch-startup-image` links), other social artwork, hospital documents (`05_*`), operational items (`06_*`), source boards (`09_*`), PDF and raster logo sizes, JPG/WebP variants.

## Conflicts and corrections found in the package

- The package `INTEGRATION.md` and `manifest.webmanifest` assume the portal lives at `/portal/`. The real portal serves `/login` and `/doctor|staff|admin`, so the repo keeps `start_url: '/login'` and `scope: '/'` (enforced by `tests/security-static.test.cjs`).
- Brand guide recommends Lato; the existing app uses system Arial and `Noto Sans Devanagari` for Hindi. Typography is unchanged (no new font dependency).
- Hindi name in the package is `रजनीश मेमोरियल हॉस्पिटल`; the project brief wrote `राजनीश`. Neither is confirmed. It stays configurable through `NEXT_PUBLIC_HOSPITAL_NAME_HI`.
- v2.0 SVG masters are hand-built geometric shapes and font outlines (not auto-traced; 15 to 22 KB for the horizontal logos). A scan of all 71 SVGs found no scripts, `foreignObject`, event handlers or external references.

## Replacing branding later

Replace files under each app's `public/branding/` keeping filenames, or update the paths in `packages/ui/brand.ts`. Names, colours and logo paths live only in `packages/ui/brand.ts` and the `:root` tokens in `packages/ui/styles.css`.
