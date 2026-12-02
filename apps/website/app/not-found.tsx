import { Button, L } from '@hms/ui';
export default function NotFound() {
  return (
    <section className="site-container site-section reading-width error-state">
      <p className="eyebrow">404</p>
      <h1>
        <L en="Page not found" hi="पृष्ठ नहीं मिला" />
      </h1>
      <p>
        <L
          en="This page may have moved. Use the navigation to find hospital information or contact reception for help."
          hi="यह पृष्ठ दूसरी जगह हो सकता है। अस्पताल की जानकारी के लिए नेविगेशन देखें या सहायता के लिए रिसेप्शन से संपर्क करें।"
        />
      </p>
      <div className="contact-inline-actions">
        <Button href="/">
          <L en="Home" hi="मुखपृष्ठ" />
        </Button>
        <Button href="/contact" variant="secondary">
          <L en="Contact hospital" hi="अस्पताल से संपर्क करें" />
        </Button>
      </div>
    </section>
  );
}
