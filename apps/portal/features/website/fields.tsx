'use client';
import { Field } from '@hms/ui';
import type { LocalText } from '@hms/types/media';
import type { WebsiteAsset } from '@hms/types/website';
export const emptyPair = (): LocalText => ({ en: '', hi: '' });
export function BilingualField({
  label,
  value,
  onChange,
  rows = 2,
}: {
  label: string;
  value: LocalText;
  onChange: (value: LocalText) => void;
  rows?: number;
}) {
  return (
    <div className="form-grid website-pair">
      <Field label={`${label} · English`}>
        <textarea
          rows={rows}
          maxLength={20000}
          value={value.en}
          onChange={(e) => onChange({ ...value, en: e.target.value })}
        />
      </Field>
      <Field label={`${label} · हिन्दी`}>
        <textarea
          lang="hi"
          rows={rows}
          maxLength={20000}
          value={value.hi}
          onChange={(e) => onChange({ ...value, hi: e.target.value })}
        />
      </Field>
    </div>
  );
}
export function AssetSelect({
  label,
  value = '',
  assets,
  onChange,
}: {
  label: string;
  value?: string;
  assets: WebsiteAsset[];
  onChange: (value: string) => void;
}) {
  const selected = assets.find((a) => a.id === value);
  return (
    <Field label={label}>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">No image selected</option>
        {assets
          .filter((a) => !['archived', 'revoked'].includes(a.status))
          .map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} · {a.status}
              {a.uses.length ? ` · ${a.uses.length} published use(s)` : ''}
            </option>
          ))}
      </select>
      {selected && (
        <small>
          {selected.width} × {selected.height}px · {Math.ceil(selected.bytes / 1024)} KB
          {selected.uses.length ? ' · Check existing placements before unrelated reuse.' : ''}
        </small>
      )}
    </Field>
  );
}
export function ReviewChecklist({
  value,
  onChange,
  media = false,
  provisional = false,
  video = false,
  asset = false,
}: {
  value: Record<string, string | boolean>;
  onChange: (value: Record<string, string | boolean>) => void;
  media?: boolean;
  provisional?: boolean;
  video?: boolean;
  asset?: boolean;
}) {
  const fields: [string, string][] = [
    ...(!asset
      ? ([
          ['editorial', 'I completed the required editorial/medical review.'],
          ['translation', 'I reviewed the supplied Hindi text against this revision.'],
        ] as [string, string][])
      : []),
    ...(media || asset
      ? ([
          ['permissions', 'Copyright/reproduction permission is documented.'],
          ['privacy', 'Privacy review is complete.'],
          ['consent', 'Any necessary depicted-person consent is documented, or reviewed as not applicable.'],
          [
            'institutional',
            'Any necessary institutional permission is documented, or reviewed as not applicable.',
          ],
        ] as [string, string][])
      : []),
    ...(provisional
      ? ([
          [
            'resolveProvisional',
            'The provisional verification/privacy questions have been resolved for this revision.',
          ],
        ] as [string, string][])
      : []),
    ...(video
      ? ([
          ['availability', 'Availability and any supplied duration were verified for each video.'],
          ['embedding', 'Embedding permission was verified for each video.'],
        ] as [string, string][])
      : []),
  ];
  return (
    <fieldset className="website-review-fields">
      <legend>Completed independent review</legend>
      <Field label="Review reference (private; do not attach consent documents here)">
        <input
          maxLength={300}
          value={String(value.reference || '')}
          onChange={(e) => onChange({ ...value, reference: e.target.value })}
        />
      </Field>
      {fields.map(([key, label]) => (
        <label className="check-field" key={key}>
          <input
            type="checkbox"
            checked={value[key] === true}
            onChange={(e) => onChange({ ...value, [key]: e.target.checked })}
          />
          {label}
        </label>
      ))}
    </fieldset>
  );
}
