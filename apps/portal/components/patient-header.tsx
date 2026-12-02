import { Brand, Icon, L, LanguageLink, LanguageSwitch } from '@hms/ui';

export function PatientHeader({
  websiteUrl,
  booking = false,
  myBookings = false,
}: {
  websiteUrl: string;
  booking?: boolean;
  myBookings?: boolean;
}) {
  const links = (
    <>
      {booking && (
        <LanguageLink href="/manage-booking">
          <L en="Manage booking" />
        </LanguageLink>
      )}
      {myBookings && (
        <LanguageLink href="/my-bookings">
          <L en="My bookings" />
        </LanguageLink>
      )}
      <LanguageLink href={websiteUrl}>
        <L en="Return to website" />
        <Icon name="arrow" size={16} />
      </LanguageLink>
    </>
  );

  return (
    <header className="booking-header">
      <div className="booking-header-inner">
        <Brand href={websiteUrl} />
        <div className="patient-header-actions">
          <nav className="patient-header-links" aria-label="Patient navigation">
            {links}
          </nav>
          <LanguageSwitch />
          <details className="patient-header-menu">
            <summary aria-label="Open patient navigation">
              <Icon name="menu" size={22} />
            </summary>
            <nav aria-label="Patient navigation">{links}</nav>
          </details>
        </div>
      </div>
    </header>
  );
}
