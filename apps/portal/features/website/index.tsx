'use client';
import { useEffect, useRef, useState } from 'react';
import { Badge, Button, Field, L, Notice } from '@hms/ui';
import {
  blankWebsiteDocument,
  blankWebsiteMedia,
  type WebsiteContentRow,
  type WebsiteDashboard,
  type WebsiteDocument,
  type WebsiteKind,
} from '@hms/types/website';
import { HospitalPublicSettings, PolicyManagement } from '../live/product';
import { v2 } from '../live/v2-client';
import { useAction } from '../live/shared';
import { WebsiteContentEditor } from './content-editor';
import { AssetLibrary } from './asset-library';
const blankData: WebsiteDashboard = { items: [], assets: [], doctors: [], departments: [], activity: [] };
const sections = [
  ['overview', 'Overview', 'अवलोकन'],
  ['hospital', 'Hospital information', 'अस्पताल की जानकारी'],
  ['homepage', 'Homepage', 'मुखपृष्ठ'],
  ['doctors', 'Doctor profiles', 'चिकित्सक परिचय'],
  ['services', 'Medical services', 'चिकित्सा सेवाएँ'],
  ['facilities', 'Facilities', 'सुविधाएँ'],
  ['media', 'Media & Community', 'मीडिया और समुदाय'],
  ['assets', 'Media library', 'मीडिया संग्रह'],
  ['articles', 'Health Library', 'स्वास्थ्य जानकारी'],
  ['announcements', 'Announcements', 'सूचनाएँ'],
  ['faq', 'FAQs & patient guidance', 'प्रश्न और रोगी मार्गदर्शन'],
  ['translations', 'Translations', 'अनुवाद'],
  ['policies', 'Legal policies', 'कानूनी नीतियाँ'],
  ['seo', 'SEO metadata', 'खोज मेटाडेटा'],
  ['approval', 'Approval queue', 'समीक्षा कतार'],
  ['activity', 'Activity history', 'गतिविधि इतिहास'],
];
export function normalizeWebsiteDocument(raw: WebsiteDocument, data: WebsiteDashboard): WebsiteDocument {
  const d = { ...blankWebsiteDocument(raw.kind), ...raw };
  // Existing version-1 published envelopes open as structured forms; approval flags are never copied into an editor.
  if (d.category === 'media-community' && !d.media) {
    try {
      const m = JSON.parse(d.body);
      const pair = (value: unknown) =>
        !!value &&
        typeof value === 'object' &&
        typeof (value as { en?: unknown }).en === 'string' &&
        typeof (value as { hi?: unknown }).hi === 'string';
      if (
        !m ||
        m.mediaVersion !== 1 ||
        !pair(m.editorial) ||
        !pair(m.publisher) ||
        !['categories', 'dates', 'clips', 'videos', 'sources', 'timeline'].every(
          (key) => !m[key] || Array.isArray(m[key]),
        ) ||
        !(m.categories || []).every((v: unknown) => typeof v === 'string') ||
        !(m.dates || []).every((v: { provenance?: unknown } | null) => v && pair(v.provenance)) ||
        !(m.clips || []).every(
          (v: { title?: unknown; attribution?: unknown; quality?: unknown } | null) =>
            v && pair(v.title) && pair(v.attribution) && pair(v.quality),
        ) ||
        !(m.videos || []).every(
          (v: { title?: unknown; publisher?: unknown; id?: unknown } | null) =>
            v && typeof v.id === 'string' && pair(v.title) && pair(v.publisher),
        ) ||
        !(m.sources || []).every(
          (v: { title?: unknown; url?: unknown } | null) => v && typeof v.url === 'string' && pair(v.title),
        ) ||
        !(m.timeline || []).every(
          (v: { description?: unknown; provenance?: unknown } | null) =>
            v && pair(v.description) && pair(v.provenance),
        )
      )
        throw new Error('Unsupported legacy media structure');
      const imageId = (image: { src?: string } | undefined) => {
        const id = image?.src?.match(/^\/media\/approved\/([0-9a-f-]{36})\.webp$/i)?.[1];
        return data.assets.some((a) => a.id === id) ? id : '';
      };
      if (m.mediaVersion === 1) {
        d.body = m.editorial?.en || '';
        d.bodyHi = m.editorial?.hi || '';
        d.media = {
          ...blankWebsiteMedia(),
          publisher: m.publisher || { en: '', hi: '' },
          categories: m.categories || [],
          dates: m.dates || [],
          provisional: !!m.provisional,
          imageAssetId: imageId(m.image),
          socialAssetId: imageId(m.social),
          associatedDoctorId: data.doctors.some((doctor) => doctor.id === m.associatedDoctorId)
            ? m.associatedDoctorId
            : '',
          clips: (m.clips || []).map(
            (c: {
              image?: { src?: string };
              title: { en: string; hi: string };
              attribution: { en: string; hi: string };
              quality: { en: string; hi: string };
            }) => ({
              assetId: imageId(c.image),
              title: c.title,
              attribution: c.attribution,
              quality: c.quality,
            }),
          ),
          videos: (m.videos || []).map(
            (v: {
              id: string;
              title: { en: string; hi: string };
              publisher: { en: string; hi: string };
              durationSeconds?: number;
            }) => ({
              id: v.id,
              title: v.title,
              publisher: v.publisher,
              ...(v.durationSeconds ? { durationSeconds: v.durationSeconds } : {}),
            }),
          ),
          sources: (m.sources || []).map((s: { title: { en: string; hi: string }; url: string }) => ({
            title: s.title,
            url: s.url,
          })),
          timeline: (m.timeline || []).map(
            (t: {
              date: string | null;
              type: string;
              description: { en: string; hi: string };
              provenance: { en: string; hi: string };
            }) => ({ date: t.date, type: t.type, description: t.description, provenance: t.provenance }),
          ),
        };
      }
    } catch {
      // Recover malformed legacy envelopes through the structured form, without retaining arbitrary flags or JSON.
      d.media = blankWebsiteMedia();
      d.body = '';
      d.bodyHi = '';
    }
  }
  return d;
}
export function WebsiteManagement({ permissions, role = 'admin' }: { permissions: string[]; role?: string }) {
  const [data, setData] = useState<WebsiteDashboard>(blankData),
    [loading, setLoading] = useState(true),
    [loadError, setLoadError] = useState(''),
    [section, setSection] = useState('overview');
  const [query, setQuery] = useState(''),
    [status, setStatus] = useState(''),
    [kind, setKind] = useState(''),
    [page, setPage] = useState(1);
  const [row, setRow] = useState<WebsiteContentRow | null>(null),
    [document, setDocument] = useState<WebsiteDocument | null>(null),
    [dirty, setDirty] = useState(false);
  const editor = useRef<HTMLDivElement>(null),
    a = useAction(),
    has = (p: string) => permissions.includes(p);
  const refresh = async () => {
    const next = await v2<WebsiteDashboard>('product/website');
    setData(next);
    setLoadError('');
    return next;
  };
  useEffect(() => {
    let active = true;
    void v2<WebsiteDashboard>('product/website')
      .then((next) => {
        if (active) setData(next);
      })
      .catch((error) => {
        if (active) setLoadError(error instanceof Error ? error.message : 'Unable to load website records.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);
  const editorOpen = !!document;
  useEffect(() => {
    if (editorOpen) editor.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, [editorOpen]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty) event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const leave = () => !dirty || window.confirm('Discard unsaved website content changes?');
  const open = (item: WebsiteContentRow) => {
    if (!leave()) return;
    setRow(item);
    setDocument(normalizeWebsiteDocument(item.document, data));
    setDirty(false);
  };
  const create = (kind: WebsiteKind = 'page', preset: Partial<WebsiteDocument> = {}) => {
    const existing =
      preset.slug &&
      data.items.find((item) => item.document.slug === preset.slug && item.document.kind === kind);
    if (existing) return open(existing);
    if (!leave()) return;
    setRow(null);
    setDocument({ ...blankWebsiteDocument(kind), ...preset });
    setDirty(false);
  };
  const move = (next: string) => {
    if (!leave()) return;
    setSection(next);
    setDocument(null);
    setRow(null);
    setDirty(false);
    setPage(1);
    setQuery('');
    setKind('');
    setStatus('');
  };
  const save = () =>
    void a.run(async () => {
      if (!document) return;
      const saved = await v2<{ id: string }>('product/website/save', {
        id: row?.id || null,
        version: row?.version || 0,
        document,
      });
      const next = await refresh(),
        item = next.items.find((item) => item.id === saved.id);
      if (item) {
        setRow(item);
        setDocument(normalizeWebsiteDocument(item.document, next));
        setDirty(false);
      }
    }, 'Working draft saved. The published revision was not changed.');
  const transition = (action: string, review: Record<string, string | boolean>) =>
    void a.run(async () => {
      if (!row) return;
      if (dirty) throw new Error('Save or discard your changes before a workflow action.');
      await v2('product/website/transition', { id: row.id, version: row.version, action, review });
      const next = await refresh(),
        item = next.items.find((item) => item.id === row.id);
      if (item) {
        setRow(item);
        setDocument(normalizeWebsiteDocument(item.document, next));
        setDirty(false);
      }
    }, 'Content workflow updated.');
  const matchesSection = (item: WebsiteContentRow) => {
    const d = item.document;
    if (section === 'media') return d.category === 'media-community';
    if (section === 'articles') return d.kind === 'article';
    if (section === 'services') return d.kind === 'service';
    if (section === 'facilities') return d.slug === 'facilities' || d.slug.startsWith('facility-');
    if (section === 'announcements') return d.kind === 'landing' && d.category !== 'media-community';
    if (section === 'faq')
      return d.kind === 'faq' || ['patient-information', 'booking-guide'].includes(d.slug);
    if (section === 'doctors') return d.slug === 'principal-doctor' || d.slug.startsWith('doctor-');
    if (section === 'homepage')
      return ['home-hero', 'about', 'principal-doctor', 'facilities'].includes(d.slug) || d.featured;
    if (section === 'translations') return item.translationStatus !== 'published';
    if (section === 'approval') return ['medical_review', 'approved'].includes(item.status);
    return true;
  };
  const visible = data.items.filter(
    (item) =>
      matchesSection(item) &&
      (!status || item.status === status) &&
      (!kind || item.document.kind === kind) &&
      `${item.document.title} ${item.document.titleHi} ${item.document.slug}`
        .toLocaleLowerCase()
        .includes(query.trim().toLocaleLowerCase()),
  );
  const pageCount = Math.max(1, Math.ceil(visible.length / 12));
  const presets: Record<string, [string, string][]> = {
    homepage: [
      ['home-hero', 'Hero heading and supporting text'],
      ['about', 'Hospital introduction'],
      ['principal-doctor', 'Principal doctor selection'],
      ['facilities', 'Facilities summary'],
    ],
    hospital: [['about', 'Hospital introduction / mission / history']],
    facilities: [['facilities', 'Facilities information']],
    faq: [
      ['patient-information', 'Patient information'],
      ['booking-guide', 'Booking guide'],
    ],
  };
  return (
    <div className="website-management">
      <header className="website-management-heading">
        <div>
          <p className="eyebrow">Public website administration</p>
          <h1>
            <L en="Website Management" hi="वेबसाइट प्रबंधन" />
          </h1>
          <p>Manage real content records through the existing review and publication workflow.</p>
        </div>
        <Button
          variant="secondary"
          disabled={a.busy}
          onClick={() =>
            void a.run(async () => {
              await refresh();
            })
          }
        >
          Refresh records
        </Button>
      </header>
      {a.feedback}
      {loadError && (
        <p className="form-error" role="alert">
          {loadError}
        </p>
      )}
      <div className="website-mobile-section">
        <Field label="Website management section">
          <select value={section} onChange={(e) => move(e.target.value)}>
            {sections.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="website-management-layout">
        <nav className="website-management-nav" aria-label="Website management sections">
          {sections.map(([key, en, hi]) => (
            <button
              key={key}
              type="button"
              aria-current={section === key ? 'page' : undefined}
              onClick={() => move(key)}
            >
              <L en={en} hi={hi} />
            </button>
          ))}
        </nav>
        <div className="stack website-management-main">
          {loading ? (
            <p role="status">Loading authorized website records…</p>
          ) : (
            <>
              {section === 'overview' && (
                <>
                  <div className="website-stat-grid">
                    {[
                      ['Total content', data.totals?.total ?? data.items.length],
                      ['Drafts', data.totals?.draft ?? data.items.filter((i) => i.status === 'draft').length],
                      [
                        'Awaiting review',
                        data.totals?.review ?? data.items.filter((i) => i.status === 'medical_review').length,
                      ],
                      [
                        'Approved',
                        data.totals?.approved ?? data.items.filter((i) => i.status === 'approved').length,
                      ],
                      [
                        'Published revisions',
                        data.totals?.published ?? data.items.filter((i) => i.publishedRevision).length,
                      ],
                      [
                        'Archived',
                        data.totals?.archived ?? data.items.filter((i) => i.status === 'archived').length,
                      ],
                      [
                        'Media stories',
                        data.totals?.media ??
                          data.items.filter((i) => i.document.category === 'media-community').length,
                      ],
                      [
                        'Missing Hindi',
                        data.totals?.missingHindi ??
                          data.items.filter((i) => i.translationStatus === 'missing').length,
                      ],
                      [
                        'Assets needing release',
                        data.assets.filter((i) => i.status === 'pending' || i.status === 'reviewed').length,
                      ],
                    ].map(([label, count]) => (
                      <article className="surface website-stat" key={label}>
                        <strong>{count}</strong>
                        <span>{label}</span>
                      </article>
                    ))}
                  </div>
                  <Notice>
                    Counts come from authorized runtime records (up to 500 items loaded). Repository
                    preparation dossiers and release notes are not automatically imported or counted. Missing
                    translations, unresolved media review and unreleased attached assets prevent publication.
                  </Notice>
                </>
              )}
              {section === 'hospital' && (
                <>
                  {permissions.some((p) => ['settings.manage', 'cms.review', 'cms.publish'].includes(p)) ? (
                    <HospitalPublicSettings permissions={permissions} />
                  ) : (
                    <Notice>
                      Public identity/contact changes use the existing settings authority. You can edit
                      hospital introduction content below; operational fees, schedules, emergency capabilities
                      and legal registrations are managed separately.
                    </Notice>
                  )}
                </>
              )}
              {section === 'policies' ? (
                <PolicyManagement permissions={permissions} />
              ) : section === 'assets' ? (
                <AssetLibrary assets={data.assets} permissions={permissions} refresh={refresh} />
              ) : section === 'activity' ? (
                <section className="surface ops-panel">
                  <h2>Website activity</h2>
                  {has('audit.read') ? (
                    data.activity.length ? (
                      <ul>
                        {data.activity.map((event, i) => (
                          <li key={i}>
                            <strong>{event.action}</strong> · {new Date(event.occurred_at).toLocaleString()} ·{' '}
                            {event.resource_id}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p>No website activity has been recorded.</p>
                    )
                  ) : (
                    <p>The existing audit.read permission is required to view activity history.</p>
                  )}
                </section>
              ) : (
                <>
                  {section === 'doctors' && (
                    <section className="surface ops-panel stack">
                      <h2>Public doctor biographies</h2>
                      <p>
                        Use actual eligible identities. Editing website copy never changes fees, schedules,
                        verification or accounts.
                      </p>
                      {has('settings.manage') && (
                        <Button variant="secondary" href={`/${role}/doctors`}>
                          Open existing doctor management
                        </Button>
                      )}
                      {!data.doctors.length && (
                        <p>
                          No eligible published doctor is available. The development principal is not an
                          operational identity.
                        </p>
                      )}
                      {has('cms.manage') &&
                        data.doctors.map((doctor) => (
                          <Button
                            key={doctor.id}
                            variant="secondary"
                            onClick={() =>
                              create('page', {
                                slug: 'doctor-' + doctor.slug,
                                title: doctor.name,
                                doctorId: doctor.id,
                              })
                            }
                          >
                            Edit biography: {doctor.name}
                          </Button>
                        ))}
                    </section>
                  )}
                  {section === 'services' && has('settings.manage') && (
                    <Button variant="secondary" href={`/${role}/hospital-structure`}>
                      Open existing branches and departments
                    </Button>
                  )}
                  {section === 'translations' && (
                    <Notice>
                      English changes reset revision approval. Hindi text is never automatically treated as
                      reviewed after a change; missing, draft, awaiting review, approved and published are
                      shown separately.
                    </Notice>
                  )}
                  {section === 'seo' && (
                    <Notice>
                      Open a content item and expand its metadata section. Only supported text and approved
                      images are accepted; global indexing restrictions and canonical origins remain outside
                      editorial control.
                    </Notice>
                  )}
                  {presets[section] && has('cms.manage') && (
                    <div className="website-preset-grid">
                      {presets[section].map(([slug, label]) => (
                        <Button
                          key={slug}
                          variant="secondary"
                          onClick={() => create('page', { slug, title: label })}
                        >
                          {label}
                        </Button>
                      ))}
                    </div>
                  )}
                  <section className="surface ops-panel stack">
                    <header className="website-table-heading">
                      <h2>{sections.find((s) => s[0] === section)?.[1] || 'Content'}</h2>
                      {has('cms.manage') && (
                        <div className="live-actions">
                          <Button
                            onClick={() =>
                              section === 'media'
                                ? create('landing', {
                                    category: 'media-community',
                                    media: blankWebsiteMedia(),
                                  })
                                : create(
                                    section === 'articles'
                                      ? 'article'
                                      : section === 'faq'
                                        ? 'faq'
                                        : section === 'services'
                                          ? 'service'
                                          : section === 'announcements'
                                            ? 'landing'
                                            : 'page',
                                  )
                            }
                          >
                            {section === 'media' ? 'Create media story' : 'Create content'}
                          </Button>
                        </div>
                      )}
                    </header>
                    <div className="form-grid">
                      <Field label="Search website content">
                        <input
                          type="search"
                          value={query}
                          onChange={(e) => {
                            setQuery(e.target.value);
                            setPage(1);
                          }}
                        />
                      </Field>
                      <Field label="Content status">
                        <select
                          value={status}
                          onChange={(e) => {
                            setStatus(e.target.value);
                            setPage(1);
                          }}
                        >
                          <option value="">All statuses</option>
                          {['draft', 'medical_review', 'approved', 'published', 'archived'].map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Content type">
                        <select
                          value={kind}
                          onChange={(e) => {
                            setKind(e.target.value);
                            setPage(1);
                          }}
                        >
                          <option value="">All types</option>
                          {['page', 'service', 'article', 'faq', 'landing'].map((k) => (
                            <option key={k}>{k}</option>
                          ))}
                        </select>
                      </Field>
                    </div>
                    {!visible.length ? (
                      <p>No content matches this view. Create a draft or change your filters.</p>
                    ) : (
                      <div className="table-wrap">
                        <table>
                          <thead>
                            <tr>
                              <th>Content</th>
                              <th>Working revision</th>
                              <th>Hindi</th>
                              <th>Published version</th>
                              <th>Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {visible
                              .slice((Math.min(page, pageCount) - 1) * 12, Math.min(page, pageCount) * 12)
                              .map((item) => (
                                <tr key={item.id}>
                                  <td>
                                    <strong>{item.document.title}</strong>
                                    <small>
                                      {item.document.kind} · {item.document.slug}
                                    </small>
                                  </td>
                                  <td>
                                    <Badge>{item.status}</Badge> #{item.revision}
                                  </td>
                                  <td>{item.translationStatus.replaceAll('_', ' ')}</td>
                                  <td>
                                    {item.publishedRevision ? `#${item.publishedRevision}` : 'Not published'}
                                  </td>
                                  <td>
                                    <Button variant="secondary" onClick={() => open(item)}>
                                      Open / preview
                                    </Button>
                                  </td>
                                </tr>
                              ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    {pageCount > 1 && (
                      <nav className="live-actions" aria-label="Content pages">
                        <Button
                          variant="secondary"
                          disabled={page <= 1}
                          onClick={() => setPage((p) => p - 1)}
                        >
                          Previous
                        </Button>
                        <span>
                          Page {Math.min(page, pageCount)} of {pageCount}
                        </span>
                        <Button
                          variant="secondary"
                          disabled={page >= pageCount}
                          onClick={() => setPage((p) => p + 1)}
                        >
                          Next
                        </Button>
                      </nav>
                    )}
                  </section>
                  {document && (
                    <div ref={editor} className="website-editor-anchor">
                      <WebsiteContentEditor
                        key={`${row?.id || 'new'}-${row?.version || 0}`}
                        row={row}
                        document={document}
                        data={data}
                        permissions={permissions}
                        busy={a.busy}
                        dirty={dirty}
                        onChange={(next) => {
                          setDocument(next);
                          setDirty(true);
                        }}
                        save={save}
                        transition={transition}
                        close={() => {
                          if (leave()) {
                            setDocument(null);
                            setDirty(false);
                          }
                        }}
                      />
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
