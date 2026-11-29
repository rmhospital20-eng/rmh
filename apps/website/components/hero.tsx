import { Photo } from './photo';
import { Icon, Button, L } from '@hms/ui';
import { portalUrl } from '../lib/config';
export function HospitalIllustration() {
  return (
    <div className="hero-visual">
      <Photo name="team" className="home-hero-photo" priority />
      <div className="float-card float-bottom">
        <span className="icon-tile">
          <Icon name="heart" size={22} />
        </span>
        <div>
          <strong>
            <L en={'Care made personal'} />
          </strong>
          <small>
            <L en={'One connected journey'} />
          </small>
        </div>
      </div>
    </div>
  );
}
export function Hero() {
  return (
    <section className="hero">
      <div className="site-container hero-grid">
        <div className="hero-copy animate-in">
          <span className="eyebrow">
            <L en="Your health. Our priority." />
          </span>
          <h1>
            <L en="Care that feels" />
            <br />
            <em>
              <L en="closer to home." />
            </em>
          </h1>
          <p>
            <L en="A simpler way to find the right doctor, schedule a visit and stay connected to your care — all in one place." />
          </p>
          <div className="hero-actions">
            <Button href={`${portalUrl}/book`} icon="calendar">
              <L en="Book an appointment" />
              <Icon name="arrow" size={17} />
            </Button>
            <Button href="/doctors" variant="secondary">
              <L en="Meet our doctors" />
            </Button>
          </div>
          <div className="hero-proof">
            <span>
              <Icon name="shield" size={17} />
              <L en="Privacy-first" />
            </span>
            <span>
              <Icon name="clock" size={17} />
              <L en="Convenient scheduling" />
            </span>
          </div>
        </div>
        <div className="animate-in delay-1">
          <HospitalIllustration />
        </div>
      </div>
    </section>
  );
}
