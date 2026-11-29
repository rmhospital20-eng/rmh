# Phase 3B asset sources and placements

No third-party photographs were downloaded or hotlinked. Existing approved RM brand assets were retained; no logo was regenerated. See `branding/ASSET_MAPPING.md` for the supplied RM Hospital Media Assets v2.0 provenance and permitted shared branding/PWA/print variants.

| Existing WebP | Dimensions | Bytes | SHA-256 prefix | Current treatment |
| --- | --- | --- | --- | --- |
| `ananya-sharma` | 1536 × 1024 | 76942 | `0026dd657eb3` | Fictional/demo asset only; never a real doctor identity |
| `arjun-mehta` | 1536 × 1024 | 84474 | `90d41ed1a546` | Fictional/demo asset only |
| `meera-rao` | 1536 × 1024 | 84032 | `9a29183d92b8` | Fictional/demo asset only |
| `care-team` | 1536 × 1024 | 108804 | `44411a10e594` | Website/portal files are byte-identical; removed from operational marketing/login |
| `consultation` | 1536 × 1024 | 139048 | `e72c264b0c8c` | Existing illustrative asset; removed from repeated operational cards/heroes |
| `patient-guide` | 1536 × 1024 | 126938 | `3cdb83466075` | Existing illustrative asset; approval/provenance required before operational use |
| `reception` | 1536 × 1024 | 151290 | `3a1147694e30` | Existing illustrative asset; not presented as RM premises |

These pre-existing photographic illustrations were labelled AI-generated in source; their original generation/licence evidence is not in this checkout. They are not newly approved for commercial publication. No low-resolution/broken file was found in this small inventory. Former landscape portrait crops and repeated decorative placements were replaced with initials, original interface graphics or approved asset slots.

Operational photographs must be supplied under `apps/website/public/media/approved/`, with a reviewed CMS entry recording placement, alt text, original source and licence/permission reference. A unique database placement constraint prevents reuse of the same decorative file. Missing files render cleanly without a broken image. Available slots include `home-hero`, `about-hero`, `about-content`, `facilities-hero`, `facilities-content`, `patient-information-hero`, `doctor-<slug>`, `service-<slug>` and `article-<slug>`.

Doctor profile portraits occur once. The local showcase restores portrait cards and distinct home, About and patient-information photographs; operational directory/booking/admin views continue to use approved assets, initials or text. Articles and departments use distinct approved files. Next Image provides fixed layout, responsive sizing, AVIF/WebP optimisation, below-fold lazy loading and hero preload. Legal pages use no decorative photography. Genuine hospital/doctor photography and rights verification remain owner inputs, not stock substitutes.

Local showcase content and editable contact placeholders are centralised in `apps/website/lib/showcase.ts`. It is available only outside production, when explicitly in demo mode or without a configured local backend (`HMS_PUBLIC_SHOWCASE=false` disables the automatic fallback). The embedded map marks Sasaram city centre, not a verified hospital entrance. Replace the address, reserved placeholder phone/email and coordinates before publication; operational settings remain database-backed.
