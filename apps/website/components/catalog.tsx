import { Photo } from './photo';
import type { PhotoKey } from '../lib/photos';
import { doctors, services, articles, type Doctor, type Service } from '@hms/types';
import { Icon, Button, Badge, SectionHeading, L } from '@hms/ui';
import { portalUrl } from '../lib/config';
export function DoctorPortrait({ doctor }: { doctor: Doctor }) {
  return (
    <div className={`portrait portrait-${doctor.color}`}>
      <Photo name={doctor.slug as PhotoKey} className="doctor-photo" sizes="(max-width: 760px) 100vw, 33vw" />
      <span className="portrait-tag">
        <span className="live-dot" /> Demo profile
      </span>
    </div>
  );
}
export function DoctorCard({ doctor }: { doctor: Doctor }) {
  return (
    <article className="doctor-card">
      <DoctorPortrait doctor={doctor} />
      <div className="doctor-card-body">
        <div className="flex wrap">
          <Badge tone="teal">{doctor.specialty}</Badge>
        </div>
        <h3>
          <a href={`/doctors/${doctor.slug}`}>{doctor.name}</a>
        </h3>
        <p>{doctor.bio}</p>
        <div className="doctor-meta">
          <span>
            <Icon name="clock" size={15} /> {doctor.availability}
          </span>
          <strong>
            ₹{doctor.fee}
            <small>
              <L en={'/ visit'} />
            </small>
          </strong>
        </div>
        <div className="doctor-actions">
          <Button variant="secondary" href={`/doctors/${doctor.slug}`}>
            <L en="View profile" />
          </Button>
          <Button href={`${portalUrl}/book?doctor=${doctor.slug}`}>
            Book visit <Icon name="arrow" size={15} />
          </Button>
        </div>
      </div>
    </article>
  );
}
export function ServiceCard({ service }: { service: Service }) {
  return (
    <a className="service-card" href={`/services/${service.slug}`}>
      <span className="icon-tile">
        <Icon name={service.icon} size={25} />
      </span>
      <h3>{service.title}</h3>
      <p>{service.description}</p>
      <span className="learn-link">
        <L en="Explore service" />
        <Icon name="arrow" size={16} />
      </span>
    </a>
  );
}
export function ArticleCard({ article }: { article: (typeof articles)[number] }) {
  return (
    <a className="article-card" href={`/health-library/${article.slug}`}>
      <div className={`article-art art-${article.icon}`}>
        <Photo
          name={
            article.slug === 'understanding-follow-ups'
              ? 'consultation'
              : article.slug === 'booking-guide'
                ? 'reception'
                : 'guide'
          }
          className="article-photo"
          sizes="(max-width: 760px) 100vw, 33vw"
        />
        <span className="article-tag">{article.category}</span>
      </div>
      <div className="article-body">
        <span className="muted text-sm">{article.minutes} min read · Demo content</span>
        <h3>{article.title}</h3>
        <p>{article.intro}</p>
        <span className="learn-link">
          <L en="Read guide" />
          <Icon name="arrow" size={15} />
        </span>
      </div>
    </a>
  );
}
export function DoctorsGrid() {
  return (
    <div className="doctor-grid">
      {doctors.map((d) => (
        <DoctorCard key={d.slug} doctor={d} />
      ))}
    </div>
  );
}
export function ServicesGrid() {
  return (
    <div className="service-grid">
      {services.map((s) => (
        <ServiceCard key={s.slug} service={s} />
      ))}
    </div>
  );
}
export function ArticlesGrid() {
  return (
    <div className="article-grid">
      {articles.map((a) => (
        <ArticleCard key={a.slug} article={a} />
      ))}
    </div>
  );
}
export function FAQ() {
  const faq = [
    [
      'How do I book an appointment online?',
      'Choose a doctor and an available time, then follow the booking steps and review your confirmation.',
    ],
    [
      'Do I need an account to book?',
      'Follow the booking page instructions for mobile verification and access to your appointments.',
    ],
    [
      'Can I reschedule or cancel?',
      'Open Manage booking to see the available options and the applicable policy for your appointment.',
    ],
    ['Can I pay online?', 'Available payment options are shown during booking.'],
    [
      'Is this website for emergencies?',
      'For emergencies, seek urgent medical assistance or contact local emergency services.',
    ],
  ];
  return (
    <div className="faq-grid">
      <div>
        <SectionHeading
          eyebrow="Need help?"
          title="Frequently asked questions"
          description="Useful answers to common questions about the appointment experience."
        />
        <Button href="/contact" variant="secondary" icon="mail">
          <L en="Contact information" />
        </Button>
      </div>
      <div className="faq-items">
        {faq.map(([q, a]) => (
          <details key={q}>
            <summary>
              <L en={q} />
              <Icon name="down" size={19} />
            </summary>
            <p>
              <L en={a} />
            </p>
          </details>
        ))}
      </div>
    </div>
  );
}
