# Phase 3: billing, payments, refunds, documents, privacy, notifications, reports

Status: built and checked locally (database, HTTP routes, type check, lint). Not committed, not deployed, no hosted system or payment provider was contacted. Browser testing of the new screens and the full regression run are deferred to the combined testing phase.

## Where things are

| Area            | Where                                                                                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Database        | migrations `028` (Phase 2 rules), `029` (ledger, numbering, D-8), `030` (billing operations), `031` (dashboard, closing, transfer), `032` (documents, privacy), `033` (notifications, reports, display) |
| Portal routes   | `apps/portal/lib/server/phase3.ts` (used by `/api/v2`); webhooks in `/api/v1/payments/webhook`; refund estimate in `/api/v3/cancel/quote`             |
| Screens         | `features/live/billing.tsx` (billing desk, printable documents, patient bills), `ops3.tsx` (documents, privacy, notification centre, reports, display) |
| Database tests  | `tests/db/17-finance.test.cjs`, `18-documents-privacy-operations.test.cjs`, plus one HTTP test in `06-api-routes.test.cjs`                              |

## Money rules (all in the database)

- Amounts are integer paise. An issued invoice, a payment or a refund is never edited: charges, discounts, credit notes, reversals and refunds are separate rows. The invoice's balance is derived from them.
- **Numbers.** Invoice, receipt and credit-note numbers come from an atomic financial-year sequence (`INV-2627-000125`). Format, prefixes, financial-year start and per-branch scope are settings. The format is provisional until the accountant approves it. Existing numbers are not changed. GST is not assumed: nothing about GST is printed unless it is switched on.
- **Collection.** Only billing staff record payments. Part payments are allowed; an overpayment is refused; non-cash methods need a reference, which is a note and not proof. A repeated request does not collect twice. Once a day's cash is closed, cash for that day is refused.
- **D-8.** An extra capture on an already paid order is stored as its own unapplied payment with a reconciliation issue. The order, the invoice and what the patient sees stay "paid". It is refunded through the normal approval workflow.
- **Refunds.** One open refund per payment; several partial refunds up to the amount collected. A different person approves; rejection needs a reason; a failed refund can be retried; a provider refund is only started when the provider is configured. Cash payments are paid back by staff and recorded. A processed refund issues a credit note (not for an extra payment).
- **Offline reversals.** One person requests, a different person approves. The original payment and its receipt stay; the receipt document shows "reversed".
- **Paid transfer.** Reception requests, billing approves. The old visit is cancelled and kept; money moves only between the two invoices of the same patient as recorded rows; a fee difference shows as an amount to collect or a refund to approve.
- **Daily cash closing.** Expected (opening + cash received − cash refunds − reversals) against counted, with a mandatory explanation for any difference. Closings cannot be edited.

## Other rules

- **Documents.** pending verification → verified → released; rejected, withdrawn, archived, quarantined. A patient only ever gets a released, scanned document, and only for their own record. Uploads stay off without an approved private scanner; there is no bypass and nothing is sent to a public scanner.
- **Privacy.** Notices are versioned and never edited. Optional consents (marketing, surveys) are separate from the necessary processing of a visit and keep a history. Requests have a 30-day due date (provisional), an audit trail, and a custodian-only export. Retention and legal holds are configuration only: **nothing is deleted automatically and no retention period is assumed.**
- **Notifications.** English and Hindi templates in the database, in the patient's own language, with no clinical wording. Real delivery is still off. Failed messages can be retried; a send whose outcome is unknown needs an explicit confirmation.
- **Reports** are calculated from the records and limited by role; administrators see counts, not patient names.
- **Phase 2 corrections.** Only checked-in patients can be called; a late arrival queues by arrival after a grace period (setting); a free follow-up needs the original completed visit, the same doctor or department, the window, and is limited per original visit; an online duplicate is flagged for staff without telling the patient anything.

## Not built / needs a decision

- Real payment provider, SMS, WhatsApp and e-mail: off until infrastructure setup. The scheduler stays inactive.
- A private malware scanner, so uploads cannot be used yet.
- Accountant approval of number formats and tax settings; legal review of the privacy notice, request deadlines and retention periods.
- The waiting-room display uses a signed-in reception session; a dedicated display credential is an infrastructure decision.
- Browser (Playwright) coverage of the new screens, the upgrade-path rerun and the security review of the new functions: later testing phase.
