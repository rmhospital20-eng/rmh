export default function Loading() {
  return (
    <section
      className="site-container site-section"
      aria-busy="true"
      aria-label="Loading hospital information"
    >
      <div className="public-skeleton" />
      <div className="public-skeleton short" />
    </section>
  );
}
