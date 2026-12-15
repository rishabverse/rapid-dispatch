import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  bookingEvent,
  maskPhone,
  notificationsFor,
  smsLogLine,
  smsText,
  type DomainEvent,
} from '../../src/domain/notifications.js';
import { InMemoryQueue } from '../../src/events/memoryQueue.js';
import { createNotificationHandler } from '../../src/events/notificationHandler.js';
import type { Booking } from '../../src/types/api.js';

const booking: Booking = {
  id: '6f1c2f43-8a9e-4d2b-9c41-2b7f0d4e5a10',
  patientName: 'Ravi Kumar',
  phone: '+919876543210',
  pickup: { latitude: 17.4401, longitude: 78.3489 },
  pickupAddress: null,
  pickupArea: 'Gachibowli',
  priority: 'critical',
  status: 'assigned',
  hospital: { id: 'h1', name: 'CityCare Hospital' },
  ambulance: { id: 'a1', vehicleNumber: 'TS09EA1001', type: 'ALS' },
  distanceKm: 2.31,
  etaMinutes: 7,
  notes: null,
  noAmbulanceSince: null,
  createdAt: '2026-12-15T10:20:00.000Z',
  updatedAt: '2026-12-15T10:21:04.000Z',
};

const assigned = bookingEvent('booking.assigned', booking, '2026-12-15T10:21:04.000Z');
const completed = bookingEvent(
  'booking.completed',
  { ...booking, status: 'completed' },
  '2026-12-15T10:58:00.000Z',
);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('notification events', () => {
  it('builds the event contract of scoping doc 8.1 with a deterministic id', () => {
    expect(assigned).toEqual({
      eventId: `booking.assigned:${booking.id}`,
      type: 'booking.assigned',
      version: 1,
      occurredAt: '2026-12-15T10:21:04.000Z',
      payload: {
        bookingId: booking.id,
        patientName: 'Ravi Kumar',
        phone: '+919876543210',
        priority: 'critical',
        ambulance: { vehicleNumber: 'TS09EA1001', type: 'ALS' },
        hospital: { name: 'CityCare Hospital' },
        etaMinutes: 7,
      },
    });
    expect(completed.payload.etaMinutes).toBeNull();
  });
});

describe('notificationsFor', () => {
  const entry = (toStatus: Booking['status'], changedAt: string) => ({
    fromStatus: null,
    toStatus,
    ambulanceId: null,
    reason: null,
    changedAt,
  });

  it('rebuilds one SMS per assigned / completed history row, oldest first', () => {
    const history = [
      entry('requested', '2026-12-15T10:20:00.000Z'),
      entry('assigned', '2026-12-15T10:21:04.000Z'),
      entry('en_route', '2026-12-15T10:22:00.000Z'),
      entry('at_pickup', '2026-12-15T10:29:00.000Z'),
      entry('to_hospital', '2026-12-15T10:35:00.000Z'),
      entry('completed', '2026-12-15T10:58:00.000Z'),
    ];
    expect(notificationsFor({ ...booking, status: 'completed' }, history)).toEqual([
      {
        event: 'booking.assigned',
        at: '2026-12-15T10:21:04.000Z',
        to: '+919876543210',
        text: smsText(assigned),
      },
      {
        event: 'booking.completed',
        at: '2026-12-15T10:58:00.000Z',
        to: '+919876543210',
        text: smsText(completed),
      },
    ]);
  });

  it('puts the waiting SMS first when no ambulance was free at first', () => {
    const history = [
      entry('requested', '2026-12-15T10:20:00.000Z'),
      entry('assigned', '2026-12-15T10:31:00.000Z'),
    ];
    const waited = { ...booking, noAmbulanceSince: '2026-12-15T10:20:01.000Z' };
    const sms = notificationsFor(waited, history);
    expect(sms.map((n) => [n.event, n.at])).toEqual([
      ['booking.waiting', '2026-12-15T10:20:01.000Z'],
      ['booking.assigned', '2026-12-15T10:31:00.000Z'],
    ]);
    expect(sms[0]!.text).toBe(
      'RapidDispatch: Hi Ravi, we have your request. All ambulances are busy right now; the ' +
        'nearest one will be sent to you as soon as it is free. In a life-threatening ' +
        'emergency also call 108.',
    );
  });

  it('has nothing for a booking cancelled before assignment', () => {
    const history = [
      entry('requested', '2026-12-15T10:20:00.000Z'),
      entry('cancelled', '2026-12-15T10:21:00.000Z'),
    ];
    expect(notificationsFor({ ...booking, ambulance: null, status: 'cancelled' }, history)).toEqual(
      [],
    );
  });
});

