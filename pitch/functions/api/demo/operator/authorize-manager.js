import { callSupabaseRpc, checkOrigin, json, managerApprovalAllowed, managerApprovalGrantsEnabled, managerApprovalRequestHash, operatorAllowed, readJson, requirePost } from '../_shared.js';

// This endpoint verifies a separate manager credential before the iPad marks
// its session as approved. The protected mutation endpoints still re-check
// the same credential, actor binding, and approval metadata on every request.
export const onRequestPost = async ({ request, env }) => {
  const methodError = requirePost(request);
  if (methodError) return methodError;
  const originError = checkOrigin(request);
  if (originError) return originError;
  if (!operatorAllowed(request, env)) return json({ ok: false, error: 'operator_unauthorized' }, 401);
  const body = await readJson(request);
  if (!body || typeof body !== 'object') return json({ ok: false, error: 'invalid_json' }, 400);
  if (!managerApprovalAllowed(request, env, body)) return json({ ok: false, error: 'manager_approval_required' }, 403);
  const scope = body.scope;
  if (!managerApprovalGrantsEnabled(env) || !scope) return json({ ok: true, managerApproved: true });
  if (typeof scope !== 'object' || typeof scope.operation !== 'string' || !scope.operation || !scope.payload || typeof scope.payload !== 'object' || Array.isArray(scope.payload)) {
    return json({ ok: false, error: 'invalid_manager_grant' }, 400);
  }
  const actor = body.actor || {};
  const scopedPayload = { ...scope.payload, actor: scope.payload.actor || actor };
  const scopedActor = scopedPayload.actor || {};
  if (scopedActor.id !== actor.id || scopedActor.managerApproverId !== actor.managerApproverId) {
    return json({ ok: false, error: 'invalid_manager_grant' }, 400);
  }
  const grantId = crypto.randomUUID();
  const requestHash = await managerApprovalRequestHash(scopedPayload);
  const result = await callSupabaseRpc(env, 'reservation_demo_manager_grant_create', {
    payload: {
      grantId,
      operation: scope.operation,
      requestHash,
      actorId: actor.id,
      approverId: actor.managerApproverId,
      expiresInSeconds: 60
    },
    secret: env.DEMO_API_SECRET
  });
  if (!result?.ok || !result.grantId) return json({ ok: false, error: result?.error || 'manager_grant_unavailable' }, 503);
  return json({ ok: true, managerApproved: true, grant: { grantId: result.grantId, operation: result.operation, expiresAt: result.expiresAt } });
};
