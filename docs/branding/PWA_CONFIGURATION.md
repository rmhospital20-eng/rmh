# Portal PWA configuration (portal only)

The PWA belongs to the HMS portal. The public website has no manifest, no service worker and no install prompt (asserted by `tests/security-static.test.cjs` and `tests/pwa-scope.spec.ts`).

| Property                 | Value                                                                              | Where                                      |
| ------------------------ | ---------------------------------------------------------------------------------- | ------------------------------------------ |
| Name / short name        | `RM Hospital Portal` / `RM HMS`                                                    | `apps/portal/app/manifest.webmanifest/route.ts` |
| Description              | RAJNISH MEMORIAL HOSPITAL Management Portal                                       | shared `brand.officialName`                 |
| `start_url` / `scope`    | `/login` / `/`. Not `/portal/` as in the package example: the portal has no `/portal` route | same                              |
| Theme / background       | `#0A3054` / `#FFFFFF`                                                              | manifest route, `viewport` in `app/layout.tsx` |
| Icons                    | 192 and 512 `any`, 192 and 512 `maskable` from `public/branding/pwa/`              | manifest route                             |
| Apple touch icon, title  | `/branding/pwa/apple-touch-icon.png`, `RM HMS`                                     | `apps/portal/lib/pwa.ts`                   |
| Service worker           | `apps/portal/public/sw.js`, handles only navigations to `/login`, `/doctor`, `/staff`, `/admin` | unchanged logic                |

## Privacy rules (unchanged and still enforced by tests)

The service worker never calls `caches.open`, `cache.put` or `cache.add`, never touches `localStorage` or `indexedDB`, and fetches every in-scope navigation with `cache: 'no-store'`. When the network fails it returns a generic, branded offline page that contains no patient data. Patient records, prescriptions, payment data and API responses are never stored offline.

The offline page is text only, using brand colours, because logo images cannot be cached without breaking the rule above.

## Name-correction cache update (2026-12-01)

Brand assets, manifest links, manifest icons and the Apple touch icon use the `rajnish-20261201` URL query version while retaining their existing pathnames. Both apps require browser revalidation for `/branding/*` and disable CDN storage for those files. The manifest also requires revalidation and disables CDN storage. The worker script changes with this release, registration uses `updateViaCache: 'none'`, and the existing activation handler deletes legacy `hms-*` caches. The existing update prompt and patient-data caching restrictions are preserved. These changes take effect when both apps are redeployed; no hosted CDN purge or deployment was performed locally.

## Known limitations

- Install support varies: Chrome and Edge (Android and desktop) show an install prompt; Safari on iOS only supports Add to Home Screen from the Share menu; Firefox desktop has no install. These flows were **not** tested on real devices.
- Splash images from the package are not wired. Android builds a splash from the manifest icon and colours; iOS needs per-device `apple-touch-startup-image` links.
- A `skipWaiting` and `clients.claim` worker updates silently; there is no in-app "update available" prompt yet.
