import { describe, expect, it } from 'vitest';
import { localDateKey, localTimeKey, venueInstantIso } from '../src/utils';

describe('venue-local reservation values', () => {
  it('derives the management date and time in Los Angeles instead of browser time', () => {
    const startsAt = '2026-12-19T01:30:00.000Z';
    expect(localDateKey(startsAt)).toBe('2026-12-18');
    expect(localTimeKey(startsAt)).toBe('17:30');
  });

  it('keeps a post-midnight UTC instant on the venue service date', () => {
    const startsAt = '2026-12-20T05:00:00.000Z';
    expect(localDateKey(startsAt)).toBe('2026-12-19');
    expect(localTimeKey(startsAt)).toBe('21:00');
  });

  it('uses the correct Pacific offset in winter and summer handoff dates', () => {
    expect(venueInstantIso('2026-01-16', '19:30')).toBe('2026-01-17T03:30:00.000Z');
    expect(venueInstantIso('2026-07-17', '19:30')).toBe('2026-07-18T02:30:00.000Z');
  });
});