describe('SMS template (scoping doc 8.3)', () => {
  it('words the assignment and completion texts', () => {
    expect(smsText(assigned)).toBe(
      'RapidDispatch: Hi Ravi, ambulance TS09EA1001 (ALS) is on its way to you. ETA ~7 min. ' +
        'You will be taken to CityCare Hospital.',
    );
    expect(smsText(completed)).toBe(
      'RapidDispatch: Ravi, you have reached CityCare Hospital. Wishing you a quick recovery.',
    );
  });

  it('greets a one-word name and still reads well without an ETA', () => {
    const e: DomainEvent = {
      ...assigned,
      payload: { ...assigned.payload, patientName: '  Lakshmi ', etaMinutes: null },
    };
    expect(smsText(e)).toBe(
      'RapidDispatch: Hi Lakshmi, ambulance TS09EA1001 (ALS) is on its way to you. ' +
        'You will be taken to CityCare Hospital.',
    );
  });

  it('masks the phone number in logs', () => {
    expect(maskPhone('+919876543210')).toBe('+91 98XXXXX210');
    expect(maskPhone('+15551234567')).toBe('+15…567');
    expect(smsLogLine(assigned)).toBe(
      `[SMS] to=+91 98XXXXX210 event=booking.assigned booking=${booking.id} ` +
        `text="${smsText(assigned)}"`,
    );
    expect(smsLogLine(assigned)).not.toContain('9876543210');
  });
});

describe('notification handler', () => {
  // T-50
  it('logs the formatted SMS with a masked phone', async () => {
    const log = vi.fn();
    await createNotificationHandler({ log })(assigned);
    expect(log).toHaveBeenCalledExactlyOnceWith(smsLogLine(assigned));
  });

  // T-51
  it('logs an event delivered twice only once', async () => {
    const log = vi.fn();
    const handle = createNotificationHandler({ log });
    await handle(assigned);
    await handle(structuredClone(assigned));
    await handle(completed);
    expect(log.mock.calls.map(([line]) => line)).toEqual([
      smsLogLine(assigned),
      `[SMS] skipped duplicate event=booking.assigned id=${assigned.eventId}`,
      smsLogLine(completed),
    ]);
  });

  it('remembers a bounded number of event ids', async () => {
    const handle = createNotificationHandler({ log: () => {}, maxRemembered: 1 });
    await handle(assigned);
    await handle(completed);
    expect([...handle.processed]).toEqual([completed.eventId]);
  });
});

describe('InMemoryQueue', () => {
  it('records events and delivers them on a later tick', async () => {
    const queue = new InMemoryQueue();
    const seen: string[] = [];
    queue.start(async (e) => {
      seen.push(e.eventId);
    });
    await queue.publish(assigned);
    expect(seen).toEqual([]);
    await queue.drain();
    expect(seen).toEqual([assigned.eventId]);
    expect(queue.published).toEqual([assigned]);
  });

  it('retries a failing handler, then dead-letters the event', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const queue = new InMemoryQueue({ maxReceives: 3 });
    const handler = vi
      .fn<(e: DomainEvent) => Promise<void>>()
      .mockRejectedValueOnce(new Error('sms gateway down'))
      .mockResolvedValueOnce(undefined);
    queue.start(handler);
    await queue.publish(assigned);
    await queue.drain();
    expect(handler).toHaveBeenCalledTimes(2);
    expect(queue.deadLetters).toEqual([]);

    const broken = vi.fn().mockRejectedValue(new Error('still down'));
    queue.start(broken);
    await queue.publish(completed);
    await queue.drain();
    expect(broken).toHaveBeenCalledTimes(3);
    expect(queue.deadLetters).toEqual([completed]);
  });
});
