'use client';
import { useState } from 'react';
import { Button, Field, Icon, L, LanguageLink, useLanguage } from '@hms/ui';
import type { PublicEntry } from '../lib/live';
import { EmphasizedText } from './hospital-copy';
export function CareDirectory({
  entries,
  announcements = false,
}: {
  entries: PublicEntry[];
  announcements?: boolean;
}) {
  const [query, setQuery] = useState(''),
    [category, setCategory] = useState('');
  const lang = useLanguage();
  const categories = [...new Set(entries.map((e) => e.category).filter(Boolean))];
  const visible = entries.filter(
    (e) =>
      (!category || e.category === category) &&
      `${e.title} ${e.titleHi || ''} ${e.summary || ''} ${e.summaryHi || ''}`
        .toLocaleLowerCase()
        .includes(query.trim().toLocaleLowerCase()),
  );
  return (
    <div className="stack care-directory">
      <p>
        <L
          en={
            announcements
              ? 'Hospital notices and community updates.'
              : 'Explore available care and discuss your needs with the hospital.'
          }
          hi={
            announcements
              ? 'अस्पताल की सूचनाएँ और सामुदायिक जानकारी।'
              : 'उपलब्ध देखभाल की जानकारी देखें और अस्पताल से अपनी आवश्यकताओं पर बात करें।'
          }
        />
      </p>
      {entries.length > 3 && (
        <div className="directory-search">
          <Field label={announcements ? 'Search announcements' : 'Search services'}>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={lang === 'hi' ? 'नाम या विषय' : 'Name or topic'}
            />
          </Field>
          {categories.length > 1 && (
            <Field label="Category">
              <select value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">{lang === 'hi' ? 'सभी' : 'All'}</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </div>
      )}
      {visible.length ? (
        <div className="info-grid">
          {visible.map((e) => (
            <article className="surface info-card" key={e.slug}>
              <Icon name={announcements ? 'calendar' : 'stethoscope'} />
              <h2>
                <LanguageLink href={`/${announcements ? 'announcements' : 'services'}/${e.slug}`}>
                  <L en={e.title} hi={e.titleHi} />
                </LanguageLink>
              </h2>
              <p>
                <EmphasizedText text={lang === 'hi' ? e.summaryHi || e.summary || '' : e.summary || ''} />
              </p>
              <LanguageLink
                className="learn-link"
                href={`/${announcements ? 'announcements' : 'services'}/${e.slug}`}
              >
                <L en="Read more" hi="और पढ़ें" /> →
              </LanguageLink>
            </article>
          ))}
        </div>
      ) : (
        <div className="surface detail-card empty-care">
          <Icon name={announcements ? 'calendar' : 'stethoscope'} size={30} />
          <h2>
            <L
              en={
                entries.length
                  ? 'No results found'
                  : announcements
                    ? 'You’re up to date'
                    : 'Let us help you plan your care'
              }
              hi={
                entries.length
                  ? 'कोई परिणाम नहीं मिला'
                  : announcements
                    ? 'अभी कोई नई सूचना नहीं है'
                    : 'देखभाल की योजना बनाने में सहायता लें'
              }
            />
          </h2>
          <p>
            <L
              en={
                entries.length
                  ? 'Try a different search or clear your filters.'
                  : announcements
                    ? 'For questions about visit timings or upcoming programmes, speak with reception.'
                    : 'Contact reception to discuss the consultation or facility information you need.'
              }
              hi={
                entries.length
                  ? 'दूसरी खोज करें या फ़िल्टर हटाएँ।'
                  : announcements
                    ? 'मुलाकात के समय या आगामी कार्यक्रमों के प्रश्न रिसेप्शन से पूछें।'
                    : 'परामर्श या आवश्यक सुविधाओं की जानकारी के लिए रिसेप्शन से बात करें।'
              }
            />
          </p>
          {entries.length ? (
            <Button
              variant="secondary"
              onClick={() => {
                setQuery('');
                setCategory('');
              }}
            >
              <L en="Clear filters" hi="फ़िल्टर हटाएँ" />
            </Button>
          ) : (
            <Button href="/contact" variant="secondary">
              <L en="Contact hospital" hi="अस्पताल से संपर्क करें" />
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
