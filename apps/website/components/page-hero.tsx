import { L, LanguageLink } from '@hms/ui';
import { ApprovedMedia } from './approved-media';
export async function PageHero({
  title,
  description,
  parts = [],
  eyebrow = 'RM Hospital',
}: {
  title: string;
  description?: string | null;
  parts?: string[];
  eyebrow?: string;
}) {
  const photo =
    parts.length === 1
      ? parts[0] === 'about'
        ? 'reception'
        : parts[0] === 'facilities'
          ? 'consultation'
          : parts[0] === 'patient-information'
            ? 'guide'
            : null
      : null;
  const visual = photo
    ? await ApprovedMedia({ slot: `${parts[0]}-hero`, className: 'inner-hero-photo', priority: true })
    : null;
  return (
    <section className={`inner-hero ${visual ? 'photographic-hero' : ''}`}>
      <div className={`site-container ${visual ? 'inner-hero-grid' : ''}`}>
        <div className="inner-hero-copy">
          <nav className="breadcrumbs" aria-label="Breadcrumb / पृष्ठ पथ">
            <LanguageLink href="/">
              <L en="Home" />
            </LanguageLink>
            <span>/</span>
            {parts.length > 1 && (
              <>
                <LanguageLink href={`/${parts[0]}`}>
                  <L en={parts[0] === 'doctors' ? 'Doctors' : parts[0].replaceAll('-', ' ')} />
                </LanguageLink>
                <span>/</span>
              </>
            )}
            <span aria-current="page">
              <L en={title} />
            </span>
          </nav>
          <span className="eyebrow">{eyebrow}</span>
          <h1>
            <L en={title} />
          </h1>
          {description && (
            <p>
              <L en={description} />
            </p>
          )}
        </div>
        {visual}
      </div>
    </section>
  );
}
