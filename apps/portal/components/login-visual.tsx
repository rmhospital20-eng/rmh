import { Icon, L } from '@hms/ui';
export function LoginVisual() {
  return (
    <div className="login-graphic">
      <div className="login-visual-heading">
        <span>
          <Icon name="stethoscope" size={27} />
        </span>
        <div>
          <strong>
            <L en="Your day, connected" hi="आपके काम का जुड़ा हुआ अनुभव" />
          </strong>
          <p>
            <L en="From arrival to follow-up" hi="आगमन से अगली मुलाकात तक" />
          </p>
        </div>
        <Icon name="shield" size={20} />
      </div>
      <div className="login-workflow">
        <span>
          <Icon name="calendar" />{' '}
          <div>
            <strong>
              <L en="Appointments" />
            </strong>
            <small>
              <L en="Plan and coordinate patient visits" hi="रोगी की मुलाकात का समन्वय" />
            </small>
          </div>
        </span>
        <span>
          <Icon name="stethoscope" />{' '}
          <div>
            <strong>
              <L en="Care & consultations" hi="देखभाल और परामर्श" />
            </strong>
            <small>
              <L en="Keep the care journey connected" hi="देखभाल की जानकारी साथ रखें" />
            </small>
          </div>
        </span>
        <span>
          <Icon name="file" />{' '}
          <div>
            <strong>
              <L en="Patient records" />
            </strong>
            <small>
              <L en="Information for your assigned work" hi="निर्धारित काम के लिए जानकारी" />
            </small>
          </div>
        </span>
      </div>
      <p className="login-access-note">
        <Icon name="lock" size={15} />
        <L en="Access follows your assigned role and branch" hi="पहुँच आपकी निर्धारित भूमिका और शाखा के अनुसार" />
      </p>
    </div>
  );
}
