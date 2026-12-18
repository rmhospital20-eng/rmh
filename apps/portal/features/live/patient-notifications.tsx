'use client';
import { useEffect, useState } from 'react';
import { Button, Badge, L } from '@hms/ui';
import { v2 } from './v2-client';
import { when, human } from './client';
import { Panel, useAction } from './shared';
type Message = {
  id: string;
  template: string;
  channel: string;
  state: string;
  createdAt: string;
  readAt: string | null;
};
const titles: Record<string, [string, string]> = {
  appointment_confirmed: ['Appointment confirmed', 'अपॉइंटमेंट की पुष्टि'],
  appointment_changed: ['Appointment updated', 'अपॉइंटमेंट में बदलाव'],
  appointment_cancelled: ['Appointment cancelled', 'अपॉइंटमेंट रद्द'],
  payment_received: ['Payment received', 'भुगतान प्राप्त'],
  prescription_corrected: ['Prescription correction available', 'पर्चे में सुधार उपलब्ध'],
  record_available: ['A document is available', 'दस्तावेज़ उपलब्ध है'],
  reminder_24h: ['Upcoming appointment reminder', 'आगामी अपॉइंटमेंट की याद'],
  reminder_1h: ['Upcoming appointment reminder', 'आगामी अपॉइंटमेंट की याद'],
  refund_initiated: ['Refund initiated', 'धनवापसी शुरू'],
  refund_failed: ['Refund needs attention', 'धनवापसी पर ध्यान आवश्यक'],
  refund_processed: ['Refund processing updated', 'धनवापसी की स्थिति बदली'],
  followup_reminder: ['Follow-up reminder', 'फॉलो-अप की याद'],
};
export function PatientNotifications() {
  const [rows, setRows] = useState<Message[]>([]),
    [more, setMore] = useState(false);
  const a = useAction();
  const load = async (before?: string) => {
    const list = await v2<Message[]>(
      'patient/notifications' + (before ? '?before=' + encodeURIComponent(before) : ''),
    );
    setRows((old) => (before ? [...old, ...list.filter((n) => !old.some((o) => o.id === n.id))] : list));
    setMore(list.length === 50);
  };
  useEffect(() => {
    void a.run(() => load());
  }, []);
  return (
    <Panel title="Notification centre">
      {a.feedback}
      <p>
        <L
          en="Visit, payment and document updates for your authorised account. Delivery status and read status are separate."
          hi="आपके अधिकृत खाते की मुलाकात, भुगतान और दस्तावेज़ संबंधी सूचनाएँ। संदेश पहुँचने और पढ़ने की स्थिति अलग हैं।"
        />
      </p>
      {!rows.length && (
        <p>
          <L en="No notifications yet." hi="अभी कोई सूचना नहीं है।" />
        </p>
      )}
      <div className="ops-items">
        {rows.map((n) => {
          const title = titles[n.template] || ['Hospital update', 'अस्पताल की सूचना'];
          return (
            <article className="ops-item" key={n.id}>
              <strong>
                <L en={title[0]} hi={title[1]} />
              </strong>{' '}
              <Badge>{n.readAt ? <L en="Read" hi="पढ़ा गया" /> : <L en="Unread" hi="अपठित" />}</Badge>
              <p>
                {when(n.createdAt)} · {n.channel} ·{' '}
                <L
                  en={n.state === 'sent' ? 'Accepted by provider' : human(n.state)}
                  hi={n.state === 'sent' ? 'प्रदाता ने स्वीकार किया' : undefined}
                />
              </p>
              <div className="live-actions">
                <Button href="/my-bookings" variant="secondary">
                  View appointment
                </Button>
                {!n.readAt && (
                  <Button
                    disabled={a.busy}
                    variant="secondary"
                    onClick={() =>
                      void a.run(async () => {
                        await v2('patient/notifications/read', { id: n.id });
                        await load();
                      })
                    }
                  >
                    <L en="Mark as read" hi="पढ़ा हुआ दर्ज करें" />
                  </Button>
                )}
              </div>
            </article>
          );
        })}
      </div>
      {more && (
        <Button
          disabled={a.busy}
          variant="secondary"
          onClick={() => void a.run(() => load(rows.at(-1)?.createdAt))}
        >
          <L en="Load earlier notifications" hi="पुरानी सूचनाएँ दिखाएँ" />
        </Button>
      )}
    </Panel>
  );
}
