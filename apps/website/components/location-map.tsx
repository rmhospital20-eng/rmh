export function LocationMap({ query, preview = false }: { query: string; preview?: boolean }) {
  return (
    <div className="location-map">
      <iframe
        title={`Location map: ${preview ? 'Sasaram, Bihar' : query}`}
        src={`https://maps.google.com/maps?q=${encodeURIComponent(query)}&z=13&output=embed`}
        loading="lazy"
        referrerPolicy="no-referrer"
        allowFullScreen
      />
      <div className="location-map-caption">
        <span>{preview ? 'Sasaram, Bihar' : query}</span>
        <a
          href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          Open map
        </a>
      </div>
      {preview && (
        <small className="map-placeholder-note">
          City pin shown · replace with the exact hospital location.
        </small>
      )}
    </div>
  );
}
