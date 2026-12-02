'use client';
import Image from 'next/image';
import type { WebsiteAsset, WebsiteDocument } from '@hms/types/website';
import { safePublicUrl, youtubeId } from '@hms/validation/website';
export function PrivateWebsitePreview({
  document: d,
  language,
  assets,
}: {
  document: WebsiteDocument;
  language: 'en' | 'hi';
  assets: WebsiteAsset[];
}) {
  const hi = language === 'hi',
    image = assets.find((a) => a.id === (d.media?.imageAssetId || d.assetId));
  return (
    <article className="website-private-preview" lang={hi && d.bodyHi ? 'hi' : 'en'}>
      <p className="website-preview-label">
        Private {language.toUpperCase()} preview · current working revision
      </p>
      <h1>{hi ? d.titleHi || d.title : d.title}</h1>
      <p className="website-preview-summary">{hi ? d.summaryHi || d.summary : d.summary}</p>
      {hi && !d.bodyHi && <p>English content shown; the Hindi body is missing.</p>}
      {image && (
        <Image
          unoptimized
          src={`/api/v2/website-assets/${image.id}`}
          alt={hi ? image.altHi : image.alt}
          width={image.width}
          height={image.height}
        />
      )}
      {(hi ? d.bodyHi || d.body : d.body).split(/\n\s*\n/).map((p, i) =>
        p.startsWith('## ') ? (
          <h2 key={i}>{p.slice(3)}</h2>
        ) : (
          <p className="website-preview-paragraph" key={i}>
            {p}
          </p>
        ),
      )}
      {d.media && (
        <>
          <p>
            <strong>{d.media.publisher[language]}</strong>
          </p>
          {d.media.radio && (
            <dl>
              {Object.entries(d.media.radio).map(([key, value]) => (
                <div key={key}>
                  <dt>{key === 'scheduledTime' ? 'Scheduled time' : key}</dt>
                  <dd>{value[language]}</dd>
                </div>
              ))}
            </dl>
          )}
          {d.media.dates.map((date, i) => (
            <p key={i}>
              {date.date || 'Undated'} · {date.type} · {date.provenance[language]}
            </p>
          ))}
          {d.media.clips.map((clip, i) => {
            const asset = assets.find((a) => a.id === clip.assetId);
            return (
              <figure key={i}>
                {asset && (
                  <Image
                    unoptimized
                    src={`/api/v2/website-assets/${asset.id}`}
                    alt={hi ? asset.altHi : asset.alt}
                    width={asset.width}
                    height={asset.height}
                  />
                )}
                <figcaption>
                  <strong>{clip.title[language]}</strong>
                  <p>{clip.attribution[language]}</p>
                  <p>{clip.quality[language]}</p>
                </figcaption>
              </figure>
            );
          })}
          {d.media.videos.map((video, i) => (
            <section key={i}>
              <h2>{video.title[language]}</h2>
              <p>{video.publisher[language]}</p>
              {youtubeId(video.id) && (
                <a
                  href={`https://www.youtube.com/watch?v=${youtubeId(video.id)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open source video ↗
                </a>
              )}
            </section>
          ))}
          {d.media.sources.map((source, i) =>
            safePublicUrl(source.url) ? (
              <p key={i}>
                <a href={source.url} target="_blank" rel="noopener noreferrer">
                  {source.title[language]}
                </a>
              </p>
            ) : null,
          )}
        </>
      )}
    </article>
  );
}
