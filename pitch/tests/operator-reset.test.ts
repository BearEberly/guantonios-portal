import { afterEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error Cloudflare Pages Function modules are JavaScript runtime entry points.
import { onRequestPost } from '../functions/api/demo/operator/reset.js';

const request = new Request('https://res.beareberly.com/api/demo/operator/reset', {
  method: 'POST',
  headers: {
    origin: 'https://res.beareberly.com',
    'x-demo-operator-token': 'operator-secret',
    'content-type': 'application/json'
  },
  body: '{}'
});

const baseEnv = {
  DEMO_OPERATOR_TOKEN: 'operator-secret',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_ANON_KEY: 'anon',
  DEMO_API_SECRET: 'api-secret'
};

describe('synthetic reset boundary', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('rejects reset when the production safety flag is closed', async () => {
    const response = await onRequestPost({ request, env: { ...baseEnv, DEMO_RESET_ENABLED: 'false' } });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ ok: false, error: 'demo_reset_disabled' });
  });

  it('allows the disposable local reset only when explicitly enabled', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: true, reset: true }), { status: 200 })));
    const response = await onRequestPost({ request, env: { ...baseEnv, DEMO_RESET_ENABLED: 'true' } });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, reset: true });
    expect(vi.mocked(fetch)).toHaveBeenCalledOnce();
  });
});
