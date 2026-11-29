'use client';
import { useEffect, useState } from 'react';
import { Button, L, Icon, useLanguage } from '@hms/ui';
export function AppointmentCalendar({
  dates,
  value,
  onChange,
  timezone,
  loading,
}: {
  dates: string[];
  value: string;
  onChange: (v: string) => void;
  timezone: string;
  loading: boolean;
}) {
  const language = useLanguage(),
    locale = language === 'hi' ? 'hi-IN' : 'en-IN';
  const [month, setMonth] = useState(value.slice(0, 7)),
    [view, setView] = useState<'week' | 'month'>('week'),
    [week, setWeek] = useState(0);
  useEffect(() => {
    setMonth(value.slice(0, 7));
    const index = dates.indexOf(value);
    if (index >= 0) setWeek(Math.floor(index / 7));
  }, [value, dates]);
  const year = Number(month.slice(0, 4)),
    m = Number(month.slice(5, 7)) - 1,
    start = new Date(Date.UTC(year, m, 1)),
    offset = (start.getUTCDay() + 6) % 7,
    days = new Date(Date.UTC(year, m + 1, 0)).getUTCDate();
  const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date()),
    latest = new Date(new Date(today + 'T12:00:00Z').getTime() + 30 * 86400000).toISOString().slice(0, 7);
  const move = (delta: number) => setMonth(new Date(Date.UTC(year, m + delta, 1)).toISOString().slice(0, 7)),
    weekDates = dates.slice(week * 7, week * 7 + 7);
  return (
    <section
      className={`appointment-calendar calendar-${view}`}
      aria-label="Appointment date"
      aria-busy={loading}
    >
      <div className="calendar-view-heading">
        <h3>
          <L en="Choose a date" hi="तारीख चुनें" />
        </h3>
        <button
          type="button"
          className="calendar-view-toggle"
          onClick={() => setView(view === 'week' ? 'month' : 'week')}
        >
          <Icon name="calendar" size={15} />
          <L
            en={view === 'week' ? 'Full calendar' : 'Available dates'}
            hi={view === 'week' ? 'पूरा कैलेंडर' : 'उपलब्ध तारीखें'}
          />
        </button>
      </div>
      {view === 'week' ? (
        <>
          <div className="week-calendar-heading">
            <button
              type="button"
              aria-label="Previous available dates"
              disabled={week === 0 || loading}
              onClick={() => setWeek((v) => v - 1)}
            >
              <Icon name="chevron" size={17} className="previous-chevron" />
            </button>
            <strong>
              {new Date((weekDates[0] || value) + 'T12:00:00Z').toLocaleDateString(locale, {
                month: 'long',
                year: 'numeric',
                timeZone: 'UTC',
              })}
            </strong>
            <button
              type="button"
              aria-label="Next available dates"
              disabled={(week + 1) * 7 >= dates.length || loading}
              onClick={() => setWeek((v) => v + 1)}
            >
              <Icon name="chevron" size={17} />
            </button>
          </div>
          <div className="available-date-strip">
            {weekDates.map((day) => {
              const d = new Date(day + 'T12:00:00Z');
              return (
                <button
                  type="button"
                  key={day}
                  aria-label={day}
                  aria-pressed={value === day}
                  disabled={loading}
                  className={value === day ? 'selected' : ''}
                  onClick={() => onChange(day)}
                >
                  <span>{d.toLocaleDateString(locale, { weekday: 'short', timeZone: 'UTC' })}</span>
                  <strong>{d.getUTCDate()}</strong>
                  <span className="date-dot" />
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <>
          <div className="calendar-heading">
            <Button variant="secondary" disabled={month <= today.slice(0, 7)} onClick={() => move(-1)}>
              <L en="Previous month" hi="पिछला महीना" />
            </Button>
            <strong>
              {start.toLocaleDateString(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' })}
            </strong>
            <Button variant="secondary" disabled={month >= latest} onClick={() => move(1)}>
              <L en="Next month" hi="अगला महीना" />
            </Button>
          </div>
          <div className="calendar-week" aria-hidden="true">
            {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
              <span key={i}>{d}</span>
            ))}
          </div>
          <div className="calendar-days">
            {Array.from({ length: offset }, (_, i) => (
              <span key={'blank' + i} />
            ))}
            {Array.from({ length: days }, (_, i) => {
              const day = `${month}-${String(i + 1).padStart(2, '0')}`,
                available = dates.includes(day) && day >= today;
              return (
                <button
                  key={day}
                  type="button"
                  disabled={!available || loading}
                  aria-label={day}
                  aria-pressed={value === day}
                  className={value === day ? 'selected' : ''}
                  onClick={() => onChange(day)}
                >
                  {i + 1}
                  {available && <span className="date-dot" />}
                </button>
              );
            })}
          </div>
        </>
      )}
      <p className="calendar-availability-note" aria-live="polite">
        <L
          en={
            loading
              ? 'Checking available dates…'
              : dates.length
                ? 'Available dates for this doctor.'
                : 'No appointments are currently available in the booking window.'
          }
          hi={
            loading
              ? 'उपलब्ध तारीखें देखी जा रही हैं…'
              : dates.length
                ? 'इस चिकित्सक की उपलब्ध तारीखें।'
                : 'बुकिंग अवधि में अभी समय उपलब्ध नहीं है।'
          }
        />
      </p>
    </section>
  );
}
