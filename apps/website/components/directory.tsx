'use client';
import { useState } from 'react';
import Image from 'next/image';
import { Button, Field, Notice, L } from '@hms/ui';
import type { PublicDoctor } from '../lib/live';
import { portalUrl } from '../lib/config';
export function DoctorDirectory({
  doctors,
  compact = false,
}: {
  doctors: PublicDoctor[];
  compact?: boolean;
}) {
  const [search, setSearch] = useState(''),
    [specialty, setSpecialty] = useState('');
  const visible = doctors.filter(
    (d) =>
      (!specialty || d.specialty === specialty) &&
      `${d.name} ${d.specialty}`.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
  );
  return (
    <div className="stack">
      {!compact && (
        <div className="directory-search">
          <Field label="Search doctors">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Name or specialty"
            />
          </Field>
          {new Set(doctors.map((d) => d.specialty)).size > 1 && (
            <Field label="Specialty">
              <select value={specialty} onChange={(e) => setSpecialty(e.target.value)}>
                <option value="">
                  <L en={'All specialties'} />
                </option>
                {[...new Set(doctors.map((d) => d.specialty))].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </Field>
          )}
        </div>
      )}
      {!visible.length && (
        <Notice>
          <L
            en={
              doctors.length
                ? 'No doctors match your search.'
                : 'Doctor profiles are awaiting verification and publication. Please contact reception for availability.'
            }
            hi={
              doctors.length
                ? 'आपकी खोज से कोई चिकित्सक नहीं मिला।'
                : 'चिकित्सकों की जानकारी सत्यापन और प्रकाशन की प्रतीक्षा में है। उपलब्धता के लिए रिसेप्शन से संपर्क करें।'
            }
          />
        </Notice>
      )}
      <div className="doctor-grid">
        {visible.slice(0, compact ? 3 : undefined).map((d) => (
          <article
            className={`doctor-card doctor-directory-card ${d.portraitSrc ? 'has-portrait' : ''}`}
            key={d.id}
          >
            {d.portraitSrc ? (
              <div className="directory-portrait">
                <Image
                  src={d.portraitSrc}
                  alt={`Illustrative portrait of the fictional ${d.name}`}
                  fill
                  sizes="(max-width: 760px) 100vw, 33vw"
                  style={{ objectFit: 'cover', objectPosition: 'center 30%' }}
                />
                <span>Sample profile</span>
              </div>
            ) : (
              <span className="doctor-initials" aria-hidden="true">
                {d.name
                  .replace(/^Dr\.?\s*/i, '')
                  .split(' ')
                  .map((n) => n[0])
                  .slice(0, 2)
                  .join('')}
              </span>
            )}
            <div className="doctor-card-body">
              <p className="eyebrow">{d.specialty}</p>
              <h3>
                <a href={`/doctors/${d.slug}`}>{d.name}</a>
              </h3>
              {d.qualifications && <p className="doctor-qualifications">{d.qualifications}</p>}
              <p>
                <L en="Consultation fee" hi="परामर्श शुल्क" />{' '}
                <strong>
                  {new Intl.NumberFormat('en-IN', {
                    style: 'currency',
                    currency: 'INR',
                    maximumFractionDigits: 0,
                  }).format(d.feePaise / 100)}
                </strong>
              </p>
              <p className="text-sm">
                <L en="See current dates and times when booking." hi="बुकिंग में उपलब्ध तारीख और समय देखें।" />
              </p>
              <div className="doctor-actions">
                <Button href={`/doctors/${d.slug}`} variant="secondary">
                  <L en={'View profile'} />
                </Button>
                <Button href={`${portalUrl}/book?doctor=${encodeURIComponent(d.slug)}`}>
                  <L en={'Book appointment'} />
                </Button>
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
