const SECURITY_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex, nofollow'
};
const MAX_JSON_BODY_BYTES = 32 * 1024;

export function json(data, status = 200) {
  const requestId = crypto.randomUUID();
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...SECURITY_HEADERS, 'x-request-id': requestId }
  });
}

export async function readJson(request) {
  const declaredLength = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_JSON_BODY_BYTES) return null;
  try {
    const text = await request.text();
    if (new TextEncoder().encode(text).byteLength > MAX_JSON_BODY_BYTES) return null;
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function requirePost(request) {
  if (request.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405);
  return null;
}

export function checkOrigin(request) {
  const origin = request.headers.get('origin');
  if (!origin) return null;
  const own = new URL(request.url).origin;
  if (origin === own || origin === 'http://127.0.0.1:8788' || origin.startsWith('http://127.0.0.1:')) return null;
  return json({ ok: false, error: 'bad_origin' }, 403);
}

export function envReady(env) {
  return Boolean(env.SUPABASE_URL && env.SUPABASE_ANON_KEY && env.DEMO_API_SECRET);
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function isSupabaseDeadlock(data) {
  const code = typeof data?.code === 'string' ? data.code.toUpperCase() : '';
  const message = `${data?.message || ''} ${data?.error || ''}`.toLowerCase();
  return code === '40P01' || message.includes('deadlock detected') || message.includes('deadlock');
}

const SUPABASE_RPC_ATTEMPT_TIMEOUT_MS = 3500;
const SUPABASE_RPC_DEADLINE_MS = 12000;

export async function callSupabaseRpc(env, rpcName, body) {
  if (!envReady(env)) return { ok: false, error: 'demo_environment_missing' };
  let lastData = null;
  let lastStatusOk = false;
  const deadline = Date.now() + SUPABASE_RPC_DEADLINE_MS;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), Math.min(SUPABASE_RPC_ATTEMPT_TIMEOUT_MS, remaining));
    let response = null;
    let data = null;
    try {
      response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${rpcName}`, {
        method: 'POST',
        headers: {
          apikey: env.SUPABASE_ANON_KEY,
          authorization: `Bearer ${env.SUPABASE_ANON_KEY}`,
          'content-type': 'application/json',
          accept: 'application/json'
        },
        body: JSON.stringify(body),
        signal: controller.signal
      });
      const text = await response.text();
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        data = { ok: false, error: 'bad_supabase_response' };
      }
    } catch (error) {
      const timedOut = error?.name === 'AbortError' || controller.signal.aborted;
      data = { ok: false, error: timedOut ? 'supabase_rpc_timeout' : 'supabase_rpc_failed' };
      response = null;
    } finally {
      clearTimeout(timeout);
    }
    lastData = data;
    lastStatusOk = Boolean(response?.ok);
    if (response?.ok && !isSupabaseDeadlock(data)) return data;
    if (response && !response.ok && !isSupabaseDeadlock(data)) return { ok: false, error: data.message || data.error || 'supabase_rpc_failed' };
    if (attempt < 3 && Date.now() < deadline) await sleep(Math.min(120 * (attempt + 1), Math.max(0, deadline - Date.now())));
  }
  if (lastData?.error === 'supabase_rpc_timeout') return { ok: false, error: 'supabase_rpc_timeout' };
  if (!lastStatusOk) return { ok: false, error: lastData?.message || lastData?.error || 'supabase_rpc_failed' };
  return lastData || { ok: false, error: 'supabase_rpc_failed' };
}

export async function callDemoRpc(env, payload) {
  if (payload?.op === 'meta') return callSupabaseRpc(env, 'reservation_demo_readiness', { secret: env.DEMO_API_SECRET });
  if (payload?.op === 'search') return callSupabaseRpc(env, 'reservation_demo_search', { payload, secret: env.DEMO_API_SECRET });
  return callSupabaseRpc(env, 'reservation_demo_api_safe', { payload, secret: env.DEMO_API_SECRET });
}

export async function callReadinessRpc(env) {
  return callSupabaseRpc(env, 'reservation_demo_readiness', { secret: env.DEMO_API_SECRET });
}

export async function callNotifyRpc(env, payload) {
  return callSupabaseRpc(env, 'reservation_demo_notify_request', { payload, secret: env.DEMO_API_SECRET });
}

export async function callReleaseHoldRpc(env, payload) {
  return callSupabaseRpc(env, 'reservation_demo_release_hold', { payload, secret: env.DEMO_API_SECRET });
}

export async function callOperatorListRpc(env, payload) {
  return callSupabaseRpc(env, 'reservation_demo_operator_list', { payload, secret: env.DEMO_API_SECRET });
}

export async function callOperatorStatusRpc(env, payload) {
  return callSupabaseRpc(env, 'reservation_demo_operator_status', { payload, secret: env.DEMO_API_SECRET });
}

export async function callOperatorWaitlistRpc(env, payload) {
  return callSupabaseRpc(env, 'reservation_demo_operator_waitlist', { payload, secret: env.DEMO_API_SECRET });
}

export async function callOperatorNotifyRpc(env, payload) {
  return callSupabaseRpc(env, 'reservation_demo_operator_notify', { payload, secret: env.DEMO_API_SECRET });
}

export async function callOperatorGuestRpc(env, payload) {
  return callSupabaseRpc(env, 'reservation_demo_operator_guest', { payload, secret: env.DEMO_API_SECRET });
}

export async function callOperatorFloorRpc(env, payload) {
  return callSupabaseRpc(env, 'reservation_demo_operator_floor', { payload, secret: env.DEMO_API_SECRET });
}

export async function callOperatorPacingRpc(env, payload) {
  return callSupabaseRpc(env, 'reservation_demo_operator_pacing', { payload, secret: env.DEMO_API_SECRET });
}

export async function callOperatorServiceRpc(env, payload) {
  return callSupabaseRpc(env, 'reservation_demo_operator_service', { payload, secret: env.DEMO_API_SECRET });
}

export async function callOperatorEditRpc(env, payload) {
  return callSupabaseRpc(env, 'reservation_demo_operator_edit', { payload, secret: env.DEMO_API_SECRET });
}

export async function callOperatorAuditRpc(env, payload) {
  return callSupabaseRpc(env, 'reservation_demo_operator_audit', { payload, secret: env.DEMO_API_SECRET });
}

export async function callResetRpc(env) {
  return callSupabaseRpc(env, 'reservation_demo_reset', { secret: env.DEMO_API_SECRET });
}

export function operatorAllowed(request, env) {
  const token = request.headers.get('x-demo-operator-token') || '';
  return Boolean(env.DEMO_OPERATOR_TOKEN && token && token === env.DEMO_OPERATOR_TOKEN);
}

function canonicalManagerValue(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (Array.isArray(value)) return value.map(canonicalManagerValue);
  if (value && typeof value === 'object') {
    return Object.keys(value)
      .filter((key) => key !== 'managerApprovalGrant')
      .sort()
      .reduce((result, key) => {
        result[key] = canonicalManagerValue(value[key]);
        return result;
      }, {});
  }
  return null;
}

export async function managerApprovalRequestHash(body) {
  const bytes = new TextEncoder().encode(JSON.stringify(canonicalManagerValue(body)));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function managerApprovalGrantsEnabled(env) {
  return String(env.DEMO_MANAGER_GRANTS_REQUIRED || '').toLowerCase() === 'true';
}

function managerApprovalOperation(body) {
  if (['cancelled', 'no_show'].includes(body?.status)) return 'operator_status';
  if (body?.op === 'block' || (body?.op === 'clear' && body?.blockId)) return 'operator_floor';
  if (body?.op === 'set' || (body?.op === 'clear' && body?.ruleId)) return 'operator_pacing';
  return null;
}

async function consumeManagerApprovalGrant(request, env, body) {
  if (!managerApprovalGrantsEnabled(env)) return true;
  const operation = managerApprovalOperation(body);
  if (!operation) return true;
  const grant = body?.managerApprovalGrant;
  const actor = body?.actor || {};
  if (!grant || typeof grant !== 'object' || typeof grant.grantId !== 'string') return false;
  const requestHash = await managerApprovalRequestHash(body);
  const result = await callSupabaseRpc(env, 'reservation_demo_manager_grant_consume', {
    payload: {
      grantId: grant.grantId,
      operation,
      requestHash,
      actorId: actor.id,
      approverId: actor.managerApproverId
    },
    secret: env.DEMO_API_SECRET
  });
  return Boolean(result?.ok);
}

export function managerApprovalAllowed(request, env, body) {
  const expectedToken = env.DEMO_MANAGER_TOKEN;
  const approvalToken = request.headers.get('x-demo-manager-approval-token') || '';
  const actor = body?.actor || {};
  const approverRole = `${actor.managerApproverRole || actor.role || ''}`.toLowerCase();
  const hasApprover = Boolean(actor.managerApproverName || actor.managerApprovedBy || actor.name);
  const distinctApprover = Boolean(env.DEMO_MANAGER_ID && actor.managerApproverId === env.DEMO_MANAGER_ID && actor.managerApproverId !== actor.id);
  const roleCanApprove = actor.canApprove === true || approverRole.includes('manager') || approverRole.includes('owner') || approverRole.includes('lead');
  return Boolean(expectedToken && approvalToken && approvalToken === expectedToken && actor.managerApproved === true && hasApprover && distinctApprover && roleCanApprove);
}

export function managerApprovalError(request, env, body) {
  if (!managerApprovalAllowed(request, env, body)) return json({ ok: false, error: 'manager_approval_required' }, 403);
  return null;
}

export async function managerApprovalErrorAsync(request, env, body) {
  if (!managerApprovalAllowed(request, env, body)) return json({ ok: false, error: 'manager_approval_required' }, 403);
  try {
    if (!(await consumeManagerApprovalGrant(request, env, body))) return json({ ok: false, error: 'manager_approval_required' }, 403);
  } catch {
    return json({ ok: false, error: 'manager_approval_required' }, 403);
  }
  return null;
}

export function operatorStatusNeedsManagerApproval(body) {
  return ['cancelled', 'no_show'].includes(body?.status);
}

export async function handleOperation(request, env, op, operator = false) {
  const methodError = requirePost(request);
  if (methodError) return methodError;
  const originError = checkOrigin(request);
  if (originError) return originError;
  if (operator && !operatorAllowed(request, env)) return json({ ok: false, error: 'operator_unauthorized' }, 401);
  const body = await readJson(request);
  if (!body || typeof body !== 'object') return json({ ok: false, error: 'invalid_json' }, 400);
  const result = await callDemoRpc(env, { ...body, op, operator });
  return json(result, result.ok ? 200 : mapStatus(result.error));
}

export async function handleOperatorStatus(request, env) {
  const methodError = requirePost(request);
  if (methodError) return methodError;
  const originError = checkOrigin(request);
  if (originError) return originError;
  if (!operatorAllowed(request, env)) return json({ ok: false, error: 'operator_unauthorized' }, 401);
  const body = await readJson(request);
  if (!body || typeof body !== 'object') return json({ ok: false, error: 'invalid_json' }, 400);
  if (operatorStatusNeedsManagerApproval(body)) {
    const approvalError = await managerApprovalErrorAsync(request, env, body);
    if (approvalError) return approvalError;
  }
  const result = await callOperatorStatusRpc(env, { ...body, operator: true });
  return json(result, result.ok ? 200 : mapStatus(result.error));
}

function mapStatus(error) {
  if (error === 'unauthorized' || error === 'operator_unauthorized' || error === 'not_found_or_unauthorized') return 401;
  if (['demo_environment_missing', 'supabase_rpc_timeout', 'supabase_rpc_failed'].includes(error)) return 503;
  if (['slot_unavailable', 'idempotency_key_reused', 'hold_expired_or_unauthorized', 'hold_expired_or_released', 'hold_already_consumed', 'table_unavailable', 'table_size_mismatch', 'table_required', 'section_mismatch', 'guest_profile_not_found', 'table_block_conflict', 'table_block_not_found', 'invalid_table_block_time', 'invalid_pacing_rule_time', 'pacing_rule_not_found', 'invalid_service_stage', 'service_stage_unavailable', 'invalid_notify_request', 'invalid_notify_status', 'notify_request_not_found', 'invalid_operator_edit', 'operator_edit_unavailable'].includes(error)) return 409;
  return 400;
}
