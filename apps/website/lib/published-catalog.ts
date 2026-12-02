import type { Catalog } from './live';

/** Preserve the published RPC's operational identity and multi-doctor contract. */
export function publishedCatalog(catalog: Catalog | null): Catalog | null {
  if (!catalog || !Array.isArray(catalog.doctors)) return null;
  return {
    ...catalog,
    doctors: catalog.doctors
      .filter(
        (d) => !d.preview && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(d.id),
      )
      .map((d) => ({ ...d, portraitSrc: undefined, bookingAvailable: catalog.bookingEnabled })),
  };
}
