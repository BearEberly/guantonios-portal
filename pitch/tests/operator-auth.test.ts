import { describe, expect, it } from 'vitest';
// @ts-expect-error Cloudflare Pages Function modules are JavaScript runtime entry points.
import { onRequestPost } from '../functions/api/demo/operator/authorize-manager.js';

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
});
