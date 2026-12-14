import { json, callReadinessRpc, managerApprovalGrantsEnabled } from './_shared.js';
import { readiness, rpc } from './sms/_transport.js';

export const onRequestGet = async ({ env }) => {
  const meta = await callReadinessRpc(env);
  const sms = readiness(env);
  let smsDatabaseReady = false;
  if (sms.database) {
    try { smsDatabaseReady = Boolean((await rpc(env, { op: 'health' })).ok); } catch { /* Report unavailable without leaking service details. */ }
  }
  const response = {
    ok: Boolean(meta.ok), demo: true,
    smsEnabled: sms.enabled && smsDatabaseReady,
    smsDatabaseReady,
    managerApprovalConfigured: Boolean(env.DEMO_MANAGER_TOKEN && env.DEMO_MANAGER_ID),
    managerApprovalGrantsRequired: managerApprovalGrantsEnabled(env),
    demoResetEnabled: String(env.DEMO_RESET_ENABLED || '').toLowerCase() === 'true',
    targetHost: 'res.beareberly.com',
    release: env.CF_PAGES_COMMIT_SHA || 'local',
    backend: meta.ok ? 'ready' : meta.error
  };
  return json(response, response.ok ? 200 : 503);
};
