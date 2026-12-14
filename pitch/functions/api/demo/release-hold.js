import { callReleaseHoldRpc, checkOrigin, json, readJson, requirePost } from './_shared.js';

function mapReleaseHoldStatus(error) {
  if (error === 'unauthorized') return 401;
  if (error === 'demo_environment_missing') return 503;
  if (['hold_expired_or_unauthorized', 'hold_expired_or_released', 'hold_already_consumed'].includes(error)) return 409;
  return 400;
}

export const onRequestPost = async ({ request, env }) => {
  const methodError = requirePost(request);
  if (methodError) return methodError;
  const originError = checkOrigin(request);
  if (originError) return originError;
  const body = await readJson(request);
  if (!body || typeof body !== 'object') return json({ ok: false, error: 'invalid_json' }, 400);
  const result = await callReleaseHoldRpc(env, body);
  return json(result, result.ok ? 200 : mapReleaseHoldStatus(result.error));
};
