import { callOperatorPacingRpc, checkOrigin, json, managerApprovalErrorAsync, operatorAllowed, readJson, requirePost } from '../_shared.js';

export const onRequestPost = async ({ request, env }) => {
  const methodError = requirePost(request);
  if (methodError) return methodError;
  const originError = checkOrigin(request);
  if (originError) return originError;
  if (!operatorAllowed(request, env)) return json({ ok: false, error: 'operator_unauthorized' }, 401);
  const body = await readJson(request);
  if (!body || typeof body !== 'object') return json({ ok: false, error: 'invalid_json' }, 400);
  if (['set', 'clear'].includes(body.op)) {
    const approvalError = await managerApprovalErrorAsync(request, env, body);
    if (approvalError) return approvalError;
  }
  const result = await callOperatorPacingRpc(env, { ...body, operator: true });
  const conflictErrors = ['invalid_pacing_rule_time', 'pacing_rule_not_found'];
  const status = result.ok ? 200 : result.error === 'operator_unauthorized' ? 401 : conflictErrors.includes(result.error) ? 409 : 400;
  return json(result, status);
};
