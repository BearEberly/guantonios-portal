import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { searchAvailability, createHold, confirmReservation, releaseHold, operatorList, operatorAudit, authorizeManager } from '../src/api';
// @ts-expect-error Cloudflare Pages Function modules are JavaScript runtime entry points.
import { callSupabaseRpc, json, readJson } from '../functions/api/demo/_shared.js';

describe('client API wrapper', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async (_url, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (body.partySize === 99) {
        return new Response(JSON.stringify({ ok: false, error: 'invalid_search' }), { status: 400 });
      }
      return new Response(JSON.stringify({ ok: true, available: true, slots: [], echo: body }), { status: 200 });
    }));
  });

  afterEach(() => vi.unstubAllGlobals());

  it('adds a non-sensitive request correlation ID to API responses', async () => {
    const response = json({ ok: true });
    const requestId = response.headers.get('x-request-id');
    expect(requestId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ ok: true });
  });

  it('rejects oversized JSON bodies before parsing them', async () => {
    const body = JSON.stringify({ note: 'x'.repeat(32 * 1024) });
    const request = new Request('https://res.beareberly.com/api/demo/notify', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': String(new TextEncoder().encode(body).byteLength) },
      body
    });
    await expect(readJson(request)).resolves.toBeNull();
  });

  it('posts search criteria without exposing server secrets', async () => {
    await searchAvailability({ date: '2026-09-11', time: '19:30', partySize: 2, section: 'indoor' });
    const call = vi.mocked(fetch).mock.calls[0];
    expect(call[0]).toBe('/api/demo/search');
    const init = call[1] as RequestInit;
    expect(init.method).toBe('POST');
    expect(String(init.body)).toContain('partySize');
    expect(String(init.body)).not.toContain('DEMO_API_SECRET');
    expect(String(init.body)).not.toContain('service_role');
  });

  it('throws clear backend errors', async () => {
    await expect(searchAvailability({ date: '2026-09-11', time: '19:30', partySize: 99 })).rejects.toThrow('invalid_search');
  });

  it('sends hold idempotency and target table keys supplied by the app', async () => {
    await createHold({ date: '2026-09-11', time: '19:30', partySize: 2, section: 'outdoor', idempotencyKey: 'hold_123456789012', targetTableCode: 'P1' });
    await confirmReservation({ holdId: 'hold-id', holdToken: 'token', idempotencyKey: 'confirm_123456789012', firstName: 'Demo', lastName: 'Guest', email: 'demo@example.invalid', mobile: '(209) 555-0199' });
    const bodies = vi.mocked(fetch).mock.calls.map(call => JSON.parse(String((call[1] as RequestInit).body)));
    expect(bodies[0]).toMatchObject({ idempotencyKey: 'hold_123456789012', targetTableCode: 'P1' });
    expect(bodies[1].idempotencyKey).toBe('confirm_123456789012');
  });

  it('posts operator text audit payloads without exposing server secrets', async () => {
    await operatorAudit('operator-token', {
      operation: 'operator_message_preview',
      reference: 'DEMO-1234',
      targetKey: 'DEMO-1234',
      label: 'Running behind',
      body: "Guantonio's: We are running a few minutes behind.",
      side: 'operator',
      actor: { id: 'mia', name: 'Mia', role: 'Lead host' }
    });
    const call = vi.mocked(fetch).mock.calls[0];
    expect(call[0]).toBe('/api/demo/operator/audit');
    const init = call[1] as RequestInit;
    const body = JSON.parse(String(init.body));
    const headers = new Headers(init.headers as HeadersInit);
    expect(headers.get('content-type')).toBe('application/json');
    expect(headers.get('x-demo-operator-token')).toBe('operator-token');
    expect(body).toMatchObject({ operation: 'operator_message_preview', reference: 'DEMO-1234', targetKey: 'DEMO-1234', label: 'Running behind', side: 'operator' });
    expect(body.body).toContain('running a few minutes behind');
    expect(String(init.body)).not.toContain('DEMO_API_SECRET');
    expect(String(init.body)).not.toContain('service_role');
  });

  it('sends a distinct manager credential and approval identity to the verification boundary', async () => {
    await authorizeManager('operator-token', {
      id: 'mia',
      name: 'Mia',
      role: 'Lead host',
      managerApproved: true,
      managerApproverId: 'marco',
      managerApproverName: 'Marco',
      managerApproverRole: 'Floor manager'
    }, 'manager-token');
    const call = vi.mocked(fetch).mock.calls[0];
    const headers = new Headers((call[1] as RequestInit).headers as HeadersInit);
    expect(call[0]).toBe('/api/demo/operator/authorize-manager');
    expect(headers.get('x-demo-operator-token')).toBe('operator-token');
    expect(headers.get('x-demo-manager-approval-token')).toBe('manager-token');
    expect(JSON.parse(String((call[1] as RequestInit).body))).toMatchObject({ actor: { id: 'mia', managerApproverId: 'marco' } });
  });

  it('posts hold releases without exposing server secrets', async () => {
    await releaseHold({ holdId: 'hold-id', holdToken: 'token', actor: 'Mia · Lead host', source: 'Floor · table P1 · 7:30' });
    const call = vi.mocked(fetch).mock.calls[0];
    expect(call[0]).toBe('/api/demo/release-hold');
    const init = call[1] as RequestInit;
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({ holdId: 'hold-id', holdToken: 'token', actor: 'Mia · Lead host', source: 'Floor · table P1 · 7:30' });
    expect(String(init.body)).not.toContain('DEMO_API_SECRET');
    expect(String(init.body)).not.toContain('service_role');
  });

  it('keeps the operator book when a secondary rail fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) => {
      const path = String(url);
      if (path.endsWith('/api/demo/operator/list')) {
        return new Response(JSON.stringify({
          ok: true,
          bookings: [
            {
              reference: 'GT-DEMO-123',
              status: 'confirmed',
              partySize: 2,
              section: 'indoor',
              startsAt: '2026-09-20T02:30:00.000Z',
              endsAt: '2026-09-20T04:00:00.000Z',
              guestLabel: 'Demo Guest'
            }
          ],
          auditEvents: [],
          holds: [],
          waitlist: [{ id: 'stale-waitlist', status: 'waiting' }],
          notifyRequests: [],
          profiles: [],
          tableBlocks: [],
          pacingRules: [],
          tableCombinations: [],
          notifications: []
        }), { status: 200 });
      }
      if (path.endsWith('/api/demo/operator/waitlist')) {
        return new Response(JSON.stringify({ ok: false, error: 'waitlist_down' }), { status: 503 });
      }
      if (path.endsWith('/api/demo/operator/notify')) {
        return new Response(JSON.stringify({ ok: true, notifyRequests: [] }), { status: 200 });
      }
      if (path.endsWith('/api/demo/operator/guest')) {
        return new Response(JSON.stringify({ ok: true, profiles: [] }), { status: 200 });
      }
      if (path.endsWith('/api/demo/operator/floor')) {
        return new Response(JSON.stringify({ ok: true, tableBlocks: [], tableCombinations: [] }), { status: 200 });
      }
      if (path.endsWith('/api/demo/operator/pacing')) {
        return new Response(JSON.stringify({ ok: true, pacingRules: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: false, error: 'unexpected_path' }), { status: 404 });
    }));

    const result = await operatorList('operator-token');
    expect(result.bookings).toHaveLength(1);
    expect(result.bookings[0].reference).toBe('GT-DEMO-123');
    expect(result.waitlist).toEqual([{ id: 'stale-waitlist', status: 'waiting' }]);
    expect(result.feedIssues).toEqual([
      {
        key: 'waitlist',
        label: 'Waitlist',
        message: 'waitlist_down'
      }
    ]);
  });

  it('bounds a stalled Supabase RPC and returns a retryable timeout', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn((_url: string | URL | Request, init?: RequestInit) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
    })));
    const pending = callSupabaseRpc({
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'anon',
      DEMO_API_SECRET: 'secret'
    }, 'reservation_demo_search', { payload: {} });
    await vi.advanceTimersByTimeAsync(12_000);
    await expect(pending).resolves.toMatchObject({ ok: false, error: 'supabase_rpc_timeout' });
    vi.useRealTimers();
  });
});
