import { L } from '@hms/ui';
import Image from 'next/image';
import { photos, type PhotoKey } from '../lib/photos';

export function Photo({
  name,
  className = '',
  priority = false,
  caption = true,
  sizes = '(max-width: 760px) 100vw, 50vw',
}: {
  name: PhotoKey;
  className?: string;
  priority?: boolean;
  caption?: boolean;
  sizes?: string;
}) {
  const photo = photos[name];
  return (
    <div className={`care-photo ${className}`} data-protected-image>
      <Image
        src={photo.src}
        alt={photo.alt}
        fill
        sizes={sizes}
        priority={priority}
        style={{ objectFit: 'cover', objectPosition: photo.position }}
      />
      {caption && (
        <span className="photo-caption">
          <L en={'AI-generated · Illustrative'} />
        </span>
      )}
    </div>
  );
}
