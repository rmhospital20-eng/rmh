'use client';
import { useState } from 'react';
import { Badge, Button, Field, Notice } from '@hms/ui';
import type { WebsiteContentRow, WebsiteDashboard, WebsiteDocument } from '@hms/types/website';
import { websiteIssues, websiteImageSlots } from '@hms/validation/website';
import { AssetSelect, ReviewChecklist } from './fields';
import { MediaEditor } from './media-editor';
import { PrivateWebsitePreview } from './private-preview';
import { ask } from '../../components/confirm';
export function WebsiteContentEditor({
  row,
  document: d,
  onChange,
  data,
  permissions,
  busy,
  dirty,
  save,
  transition,
  close,
}: {
  row: WebsiteContentRow | null;
  document: WebsiteDocument;
  onChange: (value: WebsiteDocument) => void;
  data: WebsiteDashboard;
  permissions: string[];
  busy: boolean;
  dirty: boolean;
  save: () => void;
  transition: (action: string, review: Record<string, string | boolean>) => void;
  close: () => void;
}) {
  const [language, setLanguage] = useState<'en' | 'hi' | 'compare'>('compare'),
    [preview, setPreview] = useState<'en' | 'hi' | null>(null),
    [review, setReview] = useState<Record<string, string | boolean>>({});
  const has = (p: string) => permissions.includes(p),
    editable = has('cms.manage');
  const issues = websiteIssues(d),
    publicationIssues = websiteIssues(d, true);
  const set = (value: Partial<WebsiteDocument>) => onChange({ ...d, ...value });
  const field = (key: keyof WebsiteDocument, label: string, rows = 2, maxLength = 20000) => (
    <Field key={key} label={label}>
      <textarea
        lang={String(key).endsWith('Hi') ? 'hi' : 'en'}
        rows={rows}
        maxLength={maxLength}
        value={String(d[key] || '')}
        onChange={(e) => set({ [key]: e.target.value })}
      />
    </Field>
  );
  return (
    <section className="surface ops-panel stack website-editor">
      <header className="website-editor-heading">
        <div>
          <h2>{row ? 'Content revision' : 'New website content'}</h2>
          {row && (
            <p>
              Revision {row.revision} · <Badge>{row.status}</Badge> · Hindi: {row.translationStatus}
            </p>
          )}
        </div>
        <Button variant="secondary" onClick={close}>
          Close editor
        </Button>
      </header>
      {row?.publishedRevision && row.status !== 'published' && (
        <Notice>
          The published revision stays visible while this working revision is edited and reviewed.
        </Notice>
      )}
      {row?.reviewReference && (
        <p>
          <strong>Independent review:</strong> {row.reviewerName || 'Recorded reviewer'} ·{' '}
          {row.reviewReference}
        </p>
      )}
      <div className="live-actions">
        <Button variant="secondary" onClick={() => setPreview(preview === 'en' ? null : 'en')}>
          Preview English
        </Button>
        <Button variant="secondary" onClick={() => setPreview(preview === 'hi' ? null : 'hi')}>
          Preview Hindi
        </Button>
      </div>
      {preview ? (
        <PrivateWebsitePreview document={d} language={preview} assets={data.assets} />
      ) : (
        <>
          <fieldset disabled={!editable || busy} className="website-edit-fields">
            <div className="form-grid">
              <Field label="Content type">
                <select
                  disabled={!!row}
                  value={d.kind}
                  onChange={(e) => set({ kind: e.target.value as WebsiteDocument['kind'] })}
                >
                  {['page', 'service', 'article', 'faq', 'landing'].map((kind) => (
                    <option key={kind}>{kind}</option>
                  ))}
                </select>
              </Field>
              <Field label="Canonical slug">
                <input
                  required
                  maxLength={80}
                  disabled={!!row?.publishedRevision}
                  value={d.slug}
                  onChange={(e) => set({ slug: e.target.value })}
                />
              </Field>
            </div>
            <div className="website-language-tabs" role="group" aria-label="Editing language">
              {(['en', 'hi', 'compare'] as const).map((lang) => (
                <Button key={lang} variant="secondary" onClick={() => setLanguage(lang)}>
                  {lang === 'en' ? 'English' : lang === 'hi' ? 'हिन्दी' : 'Side by side'}
                </Button>
              ))}
            </div>
            <div className="website-language-columns">
              {language !== 'hi' && (
                <section lang="en">
                  <h3>English</h3>
                  {field('title', 'English title', 2, 160)}
                  {d.slug !== 'home-hero' &&
                    field('summary', 'English summary / short homepage introduction', 3, 400)}
                  {field(
                    'body',
                    d.media
                      ? 'English public editorial'
                      : d.slug === 'home-hero'
                        ? 'Hero supporting text · English'
                        : 'English content',
                    d.slug === 'home-hero' ? 3 : 10,
                  )}
                </section>
              )}
              {language !== 'en' && (
                <section lang="hi">
                  <h3>हिन्दी</h3>
                  {field('titleHi', 'Hindi title', 2, 160)}
                  {d.slug !== 'home-hero' &&
                    field('summaryHi', 'Hindi summary / short homepage introduction', 3, 400)}
                  {field(
                    'bodyHi',
                    d.media
                      ? 'Hindi public editorial'
                      : d.slug === 'home-hero'
                        ? 'Hero supporting text · हिन्दी'
                        : 'Hindi content',
                    d.slug === 'home-hero' ? 3 : 10,
                  )}
                </section>
              )}
            </div>
            {!d.media && (
              <div className="form-grid">
                {field('category', 'Topic / FAQ category', 1, 80)}
                {d.kind === 'article' && field('author', 'Author credit', 1, 120)}
              </div>
            )}
            {d.media && (
              <MediaEditor
                media={d.media}
                onChange={(media) => set({ media })}
                assets={data.assets}
                doctors={data.doctors}
                related={data.items
                  .filter((item) => item.id !== row?.id && item.publishedRevision && item.document.media)
                  .map((item) => ({ id: item.id, title: item.document.title }))}
              />
            )}
            {!d.media && websiteImageSlots(d).length > 0 && (
              <>
                <AssetSelect
                  label="Page image"
                  value={d.assetId}
                  assets={data.assets}
                  onChange={(assetId) =>
                    set({
                      assetId,
                      mediaSlot: websiteImageSlots(d).includes(d.mediaSlot)
                        ? d.mediaSlot
                        : websiteImageSlots(d)[0],
                    })
                  }
                />
                <Field label="Where this image appears">
                  <select value={d.mediaSlot} onChange={(e) => set({ mediaSlot: e.target.value })}>
                    <option value="">Choose placement</option>
                    {websiteImageSlots(d).map((slot) => (
                      <option key={slot} value={slot}>
                        {slot.replaceAll('-', ' ')}
                      </option>
                    ))}
                  </select>
                </Field>
              </>
            )}
            {d.kind === 'service' && (
              <Field label="Actual department">
                <select value={d.departmentId} onChange={(e) => set({ departmentId: e.target.value })}>
                  <option value="">No department association</option>
                  {data.departments.map((dep) => (
                    <option key={dep.id} value={dep.id}>
                      {dep.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {!d.media && (
              <Field label="Eligible doctor association">
                <select
                  value={d.doctorId}
                  onChange={(e) => {
                    const doctor = data.doctors.find((item) => item.id === e.target.value);
                    set({
                      doctorId: e.target.value,
                      ...(d.slug === 'principal-doctor' && doctor
                        ? { body: `/doctors/${doctor.slug}`, bodyHi: `/doctors/${doctor.slug}` }
                        : {}),
                    });
                  }}
                >
                  <option value="">No association</option>
                  {data.doctors.map((doctor) => (
                    <option key={doctor.id} value={doctor.id}>
                      {doctor.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <details className="website-metadata">
              <summary>Homepage selection, dates and metadata</summary>
              <div className="website-checks">
                <label className="check-field">
                  <input
                    type="checkbox"
                    checked={d.featured}
                    onChange={(e) => set({ featured: e.target.checked })}
                  />
                  Featured on homepage where supported
                </label>
                <label className="check-field">
                  <input
                    type="checkbox"
                    checked={d.visible}
                    onChange={(e) => set({ visible: e.target.checked })}
                  />
                  Visible after publication
                </label>
              </div>
              <Field label="Display order">
                <input
                  type="number"
                  min={-999999}
                  max={999999}
                  value={d.displayOrder}
                  onChange={(e) => set({ displayOrder: Number(e.target.value) })}
                />
              </Field>
              <div className="form-grid">
                <Field label="Start time (ISO date/time with timezone)">
                  <input
                    placeholder="2026-12-02T10:00:00+05:30"
                    value={d.startsAt}
                    onChange={(e) => set({ startsAt: e.target.value })}
                  />
                </Field>
                <Field label="Expiry (optional ISO date/time)">
                  <input value={d.expiresAt} onChange={(e) => set({ expiresAt: e.target.value })} />
                </Field>
              </div>
              <div className="form-grid">
                {field('seoTitle', 'SEO title · English', 2, 100)}
                {field('seoTitleHi', 'SEO title · हिन्दी', 2, 100)}
                {field('seoDescription', 'Meta description · English', 3, 200)}
                {field('seoDescriptionHi', 'Meta description · हिन्दी', 3, 200)}
                {field('ogTitle', 'Social title · English', 2, 100)}
                {field('ogTitleHi', 'Social title · हिन्दी', 2, 100)}
                {field('ogDescription', 'Social description · English', 3, 200)}
                {field('ogDescriptionHi', 'Social description · हिन्दी', 3, 200)}
              </div>
              <p>
                These controls affect supported content only. They cannot change booking, providers, indexing
                restrictions or mandatory policy links.
              </p>
            </details>
          </fieldset>
          {issues.length > 0 && (
            <div className="website-validation" role="status">
              <strong>Draft checks</strong>
              <ul>
                {issues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            </div>
          )}
          {!!publicationIssues.length && (
            <details>
              <summary>Publication checks ({publicationIssues.length})</summary>
              <ul>
                {publicationIssues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
      {row?.status === 'medical_review' && has('cms.review') && (
        <ReviewChecklist
          value={review}
          onChange={setReview}
          media={!!d.media}
          provisional={d.media?.provisional}
          video={!!d.media?.videos.length}
        />
      )}
      <div className="live-actions website-editor-actions">
        {editable && (
          <Button disabled={busy || issues.length > 0} onClick={save}>
            {row?.status === 'published' || row?.status === 'archived'
              ? 'Create working draft'
              : 'Save draft'}
          </Button>
        )}
        {row?.status === 'draft' && has('cms.manage') && (
          <Button variant="secondary" disabled={busy || dirty} onClick={() => transition('submit', {})}>
            Submit saved revision
          </Button>
        )}
        {row?.status === 'medical_review' && has('cms.review') && (
          <>
            <Button disabled={busy || dirty} onClick={() => transition('approve', review)}>
              Record independent approval
            </Button>
            <Button disabled={busy || dirty} variant="secondary" onClick={() => transition('return', {})}>
              Return to author
            </Button>
          </>
        )}
        {row?.status === 'approved' && has('cms.publish') && (
          <Button
            disabled={busy || dirty}
            onClick={async () => {
              if (
                await ask({
                  title: 'Publish revision',
                  message: 'Publish this saved, independently approved revision?',
                  confirmLabel: 'Publish',
                })
              )
                transition('publish', {});
            }}
          >
            Publish approved revision
          </Button>
        )}
        {!!row?.publishedRevision && has('cms.publish') && (
          <Button
            variant="secondary"
            disabled={busy || dirty}
            onClick={async () => {
              if (
                await ask({
                  title: 'Unpublish content',
                  message: 'Unpublish this content? The revision history is preserved.',
                  confirmLabel: 'Unpublish',
                  tone: 'danger',
                })
              )
                transition('unpublish', {});
            }}
          >
            Unpublish
          </Button>
        )}
        {row && row.status !== 'archived' && has('cms.publish') && (
          <Button
            variant="secondary"
            disabled={busy || dirty}
            onClick={async () => {
              if (
                await ask({
                  title: 'Archive item',
                  message: 'Archive this item?',
                  confirmLabel: 'Archive',
                  tone: 'danger',
                })
              )
                transition('archive', {});
            }}
          >
            Archive
          </Button>
        )}
      </div>
      <small>
        Review and publication apply to the saved revision. Unsaved edits are never promoted by a workflow
        action.
      </small>
    </section>
  );
}
