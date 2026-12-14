import { afterEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error Cloudflare Pages Function modules are JavaScript runtime entry points.
import { onRequestPost } from '../functions/api/demo/operator/authorize-manager.js';
// @ts-expect-error Cloudflare Pages Function modules are JavaScript runtime entry points.
import { managerApprovalErrorAsync } from '../functions/api/demo/_shared.js';

const env = { DEMO_OPERATOR_TOKEN: 'operator-secret', DEMO_MANAGER_TOKEN: 'manager-secret', DEMO_MANAGER_ID: 'marco' };
const actor = {
  id: 'mia',
  name: 'Mia',
  role: 'Lead host',
  managerApproved: true,
  managerApproverId: 'marco',
  managerApproverName: 'Marco',
  managerApproverRole: 'Floor manager'
};

function request(managerToken = 'manager-secret', body = actor) {
  return new Request('https://res.beareberly.com/api/demo/operator/authorize-manager', {
    method: 'POST',
    headers: {
      origin: 'https://res.beareberly.com',
      'content-type': 'application/json',
      'x-demo-operator-token': 'operator-secret',
      'x-demo-manager-approval-token': managerToken
    },
    body: JSON.stringify({ actor: body })
  });
}

describe('manager authorization boundary', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('accepts a distinct manager credential and different approver identity', async () => {
    const response = await onRequestPost({ request: request(), env });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, managerApproved: true });
  });

  it('rejects the operator token and self approval', async () => {
    const wrongToken = await onRequestPost({ request: request('operator-secret'), env });
    expect(wrongToken.status).toBe(403);
    const selfApproval = await onRequestPost({ request: request('manager-secret', { ...actor, managerApproverId: 'mia' }), env });
    expect(selfApproval.status).toBe(403);
  });

  it('issues an operation-bound single-use grant when the grant gate is enabled', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      ok: true,
      grantId: '2d4b1f8e-75f4-4d5f-a1f1-33b4b69b4b0c',
      operation: 'operator_floor',
      expiresAt: '2026-12-14T20:00:00.000Z'
    }), { status: 200 })));
    const scopedPayload = {
      op: 'block',
      tableCode: 'P1',
      date: '2026-12-19',
      startTime: '17:00',
      endTime: '18:00',
      actor
    };
    const response = await onRequestPost({
      request: new Request('https://res.beareberly.com/api/demo/operator/authorize-manager', {
        method: 'POST',
        headers: {
          origin: 'https://res.beareberly.com',
          'content-type': 'application/json',
          'x-demo-operator-token': 'operator-secret',
          'x-demo-manager-approval-token': 'manager-secret'
        },
        body: JSON.stringify({ actor, scope: { operation: 'operator_floor', payload: scopedPayload } })
      }),
      env: {
        ...env,
        DEMO_MANAGER_GRANTS_REQUIRED: 'true',
        SUPABASE_URL: 'https://example.supabase.co',
        SUPABASE_ANON_KEY: 'anon',
        DEMO_API_SECRET: 'api-secret'
      }
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, managerApproved: true, grant: { grantId: '2d4b1f8e-75f4-4d5f-a1f1-33b4b69b4b0c', operation: 'operator_floor' } });
    const call = vi.mocked(fetch).mock.calls[0];
    expect(String(call[0])).toContain('/rest/v1/rpc/reservation_demo_manager_grant_create');
    const sent = JSON.parse(String((call[1] as RequestInit).body));
    expect(sent.payload).toMatchObject({ operation: 'operator_floor', actorId: 'mia', approverId: 'marco' });
    expect(sent.payload.requestHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('consumes an exact grant and rejects a replay or changed request', async () => {
    const responses = [
      { ok: true },
      { ok: false, error: 'manager_approval_required' },
      { ok: false, error: 'manager_approval_required' }
    ];
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(responses.shift()), { status: 200 })));
    const body = {
      op: 'block',
      tableCode: 'P1',
      date: '2026-12-19',
      startTime: '17:00',
      endTime: '18:00',
      actor,
      managerApprovalGrant: { grantId: '2d4b1f8e-75f4-4d5f-a1f1-33b4b69b4b0c', operation: 'operator_floor' }
    };
    const request = new Request('https://res.beareberly.com/api/demo/operator/floor', {
      method: 'POST',
      headers: {
        origin: 'https://res.beareberly.com',
        'x-demo-operator-token': 'operator-secret',
        'x-demo-manager-approval-token': 'manager-secret'
      },
      body: JSON.stringify(body)
    });
    const grantEnv = {
      ...env,
      DEMO_MANAGER_GRANTS_REQUIRED: 'true',
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'anon',
      DEMO_API_SECRET: 'api-secret'
    };
    expect(await managerApprovalErrorAsync(request, grantEnv, body)).toBeNull();
    const replay = await managerApprovalErrorAsync(request, grantEnv, body);
    expect(replay?.status).toBe(403);
    const changedBody = { ...body, tableCode: 'P2' };
    const changed = await managerApprovalErrorAsync(request, grantEnv, changedBody);
    expect(changed?.status).toBe(403);
    const calls = vi.mocked(fetch).mock.calls;
    expect(calls).toHaveLength(3);
    const first = JSON.parse(String((calls[0][1] as RequestInit).body));
    const second = JSON.parse(String((calls[1][1] as RequestInit).body));
    const third = JSON.parse(String((calls[2][1] as RequestInit).body));
    expect(first.payload.requestHash).toBe(second.payload.requestHash);
    expect(first.payload.requestHash).not.toBe(third.payload.requestHash);
  });
});
