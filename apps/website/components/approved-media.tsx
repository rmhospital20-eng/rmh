import Image from 'next/image';
import { access } from 'node:fs/promises';
import path from 'node:path';
import { publicContent, demoPublic } from '../lib/live';
/** An approved placement is used once; missing owner-supplied files produce a clean layout. */
export async function ApprovedMedia({
  slot,
  className = '',
  priority = false,
  fallback = null,
  allowIllustration = false,
}: {
  slot: string;
  className?: string;
  priority?: boolean;
  fallback?: React.ReactNode;
  allowIllustration?: boolean;
}) {
  const approved = (await publicContent()).find((c) => c.mediaSlot === slot && c.mediaPath && c.mediaAlt);
  const illustration =
    demoPublic && allowIllustration ? (await import('../lib/showcase')).showcaseMedia[slot] : null;
  const entry =
    approved || (illustration ? { mediaPath: illustration.src, mediaAlt: illustration.alt } : null);
  if (!entry?.mediaPath) return fallback;
  const root = path.resolve(process.cwd(), 'public'),
    file = path.resolve(root, '.' + entry.mediaPath);
  const runtime = 'mediaAssetId' in entry && !!entry.mediaAssetId && entry.mediaPath === `/media/approved/${entry.mediaAssetId}.webp`;
  if (!file.startsWith(root + path.sep)) return fallback;
  try {
    if (!runtime) await access(file);
  } catch {
    return fallback;
  }
  return (
    <div className={`care-photo ${className}`}>
      <Image
        unoptimized={runtime}
        src={entry.mediaPath}
        alt={entry.mediaAlt!}
        fill
        sizes="(max-width: 760px) 100vw, 50vw"
        preload={priority}
        style={{ objectFit: 'cover' }}
      />
    </div>
  );
}
