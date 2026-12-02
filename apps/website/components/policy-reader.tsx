'use client';
import { type PolicyDocument } from '@hms/types';
import { Button, L } from '@hms/ui';
import { useLanguage } from '@hms/ui';
import { useEffect, useRef, useState } from 'react';
import type { HospitalPublicSettings } from '../lib/live';
export function PolicyReader({
  document: doc,
  versions,
  settings,
  hospitalName,
}: {
  document: PolicyDocument;
  versions: PolicyDocument[];
  settings: HospitalPublicSettings;
  hospitalName: string;
}) {
  const hi = useLanguage() === 'hi';
  const [activeSection, setActiveSection] = useState(doc.sections[0]?.id || 'policy-contact');
  const toc = useRef<HTMLElement>(null);
  useEffect(() => {
    const sections = [...doc.sections.map((section) => section.id), 'policy-contact']
      .map((id) => document.getElementById(id))
      .filter((section): section is HTMLElement => !!section);
    let frame = 0;
    const update = () => {
      frame = 0;
      const offset = (document.querySelector('.site-header')?.getBoundingClientRect().height || 80) + 48;
      let current = sections[0];
      for (const section of sections) {
        if (section.getBoundingClientRect().top <= offset) current = section;
        else break;
      }
      if (current) setActiveSection(current.id);
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [doc, hi]);
  useEffect(() => {
    const panel = toc.current;
    const link = panel?.querySelector<HTMLElement>('[aria-current="location"]');
    if (!panel || !link || getComputedStyle(panel).position !== 'sticky') return;
    const bounds = panel.getBoundingClientRect();
    const item = link.getBoundingClientRect();
    if (item.top < bounds.top + 50 || item.bottom > bounds.bottom - 16) {
      panel.scrollTo({ top: panel.scrollTop + item.top - bounds.top - bounds.height / 2 });
    }
  }, [activeSection]);
  return (
    <div className="site-container legal-page">
      <nav className="breadcrumbs" aria-label="Breadcrumb">
        <a href="/">{hospitalName}</a>
        <span>/</span>
        <span>{hi ? doc.titleHi : doc.title}</span>
      </nav>
      <header className="legal-header">
        <p className="eyebrow">
          <L en="Patient rights and information" hi="रोगी अधिकार और जानकारी" />
        </p>
        <h1>{hi ? doc.titleHi : doc.title}</h1>
        <p>
          <L
            en="Understand how your information, appointments and payments are handled."
            hi="जानें कि आपकी जानकारी, मुलाकात और भुगतान कैसे संभाले जाते हैं।"
          />
        </p>
        <div className="legal-meta">
          <span>
            <L en="Version" hi="आवृत्ति" /> {doc.version}
          </span>
          <span>
            <L en="Effective date" hi="प्रभावी तारीख" />:{' '}
            {doc.effectiveFrom
              ? new Date(doc.effectiveFrom).toLocaleDateString(hi ? 'hi-IN' : 'en-IN', {
                  timeZone: settings.timezone || 'Asia/Kolkata',
                })
              : hi
                ? 'मंज़ूरी के बाद निर्धारित होगी'
                : 'Pending approval'}
          </span>
          {doc.updatedAt && (
            <span>
              <L en="Last updated" hi="अंतिम बदलाव" />:{' '}
              {new Date(doc.updatedAt).toLocaleDateString(hi ? 'hi-IN' : 'en-IN')}
            </span>
          )}
          <Button variant="secondary" onClick={() => window.print()}>
            <L en={'Print policy'} />
          </Button>
        </div>
      </header>
      {doc.status !== 'published' && (
        <div className="policy-approval-notice" role="note">
          <strong>
            <L en="Local review copy — approval required" hi="स्थानीय समीक्षा प्रति — मंज़ूरी आवश्यक" />
          </strong>
          <p>
            <L
              en="Complete policy draft for hospital and legal review. No effective date or legal approval has been assigned. It cannot be accepted for an operational booking."
              hi="यह पूरी नीति अस्पताल और कानूनी समीक्षा के लिए है। प्रभावी तारीख या कानूनी मंज़ूरी निर्धारित नहीं है। परिचालन बुकिंग के लिए इसे स्वीकार नहीं किया जा सकता।"
            />
          </p>
        </div>
      )}
      <div className="legal-layout">
        <aside className="legal-toc" ref={toc}>
          <h2>
            <L en="On this page" hi="इस पृष्ठ पर" />
          </h2>
          <ol>
            {doc.sections.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} aria-current={activeSection === s.id ? 'location' : undefined}>
                  {hi ? s.titleHi : s.title}
                </a>
              </li>
            ))}
            <li>
              <a
                href="#policy-contact"
                aria-current={activeSection === 'policy-contact' ? 'location' : undefined}
              >
                <L en="Contact and support" hi="संपर्क और सहायता" />
              </a>
            </li>
          </ol>
        </aside>
        <article className="legal-document">
          {doc.sections.map((s, i) => (
            <section id={s.id} key={s.id}>
              <h2>
                {i + 1}. {hi ? s.titleHi : s.title}
              </h2>
              <p>{hi ? s.textHi : s.text}</p>
            </section>
          ))}
          {doc.kind === 'refund' && (
            <table>
              <caption>
                <L en="Refund stages" hi="धनवापसी के चरण" />
              </caption>
              <thead>
                <tr>
                  <th>
                    <L en="Stage" hi="चरण" />
                  </th>
                  <th>
                    <L en="Indicative time" hi="सांकेतिक समय" />
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <L en="Hospital review and approval" hi="अस्पताल की समीक्षा और मंज़ूरी" />
                  </td>
                  <td>
                    <L
                      en="Depends on verification; shown in the request status"
                      hi="सत्यापन पर निर्भर; अनुरोध की स्थिति देखें"
                    />
                  </td>
                </tr>
                <tr>
                  <td>
                    <L en={'Razorpay'} />
                  </td>
                  <td>
                    <L en="3–5 working days after initiation" hi="शुरुआत के बाद 3–5 कार्यदिवस" />
                  </td>
                </tr>
                <tr>
                  <td>
                    <L en="Bank credit" hi="बैंक में जमा" />
                  </td>
                  <td>
                    <L
                      en="A further 5–7 working days; bank and method dependent"
                      hi="अतिरिक्त 5–7 कार्यदिवस; बैंक और तरीके पर निर्भर"
                    />
                  </td>
                </tr>
              </tbody>
            </table>
          )}
          <section id="policy-contact">
            <h2>
              <L en="Contact and support" hi="संपर्क और सहायता" />
            </h2>
            <dl className="policy-contact-list">
              {[
                [hi ? 'कानूनी संचालक' : 'Legal operator', settings.legalOperator],
                [hi ? 'पता' : 'Address', settings.address],
                [hi ? 'गोपनीयता संपर्क' : 'Privacy contact', settings.privacyEmail],
                [hi ? 'शिकायत संपर्क' : 'Grievance contact', settings.grievanceContact],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>
                    {value ||
                      (hi
                        ? 'प्रकाशन से पहले स्वीकृत जानकारी आवश्यक'
                        : 'Approved information required before publication')}
                  </dd>
                </div>
              ))}
            </dl>
            {settings.processorSummary && <p>{settings.processorSummary}</p>}
            {settings.retentionSummary && <p>{settings.retentionSummary}</p>}
            <a href="/contact">
              <L en="Contact reception" hi="रिसेप्शन से संपर्क करें" />
            </a>
          </section>
          {versions.length > 1 && (
            <section>
              <h2>
                <L en="Published history" hi="प्रकाशित इतिहास" />
              </h2>
              {versions.map((p) => (
                <p key={p.id}>
                  <a href={`/policies/${p.kind}?version=${encodeURIComponent(p.version)}`}>
                    {p.version} · {p.effectiveFrom?.slice(0, 10)}
                  </a>
                </p>
              ))}
            </section>
          )}
          <nav className="related-policies" aria-label="Related policies">
            {(['privacy', 'terms', 'refund'] as const)
              .filter((k) => k !== doc.kind)
              .map((k) => (
                <a key={k} href={`/policies/${k}`}>
                  <L
                    en={
                      k === 'privacy'
                        ? 'Privacy policy'
                        : k === 'terms'
                          ? 'Terms and conditions'
                          : 'Cancellation and refund policy'
                    }
                    hi={
                      k === 'privacy'
                        ? 'गोपनीयता नीति'
                        : k === 'terms'
                          ? 'नियम और शर्तें'
                          : 'रद्दीकरण और धनवापसी नीति'
                    }
                  />
                </a>
              ))}
          </nav>
        </article>
      </div>
    </div>
  );
}
