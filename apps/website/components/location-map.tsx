'use client';
import { L, useLanguage } from '@hms/ui';
export function LocationMap({ query, compact = false }: { query: string; compact?: boolean }) {
  const lang = useLanguage();
  return (
    <div className={`location-map ${compact ? 'location-map-compact' : ''}`}>
      <iframe
        title={lang === 'hi' ? 'अस्पताल जाने के रास्ते का मानचित्र' : 'Map and directions to the hospital'}
        src={`https://maps.google.com/maps?q=${encodeURIComponent(query)}&z=16&hl=${lang}&output=embed`}
        loading="lazy"
        referrerPolicy="no-referrer"
        allowFullScreen
      />
      <div className="location-map-caption">
        <span>
          <L en="Find us on Google Maps" hi="Google Maps पर रास्ता देखें" />
        </span>
        <a
          href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          <L en="Open map" hi="मानचित्र खोलें" /> ↗
        </a>
      </div>
    </div>
  );
}
