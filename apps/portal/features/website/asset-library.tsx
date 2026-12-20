'use client';
import { useState } from 'react';
import Image from 'next/image';
import { Badge, Button, Field, Notice } from '@hms/ui';
import type { WebsiteAsset } from '@hms/types/website';
import { v2 } from '../live/v2-client';
import { useAction } from '../live/shared';
import { ReviewChecklist } from './fields';
import { Pager, usePaged } from '../live/pager';
import { ask } from '../../components/confirm';
const categories = [
  'Hospital photographs',
  'Doctor portraits',
  'Newspaper clippings',
  'Health camp photographs',
  'Video posters',
  'Radio announcements',
  'Health library images',
  'Website illustrations',
  'Approved branding',
];
export function AssetLibrary({
  assets,
  permissions,
  refresh,
}: {
  assets: WebsiteAsset[];
  permissions: string[];
  refresh: () => Promise<unknown>;
}) {
  const [query, setQuery] = useState(''),
    [category, setCategory] = useState(''),
    [status, setStatus] = useState('');
  const [selected, setSelected] = useState<string | null>(null),
    [review, setReview] = useState<Record<string, string | boolean>>({});
  const [editMeta, setEditMeta] = useState<{
    name: string;
    category: string;
    alt: string;
    altHi: string;
    source: string;
  } | null>(null);
  const [file, setFile] = useState<File | null>(null),
    [meta, setMeta] = useState({ name: '', category: categories[0], alt: '', altHi: '', source: '' });
  const a = useAction(),
    has = (p: string) => permissions.includes(p),
    asset = assets.find((item) => item.id === selected);
  const visible = assets.filter(
    (item) =>
      (!category || item.category === category) &&
      (!status || item.status === status) &&
      `${item.name} ${item.alt} ${item.altHi}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
  );
  const pagedAssets = usePaged(visible, `${category}|${status}|${query}`);
  const action = (item: WebsiteAsset, action: string) =>
    void a.run(async () => {
      const checks = Object.fromEntries(
        Object.entries(review).filter(([key]) =>
          ['reference', 'permissions', 'privacy', 'consent', 'institutional'].includes(key),
        ),
      );
      await v2('product/website/asset-transition', {
        id: item.id,
        version: item.version,
        action,
        review: checks,
      });
      await refresh();
      setReview({});
    }, 'Asset workflow updated.');
  return (
    <div className="stack website-assets">
      {a.feedback}
      <h2>Media library</h2>
      <Notice>
        Uploads are private until independent rights/privacy review, release and use by published content.
        Keep identity evidence, clinical attachments and consent documents outside this library. Replacing an
        image creates a new asset with new approvals.
      </Notice>
      <div className="directory-search form-grid">
        <Field label="Search assets">
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
        </Field>
        <Field label="Asset category">
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
        <Field label="Asset status">
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            {['pending', 'reviewed', 'approved', 'revoked', 'archived'].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </Field>
      </div>
      {!visible.length && <p>No assets match this view. Upload an eligible publication image to begin.</p>}
      <div className="website-asset-grid">
        {pagedAssets.rows.map((item) => (
          <article className="surface website-asset-card" key={item.id}>
            <Image
              unoptimized
              src={`/api/v2/website-assets/${item.id}`}
              alt={item.alt}
              width={item.width}
              height={item.height}
            />
            <h3>{item.name}</h3>
            <Badge>{item.status}</Badge>
            <p>
              {item.category} · {item.width} × {item.height}px · {Math.ceil(item.bytes / 1024)} KB
            </p>
            <p>{item.uses.length} published use(s)</p>
            <Button
              variant="secondary"
              onClick={() => {
                setSelected(item.id);
                setReview({});
                setEditMeta({
                  name: item.name,
                  category: item.category,
                  alt: item.alt,
                  altHi: item.altHi,
                  source: item.source,
                });
              }}
            >
              Open asset
            </Button>
          </article>
        ))}
      </div>
      <Pager {...pagedAssets.pager} />
      {asset && (
        <section className="surface ops-panel stack">
          <h3>{asset.name}</h3>
          <p>Source: {asset.source}</p>
          <p>English alt: {asset.alt}</p>
          <p>Hindi alt: {asset.altHi}</p>
          {asset.reviewReference && (
            <p>
              Independent review: {asset.reviewerName || 'Recorded reviewer'} · {asset.reviewReference}
            </p>
          )}
          {!!asset.uses.length && (
            <div>
              <strong>Published placements</strong>
              <ul>
                {asset.uses.map((use) => (
                  <li key={use.id}>{use.title}</li>
                ))}
              </ul>
            </div>
          )}
          {has('cms.manage') &&
            !asset.uses.length &&
            !['revoked', 'archived'].includes(asset.status) &&
            editMeta && (
              <form
                className="stack"
                onSubmit={(event) => {
                  event.preventDefault();
                  void a.run(async () => {
                    await v2('product/website/asset-metadata', {
                      id: asset.id,
                      version: asset.version,
                      data: editMeta,
                    });
                    await refresh();
                  }, 'Metadata saved; previous approval was invalidated.');
                }}
              >
                <h4>Edit asset metadata</h4>
                {(['name', 'alt', 'altHi', 'source'] as const).map((key) => (
                  <Field key={key} label={key === 'altHi' ? 'Alternative text · हिन्दी' : key}>
                    <textarea
                      required
                      maxLength={key === 'source' ? 1000 : key === 'name' ? 160 : 300}
                      lang={key === 'altHi' ? 'hi' : 'en'}
                      value={editMeta[key]}
                      onChange={(e) => setEditMeta({ ...editMeta, [key]: e.target.value })}
                    />
                  </Field>
                ))}
                <Field label="Asset category">
                  <select
                    value={editMeta.category}
                    onChange={(e) => setEditMeta({ ...editMeta, category: e.target.value })}
                  >
                    {categories.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </Field>
                <Button type="submit" disabled={a.busy}>
                  Save metadata and reset review
                </Button>
              </form>
            )}
          {asset.status === 'pending' && has('cms.review') && (
            <ReviewChecklist value={review} onChange={setReview} asset />
          )}
          <div className="live-actions">
            {asset.status === 'pending' && has('cms.review') && (
              <Button disabled={a.busy} onClick={() => action(asset, 'review')}>
                Record asset review
              </Button>
            )}
            {asset.status === 'reviewed' && has('cms.publish') && (
              <Button disabled={a.busy} onClick={() => action(asset, 'release')}>
                Release reviewed asset
              </Button>
            )}
            {has('cms.publish') && !['revoked', 'archived'].includes(asset.status) && (
              <>
                <Button
                  variant="secondary"
                  disabled={a.busy || !!asset.uses.length}
                  onClick={() => action(asset, 'archive')}
                >
                  Archive unused asset
                </Button>
                <Button
                  variant="secondary"
                  disabled={a.busy}
                  onClick={async () => {
                    if (
                      await ask({
                        title: 'Revoke asset',
                        message: `Revoke this asset and unpublish its ${asset.uses.length} published use(s)?`,
                        confirmLabel: 'Revoke',
                        tone: 'danger',
                      })
                    )
                      action(asset, 'revoke');
                  }}
                >
                  Revoke and unpublish uses
                </Button>
              </>
            )}
            <Button variant="secondary" onClick={() => setSelected(null)}>
              Close asset
            </Button>
          </div>
        </section>
      )}
      {has('cms.manage') && (
        <form
          className="surface ops-panel stack"
          onSubmit={(e) => {
            e.preventDefault();
            void a.run(async () => {
              if (!file) throw new Error('Choose an image first.');
              const form = new FormData();
              form.set('file', file);
              Object.entries(meta).forEach(([key, value]) => form.set(key, value));
              await v2('website-assets', form);
              await refresh();
              setFile(null);
              setMeta({ name: '', category: categories[0], alt: '', altHi: '', source: '' });
            }, 'Private derivative uploaded. Independent review and release are required.');
          }}
        >
          <h3>Upload publication image</h3>
          <p>
            JPEG, PNG, WebP or AVIF · maximum 8 MB / 32 megapixels. A WebP derivative is decoded and stripped
            of metadata; the original is not published or stored here.
          </p>
          <Field label="Image file">
            <input
              type="file"
              required
              accept="image/jpeg,image/png,image/webp,image/avif"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
            />
          </Field>
          <div className="form-grid">
            <Field label="Asset name">
              <input
                required
                maxLength={160}
                value={meta.name}
                onChange={(e) => setMeta({ ...meta, name: e.target.value })}
              />
            </Field>
            <Field label="Category">
              <select value={meta.category} onChange={(e) => setMeta({ ...meta, category: e.target.value })}>
                {categories.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
          </div>
          <div className="form-grid">
            <Field label="Alternative text · English">
              <textarea
                required
                minLength={5}
                maxLength={300}
                value={meta.alt}
                onChange={(e) => setMeta({ ...meta, alt: e.target.value })}
              />
            </Field>
            <Field label="Alternative text · हिन्दी">
              <textarea
                lang="hi"
                required
                minLength={5}
                maxLength={300}
                value={meta.altHi}
                onChange={(e) => setMeta({ ...meta, altHi: e.target.value })}
              />
            </Field>
          </div>
          <Field label="Source and attribution">
            <textarea
              required
              minLength={3}
              maxLength={1000}
              value={meta.source}
              onChange={(e) => setMeta({ ...meta, source: e.target.value })}
            />
          </Field>
          <Button type="submit" disabled={a.busy || !file}>
            {a.busy ? 'Uploading…' : 'Upload private derivative'}
          </Button>
        </form>
      )}
    </div>
  );
}
