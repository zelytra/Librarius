import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { TestProviders } from '../test/utils';
import { http, HttpResponse, server } from '../test/server';
import { resetAuth, setAuthenticated } from '../test/oidcMock';
import { todayIn } from './today';

vi.mock('react-oidc-context', () => import('../test/oidcMock'));

const { useToday } = await import('./today');

/** 31 December 2026 at 23:30 UTC: already 1 January 2027 in Paris (#787). */
const NEW_YEAR_NIGHT = new Date('2026-12-31T23:30:00Z');

describe('todayIn (#787)', () => {
  test('is the date in the zone given, not in UTC', () => {
    expect(todayIn('Europe/Paris', NEW_YEAR_NIGHT)).toBe('2027-01-01');
    expect(todayIn('America/New_York', NEW_YEAR_NIGHT)).toBe('2026-12-31');
  });

  test('falls back to the device zone on none, or on one the runtime does not know', () => {
    const device = todayIn(undefined, NEW_YEAR_NIGHT);
    expect(device).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(todayIn('Not/AZone', NEW_YEAR_NIGHT)).toBe(device);
  });
});

describe('useToday (#787)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NEW_YEAR_NIGHT);
  });
  afterEach(() => {
    vi.useRealTimers();
    resetAuth();
  });

  test('follows the zone of the reader’s profile', async () => {
    setAuthenticated(true);
    server.use(http.get('*/api/me', () => HttpResponse.json({ id: 'alice', timeZone: 'Pacific/Kiritimati' })));
    const { result } = renderHook(() => useToday(), { wrapper: TestProviders });

    // Kiritimati is UTC+14: the next day there by mid-morning.
    await waitFor(() => expect(result.current).toBe('2027-01-01'));
  });
});
