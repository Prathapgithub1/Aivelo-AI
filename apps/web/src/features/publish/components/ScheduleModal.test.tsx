import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { formatIsoInTimeZone, ScheduleModal, zonedDatetimeToUtcIso } from './ScheduleModal';

describe('ScheduleModal timezone utilities & interactions', () => {
  it('converts wall-clock time accurately across IANA timezones including DST', () => {
    // 2027-07-15 10:00 in America/New_York (EDT, UTC-4) -> 14:00Z
    expect(zonedDatetimeToUtcIso('2027-07-15T10:00', 'America/New_York')).toBe(
      '2027-07-15T14:00:00.000Z',
    );
    // 2027-01-15 10:00 in America/New_York (EST, UTC-5) -> 15:00Z
    expect(zonedDatetimeToUtcIso('2027-01-15T10:00', 'America/New_York')).toBe(
      '2027-01-15T15:00:00.000Z',
    );
    // 2027-07-15 10:00 in Asia/Kolkata (IST, UTC+5:30) -> 04:30Z
    expect(zonedDatetimeToUtcIso('2027-07-15T10:00', 'Asia/Kolkata')).toBe(
      '2027-07-15T04:30:00.000Z',
    );
    // Round-trip formatting in target timezone
    expect(formatIsoInTimeZone('2027-07-15T14:00:00.000Z', 'America/New_York')).toBe(
      '2027-07-15T10:00',
    );
  });

  it('submits UTC ISO timestamp matching the selected IANA timezone', () => {
    const onSubmit = vi.fn();
    render(
      <ScheduleModal
        open
        mode="create"
        initialCaption="Test Reel"
        initialScheduledAt="2030-07-15T14:00:00.000Z"
        initialTimezone="America/New_York"
        igUsername="aivelo_edu"
        isSubmitting={false}
        errorMessage={null}
        onClose={vi.fn()}
        onSubmit={onSubmit}
      />,
    );

    const datetimeInput = screen.getByLabelText(/Publish date & time/i) as HTMLInputElement;
    expect(datetimeInput.value).toBe('2030-07-15T10:00');

    fireEvent.change(screen.getByLabelText(/Timezone \(IANA\)/i), {
      target: { value: 'Asia/Kolkata' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Confirm schedule/i }));

    expect(onSubmit).toHaveBeenCalledWith({
      scheduledAt: '2030-07-15T04:30:00.000Z',
      timezone: 'Asia/Kolkata',
      caption: 'Test Reel',
    });
  });

  it('validates past timestamps and closes on Escape or backdrop click', () => {
    const onClose = vi.fn();
    const onSubmit = vi.fn();
    render(
      <ScheduleModal
        open
        mode="create"
        initialCaption="Past Reel"
        initialScheduledAt="2020-01-01T10:00:00.000Z"
        initialTimezone="UTC"
        isSubmitting={false}
        errorMessage={null}
        onClose={onClose}
        onSubmit={onSubmit}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Confirm schedule/i }));
    expect(screen.getByRole('alert').textContent).toMatch(/must be in the future/i);
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('displays server error messages inside role="alert"', () => {
    render(
      <ScheduleModal
        open
        mode="reschedule"
        initialCaption="Err Reel"
        initialScheduledAt="2030-07-15T14:00:00.000Z"
        initialTimezone="UTC"
        isSubmitting={false}
        errorMessage="Schedule conflict detected."
        onClose={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );

    expect(screen.getByRole('alert').textContent).toContain('Schedule conflict detected.');
  });
});
