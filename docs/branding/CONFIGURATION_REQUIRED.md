# Branding: configuration and decisions still required

Nothing below is invented by the application. Missing values are omitted from public pages.

| Item                                      | Setting                                                  | Status                                       |
| ----------------------------------------- | -------------------------------------------------------- | -------------------------------------------- |
| Official registered Hindi name and spelling | `NEXT_PUBLIC_HOSPITAL_NAME_HI` (default is provisional)  | Needs hospital confirmation                  |
| Official English name | `NEXT_PUBLIC_HOSPITAL_OFFICIAL_NAME`: remove any outdated override or set to `RAJNISH MEMORIAL HOSPITAL`; rebuild both apps | Source default corrected on 2026-12-01; hosted variables not changed |
| Published display name and stored templates | Set the hospital's published name and organization name to `RAJNISH MEMORIAL HOSPITAL`; correct outdated English spelling in any CMS policies, notification/provider templates and billing legal-name settings after checking the operator details | Stored configuration is separate from repository defaults; no clinical records or issued documents are rewritten |
| Phone, address, email, hours, WhatsApp     | `NEXT_PUBLIC_HOSPITAL_PHONE`, `_ADDRESS`, `_EMAIL`, `_HOURS`, `_WHATSAPP` | Not supplied                       |
| Hospital registration and tax identifiers  | Not yet modelled                                         | Needed before invoices and documents go live |
| Logo originality and trademark clearance   | Process                                                  | Package states this is unverified            |
| Hospital sign-off on the provisional logo  | Process                                                  | Required before public launch                |
| Medical, billing and statutory document templates | See "Not yet implemented" in `IMPLEMENTATION_REPORT.md` | Need clinical and finance approval    |
