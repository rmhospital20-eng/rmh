import 'server-only';
import { demoPublic, type Catalog, type PublicEntry } from './live';

/** An approved CMS pointer selects an already eligible catalog record, never a name match.
 * Existing CMS page: slug principal-doctor, body exactly /doctors/<established-slug>.
 * Admin must resolve the actual identity/branch first (RM-PR-034); this grants no roles.
 */
export function principalDoctor(catalog: Catalog | null, entries: PublicEntry[]) {
  if (demoPublic) return catalog?.doctors.find((d) => d.principal && d.preview);
  const pointer = entries.find((e) => e.kind === 'page' && e.slug === 'principal-doctor');
  const slug = pointer?.body.trim().match(/^\/doctors\/([a-z0-9]+(?:-[a-z0-9]+)*)$/)?.[1];
  return slug ? catalog?.doctors.find((d) => d.slug === slug && !d.preview) : undefined;
}
