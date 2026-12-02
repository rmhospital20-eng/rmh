'use client';
import { Button, Field } from '@hms/ui';
import { mediaCategories } from '@hms/types/media';
import type { WebsiteAsset, WebsiteDashboard, WebsiteMedia } from '@hms/types/website';
import { youtubeId } from '@hms/validation/website';
import { AssetSelect, BilingualField, emptyPair } from './fields';
export function MediaEditor({
  media: m,
  onChange,
  assets,
  doctors,
  related,
}: {
  media: WebsiteMedia;
  onChange: (value: WebsiteMedia) => void;
  assets: WebsiteAsset[];
  doctors: WebsiteDashboard['doctors'];
  related: { id: string; title: string }[];
}) {
  const patch = (value: Partial<WebsiteMedia>) => onChange({ ...m, ...value });
  const dateTypes = ['coverage', 'publication', 'announced-event', 'social-share', 'announcement', 'undated'];
  return (
    <div className="stack website-media-editor">
      <h3>Story formats and publisher</h3>
      <BilingualField
        label="Publisher / broadcaster"
        value={m.publisher}
        onChange={(publisher) => patch({ publisher })}
      />
      <div className="website-checks">
        {mediaCategories.map((c) => (
          <label className="check-field" key={c}>
            <input
              type="checkbox"
              checked={m.categories.includes(c)}
              onChange={(e) =>
                patch({
                  categories: e.target.checked ? [...m.categories, c] : m.categories.filter((v) => v !== c),
                })
              }
            />
            {c}
          </label>
        ))}
      </div>
      <label className="check-field">
        <input
          type="checkbox"
          checked={m.provisional}
          onChange={(e) => patch({ provisional: e.target.checked })}
        />
        Provisional coverage: independent verification/privacy resolution is still needed.
      </label>
      <div className="form-grid">
        <AssetSelect
          label="Primary artwork / thumbnail"
          value={m.imageAssetId}
          assets={assets}
          onChange={(imageAssetId) => patch({ imageAssetId })}
        />
        <AssetSelect
          label="Social preview image"
          value={m.socialAssetId}
          assets={assets}
          onChange={(socialAssetId) => patch({ socialAssetId })}
        />
      </div>
      <section className="website-form-section">
        <h3>Dates and provenance</h3>
        <p>
          Keep source publication, announced event, coverage and sharing dates separate. An announcement does
          not establish a completed broadcast.
        </p>
        {m.dates.map((d, i) => (
          <fieldset className="website-list-item" key={i}>
            <legend>Date {i + 1}</legend>
            <div className="form-grid">
              <Field label="Date type">
                <select
                  value={d.type}
                  onChange={(e) =>
                    patch({ dates: m.dates.map((v, n) => (n === i ? { ...v, type: e.target.value } : v)) })
                  }
                >
                  {dateTypes.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Source date (leave blank if unknown)">
                <input
                  type="date"
                  value={d.date || ''}
                  onChange={(e) =>
                    patch({
                      dates: m.dates.map((v, n) => (n === i ? { ...v, date: e.target.value || null } : v)),
                    })
                  }
                />
              </Field>
            </div>
            <BilingualField
              label="What this date establishes"
              value={d.provenance}
              onChange={(provenance) =>
                patch({ dates: m.dates.map((v, n) => (n === i ? { ...v, provenance } : v)) })
              }
            />
            <Button variant="secondary" onClick={() => patch({ dates: m.dates.filter((_, n) => n !== i) })}>
              Remove date
            </Button>
          </fieldset>
        ))}
        <Button
          variant="secondary"
          onClick={() =>
            patch({ dates: [...m.dates, { date: null, type: 'coverage', provenance: emptyPair() }] })
          }
        >
          Add date
        </Button>
      </section>
      <section className="website-form-section">
        <h3>Newspaper clippings</h3>
        {m.clips.map((c, i) => (
          <fieldset className="website-list-item" key={i}>
            <legend>Clipping {i + 1}</legend>
            <AssetSelect
              label="Clipping image"
              value={c.assetId}
              assets={assets}
              onChange={(assetId) =>
                patch({ clips: m.clips.map((v, n) => (n === i ? { ...v, assetId } : v)) })
              }
            />
            <BilingualField
              label="Newspaper title / caption"
              value={c.title}
              onChange={(title) => patch({ clips: m.clips.map((v, n) => (n === i ? { ...v, title } : v)) })}
            />
            <BilingualField
              label="Public publisher / source-date attribution"
              value={c.attribution}
              onChange={(attribution) =>
                patch({ clips: m.clips.map((v, n) => (n === i ? { ...v, attribution } : v)) })
              }
            />
            <BilingualField
              label="Source quality and legibility"
              value={c.quality}
              onChange={(quality) =>
                patch({ clips: m.clips.map((v, n) => (n === i ? { ...v, quality } : v)) })
              }
            />
            <Button variant="secondary" onClick={() => patch({ clips: m.clips.filter((_, n) => n !== i) })}>
              Remove clipping
            </Button>
          </fieldset>
        ))}
        <Button
          variant="secondary"
          onClick={() =>
            patch({
              clips: [
                ...m.clips,
                { assetId: '', title: emptyPair(), attribution: emptyPair(), quality: emptyPair() },
              ],
            })
          }
        >
          Add clipping
        </Button>
      </section>
      <section className="website-form-section">
        <h3>YouTube videos</h3>
        <p>
          Paste a supported YouTube URL. Syntax validation does not verify availability, duration, rights or
          embedding.
        </p>
        {m.videos.map((v, i) => (
          <fieldset className="website-list-item" key={i}>
            <legend>Video {i + 1}</legend>
            <Field label="YouTube URL or 11-character ID">
              <input
                value={v.id}
                onChange={(e) => {
                  const id = youtubeId(e.target.value);
                  patch({
                    videos: m.videos.map((item, n) =>
                      n === i ? { ...item, id: id || e.target.value } : item,
                    ),
                  });
                }}
              />
            </Field>
            {youtubeId(v.id) && (
              <small>
                Video ID: {youtubeId(v.id)} · https://www.youtube.com/watch?v={youtubeId(v.id)}
              </small>
            )}
            <BilingualField
              label="Video title"
              value={v.title}
              onChange={(title) =>
                patch({ videos: m.videos.map((item, n) => (n === i ? { ...item, title } : item)) })
              }
            />
            <BilingualField
              label="Video publisher"
              value={v.publisher}
              onChange={(publisher) =>
                patch({ videos: m.videos.map((item, n) => (n === i ? { ...item, publisher } : item)) })
              }
            />
            <AssetSelect
              label="Optional video poster"
              value={v.posterAssetId}
              assets={assets}
              onChange={(posterAssetId) =>
                patch({ videos: m.videos.map((item, n) => (n === i ? { ...item, posterAssetId } : item)) })
              }
            />
            <Field label="Duration in seconds (only if verified)">
              <input
                type="number"
                min={1}
                max={999999}
                value={v.durationSeconds || ''}
                onChange={(e) =>
                  patch({
                    videos: m.videos.map((item, n) =>
                      n === i
                        ? { ...item, durationSeconds: e.target.value ? Number(e.target.value) : undefined }
                        : item,
                    ),
                  })
                }
              />
            </Field>
            <Button variant="secondary" onClick={() => patch({ videos: m.videos.filter((_, n) => n !== i) })}>
              Remove video
            </Button>
          </fieldset>
        ))}
        <Button
          variant="secondary"
          onClick={() =>
            patch({ videos: [...m.videos, { id: '', title: emptyPair(), publisher: emptyPair() }] })
          }
        >
          Add YouTube video
        </Button>
      </section>
      <section className="website-form-section">
        <h3>Public source links / recording references</h3>
        {m.sources.map((s, i) => (
          <fieldset className="website-list-item" key={i}>
            <legend>Source {i + 1}</legend>
            <BilingualField
              label="Source title"
              value={s.title}
              onChange={(title) =>
                patch({ sources: m.sources.map((v, n) => (n === i ? { ...v, title } : v)) })
              }
            />
            <Field label="Public HTTPS URL">
              <input
                type="url"
                value={s.url}
                onChange={(e) =>
                  patch({ sources: m.sources.map((v, n) => (n === i ? { ...v, url: e.target.value } : v)) })
                }
              />
            </Field>
            <Button
              variant="secondary"
              onClick={() => patch({ sources: m.sources.filter((_, n) => n !== i) })}
            >
              Remove source
            </Button>
          </fieldset>
        ))}
        <Button
          variant="secondary"
          onClick={() => patch({ sources: [...m.sources, { title: emptyPair(), url: '' }] })}
        >
          Add source link
        </Button>
      </section>
      <section className="website-form-section">
        <h3>Timeline references</h3>
        {m.timeline.map((t, i) => (
          <fieldset className="website-list-item" key={i}>
            <legend>Timeline entry {i + 1}</legend>
            <div className="form-grid">
              <Field label="Date">
                <input
                  type="date"
                  value={t.date || ''}
                  onChange={(e) =>
                    patch({
                      timeline: m.timeline.map((v, n) =>
                        n === i ? { ...v, date: e.target.value || null } : v,
                      ),
                    })
                  }
                />
              </Field>
              <Field label="Date type">
                <select
                  value={t.type}
                  onChange={(e) =>
                    patch({
                      timeline: m.timeline.map((v, n) => (n === i ? { ...v, type: e.target.value } : v)),
                    })
                  }
                >
                  {dateTypes.map((type) => (
                    <option key={type}>{type}</option>
                  ))}
                </select>
              </Field>
            </div>
            <BilingualField
              label="Timeline text"
              value={t.description}
              onChange={(description) =>
                patch({ timeline: m.timeline.map((v, n) => (n === i ? { ...v, description } : v)) })
              }
            />
            <BilingualField
              label="Date provenance"
              value={t.provenance}
              onChange={(provenance) =>
                patch({ timeline: m.timeline.map((v, n) => (n === i ? { ...v, provenance } : v)) })
              }
            />
            <Button
              variant="secondary"
              onClick={() => patch({ timeline: m.timeline.filter((_, n) => n !== i) })}
            >
              Remove timeline entry
            </Button>
          </fieldset>
        ))}
        <Button
          variant="secondary"
          onClick={() =>
            patch({
              timeline: [
                ...m.timeline,
                { date: null, type: 'coverage', description: emptyPair(), provenance: emptyPair() },
              ],
            })
          }
        >
          Add timeline entry
        </Button>
      </section>
      {m.categories.includes('Radio') && (
        <section className="website-form-section">
          <h3>Radio announcement</h3>
          {(['programme', 'station', 'topic', 'participants', 'scheduledTime'] as const).map((key) => (
            <BilingualField
              key={key}
              label={key === 'scheduledTime' ? 'Scheduled time and date context' : key}
              value={m.radio?.[key] || emptyPair()}
              onChange={(value) =>
                patch({
                  radio: {
                    programme: emptyPair(),
                    station: emptyPair(),
                    topic: emptyPair(),
                    participants: emptyPair(),
                    scheduledTime: emptyPair(),
                    ...m.radio,
                    [key]: value,
                  },
                })
              }
            />
          ))}
          <p>
            Add an available approved recording as a source link. No audio player is created from an
            announcement.
          </p>
        </section>
      )}
      <div className="form-grid">
        <Field label="Associated eligible doctor">
          <select
            value={m.associatedDoctorId || ''}
            onChange={(e) => patch({ associatedDoctorId: e.target.value })}
          >
            <option value="">No association</option>
            {doctors.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <fieldset className="website-list-item">
        <legend>Related published stories</legend>
        {related.length ? (
          related.map((s) => (
            <label className="check-field" key={s.id}>
              <input
                type="checkbox"
                checked={m.relatedIds?.includes(s.id) || false}
                onChange={(e) =>
                  patch({
                    relatedIds: e.target.checked
                      ? [...(m.relatedIds || []), s.id]
                      : m.relatedIds?.filter((id) => id !== s.id),
                  })
                }
              />
              {s.title}
            </label>
          ))
        ) : (
          <p>No other published stories are available.</p>
        )}
      </fieldset>
    </div>
  );
}
