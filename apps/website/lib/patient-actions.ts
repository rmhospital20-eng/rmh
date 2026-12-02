import type { Catalog, HospitalPublicSettings } from './live';
/** Display gates complement, and never replace, the existing booking server checks. */
export function patientActions(
  catalog: Catalog | null,
  settings: HospitalPublicSettings,
  development: boolean,
) {
  const access = !development && settings.launchReady === true && settings.preview !== true;
  return {
    access,
    book:
      access &&
      catalog?.bookingEnabled === true &&
      catalog.doctors.some(
        (d) =>
          !d.preview &&
          d.bookingAvailable === true &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(d.id),
      ),
  };
}
