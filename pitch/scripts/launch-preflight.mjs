import { loadRulebook, validateRulebook } from './rulebook-check.mjs';
import { loadStaffRoster, validateStaffRoster } from './staff-roster-check.mjs';

const DEFAULT_ORIGIN = 'https://res.beareberly.com';
const PUBLIC_ROUTES = ['/', '/reservations/', '/manage/', '/operator/', '/sms/', '/sms/privacy/', '/sms/terms/'];

function parseArgs(argv) {
  const args = new Map();
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === '--launch-ready') args.set('mode', 'launch');
    else if (value === '--json') args.set('json', true);
    else if (value.startsWith('--')) args.set(value.slice(2), argv[index + 1]?.startsWith('--') ? true : argv[++index]);
  }
  return args;
}

function check(name, ok, detail) {
  return { name, ok: Boolean(ok), detail: String(detail || '') };
}

async function fetchWithTimeout(url, init = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

const args = parseArgs(process.argv.slice(2));
const origin = String(args.get('url') || process.env.RESERVATIONS_BASE_URL || DEFAULT_ORIGIN).replace(/\/$/, '');
const mode = args.get('mode') || 'demo';
const checks = [];
let health = null;

try {
  const response = await fetchWithTimeout(`${origin}/api/demo/health`, { headers: { accept: 'application/json' } });
  const body = await response.json().catch(() => null);
  health = body;
  checks.push(check('health responds', response.ok && body?.ok === true, `${response.status} ${body?.backend || 'invalid body'}`));
  checks.push(check('backend ready', body?.backend === 'ready', body?.backend || 'missing'));
  checks.push(check('SMS database ready', body?.smsDatabaseReady === true, body?.smsDatabaseReady === true ? 'ready' : 'not ready'));
  checks.push(check('synthetic reset disabled', body?.demoResetEnabled === false, body?.demoResetEnabled === false ? 'disabled' : 'enabled'));
  checks.push(check('health has request ID', /^[0-9a-f-]{36}$/i.test(response.headers.get('x-request-id') || ''), response.headers.get('x-request-id') ? 'UUID present' : 'missing'));
  checks.push(check('target host', body?.targetHost === 'res.beareberly.com', body?.targetHost || 'missing'));
  if (mode === 'launch') {
    checks.push(check('production backend, not demo', body?.demo === false, body?.demo === false ? 'production mode' : 'demo mode'));
    checks.push(check('manager approval configured', body?.managerApprovalConfigured === true, body?.managerApprovalConfigured === true ? 'configured' : 'not configured'));
    checks.push(check('SMS enabled only when approved', body?.smsEnabled === true, body?.smsEnabled === true ? 'enabled' : 'disabled'));
    const rulebookPath = args.get('rulebook');
    if (!rulebookPath) {
      checks.push(check('manager-approved rulebook supplied', false, 'pass --rulebook with the private validated rulebook'));
    } else {
      try {
        const rulebook = validateRulebook(loadRulebook(String(rulebookPath)), { strict: true });
        checks.push(check('manager-approved rulebook supplied', rulebook.ok, rulebook.ok ? `${rulebook.summary.pass} checks passed` : `${rulebook.summary.fail} failures, ${rulebook.summary.warn} warnings`));
      } catch (error) {
        checks.push(check('manager-approved rulebook supplied', false, error?.message || 'could not read rulebook'));
      }
    }
    const rosterPath = args.get('staff-roster');
    if (!rosterPath) {
      checks.push(check('private staff roster supplied', false, 'pass --staff-roster with the private roster'));
    } else {
      try {
        const roster = validateStaffRoster(loadStaffRoster(String(rosterPath)), { strict: true });
        checks.push(check('private staff roster supplied', roster.ok, roster.ok ? `${roster.summary.pass} checks passed` : `${roster.summary.fail} failures, ${roster.summary.warn} warnings`));
      } catch (error) {
        checks.push(check('private staff roster supplied', false, error?.message || 'could not read staff roster'));
      }
    }
  }
} catch (error) {
  checks.push(check('health responds', false, error?.name === 'AbortError' ? 'timeout' : 'request failed'));
}

for (const path of PUBLIC_ROUTES) {
  try {
    const response = await fetchWithTimeout(`${origin}${path}`, { headers: { accept: 'text/html' } });
    checks.push(check(`route ${path}`, response.status === 200, `HTTP ${response.status}`));
  } catch (error) {
    checks.push(check(`route ${path}`, false, error?.name === 'AbortError' ? 'timeout' : 'request failed'));
  }
}

try {
  const response = await fetchWithTimeout(`${origin}/api/demo/operator/list`, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json', accept: 'application/json' },
    body: '{}'
  });
  const body = await response.json().catch(() => null);
  checks.push(check('operator boundary denies anonymous access', response.status === 401 && body?.error === 'operator_unauthorized', `${response.status} ${body?.error || 'invalid body'}`));
} catch (error) {
  checks.push(check('operator boundary denies anonymous access', false, error?.name === 'AbortError' ? 'timeout' : 'request failed'));
}

const failed = checks.filter(item => !item.ok);
const result = {
  ok: failed.length === 0,
  mode,
  origin,
  release: health?.release || null,
  checks,
  blockers: failed.map(item => item.name)
};

if (args.get('json')) console.log(JSON.stringify(result));
else {
  console.log(`Reservation launch preflight: ${origin} (${mode})`);
  for (const item of checks) console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.name}: ${item.detail}`);
  console.log(`${result.ok ? 'PASS' : 'BLOCKED'}  ${failed.length ? `${failed.length} check(s) failed` : 'all checks passed'}${result.release ? ` · release ${result.release}` : ''}`);
}

process.exitCode = result.ok ? 0 : 1;
