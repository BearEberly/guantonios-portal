import { checkOrigin, json, managerApprovalAllowed, operatorAllowed, readJson, requirePost } from '../_shared.js';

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
  return json({ ok: true, managerApproved: true });
};
