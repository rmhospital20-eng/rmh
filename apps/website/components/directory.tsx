'use client';
import { useState } from 'react';
import Image from 'next/image';
import { Button, Field, Notice, L, LanguageLink, useLanguage } from '@hms/ui';
import type { PublicDoctor } from '../lib/live';
export function DoctorDirectory({
  doctors,
  compact = false,
}: {
  doctors: PublicDoctor[];
  compact?: boolean;
}) {
  const [search, setSearch] = useState(''),
    [specialty, setSpecialty] = useState('');
  const language = useLanguage();
  const visible = doctors.filter(
    (d) =>
      (!specialty || d.specialty === specialty) &&
      `${d.name} ${d.nameHi || ''} ${d.specialty}`.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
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
              placeholder={language === 'hi' ? 'नाम या विशेषज्ञता' : 'Name or specialty'}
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
                : 'Contact the hospital for consultation information.'
            }
            hi={
              doctors.length
                ? 'आपकी खोज से कोई चिकित्सक नहीं मिला।'
                : 'परामर्श की जानकारी के लिए अस्पताल से संपर्क करें।'
            }
          />
        </Notice>
      )}
      <div className={`doctor-grid ${visible.length === 1 ? 'doctor-grid-single' : ''}`}>
        {visible.slice(0, compact ? 3 : undefined).map((d) => (
          <article
            className={`doctor-card doctor-directory-card ${d.portraitSrc ? 'has-portrait' : ''}`}
            key={d.id || d.slug}
          >
            {d.portraitSrc ? (
              <div className="directory-portrait">
                <Image
                  src={d.portraitSrc}
                  unoptimized
                  alt={language === 'hi' ? `${d.nameHi || d.name} की तस्वीर` : `Portrait of ${d.name}`}
                  fill
                  sizes="(max-width: 760px) 100vw, 33vw"
                  style={{ objectFit: 'cover', objectPosition: 'center 30%' }}
                />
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
              <p className="eyebrow">{d.preview ? <L en={d.role || ''} hi={d.roleHi} /> : d.specialty}</p>
              <h3>
                <LanguageLink href={`/doctors/${d.slug}`}>
                  {language === 'hi' ? d.nameHi || d.name : d.name}
                </LanguageLink>
              </h3>
              {!d.preview && d.qualifications && <p className="doctor-qualifications">{d.qualifications}</p>}

              <div className="doctor-actions">
                <Button href={`/doctors/${d.slug}`} variant="secondary">
                  <L en={'View profile'} />
                </Button>
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
