/** Provider-neutral events: no identifiers, free text, URLs, names, medical or payment fields. */
export type HospitalConversion =
  'appointment_started' | 'appointment_confirmed' | 'callback_requested' | 'contact_opened';
export function hospitalConversion(event: HospitalConversion, language: 'en' | 'hi') {
  if (typeof window === 'undefined') return;
  // Infrastructure may subscribe only after the hospital has approved its analytics/consent setup.
  // No external provider, browser storage or network request is activated here.
  window.dispatchEvent(
    new CustomEvent('rm-hospital-conversion', { detail: Object.freeze({ event, language }) }),
  );
}
