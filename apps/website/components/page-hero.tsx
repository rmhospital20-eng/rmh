import { Icon, L } from '@hms/ui';
import { Photo } from './photo';
import { photoForPage } from '../lib/photos';

export function PageHero({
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
  return (
    <section className={`inner-hero photographic-hero ${parts[0] === 'policies' ? 'compact-hero' : ''}`}>
      <div className="site-container inner-hero-grid">
        <div className="inner-hero-copy animate-in">
          <nav className="breadcrumbs" aria-label="Breadcrumb">
            <a href="/">
              <L en="Home" />
            </a>
            <Icon name="chevron" size={13} />
            {parts.length > 1 && parts[0] !== 'policies' && (
              <>
                <a href={`/${parts[0]}`}>{parts[0].replaceAll('-', ' ')}</a>
                <Icon name="chevron" size={13} />
              </>
            )}
            <span>{title}</span>
          </nav>
          <span className="eyebrow">{eyebrow}</span>
          <h1>{title}</h1>
          {description && <p>{description}</p>}
        </div>
        <Photo name={photoForPage(parts)} className="inner-hero-photo animate-in delay-1" priority />
      </div>
    </section>
  );
}
