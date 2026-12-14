import { test, expect, type APIRequestContext, type Page } from '@playwright/test';

const operatorToken = process.env.DEMO_OPERATOR_TOKEN;
const managerApprovalToken = process.env.DEMO_MANAGER_TOKEN;
const managerActor = {
  id: 'mia',
  name: 'Mia',
  role: 'Lead host',
  initials: 'MH',
  canApprove: false,
  managerApproved: true,
  managerApproverId: 'marco',
  managerApproverName: 'Marco',
  managerApproverRole: 'Floor manager'
};

function reservationRow(page: Page, reference: string) {
  return page.locator('.operator-row').filter({ hasText: reference }).first();
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function serviceDateFromTimestamp(value: string) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date(value));
}


async function resetDemoData(request: APIRequestContext) {
  type ResetCounts = { clean: boolean; summary: string };
  async function readCounts(): Promise<ResetCounts> {
    const list = await request.post('/api/demo/operator/list', { headers: { 'x-demo-operator-token': operatorToken! }, data: {} });
    const listBody = await list.json().catch(() => null) as { ok?: boolean; bookings?: unknown[]; holds?: unknown[]; notifications?: unknown[]; error?: string } | null;
    const waitlist = await request.post('/api/demo/operator/waitlist', { headers: { 'x-demo-operator-token': operatorToken! }, data: { op: 'list' } });
    const waitlistBody = await waitlist.json().catch(() => null) as { ok?: boolean; waitlist?: unknown[]; error?: string } | null;
    const guests = await request.post('/api/demo/operator/guest', { headers: { 'x-demo-operator-token': operatorToken! }, data: { op: 'list' } });
    const guestsBody = await guests.json().catch(() => null) as { ok?: boolean; profiles?: unknown[]; error?: string } | null;
    const floor = await request.post('/api/demo/operator/floor', { headers: { 'x-demo-operator-token': operatorToken! }, data: { op: 'list' } });
    const floorBody = await floor.json().catch(() => null) as { ok?: boolean; tableBlocks?: unknown[]; error?: string } | null;
    const pacing = await request.post('/api/demo/operator/pacing', { headers: { 'x-demo-operator-token': operatorToken! }, data: { op: 'list' } });
    const pacingBody = await pacing.json().catch(() => null) as { ok?: boolean; pacingRules?: unknown[]; error?: string } | null;
    const notify = await request.post('/api/demo/operator/notify', { headers: { 'x-demo-operator-token': operatorToken! }, data: { op: 'list' } });
    const notifyBody = await notify.json().catch(() => null) as { ok?: boolean; notifyRequests?: unknown[]; error?: string } | null;
    const counts = {
      bookings: (listBody?.bookings || []).length,
      holds: (listBody?.holds || []).length,
      notifications: (listBody?.notifications || []).length,
      waitlist: (waitlistBody?.waitlist || []).length,
      profiles: (guestsBody?.profiles || []).length,
      blocks: (floorBody?.tableBlocks || []).length,
      pacing: (pacingBody?.pacingRules || []).length,
      notify: (notifyBody?.notifyRequests || []).length
    };
    const ok = Boolean(listBody?.ok && waitlistBody?.ok && guestsBody?.ok && floorBody?.ok && pacingBody?.ok && notifyBody?.ok);
    const clean = ok && Object.values(counts).every(count => count === 0);
    return { clean, summary: Object.entries(counts).map(([key, value]) => `${key}=${value}`).join(' ') };
  }

  let lastError = '';
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const reset = await request.post('/api/demo/operator/reset', { headers: { 'x-demo-operator-token': operatorToken! }, data: {} });
    const resetBody = await reset.json().catch(() => null) as { ok?: boolean; reset?: boolean; error?: string } | null;
    if (!reset.ok() || !resetBody?.ok || !resetBody?.reset) {
      lastError = `reset failed with ${reset.status()} ${resetBody?.error || ''}`;
      await new Promise(resolve => setTimeout(resolve, 260));
      continue;
    }
    const first = await readCounts();
    if (first.clean) {
      await new Promise(resolve => setTimeout(resolve, 260));
      const second = await readCounts();
      if (second.clean) return;
      lastError = `reset verification was not stable: ${second.summary}`;
    } else {
      lastError = `reset verification failed: ${first.summary}`;
    }
    await new Promise(resolve => setTimeout(resolve, 260));
  }
  throw new Error(lastError || 'reset failed');
}

async function selectReservationRow(page: Page, reference: string) {
  const row = await waitForReservationRow(page, reference);
  await row.getByRole('button', { name: new RegExp(`Select .* ${reference}`) }).click();
  return row;
}

async function expectReservationOrder(page: Page, stamp: string, references: string[]) {
  const rows = page.locator('.operator-row').filter({ hasText: stamp });
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      await expect(rows).toHaveCount(references.length, { timeout: 1800 });
      break;
    } catch (error) {
      const refresh = page.getByRole('button', { name: /^Refresh$/ });
      if (await refresh.count()) await refresh.first().click().catch(() => undefined);
      await page.waitForTimeout(300 * (attempt + 1));
      if (attempt === 7) await expect(rows).toHaveCount(references.length);
    }
  }
  for (const [index, reference] of references.entries()) {
    await expect(rows.nth(index)).toContainText(reference);
  }
}

async function waitForReservationRow(page: Page, reference: string) {
  const row = reservationRow(page, reference);
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      await expect(row).toBeVisible({ timeout: 1800 });
      return row;
    } catch (error) {
      const refresh = page.getByRole('button', { name: /^Refresh$/ });
      if (await refresh.count()) {
        await refresh.first().click().catch(() => undefined);
      }
      await page.waitForTimeout(300 * (attempt + 1));
    }
  }
  await expect(row).toBeVisible();
  return row;
}

type OperatorBookingFixture = { reference: string; startsAt: string; endsAt: string; status?: string };

async function operatorBookingForReference(request: APIRequestContext, reference: string) {
  let lastStatus = 0;
  let lastError = '';
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const list = await request.post('/api/demo/operator/list', { headers: { 'x-demo-operator-token': operatorToken! }, data: {} });
    const body = await list.json().catch(() => null) as { ok?: boolean; bookings?: OperatorBookingFixture[]; error?: string } | null;
    lastStatus = list.status();
    lastError = body?.error || '';
    if (!list.ok()) {
      const retryable = ['deadlock', 'timeout', 'failed to fetch', 'network', 'connection', 'not_found'].some(error => lastError.toLowerCase().includes(error));
      if (!retryable || attempt === 59) expect(list.ok(), `operator list failed with ${lastStatus} ${lastError}`).toBeTruthy();
      await new Promise(resolve => setTimeout(resolve, 250));
      continue;
    }
    const booking = (body?.bookings || []).find(item => item.reference === reference);
    if (booking) return booking;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error(`operator list did not include ${reference} after retries; last status ${lastStatus} ${lastError}`);
}

type OperatorNotifyFixture = { id: string; guestLabel: string; requestedDate: string; status: string };

async function operatorNotifyForGuest(request: APIRequestContext, guestLabel: string) {
  let lastStatus = 0;
  let lastError = '';
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const list = await request.post('/api/demo/operator/notify', { headers: { 'x-demo-operator-token': operatorToken! }, data: { op: 'list' } });
    const body = await list.json().catch(() => null) as { ok?: boolean; notifyRequests?: OperatorNotifyFixture[]; error?: string } | null;
    lastStatus = list.status();
    lastError = body?.error || '';
    if (!list.ok()) {
      const retryable = ['deadlock', 'timeout', 'failed to fetch', 'network', 'connection', 'not_found'].some(error => lastError.toLowerCase().includes(error));
      if (!retryable || attempt === 59) expect(list.ok(), `operator notify list failed with ${lastStatus} ${lastError}`).toBeTruthy();
      await new Promise(resolve => setTimeout(resolve, 250));
      continue;
    }
    const notifyRequest = (body?.notifyRequests || []).find(item => item.guestLabel === guestLabel);
    if (notifyRequest) return notifyRequest;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error(`operator notify list did not include ${guestLabel} after retries; last status ${lastStatus} ${lastError}`);
}

async function serviceDateForReference(request: APIRequestContext, reference: string) {
  const booking = await operatorBookingForReference(request, reference);
  return serviceDateFromTimestamp(booking.startsAt);
}

async function chooseOperatorServiceDate(page: Page, date: string) {
  const field = page.getByLabel('Choose service date');
  await field.evaluate((element, value) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, date);
  await expect(field).toHaveValue(date);
}

function managerOperationFor(path: string, data: unknown) {
  const body = data as { op?: string; status?: string } | null;
  if (path === '/api/demo/operator/status' && ['cancelled', 'no_show'].includes(body?.status || '')) return 'operator_status';
  if (path === '/api/demo/operator/floor' && ['block', 'clear'].includes(body?.op || '')) return 'operator_floor';
  if (path === '/api/demo/operator/pacing' && ['set', 'clear'].includes(body?.op || '')) return 'operator_pacing';
  return null;
}

async function unlockManagerApproval(page: Page) {
  test.skip(!managerApprovalToken, 'DEMO_MANAGER_TOKEN is required for manager approval coverage');
  const approval = page.getByLabel('Manager approval', { exact: true });
  await expect(approval).toBeVisible();
  await expect(approval).toContainText('Locked');
  await approval.getByLabel('Manager passcode').fill(managerApprovalToken!);
  await approval.getByRole('button', { name: /Approve manager/i }).click();
  await expect(approval).toContainText('Unlocked');
  await expect(approval).toContainText('Manager approval active');
  await expect(approval).toContainText('Marco');
}

async function expectNoDocumentHorizontalOverflow(page: Page) {
  const metrics = await page.evaluate(() => {
    const documentElement = document.documentElement;
    const body = document.body;
    return {
      innerWidth: window.innerWidth,
      documentScrollWidth: documentElement.scrollWidth,
      bodyScrollWidth: body.scrollWidth
    };
  });
  expect(metrics.documentScrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 2);
  expect(metrics.bodyScrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 2);
}

async function expectSelectedRowActionsReadable(page: Page) {
  const metrics = await page.locator('.operator-row.selected .operator-actions button').evaluateAll((buttons) =>
    buttons.map((button, index) => {
      const rect = button.getBoundingClientRect();
      return {
        index,
        label: button.textContent?.trim() || '',
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        left: Math.round(rect.left),
        right: Math.round(rect.right),
        top: Math.round(rect.top),
        bottom: Math.round(rect.bottom)
      };
    })
  );
  expect(metrics).toHaveLength(5);
  for (const metric of metrics) {
    expect(metric.width, `${metric.label} action should stay readable on iPad`).toBeGreaterThanOrEqual(54);
  }
  const overlaps: string[] = [];
  for (let first = 0; first < metrics.length; first += 1) {
    for (let second = first + 1; second < metrics.length; second += 1) {
      const a = metrics[first];
      const b = metrics[second];
      const overlapsHorizontally = a.left < b.right && b.left < a.right;
      const overlapsVertically = a.top < b.bottom && b.top < a.bottom;
      if (overlapsHorizontally && overlapsVertically) overlaps.push(`${a.label}:${b.label}`);
    }
  }
  expect(overlaps).toEqual([]);
}

async function confirmOperatorReservationLock(page: Page, expectedText?: RegExp | string) {
  const lock = page.getByLabel('Operator reservation lock');
  await expect(lock).toBeVisible();
  await expect(lock).toContainText('Reservation lock');
  await expect(lock).toContainText(/\d+:\d{2}/);
  if (expectedText) await expect(lock).toContainText(expectedText);
  const confirm = lock.getByRole('button', { name: /Confirm booking/i });
  await expect(confirm).toBeEnabled();
  await confirm.click();
}

async function operatorWorkbenchMetrics(page: Page) {
  return page.evaluate(() => {
    const box = (selector: string) => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height)
      };
    };
    const columns = window.getComputedStyle(document.querySelector('.resyos-workbench') as Element).gridTemplateColumns.split(' ').filter(Boolean);
    return {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      columns,
      shell: box('.resyos-shell'),
      workbench: box('.resyos-workbench'),
      queue: box('.resyos-left-rail'),
      floor: box('.resyos-floor-stage'),
      side: box('.resyos-side-panel'),
      row: box('.operator-row')
    };
  });
}

function laDate(offsetDays: number) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date(Date.now() + offsetDays * 86400000));
}

async function apiPost<T = any>(request: APIRequestContext, path: string, data: unknown, token = operatorToken, managerToken?: string) {
  let lastStatus = 0;
  let lastError = '';
  const retryableErrors = ['demo_backend_error', 'demo_reset_error', 'deadlock', 'timeout', 'not_found'];
  for (let attempt = 0; attempt < 10; attempt += 1) {
    let requestData = data;
    const managerOperation = managerToken ? managerOperationFor(path, data) : null;
    if (managerOperation && data && typeof data === 'object' && 'actor' in data) {
      const scopePayload = data as Record<string, unknown>;
      const approval = await request.post('/api/demo/operator/authorize-manager', {
        headers: {
          ...(token ? { 'x-demo-operator-token': token } : {}),
          'x-demo-manager-approval-token': managerToken!
        },
        data: { actor: scopePayload.actor, scope: { operation: managerOperation, payload: scopePayload } }
      });
      const approvalBody = await approval.json().catch(() => null) as { ok?: boolean; grant?: { grantId: string; operation: string }; error?: string } | null;
      expect(approval.ok() && approvalBody?.ok && approvalBody.grant?.grantId, `manager grant issuance failed for ${path}: ${approvalBody?.error || approval.status()}`).toBeTruthy();
      requestData = { ...scopePayload, managerApprovalGrant: approvalBody!.grant };
    }
    const response = await request.post(path, {
      headers: {
        ...(token ? { 'x-demo-operator-token': token } : {}),
        ...(managerToken ? { 'x-demo-manager-approval-token': managerToken } : {})
      },
      data: requestData
    });
    const body = await response.json().catch(() => null) as T & { ok?: boolean; error?: string } | null;
    lastStatus = response.status();
    lastError = body?.error || '';
    if (response.ok() && body?.ok) return body as T & { ok: boolean };
    const retryable = retryableErrors.some(error => lastError.toLowerCase().includes(error));
    if (!retryable || attempt === 9) {
      expect(response.ok(), `${path} failed with ${lastStatus} ${lastError}`).toBeTruthy();
      expect(body?.ok, `${path} did not return ok`).toBeTruthy();
      return body as T & { ok: boolean };
    }
    await new Promise(resolve => setTimeout(resolve, 300 * (attempt + 1)));
  }
  throw new Error(`${path} failed after retries with ${lastStatus} ${lastError}`);
}

async function findOpenDemoSlot(request: APIRequestContext, partySize = 2, section = 'outdoor', time = '19:30') {
  for (let offset = 0; offset < 14; offset += 1) {
    const date = laDate(offset);
    const response = await request.post('/api/demo/search', { data: { date, time, partySize, section } });
    const body = await response.json().catch(() => null) as { available?: boolean; slots?: Array<{ date: string; time: string }> } | null;
    if (response.ok() && body?.available && body.slots?.[0]) return body.slots.find(slot => slot.time === time) || body.slots[0];
  }
  throw new Error(`No open demo slot found for ${partySize} ${section} ${time}`);
}


type ExactSlotRequirement = { partySize: number; section: 'indoor' | 'outdoor'; time: string };

type DemoSlot = { date: string; time: string };

async function exactDemoSlotOnDate(request: APIRequestContext, date: string, requirement: ExactSlotRequirement): Promise<DemoSlot | null> {
  const response = await request.post('/api/demo/search', {
    data: { date, time: requirement.time, partySize: requirement.partySize, section: requirement.section }
  });
  const body = await response.json().catch(() => null) as { available?: boolean; slots?: DemoSlot[] } | null;
  if (!response.ok() || !body?.available) return null;
  return (body.slots || []).find(slot => slot.date === date && slot.time === requirement.time) || null;
}

async function findServiceDateWithExactSlots(request: APIRequestContext, requirements: ExactSlotRequirement[]) {
  for (let offset = 0; offset < 14; offset += 1) {
    const date = laDate(offset);
    const matches = await Promise.all(requirements.map(requirement => exactDemoSlotOnDate(request, date, requirement)));
    if (matches.every(Boolean)) return date;
  }
  throw new Error(`No shared demo service date found for exact slots: ${requirements.map(item => `${item.partySize} ${item.section} ${item.time}`).join(', ')}`);
}

type DemoConfirmBody = {
  ok?: boolean;
  reference?: string;
  manageToken?: string;
  startsAt?: string;
  endsAt?: string;
  reservation?: { reference: string; startsAt?: string; endsAt?: string };
  error?: string;
};

async function confirmDemoHoldOnce(request: APIRequestContext, hold: { holdId: string; holdToken: string }, guestLabel: string) {
  const [firstName, ...rest] = guestLabel.split(' ');
  const response = await request.post('/api/demo/confirm', {
    data: {
      holdId: hold.holdId,
      holdToken: hold.holdToken,
      idempotencyKey: `e2e_confirm_${Date.now()}_${Math.random()}`,
      firstName: firstName || 'Report',
      lastName: rest.join(' ') || 'Guest',
      email: 'demo@example.invalid',
      mobile: '(209) 555-0199',
      request: 'Created by Reports e2e setup.'
    }
  });
  const body = await response.json().catch(() => null) as DemoConfirmBody | null;
  return { response, body };
}

function isRetryableHoldConfirmFailure(body: DemoConfirmBody | null) {
  return body?.error === 'hold_expired_or_unauthorized' || body?.error === 'hold_expired_or_released';
}

async function createConfirmedDemoBookingAtSlot(request: APIRequestContext, input: { date: string; guestLabel: string; partySize?: number; section?: 'indoor' | 'outdoor'; time?: string }) {
  const partySize = input.partySize || 2;
  const section = input.section || 'outdoor';
  const time = input.time || '19:30';
  let lastStatus = 0;
  let lastError = '';
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const exactSlot = await exactDemoSlotOnDate(request, input.date, { partySize, section, time });
    if (!exactSlot) throw new Error(`No exact demo slot found on ${input.date} for ${partySize} ${section} ${time}`);
    const hold = await apiPost<{ holdId: string; holdToken: string }>(request, '/api/demo/hold', {
      date: exactSlot.date,
      time: exactSlot.time,
      partySize,
      section,
      idempotencyKey: `e2e_hold_${Date.now()}_${Math.random()}`
    }, undefined);
    const { response, body } = await confirmDemoHoldOnce(request, hold, input.guestLabel);
    lastStatus = response.status();
    lastError = body?.error || '';
    if (response.ok() && body?.ok && body.reference && body.manageToken) {
      const operatorBooking = await operatorBookingForReference(request, body.reference);
      return {
        reference: body.reference,
        manageToken: body.manageToken,
        date: serviceDateFromTimestamp(operatorBooking.startsAt),
        time: exactSlot.time,
        startsAt: operatorBooking.startsAt,
        endsAt: operatorBooking.endsAt
      };
    }
    if (!isRetryableHoldConfirmFailure(body) || attempt === 4) {
      expect(response.ok(), `/api/demo/confirm failed with ${lastStatus} ${lastError}`).toBeTruthy();
      expect(body?.ok, '/api/demo/confirm did not return ok').toBeTruthy();
    }
    await new Promise(resolve => setTimeout(resolve, 260 * (attempt + 1)));
  }
  throw new Error(`/api/demo/confirm failed after fresh hold retries with ${lastStatus} ${lastError}`);
}

async function createConfirmedDemoBookingAtExactSlot(request: APIRequestContext, input: { date: string; guestLabel: string; partySize?: number; section?: 'indoor' | 'outdoor'; time?: string }) {
  const partySize = input.partySize || 2;
  const section = input.section || 'outdoor';
  const time = input.time || '19:30';
  let lastStatus = 0;
  let lastError = '';
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const exactSlot = await exactDemoSlotOnDate(request, input.date, { partySize, section, time });
    if (!exactSlot) throw new Error(`No exact demo slot found on ${input.date} for ${partySize} ${section} ${time}`);
    const hold = await apiPost<{ holdId: string; holdToken: string }>(request, '/api/demo/hold', {
      date: exactSlot.date,
      time: exactSlot.time,
      partySize,
      section,
      idempotencyKey: `e2e_exact_hold_${Date.now()}_${Math.random()}`
    }, undefined);
    const { response, body } = await confirmDemoHoldOnce(request, hold, input.guestLabel);
    lastStatus = response.status();
    lastError = body?.error || '';
    if (response.ok() && body?.ok && body.reference && body.manageToken) {
      const operatorBooking = await operatorBookingForReference(request, body.reference);
      return {
        reference: body.reference,
        manageToken: body.manageToken,
        date: serviceDateFromTimestamp(operatorBooking.startsAt),
        time: exactSlot.time,
        startsAt: operatorBooking.startsAt,
        endsAt: operatorBooking.endsAt
      };
    }
    if (!isRetryableHoldConfirmFailure(body) || attempt === 4) {
      expect(response.ok(), `/api/demo/confirm failed with ${lastStatus} ${lastError}`).toBeTruthy();
      expect(body?.ok, '/api/demo/confirm did not return ok').toBeTruthy();
    }
    await new Promise(resolve => setTimeout(resolve, 260 * (attempt + 1)));
  }
  throw new Error(`/api/demo/confirm failed after fresh exact hold retries with ${lastStatus} ${lastError}`);
}

async function createConfirmedDemoBooking(request: APIRequestContext, input: { guestLabel: string; partySize?: number; section?: 'indoor' | 'outdoor'; time?: string }) {
  const partySize = input.partySize || 2;
  const section = input.section || 'outdoor';
  const time = input.time || '19:30';
  let lastStatus = 0;
  let lastError = '';
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const slot = await findOpenDemoSlot(request, partySize, section, time);
    const hold = await apiPost<{ holdId: string; holdToken: string }>(request, '/api/demo/hold', {
      date: slot.date,
      time: slot.time,
      partySize,
      section,
      idempotencyKey: `e2e_hold_${Date.now()}_${Math.random()}`
    }, undefined);
    const { response, body } = await confirmDemoHoldOnce(request, hold, input.guestLabel);
    lastStatus = response.status();
    lastError = body?.error || '';
    if (response.ok() && body?.ok && body.reference && body.manageToken) {
      const operatorBooking = await operatorBookingForReference(request, body.reference);
      const startsAt = operatorBooking.startsAt;
      const endsAt = operatorBooking.endsAt;
      return {
        reference: body.reference,
        manageToken: body.manageToken,
        date: serviceDateFromTimestamp(startsAt),
        time: slot.time,
        startsAt,
        endsAt
      };
    }
    if (!isRetryableHoldConfirmFailure(body) || attempt === 4) {
      expect(response.ok(), `/api/demo/confirm failed with ${lastStatus} ${lastError}`).toBeTruthy();
      expect(body?.ok, '/api/demo/confirm did not return ok').toBeTruthy();
    }
    await new Promise(resolve => setTimeout(resolve, 260 * (attempt + 1)));
  }
  throw new Error(`/api/demo/confirm failed after fresh hold retries with ${lastStatus} ${lastError}`);
}

test('guest can confirm, change, cancel, and operator can see the synthetic booking', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  await page.goto('/reservations');
  await page.getByRole('button', { name: /^search$/i }).click();
  await expect(page.getByRole('button', { name: /^Indoor$/i }).first()).toBeVisible();
  await page.getByRole('button', { name: /^Indoor$/i }).first().click();
  await expect(page.getByRole('heading', { name: /confirm demo reservation/i })).toBeVisible();
  await page.getByRole('button', { name: /confirm demo reservation/i }).click();
  await expect(page.getByRole('heading', { name: /demo reservation confirmed/i })).toBeVisible({ timeout: 15_000 });
  const reference = (await page.locator('.reference').innerText()).trim();
  expect(reference).toMatch(/^DEMO-/);
  const serviceDate = await serviceDateForReference(request, reference);
  await page.getByRole('link', { name: /view or change/i }).click();
  await expect(page.getByRole('heading', { name: /manage demo reservation/i })).toBeVisible();
  await page.getByRole('button', { name: /load reservation/i }).click();
  await expect(page.getByText(/reservation loaded/i)).toBeVisible();
  await page.getByLabel('Seating').selectOption('outdoor');
  await page.getByRole('button', { name: /change demo reservation/i }).click();
  await expect(page.getByText(/changed and capacity reallocated/i)).toBeVisible();
  const manageUrl = page.url();
  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, serviceDate);
  await waitForReservationRow(page, reference);
  await expect(page.getByText(/SMS operations/i)).toBeVisible();
  await page.goto(manageUrl);
  await page.getByRole('button', { name: /load reservation/i }).click();
  await expect(page.getByText(/reservation loaded/i)).toBeVisible();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: /cancel demo reservation/i }).click();
  await expect(page.getByText(/cancelled and capacity returned/i)).toBeVisible();
});

test('operator Texts rail shows SMS readiness, templates, and preview history', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const booking = await createConfirmedDemoBooking(request, { guestLabel: `Texts Guest ${Date.now()}`, partySize: 2, section: 'outdoor', time: '19:30' });

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, booking.date);
  await selectReservationRow(page, booking.reference);
  await page.getByLabel('Operator sections').getByRole('button', { name: /^Texts$/i }).click();

  const textsPanel = page.getByLabel('Text message command center');
  await expect(textsPanel).toBeVisible();
  await expect(page.getByLabel('SMS readiness status')).toContainText('+1 (209) 709-4194');
  await expect(page.getByLabel('SMS readiness checks')).toContainText('Conversation DB');
  await expect(page.getByLabel('SMS readiness checks')).toContainText('Carrier approval');
  await expect(page.getByLabel('Shift messaging inbox')).toContainText('Late arrivals');
  await expect(page.getByLabel('Shift messaging inbox')).toContainText('Notify requests');
  await expect(page.getByLabel('Shift messaging inbox')).toContainText('No mobile');
  await expect(page.getByLabel('Selected party message workspace')).toContainText('Preview only');
  await expect(page.getByLabel('Text message recipient')).toContainText('Texts Guest');
  await expect(page.getByLabel('Text message recipient')).toContainText(booking.reference);
  await expect(page.getByLabel('Selected party message thread')).toContainText('Selected party');
  await expect(page.getByLabel('Selected party text templates')).toContainText('Confirm reservation');
  await expect(page.getByLabel('Selected party text templates')).toContainText(booking.reference);
  await page.getByRole('button', { name: /Use text template Running behind/i }).click();
  await expect(page.getByLabel('Preview text draft')).toHaveValue(/running a few minutes behind/);
  await page.getByRole('button', { name: /Stage preview text/i }).click();
  await expect(page.getByLabel('Selected party message thread')).toContainText('Running behind');
  await expect(page.getByLabel('Selected party message thread')).toContainText(/saved to operator thread|staged preview only/i);
  await expect(page.getByLabel('Incoming reply rehearsal')).toContainText('Confirm cancel');
  const confirmCancelReply = page.getByRole('button', { name: /Stage guest reply Confirm cancel/i });
  await expect(confirmCancelReply).toBeEnabled();
  await confirmCancelReply.click();
  await expect(page.getByLabel('Selected party message thread')).toContainText('Guest reply');
  await expect(page.getByLabel('Selected party message thread')).toContainText(`CONFIRM CANCEL ${booking.reference}`);
  await expect(page.getByLabel('Selected party message thread')).toContainText('Cancellation intent');
  await expect(page.getByLabel('Selected party message thread')).toContainText('staff must confirm before cancelling');
  await expect(page.getByLabel('Selected party message thread')).toContainText(/saved to operator thread|staged preview only/i);
  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, booking.date);
  await selectReservationRow(page, booking.reference);
  await page.getByLabel('Operator sections').getByRole('button', { name: /^Texts$/i }).click();
  await expect(page.getByLabel('Selected party message thread')).toContainText('Running behind');
  await expect(page.getByLabel('Selected party message thread')).toContainText(`CONFIRM CANCEL ${booking.reference}`);
  await expect(page.getByLabel('Selected party message thread')).toContainText(/saved to operator thread/i);
  await expect(page.getByLabel('Notification preview history')).toContainText('confirmation preview');
  await expect(page.getByLabel('Notification preview history')).toContainText(/preview only/i);
  await page.getByLabel('Operator sections').getByRole('button', { name: /^Floor$/i }).click();
  const textRow = reservationRow(page, booking.reference);
  await expect(textRow.getByLabel('Guest service notes')).toContainText('Unread message');
  const selectedParty = page.locator('.selected-party-panel');
  const unreadMessage = selectedParty.getByLabel('Selected party unread message');
  await expect(unreadMessage).toContainText('Unread message');
  await expect(unreadMessage).toContainText(`CONFIRM CANCEL ${booking.reference}`);
  await expect(selectedParty.getByLabel('Selected party detail tabs')).toContainText('Unread');
  await expect(page.getByLabel('Guest signal filters').getByRole('button', { name: /Replies\s+1/i })).toBeVisible();
  await unreadMessage.getByRole('button', { name: /Open Texts/i }).click();
  await expect(unreadMessage).toHaveCount(0);
  await page.getByLabel('Operator sections').getByRole('button', { name: /^Floor$/i }).click();
  await expect(textRow.getByLabel('Guest service notes')).not.toContainText('Unread message');
  await expect(page.getByLabel('Selected party detail tabs')).not.toContainText('Unread');
  await expect(page.getByLabel('Guest signal filters').getByRole('button', { name: /Replies\s+0/i })).toBeVisible();
  await expect(page.getByLabel('Operator sync status')).toContainText(/No SMS was sent|Opened Texts thread|Opened Texts rail/i);
});

test('operator guest signal filters isolate VIP notes and staged replies on iPad', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const stamp = Date.now();
  const serviceDate = await findServiceDateWithExactSlots(request, [
    { partySize: 2, section: 'outdoor', time: '19:30' },
    { partySize: 2, section: 'indoor', time: '20:00' }
  ]);
  const vipBooking = await createConfirmedDemoBookingAtSlot(request, { date: serviceDate, guestLabel: `Signal VIP ${stamp}`, partySize: 2, section: 'outdoor', time: '19:30' });
  const regularBooking = await createConfirmedDemoBookingAtSlot(request, { date: serviceDate, guestLabel: `Signal Regular ${stamp}`, partySize: 2, section: 'indoor', time: '20:00' });
  await apiPost(request, '/api/demo/operator/edit', { reference: vipBooking.reference, guestLabel: `Signal VIP ${stamp}`, contact: '(209) 555-0102' });
  await apiPost(request, '/api/demo/operator/edit', { reference: regularBooking.reference, guestLabel: `Signal Regular ${stamp}`, contact: '(209) 555-0103' });
  await apiPost(request, '/api/demo/operator/guest', {
    op: 'attach',
    reference: vipBooking.reference,
    guestLabel: `Signal VIP ${stamp}`,
    contact: '(209) 555-0102',
    tags: ['VIP'],
    preferences: ['Window table'],
    privateNote: 'Allergy and VIP service note.'
  });

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, serviceDate);

  const signals = page.getByLabel('Guest signal filters');
  await expect(signals).toBeVisible();
  await expect(signals.getByRole('button', { name: /VIP\s+1/i })).toBeVisible();
  await expect(signals.getByRole('button', { name: /Notes\s+2/i })).toBeVisible();
  await expect(signals.getByRole('button', { name: /Replies\s+0/i })).toBeVisible();

  await signals.getByRole('button', { name: /VIP\s+1/i }).click();
  await expect(reservationRow(page, vipBooking.reference)).toBeVisible();
  await expect(page.locator('.operator-row').filter({ hasText: regularBooking.reference })).toHaveCount(0);

  await signals.getByRole('button', { name: /Notes\s+2/i }).click();
  await expect(reservationRow(page, vipBooking.reference)).toBeVisible();
  await expect(reservationRow(page, regularBooking.reference)).toBeVisible();

  await selectReservationRow(page, vipBooking.reference);
  await page.getByLabel('Operator sections').getByRole('button', { name: /^Texts$/i }).click();
  await page.getByRole('button', { name: /Stage guest reply Change request/i }).click();
  await page.getByLabel('Operator sections').getByRole('button', { name: /^Floor$/i }).click();

  await expect(signals.getByRole('button', { name: /Replies\s+1/i })).toBeVisible();
  await signals.getByRole('button', { name: /Replies\s+1/i }).click();
  await expect(reservationRow(page, vipBooking.reference)).toBeVisible();
  await expect(page.locator('.operator-row').filter({ hasText: regularBooking.reference })).toHaveCount(0);
});

test('operator reservation sort controls reorder the iPad book', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const stamp = String(Date.now());
  const serviceDate = await findServiceDateWithExactSlots(request, [
    { partySize: 2, section: 'outdoor', time: '17:30' },
    { partySize: 2, section: 'outdoor', time: '19:30' },
    { partySize: 2, section: 'outdoor', time: '20:00' }
  ]);
  const zulu = await createConfirmedDemoBookingAtSlot(request, { date: serviceDate, guestLabel: `Sort Zulu ${stamp}`, partySize: 2, section: 'outdoor', time: '17:30' });
  const alpha = await createConfirmedDemoBookingAtSlot(request, { date: serviceDate, guestLabel: `Sort Alpha ${stamp}`, partySize: 2, section: 'outdoor', time: '19:30' });
  const middle = await createConfirmedDemoBookingAtSlot(request, { date: serviceDate, guestLabel: `Sort Middle ${stamp}`, partySize: 2, section: 'outdoor', time: '20:00' });
  await apiPost(request, '/api/demo/operator/status', { reference: zulu.reference, status: 'confirmed', tableCode: 'P3' });
  await apiPost(request, '/api/demo/operator/status', { reference: alpha.reference, status: 'confirmed', tableCode: 'P1' });
  await apiPost(request, '/api/demo/operator/status', { reference: middle.reference, status: 'confirmed', tableCode: 'P2' });

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, serviceDate);

  const sortControls = page.getByLabel('Reservation sort controls');
  await expect(sortControls).toBeVisible();
  await expect(page.locator('.section-heading')).toContainText('sorted by Time');
  await expectReservationOrder(page, stamp, [zulu.reference, alpha.reference, middle.reference]);

  await sortControls.getByRole('button', { name: /Guest A to Z/i }).click();
  await expect(page.locator('.section-heading')).toContainText('sorted by Guest');
  await expectReservationOrder(page, stamp, [alpha.reference, middle.reference, zulu.reference]);

  await sortControls.getByRole('button', { name: /Table Floor code/i }).click();
  await expect(page.locator('.section-heading')).toContainText('sorted by Table');
  await expectReservationOrder(page, stamp, [alpha.reference, middle.reference, zulu.reference]);
});

test('operator queue facets combine arrival and guest signals on iPad', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const stamp = String(Date.now());
  const serviceDate = await findServiceDateWithExactSlots(request, [
    { partySize: 2, section: 'outdoor', time: '17:30' },
    { partySize: 2, section: 'outdoor', time: '19:30' },
    { partySize: 2, section: 'outdoor', time: '20:00' }
  ]);
  const lateNoMobile = await createConfirmedDemoBookingAtSlot(request, { date: serviceDate, guestLabel: `Facet No Mobile ${stamp}`, partySize: 2, section: 'outdoor', time: '17:30' });
  const lateMobile = await createConfirmedDemoBookingAtSlot(request, { date: serviceDate, guestLabel: `Facet Mobile ${stamp}`, partySize: 2, section: 'outdoor', time: '17:30' });
  const vipBooking = await createConfirmedDemoBookingAtSlot(request, { date: serviceDate, guestLabel: `Facet VIP ${stamp}`, partySize: 2, section: 'outdoor', time: '19:30' });
  const seatedNote = await createConfirmedDemoBookingAtSlot(request, { date: serviceDate, guestLabel: `Facet Seated Note ${stamp}`, partySize: 2, section: 'outdoor', time: '20:00' });
  await apiPost(request, '/api/demo/operator/edit', { reference: lateNoMobile.reference, guestLabel: `Facet No Mobile ${stamp}`, contact: 'No phone' });
  await apiPost(request, '/api/demo/operator/edit', { reference: lateMobile.reference, guestLabel: `Facet Mobile ${stamp}`, contact: '(209) 555-0106' });
  await apiPost(request, '/api/demo/operator/edit', { reference: vipBooking.reference, guestLabel: `Facet VIP ${stamp}`, contact: '(209) 555-0107' });
  await apiPost(request, '/api/demo/operator/guest', {
    op: 'attach',
    reference: vipBooking.reference,
    guestLabel: `Facet VIP ${stamp}`,
    contact: '(209) 555-0107',
    tags: ['VIP'],
    preferences: ['Patio rail'],
    privateNote: 'VIP facet test profile.'
  });
  await apiPost(request, '/api/demo/operator/status', { reference: seatedNote.reference, status: 'seated', tableCode: 'P5' });
  await page.clock.setFixedTime(new Date(new Date(lateNoMobile.startsAt).getTime() + 20 * 60 * 1000));

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, serviceDate);

  const queues = page.getByLabel('Reservation queues');
  const arrivals = page.getByLabel('Arrival triage filters');
  const signals = page.getByLabel('Guest signal filters');
  await arrivals.getByRole('button', { name: /Late/i }).click();
  await signals.getByRole('button', { name: /No mobile/i }).click();
  await expect(page.getByLabel('Active reservation filters')).toContainText('Late');
  await expect(page.getByLabel('Active reservation filters')).toContainText('No mobile');
  await expect(page.locator('.section-heading')).toContainText('All queue + Late + No mobile');
  await expect(reservationRow(page, lateNoMobile.reference)).toBeVisible();
  await expect(page.locator('.operator-row').filter({ hasText: lateMobile.reference })).toHaveCount(0);
  await expect(page.locator('.operator-row').filter({ hasText: vipBooking.reference })).toHaveCount(0);

  await page.getByLabel('Active reservation filters').getByRole('button', { name: /Clear facets/i }).click();
  await expect(page.getByLabel('Active reservation filters')).toHaveCount(0);
  await queues.getByRole('button', { name: /Booked/i }).click();
  await signals.getByRole('button', { name: /VIP/i }).click();
  await expect(page.locator('.section-heading')).toContainText('Booked queue + VIP');
  await expect(reservationRow(page, vipBooking.reference)).toBeVisible();
  await expect(page.locator('.operator-row').filter({ hasText: lateNoMobile.reference })).toHaveCount(0);
  const reservationSearch = page.getByLabel('Search guest, mobile, note, or reference');
  await reservationSearch.fill(vipBooking.reference);
  await expect(reservationRow(page, vipBooking.reference)).toBeVisible();
  await reservationSearch.fill(lateMobile.reference);
  await expect(page.locator('.operator-row').filter({ hasText: vipBooking.reference })).toHaveCount(0);

  await reservationSearch.fill('');
  await page.getByLabel('Active reservation filters').getByRole('button', { name: /Clear facets/i }).click();
  await arrivals.getByRole('button', { name: /Unseated/i }).click();
  await signals.getByRole('button', { name: /Notes/i }).click();
  await expect(page.locator('.section-heading')).toContainText('All queue + Unseated + Notes');
  await expect(reservationRow(page, lateMobile.reference)).toBeVisible();
  await expect(page.locator('.operator-row').filter({ hasText: seatedNote.reference })).toHaveCount(0);
});

test('operator iPad rail keeps the live book visible below compact controls', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const stamp = String(Date.now());
  const serviceDate = await findServiceDateWithExactSlots(request, [
    { partySize: 2, section: 'outdoor', time: '17:30' },
    { partySize: 2, section: 'outdoor', time: '19:00' },
    { partySize: 2, section: 'outdoor', time: '19:30' }
  ]);
  const early = await createConfirmedDemoBookingAtSlot(request, { date: serviceDate, guestLabel: `Rail Early ${stamp}`, partySize: 2, section: 'outdoor', time: '17:30' });
  const middle = await createConfirmedDemoBookingAtSlot(request, { date: serviceDate, guestLabel: `Rail Middle ${stamp}`, partySize: 2, section: 'outdoor', time: '19:00' });
  const late = await createConfirmedDemoBookingAtSlot(request, { date: serviceDate, guestLabel: `Rail Late ${stamp}`, partySize: 2, section: 'outdoor', time: '19:30' });

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, serviceDate);
  await page.getByLabel('Reservation queues').getByRole('button', { name: /^All/i }).click();
  await waitForReservationRow(page, early.reference);
  await waitForReservationRow(page, middle.reference);
  await waitForReservationRow(page, late.reference);

  const controlDeck = page.getByLabel('Reservation book controls');
  const firstRow = reservationRow(page, early.reference);
  await expect(controlDeck).toBeVisible();
  await expect(firstRow).toBeVisible();
  const deckBox = await controlDeck.boundingBox();
  const rowBox = await firstRow.boundingBox();
  expect(deckBox?.height || 0).toBeLessThanOrEqual(260);
  expect(rowBox?.y || 0).toBeLessThan(834);
  expect((rowBox?.y || 0) + Math.min(rowBox?.height || 0, 42)).toBeLessThanOrEqual(834);
});

test('operator iPad responsive board keeps queue floor and selected party usable @ipad-responsive', async ({ page, request }, testInfo) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  test.skip(!testInfo.project.name.startsWith('ipad'), 'Dedicated iPad responsive coverage only runs on iPad projects.');
  await resetDemoData(request);
  const serviceDate = await findServiceDateWithExactSlots(request, [
    { partySize: 2, section: 'outdoor', time: '19:30' }
  ]);
  const booking = await createConfirmedDemoBookingAtSlot(request, { date: serviceDate, guestLabel: `Viewport Guest ${Date.now()}`, partySize: 2, section: 'outdoor', time: '19:30' });

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, serviceDate);
  await page.getByLabel('Reservation queues').getByRole('button', { name: /^All/i }).click();
  await waitForReservationRow(page, booking.reference);
  await selectReservationRow(page, booking.reference);

  await expect(page.getByLabel('Operator sections')).toContainText('Floor');
  await expect(page.getByLabel('View controls').getByRole('button', { name: /^Timeline$/i })).toBeVisible();
  await expect(page.getByLabel('Reservation book controls')).toBeVisible();
  await expect(reservationRow(page, booking.reference)).toContainText('Viewport Guest');
  await expect(page.getByLabel('Patio synthetic floor map')).toBeVisible();
  await expect(page.locator('.selected-party-panel')).toContainText('Viewport Guest');
  await expect(page.getByLabel('Operator sync status')).toContainText(/Live|Synced|Operator view loaded/i);

  await expectNoDocumentHorizontalOverflow(page);
  const metrics = await operatorWorkbenchMetrics(page);
  expect(metrics.shell?.width || 0).toBeLessThanOrEqual(metrics.innerWidth);
  expect(metrics.workbench?.width || 0).toBeLessThanOrEqual(metrics.innerWidth);
  expect(metrics.queue?.width || 0).toBeGreaterThan(200);
  expect(metrics.floor?.width || 0).toBeGreaterThan(0);
  expect(metrics.side?.width || 0).toBeGreaterThan(0);
  expect(metrics.row?.y || 0).toBeGreaterThanOrEqual(0);

  if (metrics.innerWidth > 900) {
    expect(metrics.columns).toHaveLength(3);
    expect(metrics.floor?.y).toBe(metrics.queue?.y);
    expect(metrics.side?.y).toBe(metrics.queue?.y);
  } else {
    expect(metrics.columns).toHaveLength(1);
    expect(metrics.floor?.y || 0).toBeGreaterThan(metrics.queue?.y || 0);
    expect(metrics.side?.y || 0).toBeGreaterThan(metrics.floor?.y || 0);
  }
});

test('operator iPad quietly refreshes bookings created from another client', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const serviceDate = await findServiceDateWithExactSlots(request, [
    { partySize: 2, section: 'outdoor', time: '19:30' }
  ]);

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, serviceDate);
  await expect(page.getByLabel('Operator sync status')).toContainText(/Synced|Operator view loaded/i);

  const external = await createConfirmedDemoBookingAtSlot(request, { date: serviceDate, guestLabel: `Auto Refresh ${Date.now()}`, partySize: 2, section: 'outdoor', time: '19:30' });
  await expect(reservationRow(page, external.reference)).toBeVisible({ timeout: 22000 });
  await expect(page.getByLabel('Operator sync status')).toContainText(/Auto-synced|Synced/i);
});

test('operator Availability board uses live exact inventory for the selected party size', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  await createConfirmedDemoBooking(request, { guestLabel: `Availability Guest ${Date.now()}`, partySize: 2, section: 'outdoor', time: '19:30' });

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await page.getByLabel('Party size filters').getByRole('button', { name: '7+' }).click();
  await page.getByLabel('View controls').getByRole('button', { name: /^Availability$/i }).click();

  const board = page.getByLabel('Availability by service time');
  await expect(board).toBeVisible();
  await expect(board).toContainText(/live search for 7-tops/i);
  await expect(board).toContainText(/No exact table|Nearby times only/i);
  await expect(board.getByRole('button', { name: /Book this time/i }).first()).toBeDisabled();

  await page.getByLabel('Party size filters').getByRole('button', { name: /^2$/ }).click();
  await expect(board).toContainText(/live search for 2-tops/i);
  const openSlot = board.locator('article').filter({ hasText: /Indoor exact|Patio exact|Indoor \+ Patio exact/i }).first();
  await expect(openSlot).toBeVisible();
  const bookThisTime = openSlot.getByRole('button', { name: /Book this time/i });
  await expect(bookThisTime).toBeEnabled();
  await bookThisTime.click();

  await expect(page.getByLabel('Book from operator iPad')).toBeVisible();
  await expect(page.getByText(/Ready to book 2 guests .* from live availability/i)).toBeVisible();
  const bookingResults = page.getByLabel('Operator booking availability');
  await expect(bookingResults.getByRole('button', { name: /Book (Indoor|Patio)/i }).first()).toBeVisible();
  await page.getByLabel('Operator guest name').fill('Availability Handoff Guest');
  await bookingResults.getByRole('button', { name: /Book (Indoor|Patio)/i }).first().click();
  await confirmOperatorReservationLock(page, 'Availability Handoff Guest');

  await expect(page.getByText(/Booked DEMO-/)).toBeVisible();
  await expect(page.locator('.operator-row').filter({ hasText: 'Availability Handoff Guest' })).toBeVisible();
});

test('operator can triage arrivals from the iPad queue', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const stamp = Date.now();
  const serviceDate = await findServiceDateWithExactSlots(request, [
    { partySize: 2, section: 'outdoor', time: '19:00' },
    { partySize: 2, section: 'indoor', time: '19:30' },
    { partySize: 2, section: 'outdoor', time: '19:30' }
  ]);
  const late = await createConfirmedDemoBookingAtSlot(request, { date: serviceDate, guestLabel: `Late Triage ${stamp}`, partySize: 2, section: 'outdoor', time: '19:00' });
  const due = await createConfirmedDemoBookingAtSlot(request, { date: serviceDate, guestLabel: `Due Triage ${stamp}`, partySize: 2, section: 'indoor', time: '19:30' });
  const here = await createConfirmedDemoBookingAtSlot(request, { date: serviceDate, guestLabel: `Here Triage ${stamp}`, partySize: 2, section: 'outdoor', time: '19:30' });
  await apiPost(request, '/api/demo/operator/status', { reference: here.reference, status: 'checked_in' });
  await page.clock.setFixedTime(new Date(new Date(late.startsAt).getTime() + 20 * 60 * 1000));

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, late.date);
  await page.getByLabel('Reservation queues').getByRole('button', { name: /^All/i }).click();
  await waitForReservationRow(page, late.reference);
  await waitForReservationRow(page, due.reference);
  await waitForReservationRow(page, here.reference);

  const triage = page.getByLabel('Arrival triage filters');
  await expect(triage).toBeVisible();
  await expect(triage.getByRole('button', { name: /Late\s+1/i })).toBeVisible();
  await expect(triage.getByRole('button', { name: /Due now\s+1/i })).toBeVisible();
  await expect(triage.getByRole('button', { name: /Here\s+1/i })).toBeVisible();
  await expect(triage.getByRole('button', { name: /Unseated\s+3/i })).toBeVisible();

  await triage.getByRole('button', { name: /Late\s+1/i }).click();
  await waitForReservationRow(page, late.reference);
  await expect(reservationRow(page, due.reference)).toHaveCount(0);
  await expect(reservationRow(page, here.reference)).toHaveCount(0);

  await triage.getByRole('button', { name: /Due now\s+1/i }).click();
  await waitForReservationRow(page, due.reference);
  await expect(reservationRow(page, late.reference)).toHaveCount(0);

  await triage.getByRole('button', { name: /Here\s+1/i }).click();
  await waitForReservationRow(page, here.reference);
  await expect(reservationRow(page, due.reference)).toHaveCount(0);

  await triage.getByRole('button', { name: /Unseated\s+3/i }).click();
  await waitForReservationRow(page, late.reference);
  await waitForReservationRow(page, due.reference);
  await waitForReservationRow(page, here.reference);
});

test('operator sync panel shows live counts and pending iPad saves', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const booking = await createConfirmedDemoBooking(request, { guestLabel: `Sync Panel ${Date.now()}`, partySize: 2, section: 'outdoor', time: '19:30' });

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, booking.date);
  await waitForReservationRow(page, booking.reference);

  const syncPanel = page.getByLabel('Operator sync status');
  await expect(syncPanel).toBeVisible();
  await expect(syncPanel).toContainText('Live');
  await expect(syncPanel).toContainText(/Synced \d{1,2}:\d{2}:\d{2}/);
  await expect(syncPanel).toContainText(/[1-9]\d* bookings/);

  await page.route('**/api/demo/operator/status', async route => {
    await new Promise(resolve => setTimeout(resolve, 450));
    await route.continue();
  });

  const row = await selectReservationRow(page, booking.reference);
  await row.getByRole('button', { name: /^Check in$/ }).click();
  await expect(syncPanel).toContainText('Saving');
  await expect(syncPanel).toContainText(`Saving ${booking.reference} as Checked in.`);
  await expect(syncPanel).toContainText('Live', { timeout: 10000 });
  await expect(syncPanel).toContainText(/Synced \d{1,2}:\d{2}:\d{2}/);
  await expect(reservationRow(page, booking.reference)).toContainText('Checked in');
});

test('operator selected party shows retry when a status save fails on iPad', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const booking = await createConfirmedDemoBooking(request, { guestLabel: `Retry Action ${Date.now()}`, partySize: 2, section: 'outdoor', time: '19:30' });

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, booking.date);
  await selectReservationRow(page, booking.reference);

  let failedOnce = false;
  await page.route('**/api/demo/operator/status', async route => {
    const payload = route.request().postDataJSON() as { reference?: string; status?: string } | null;
    if (!failedOnce && payload?.reference === booking.reference && payload?.status === 'checked_in') {
      failedOnce = true;
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ ok: false, error: 'Injected status save outage' })
      });
      return;
    }
    await route.continue();
  });

  const syncPanel = page.getByLabel('Operator sync status');
  const selectedParty = page.locator('.selected-party-panel');
  const command = page.getByLabel('Host command center');
  await command.getByRole('button', { name: /^Check in$/ }).first().click();

  await expect(syncPanel).toContainText('Sync issue');
  await expect(syncPanel).toContainText('Injected status save outage');
  await expect(selectedParty).toContainText(`Retry Action`);
  const failedAction = page.getByLabel('Selected party failed action');
  await expect(failedAction).toBeVisible();
  await expect(failedAction).toContainText('Check in failed');
  await expect(failedAction).toContainText(booking.reference);
  await expect(failedAction.getByRole('button', { name: /^Retry check in$/ })).toBeVisible();
  await expect(page.getByLabel('Selected party activity timeline')).toContainText('Check in failed');

  await failedAction.getByRole('button', { name: /^Retry check in$/ }).click();
  await expect(reservationRow(page, booking.reference)).toContainText('Checked in', { timeout: 10000 });
  await expect(syncPanel).toContainText('Live', { timeout: 10000 });
  await expect(failedAction).toHaveCount(0);
  expect(failedOnce).toBeTruthy();
});

test('operator iPad keeps the reservation book visible when a secondary rail fails', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const booking = await createConfirmedDemoBooking(request, { guestLabel: `Partial Sync ${Date.now()}`, partySize: 2, section: 'outdoor', time: '19:30' });

  await page.route('**/api/demo/operator/guest', async route => {
    await route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ ok: false, error: 'Injected guest profile sync outage' })
    });
  });

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, booking.date);
  await waitForReservationRow(page, booking.reference);

  const syncPanel = page.getByLabel('Operator sync status');
  await expect(syncPanel).toContainText('Partial sync');
  await expect(syncPanel).toContainText('Guest profiles');
  await expect(syncPanel).toContainText(/Reservations loaded/i);
  await expect(reservationRow(page, booking.reference)).toContainText('Partial Sync');
});

test('operator host briefing ranks next iPad actions', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  test.skip(!managerApprovalToken, 'DEMO_MANAGER_TOKEN is required for protected pacing verification');
  await resetDemoData(request);
  const stamp = Date.now();
  const serviceDate = await findServiceDateWithExactSlots(request, [
    { partySize: 2, section: 'outdoor', time: '17:30' },
    { partySize: 2, section: 'outdoor', time: '19:00' },
    { partySize: 2, section: 'outdoor', time: '19:30' }
  ]);
  const late = await createConfirmedDemoBookingAtSlot(request, { date: serviceDate, guestLabel: `Late Briefing ${stamp}`, partySize: 2, section: 'outdoor', time: '19:00' });
  const here = await createConfirmedDemoBookingAtSlot(request, { date: serviceDate, guestLabel: `Here Briefing ${stamp}`, partySize: 2, section: 'outdoor', time: '19:30' });
  const turn = await createConfirmedDemoBookingAtSlot(request, { date: serviceDate, guestLabel: `Turn Briefing ${stamp}`, partySize: 2, section: 'outdoor', time: '17:30' });
  await apiPost(request, '/api/demo/operator/status', { reference: here.reference, status: 'checked_in' });
  await apiPost(request, '/api/demo/operator/status', { reference: turn.reference, status: 'seated', tableCode: 'P2' });
  await apiPost(request, '/api/demo/operator/service', { reference: turn.reference, serviceStage: 'paid' });
  await apiPost(request, '/api/demo/operator/pacing', { op: 'set', date: late.date, time: '19:30', maxCovers: 4, reason: 'Host briefing pacing cap.', actor: managerActor }, operatorToken, managerApprovalToken);
  await page.clock.setFixedTime(new Date(new Date(late.startsAt).getTime() + 20 * 60 * 1000));

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, late.date);
  await page.getByLabel('Reservation queues').getByRole('button', { name: /^All/i }).click();
  await waitForReservationRow(page, late.reference);
  await waitForReservationRow(page, here.reference);
  await waitForReservationRow(page, turn.reference);

  const briefing = page.getByLabel('Host briefing');
  await expect(briefing).toBeVisible();
  await expect(briefing).toContainText('Late arrival needs attention');
  await expect(briefing).toContainText('Late Briefing is late');
  await expect(briefing).toContainText('Seat Here Briefing');
  await expect(briefing).toContainText('Ready to turn at P2');
  await expect(briefing).toContainText('7:30 pacing cap');

  const health = page.getByLabel('Live shift health');
  await expect(health).toBeVisible();
  const lateHealth = health.locator('.service-health-card').filter({ hasText: 'Late arrivals' });
  await expect(lateHealth).toContainText('1');
  await expect(lateHealth).toContainText('Late Briefing');
  const turnHealth = health.locator('.service-health-card').filter({ hasText: 'Turn alerts' });
  await expect(turnHealth).toContainText('1');
  await expect(turnHealth).toContainText('P2');
  await expect(turnHealth).toContainText('Ready to turn');
  const paceHealth = health.locator('.service-health-card').filter({ hasText: 'Cover pace' });
  await expect(paceHealth).toContainText('7:30 is paced to 4 covers');
  await health.getByRole('button', { name: /View pacing: Cover pace/i }).click();
  await expect(page.getByLabel('Availability by service time')).toBeVisible();

  await briefing.getByRole('button', { name: /Seat now: Seat Here Briefing/i }).click();
  await expect(page.getByText(new RegExp(`Moving ${escapeRegex(here.reference)}`))).toBeVisible();
  await expect(page.locator('.selected-party-panel')).toContainText('Here Briefing');

  await briefing.getByRole('button', { name: /Review late: Late Briefing is late/i }).click();
  await waitForReservationRow(page, late.reference);
  await expect(reservationRow(page, here.reference)).toHaveCount(0);
  await expect(page.locator('.selected-party-panel')).toContainText('Late Briefing');
});

test('operator can save date-level shift notes from the iPad rail', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const slot = await findOpenDemoSlot(request, 2, 'outdoor', '19:30');
  const note = `86 burrata after 8 PM ${Date.now()}`;

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, slot.date);

  const shiftNotes = page.getByRole('region', { name: /^Shift notes$/i });
  await expect(shiftNotes).toBeVisible();
  await shiftNotes.getByRole('textbox', { name: /^Shift note$/i }).fill(note);
  await shiftNotes.getByRole('button', { name: /^Save shift note$/i }).click();

  await expect(page.getByText(/Saved shift note for/i)).toBeVisible();
  await expect(shiftNotes.getByLabel('Saved shift notes')).toContainText(note);
  await expect(page.getByLabel('Host briefing')).toContainText(note);
});

test('operator can start a booking from an open Timeline table cell', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await page.getByLabel('View controls').getByRole('button', { name: /^Timeline$/i }).click();

  const timeline = page.getByLabel('Table lane reservation book');
  await expect(timeline).toBeVisible();
  await page.getByRole('button', { name: /^Book table 12 at 5:00$/i }).click();

  await expect(page.getByLabel('Book from operator iPad')).toBeVisible();
  await expect(page.getByLabel('Operator booking source')).toContainText('Timeline · table 12 · 5:00');
  await expect(page.getByText(/Ready to book 2 guests at 5:00 from table 12/i)).toBeVisible();
  const bookingResults = page.getByLabel('Operator booking availability');
  await expect(bookingResults.getByRole('button', { name: /Book Indoor at 5:00/i }).first()).toBeVisible();

  await page.getByLabel('Operator guest name').fill('Timeline Cell Guest');
  await bookingResults.getByRole('button', { name: /Book Indoor at 5:00/i }).first().click();
  await expect(page.getByLabel('Operator reservation lock')).toContainText('Timeline Cell Guest');
  await expect(page.getByLabel('Operator reservation lock')).toContainText('table 12');
  await page.getByLabel('View controls').getByRole('button', { name: /^Timeline$/i }).click();
  await expect(page.getByRole('button', { name: /Table 12 locked at 5:00 for Timeline Cell Guest/i })).toBeVisible();
  await confirmOperatorReservationLock(page, /Timeline Cell Guest|table 12/i);
  const bookedMessage = page.getByText(/Booked DEMO-/).last();
  await expect(bookedMessage).toBeVisible();
  const statusText = await bookedMessage.innerText();
  const reference = statusText.match(/Booked (DEMO-[A-Z0-9]+)/)?.[1];
  expect(reference).toBeTruthy();
  await expect(page.locator('.operator-row').filter({ hasText: 'Timeline Cell Guest' })).toBeVisible();

  await page.getByLabel('View controls').getByRole('button', { name: /^Timeline$/i }).click();
  const table12Row = page.locator('.timeline-table-row').filter({ has: page.getByRole('button', { name: /Timeline table 12/i }) });
  await expect(table12Row.locator('.timeline-reservation-card').filter({ hasText: reference! })).toBeVisible();
  await expect(table12Row.locator('.timeline-reservation-card').filter({ hasText: 'Timeline Cell Guest' })).toBeVisible();
});

test('operator can start a booking from an open Floor table tap', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await page.getByLabel('Floor snapshot time').selectOption('19:30');

  await page.getByRole('button', { name: /Table P1, 2 seats at 7:30, .*open, tap to book this table/i }).click();

  await expect(page.getByLabel('Book from operator iPad')).toBeVisible();
  await expect(page.getByLabel('Operator booking source')).toContainText('Floor · table P1 · 7:30');
  await expect(page.getByLabel('Operator booking source')).toContainText('Patio · 2 seats · visual table tap');
  await expect(page.getByLabel('Operator booking time')).toHaveValue('19:30');
  await expect(page.getByLabel('Operator booking party size')).toHaveValue('2');
  await expect(page.getByLabel('Operator booking seating')).toHaveValue('outdoor');
  await expect(page.locator('.operator-book-status')).toContainText('Ready to book 2 guests at 7:30 from open table P1.');

  await page.getByLabel('Operator sections').getByRole('button', { name: /^Floor$/i }).click();
  const inspector = page.getByLabel('Table inspector');
  await expect(inspector).toContainText('P1');
  await inspector.getByRole('button', { name: /^Book table$/i }).click();
  await expect(page.getByLabel('Book from operator iPad')).toBeVisible();
  await expect(page.getByLabel('Operator booking source')).toContainText('Floor · table P1 · 7:30');
  await expect(page.getByLabel('Operator booking source')).toContainText('Patio · 2 seats · visual table tap');
  await expect(page.locator('.operator-book-status')).toContainText('Ready to book 2 guests at 7:30 from open table P1.');
  await page.getByRole('button', { name: /^Check availability$/i }).click();
  await expect(page.getByLabel('Operator booking source')).toContainText('Floor · table P1 · 7:30');
  await expect(page.getByLabel('Operator booking source')).toContainText('Patio · 2 seats · visual table tap');
  const refreshedPatioButton = page.getByLabel('Operator booking availability').getByRole('button', { name: /^Book (Patio|Outdoor) at 7:30( PM)?$/i }).first();
  await expect(refreshedPatioButton).toBeEnabled();

  await page.getByLabel('Operator guest name').fill('Floor Inspector Guest');
  await refreshedPatioButton.click();
  const lock = page.getByLabel('Operator reservation lock');
  await expect(lock).toBeVisible();
  await expect(lock).toContainText('Floor Inspector Guest');
  await expect(lock).toContainText('table P1');
  await expect(page.getByRole('button', { name: /Table P1, 2 seats at 7:30, .*locked by .*Floor Inspector Guest/i })).toBeVisible();
  await page.getByLabel('View controls').getByRole('button', { name: /^Timeline$/i }).click();
  await expect(page.getByRole('button', { name: /Table P1 locked at 7:30 for Floor Inspector Guest/i })).toBeVisible();
  await confirmOperatorReservationLock(page, /Floor Inspector Guest|table P1/i);

  const bookedMessage = page.getByText(/Booked DEMO-[A-Z0-9]+ for 2 at 7:30( PM)? at table P1/i).last();
  await expect(bookedMessage).toBeVisible();
  const statusText = await bookedMessage.innerText();
  const reference = statusText.match(/Booked (DEMO-[A-Z0-9]+)/)?.[1];
  expect(reference).toBeTruthy();
  const bookedRow = page.locator('.operator-row').filter({ hasText: 'Floor Inspector Guest' });
  await expect(bookedRow).toContainText('P1');
  await expect(bookedRow).toContainText('Floor');
  await expect(page.locator('.selected-party-panel')).toContainText('table P1');
});

test('closing an operator reservation lock releases the held table immediately', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await page.getByLabel('Floor snapshot time').selectOption('19:30');
  await page.getByRole('button', { name: /Table P1, 2 seats at 7:30, .*open, tap to book this table/i }).click();

  await page.getByLabel('Operator guest name').fill('Release Lock Guest');
  await page.getByRole('button', { name: /^Book (Patio|Outdoor) at 7:30( PM)?$/i }).click();
  const lock = page.getByLabel('Operator reservation lock');
  await expect(lock).toBeVisible();
  await expect(lock).toContainText('Release Lock Guest');
  await expect(page.getByRole('button', { name: /Table P1, 2 seats at 7:30, .*locked by .*Release Lock Guest/i })).toBeVisible();

  await lock.getByRole('button', { name: /Close lock/i }).click();
  await expect(lock).toHaveCount(0);
  await expect(page.locator('.operator-book-status')).toContainText('Released the 7:30 reservation lock for table P1');
  await expect(page.getByRole('button', { name: /Table P1, 2 seats at 7:30, .*open, tap to book this table/i })).toBeVisible();

  await page.getByRole('button', { name: /Table P1, 2 seats at 7:30, .*open, tap to book this table/i }).click();
  await page.getByLabel('Operator guest name').fill('Second Lock Guest');
  await page.getByRole('button', { name: /^Book (Patio|Outdoor) at 7:30( PM)?$/i }).click();
  await expect(page.getByLabel('Operator reservation lock')).toContainText('Second Lock Guest');
  await expect(page.getByRole('button', { name: /Table P1, 2 seats at 7:30, .*locked by .*Second Lock Guest/i })).toBeVisible();
  await confirmOperatorReservationLock(page, /Second Lock Guest|table P1/i);
  await expect(page.getByText(/Booked DEMO-[A-Z0-9]+ for 2 at 7:30( PM)? at table P1/i).last()).toBeVisible();
});

test('operator replacement search releases an active exact-table lock', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await page.getByLabel('Floor snapshot time').selectOption('19:30');
  await page.getByRole('button', { name: /Table P1, 2 seats at 7:30, .*open, tap to book this table/i }).click();

  await page.getByLabel('Operator guest name').fill('Replace Search Guest');
  await page.getByRole('button', { name: /^Book (Patio|Outdoor) at 7:30( PM)?$/i }).click();
  await expect(page.getByLabel('Operator reservation lock')).toContainText('Replace Search Guest');
  await expect(page.getByRole('button', { name: /Table P1, 2 seats at 7:30, .*locked by .*Replace Search Guest/i })).toBeVisible();

  await page.getByRole('button', { name: /^Check availability$/i }).click();
  await expect(page.getByLabel('Operator reservation lock')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Table P1, 2 seats at 7:30, .*open, tap to book this table/i })).toBeVisible();
  await expect(page.getByLabel('Operator booking source')).toContainText('Floor · table P1 · 7:30');
  const replacementPatioButton = page.getByLabel('Operator booking availability').getByRole('button', { name: /^Book (Patio|Outdoor) at 7:30( PM)?$/i }).first();
  await expect(replacementPatioButton).toBeEnabled();

  await page.getByLabel('Operator guest name').fill('Replacement Lock Guest');
  await replacementPatioButton.click();
  await expect(page.getByLabel('Operator reservation lock')).toContainText('Replacement Lock Guest');
  await expect(page.getByLabel('Operator reservation lock')).toContainText('table P1');
  await expect(page.getByRole('button', { name: /Table P1, 2 seats at 7:30, .*locked by .*Replacement Lock Guest/i })).toBeVisible();
});

test('operator can pace a service slot and restore exact availability', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const slot = await findOpenDemoSlot(request, 2, 'indoor', '19:30');

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, slot.date);
  const pacingControls = page.getByLabel('Pacing controls');
  await expect(pacingControls).toBeVisible();
  await expect(page.getByRole('button', { name: /save pacing cap/i })).toBeDisabled();
  await unlockManagerApproval(page);
  await page.getByLabel('Pacing slot').selectOption(slot.time);
  await page.getByLabel('Pacing max covers').fill('1');
  await page.getByLabel('Pacing note').fill('Kitchen slowdown');
  await page.getByRole('button', { name: /save pacing cap/i }).click();
  await expect(pacingControls).toContainText('7:30 capped at 1');
  await expect(pacingControls).toContainText('Kitchen slowdown');

  const cappedSearch = await request.post('/api/demo/search', { data: { date: slot.date, time: slot.time, partySize: 2, section: 'indoor' } });
  const cappedBody = await cappedSearch.json().catch(() => null) as { slots?: Array<{ date: string; time: string; exact?: boolean }> } | null;
  expect((cappedBody?.slots || []).some(candidate => candidate.date === slot.date && candidate.time === slot.time && candidate.exact)).toBeFalsy();

  await page.getByRole('button', { name: /clear pacing cap/i }).click();
  await expect(pacingControls).toContainText('No cap set for 7:30');
  const restoredSearch = await request.post('/api/demo/search', { data: { date: slot.date, time: slot.time, partySize: 2, section: 'indoor' } });
  const restoredBody = await restoredSearch.json().catch(() => null) as { slots?: Array<{ date: string; time: string; exact?: boolean }> } | null;
  expect((restoredBody?.slots || []).some(candidate => candidate.date === slot.date && candidate.time === slot.time && candidate.exact)).toBeTruthy();
});


test('operator can seat a selected party by tapping an open floor table', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  await page.goto('/reservations');
  await page.getByRole('button', { name: /^search$/i }).click();
  await expect(page.getByRole('button', { name: /^Outdoor$/i }).first()).toBeVisible();
  await page.getByRole('button', { name: /^Outdoor$/i }).first().click();
  await page.getByRole('button', { name: /confirm demo reservation/i }).click();
  await expect(page.getByRole('heading', { name: /demo reservation confirmed/i })).toBeVisible({ timeout: 15_000 });
  const reference = (await page.locator('.reference').innerText()).trim();
  const serviceDate = await serviceDateForReference(request, reference);

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, serviceDate);
  const selectedRow = await selectReservationRow(page, reference);
  await expect(selectedRow).toContainText(/Due now|Early|Late/);
  const patioTable = page.getByRole('button', { name: /Table P2, 2 seats/i });
  await expect(patioTable).toBeVisible();
  await patioTable.click();

  const selectedParty = page.locator('.selected-party-panel');
  await expect(selectedParty).toContainText(/2 guests · outdoor · table P2/i);
  await expect(selectedParty).toContainText('Seated');
});

test('operator row seat action uses table context on iPad', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const serviceDate = await findServiceDateWithExactSlots(request, [
    { partySize: 2, section: 'outdoor', time: '19:30' },
    { partySize: 2, section: 'outdoor', time: '20:00' }
  ]);
  const unassigned = await createConfirmedDemoBookingAtSlot(request, { date: serviceDate, guestLabel: `Row Floor ${Date.now()}`, partySize: 2, section: 'outdoor', time: '19:30' });
  const assigned = await createConfirmedDemoBookingAtSlot(request, { date: serviceDate, guestLabel: `Row Table ${Date.now()}`, partySize: 2, section: 'outdoor', time: '20:00' });
  await apiPost(request, '/api/demo/operator/status', { reference: assigned.reference, status: 'confirmed', tableCode: 'P2' });
  await page.route('**/api/demo/operator/list', async route => {
    const response = await route.fetch();
    const body = await response.json().catch(() => null) as { bookings?: Array<{ reference?: string; tableCode?: string | null; tableCodes?: string[] }> } | null;
    if (body?.bookings) {
      body.bookings = body.bookings.map(booking => booking.reference === unassigned.reference ? { ...booking, tableCode: null, tableCodes: [] } : booking);
    }
    await route.fulfill({ response, json: body });
  });

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, serviceDate);

  const unassignedRow = reservationRow(page, unassigned.reference);
  await expect(unassignedRow).toBeVisible();
  await selectReservationRow(page, unassigned.reference);
  await expect(unassignedRow.getByRole('button', { name: /^Seat from floor$/ })).toBeVisible();

  const assignedRow = await selectReservationRow(page, assigned.reference);
  await expect(assignedRow).toBeVisible();
  await expect(assignedRow).toContainText('table P2');
  await assignedRow.getByRole('button', { name: /^Seat table P2$/ }).click();

  await expect(page.getByText(new RegExp(`Seated ${escapeRegex(assigned.reference)} at table P2`))).toBeVisible();
  await expect(assignedRow).toContainText('Seated');
});




test('operator arrival timing follows the service clock instead of the floor snapshot time', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const booking = await createConfirmedDemoBooking(request, { guestLabel: `Late Arrival ${Date.now()}`, partySize: 2, section: 'outdoor', time: '19:30' });
  await page.clock.setFixedTime(new Date(new Date(booking.startsAt).getTime() + 12 * 60 * 1000));

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, booking.date);
  const row = await selectReservationRow(page, booking.reference);
  await expect(row).toContainText('Late');
  await expect(row).toContainText('12 min late');
  await expect(page.locator('.selected-party-panel')).toContainText('Late');
  await page.getByLabel('Floor snapshot time').selectOption('17:00');
  await expect(row).toContainText('Late');
  await expect(row).toContainText('12 min late');
  await page.getByLabel('Floor snapshot time').selectOption('20:30');
  await expect(row).toContainText('Late');
  await expect(row).toContainText('12 min late');
  await page.getByLabel('Operator sections').getByRole('button', { name: /^Reports$/i }).click();
  await expect(page.getByLabel('Arrival timing report')).toContainText('Late');
});

test('operator can run the selected-party host command tray on iPad', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const serviceDate = await findServiceDateWithExactSlots(request, [{ partySize: 2, section: 'outdoor', time: '19:30' }]);
  const booking = await createConfirmedDemoBookingAtExactSlot(request, { date: serviceDate, guestLabel: `Command Guest ${Date.now()}`, partySize: 2, section: 'outdoor', time: '19:30' });
  await page.clock.setFixedTime(new Date(booking.startsAt));

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, booking.date);
  await selectReservationRow(page, booking.reference);

  const selectedParty = page.locator('.selected-party-panel');
  const statusControls = page.getByLabel('Selected party status controls');
  const command = page.getByLabel('Host command center');
  await expect(statusControls).toBeVisible();
  await expect(statusControls).toContainText('Confirmed');
  await expect(command).toBeVisible();
  await expect(command).toContainText('Next: check in');
  await statusControls.getByRole('button', { name: /^Here$/ }).click();

  await expect(page.getByText(new RegExp(`Updated ${escapeRegex(booking.reference)} to Checked in`))).toBeVisible();
  await expect(statusControls).toContainText('Checked in');
  await expect(selectedParty).toContainText('Here');
  await expect(command).toContainText('Next: seat from floor');
  await command.getByRole('button', { name: /^Seat from floor$/ }).click();
  await expect(page.getByText(new RegExp(`Moving ${escapeRegex(booking.reference)}`))).toBeVisible();
  await page.getByRole('button', { name: /Table P2, 2 seats/i }).click();

  await expect(selectedParty).toContainText(/table P2/i);
  await expect(selectedParty).toContainText('Seated');
  await expect(command).toContainText('Next: Ordered');
  await command.getByRole('button', { name: /^Mark Ordered$/ }).click();

  await expect(page.getByText(new RegExp(`Updated ${escapeRegex(booking.reference)} service stage to Ordered`))).toBeVisible();
  await expect(command).toContainText('Next: Fired');
  await command.getByRole('button', { name: /^Finish$/ }).click();

  const finishDialog = page.getByRole('dialog', { name: /Finish and close this table/i });
  await expect(finishDialog).toBeVisible();
  await expect(finishDialog).toContainText(booking.reference);
  await expect(finishDialog).toContainText('moves the party to Done');
  await finishDialog.getByRole('button', { name: /Confirm finish/i }).click();

  await expect(page.getByText(new RegExp(`Updated ${escapeRegex(booking.reference)} to Completed`))).toBeVisible();
});

test('operator selected party quick navigation keeps iPad context across service surfaces', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const serviceDate = await findServiceDateWithExactSlots(request, [
    { partySize: 2, section: 'outdoor', time: '18:00' },
    { partySize: 2, section: 'outdoor', time: '19:30' }
  ]);
  await createConfirmedDemoBookingAtExactSlot(request, { date: serviceDate, guestLabel: `Earlier Context ${Date.now()}`, partySize: 2, section: 'outdoor', time: '18:00' });
  const guestLabel = `Jump Guest ${Date.now()}`;
  const booking = await createConfirmedDemoBookingAtExactSlot(request, { date: serviceDate, guestLabel, partySize: 2, section: 'outdoor', time: '19:30' });
  await apiPost(request, '/api/demo/operator/status', { reference: booking.reference, status: 'seated', tableCode: 'P2' });
  await apiPost(request, '/api/demo/operator/guest', {
    op: 'attach',
    reference: booking.reference,
    guestLabel,
    contact: '2095550166',
    tags: ['VIP'],
    preferences: ['Patio rail'],
    privateNote: 'Keep context while moving across iPad surfaces.'
  });

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, booking.date);
  await selectReservationRow(page, booking.reference);
  await expectSelectedRowActionsReadable(page);

  const selectedParty = page.locator('.selected-party-panel');
  const quickNav = page.getByLabel('Selected party quick navigation');
  await expect(quickNav).toBeVisible();
  await expect(quickNav).toContainText(booking.reference);
  await expect(selectedParty).toContainText(booking.reference);

  await quickNav.getByRole('button', { name: /Timeline/i }).click();
  const timelineCard = page.locator(`[id="timeline-card-${booking.reference}"]`);
  await expect(page.getByLabel('Reservation timeline board')).toBeVisible();
  await expect(timelineCard).toBeVisible();
  await expect(timelineCard).toContainText(booking.reference);
  await expect(selectedParty).toContainText(booking.reference);

  await quickNav.getByRole('button', { name: /Floor/i }).click();
  const floorTable = page.locator('[id="floor-table-P2"]');
  await expect(floorTable).toBeVisible();
  await expect(floorTable).toContainText(/Jump Guest/);
  await expect(page.getByLabel('Table inspector')).toContainText('Table P2');
  await expect(selectedParty).toContainText(booking.reference);

  await quickNav.getByRole('button', { name: /Texts/i }).click();
  await expect(page.getByLabel('Text message command center')).toBeVisible();
  await expect(page.getByLabel('Text message recipient')).toContainText(booking.reference);
  await expect(selectedParty).toContainText(booking.reference);

  await quickNav.getByRole('button', { name: /Profile/i }).click();
  await expect(page.getByLabel('Guestbook profiles')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Guestbook profile' })).toContainText(guestLabel);
  await expect(selectedParty).toContainText(booking.reference);

  await quickNav.getByRole('button', { name: /Edit/i }).click();
  await expect(page.getByLabel('Reservation detail editor')).toBeVisible();
  await expect(page.getByLabel('Reservation detail editor')).toContainText(booking.reference);
  await expect(selectedParty).toContainText(booking.reference);
});

test('operator selected party policy snapshot shows payment and cancellation context on iPad', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const booking = await createConfirmedDemoBooking(request, { guestLabel: `Policy Guest ${Date.now()}`, partySize: 2, section: 'outdoor', time: '19:30' });

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, booking.date);
  await selectReservationRow(page, booking.reference);

  const tabs = page.getByLabel('Selected party detail tabs');
  await expect(tabs).toBeVisible();
  await expect(tabs).toContainText('Guest');
  await expect(tabs).toContainText('Reservation');
  await expect(tabs).toContainText('Chat');
  await expect(tabs).toContainText('History');
  await expect(tabs).toContainText('Check');

  await tabs.getByRole('button', { name: /Chat/i }).click();
  const chat = page.getByLabel('Selected party chat preview');
  await expect(chat).toBeVisible();
  await expect(chat).toContainText('Confirm reservation');
  await expect(chat).toContainText('No live SMS');
  await expect(chat.getByRole('button', { name: /Open Texts rail/i })).toBeVisible();

  await tabs.getByRole('button', { name: /Reservation/i }).click();
  await expect(page.getByLabel('Reservation detail editor')).toBeVisible();

  await tabs.getByRole('button', { name: /Check/i }).click();
  const policy = page.getByLabel('Selected party policy and payment snapshot');
  await expect(policy).toBeVisible();
  await expect(policy).toContainText('Policy and payment');
  await expect(policy).toContainText('Card guarantee');
  await expect(policy).toContainText('Demo only');
  await expect(policy).toContainText('Cancellation window');
  await expect(policy).toContainText('No-show policy');
  await expect(policy).toContainText('SMS status');
  await expect(policy).toContainText(/No confirmation, fee, refund, or cancellation text is sent/i);
  await expect(policy).toContainText('Manager fee review');
  await expect(policy).toContainText('Review late-cancel fee');
  await expect(policy).toContainText('Review no-show fee');
  await policy.getByRole('button', { name: /Review late-cancel fee/i }).click();
  await expect(page.getByLabel('Manager approval', { exact: true })).toContainText(new RegExp(`Manager approval required before reviewing a late-cancel fee for ${escapeRegex(booking.reference)}`));
  await unlockManagerApproval(page);
  await policy.getByRole('button', { name: /Review no-show fee/i }).click();
  await expect(policy).toContainText('Demo no-show review staged');
  await expect(policy).toContainText('$35 demo no-show');
  await expect(policy).toContainText('approved by');
  await expect(policy).toContainText('No card was charged');
});

test('operator confirmation sheet protects selected-party cancellation on iPad', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const booking = await createConfirmedDemoBooking(request, { guestLabel: `Confirm Cancel ${Date.now()}`, partySize: 2, section: 'outdoor', time: '19:30' });

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, booking.date);
  await selectReservationRow(page, booking.reference);

  const selectedParty = page.locator('.selected-party-panel');
  const command = page.getByLabel('Host command center');
  await command.getByRole('button', { name: /^Cancel$/ }).click();

  const cancelDialog = page.getByRole('dialog', { name: /Cancel this reservation/i });
  await expect(cancelDialog).toBeVisible();
  await expect(cancelDialog).toContainText(booking.reference);
  await expect(cancelDialog).toContainText('Moves this party out of live service');
  await expect(cancelDialog).toContainText('Fee review is separate and demo-only');
  await expect(cancelDialog).toContainText('Manager approval is locked');
  await expect(cancelDialog.getByLabel('Inline manager passcode')).toBeVisible();
  await expect(cancelDialog.getByRole('button', { name: /Confirm cancel/i })).toBeDisabled();
  await cancelDialog.getByRole('button', { name: /Keep reservation/i }).click();

  await expect(cancelDialog).toBeHidden();
  await expect(selectedParty).toContainText('Confirmed');
  await unlockManagerApproval(page);
  await command.getByRole('button', { name: /^Cancel$/ }).click();
  const secondCancelDialog = page.getByRole('dialog', { name: /Cancel this reservation/i });
  await secondCancelDialog.getByRole('button', { name: /Confirm cancel/i }).click();

  await expect(page.getByText(new RegExp(`Updated ${escapeRegex(booking.reference)} to Cancelled`))).toBeVisible();
  await expect(selectedParty).toContainText('Cancelled');
  await expect(command.getByRole('button', { name: /^Cancelled$/ })).toBeDisabled();
});

test('operator confirmation sheet tracks no-shows separately from cancellations on iPad', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const serviceDate = await findServiceDateWithExactSlots(request, [
    { partySize: 2, section: 'indoor', time: '18:00' },
    { partySize: 2, section: 'outdoor', time: '19:30' }
  ]);
  const cancelBooking = await createConfirmedDemoBookingAtSlot(request, { date: serviceDate, guestLabel: `Cancel Bucket ${Date.now()}`, partySize: 2, section: 'indoor', time: '18:00' });
  await apiPost(request, '/api/demo/cancel', { reference: cancelBooking.reference, manageToken: cancelBooking.manageToken }, undefined);
  const noShowBooking = await createConfirmedDemoBookingAtSlot(request, { date: serviceDate, guestLabel: `No Show Bucket ${Date.now()}`, partySize: 2, section: 'outdoor', time: '19:30' });

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, noShowBooking.date);
  await page.getByLabel('Reservation queues').getByRole('button', { name: /^All/i }).click();
  await selectReservationRow(page, noShowBooking.reference);
  const command = page.getByLabel('Host command center');
  await command.getByRole('button', { name: /^No-show$/ }).click();

  const noShowDialog = page.getByRole('dialog', { name: /Mark this party no-show/i });
  await expect(noShowDialog).toBeVisible();
  await expect(noShowDialog).toContainText(noShowBooking.reference);
  await expect(noShowDialog).toContainText('keeps it separate from ordinary cancellations');
  await expect(noShowDialog).toContainText('Fee review is separate and demo-only');
  await expect(noShowDialog).toContainText('Manager approval is locked');
  await expect(noShowDialog.getByLabel('Inline manager passcode')).toBeVisible();
  await expect(noShowDialog.getByRole('button', { name: /Confirm no-show/i })).toBeDisabled();
  await unlockManagerApproval(page);
  await noShowDialog.getByRole('button', { name: /Confirm no-show/i }).click();

  await expect(page.getByText(new RegExp(`Updated ${escapeRegex(noShowBooking.reference)} to No-show`))).toBeVisible();
  await expect(page.locator('.selected-party-panel')).toContainText('No-show');
  const disabledNoShowActions = command.getByRole('button', { name: /^No-show$/ });
  await expect(disabledNoShowActions).toHaveCount(2);
  await expect(disabledNoShowActions.nth(0)).toBeDisabled();
  await expect(disabledNoShowActions.nth(1)).toBeDisabled();

  const noShowFilter = page.getByLabel('Reservation queues').getByRole('button', { name: /No-show\s+1/i });
  await expect(noShowFilter).toBeVisible();
  await noShowFilter.click();
  await waitForReservationRow(page, noShowBooking.reference);

  const cancelledFilter = page.getByLabel('Reservation queues').getByRole('button', { name: /Cancelled\s+1/i });
  await expect(cancelledFilter).toBeVisible();
  await cancelledFilter.click();
  await waitForReservationRow(page, cancelBooking.reference);

  await page.getByLabel('Operator sections').getByRole('button', { name: /^Reports$/i }).click();
  await expect(page.getByLabel('Daily cover report')).toContainText('Cancelled');
  await expect(page.getByLabel('Daily cover report')).toContainText('No-show');
});

test('operator can edit selected reservation details from the iPad drawer', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const booking = await createConfirmedDemoBooking(request, { guestLabel: `Detail Guest ${Date.now()}`, partySize: 2, section: 'outdoor', time: '19:30' });

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  const staffSelect = page.getByLabel('Active demo staff');
  await expect(staffSelect).toBeVisible();
  await staffSelect.selectOption('marco');
  await expect(staffSelect).toHaveValue('marco');
  await chooseOperatorServiceDate(page, booking.date);
  await selectReservationRow(page, booking.reference);

  const drawer = page.getByLabel('Reservation detail editor');
  await expect(drawer).toBeVisible();
  await drawer.getByLabel('Reservation edit guest name').fill('Edited Resy Guest');
  await drawer.getByLabel('Reservation edit date').fill(booking.date);
  await drawer.getByLabel('Reservation edit time').selectOption('18:00');
  await drawer.getByLabel('Reservation edit party size').selectOption('3');
  await drawer.getByLabel('Reservation edit section').selectOption('indoor');
  await drawer.getByLabel('Reservation edit contact').fill('(209) 555-0144');
  await drawer.getByLabel('Reservation edit note').fill('High chair and corner table if possible.');
  await drawer.getByRole('button', { name: /save details/i }).click();

  await expect(page.getByText(new RegExp(`Updated ${escapeRegex(booking.reference)} details from the iPad drawer`))).toBeVisible();
  const selectedParty = page.locator('.selected-party-panel');
  await expect(selectedParty).toContainText('Edited Resy Guest');
  await expect(selectedParty).toContainText(/6:00.*3 guests.*indoor.*table/i);
  await expect(selectedParty).toContainText('Host note');
  const selectedVisitNote = selectedParty.getByLabel('Selected party visit note');
  await expect(selectedVisitNote).toContainText('High chair and corner table if possible.');
  await expect(selectedVisitNote).toContainText('Marco');
  await expect(selectedVisitNote).toContainText('Floor manager');
  await expect(selectedVisitNote).toContainText(/\d{1,2}:\d{2}/);
  await expect(drawer.getByLabel('Reservation edit note')).toHaveValue('High chair and corner table if possible.');
  let editedRow = reservationRow(page, booking.reference);
  await expect(editedRow).toContainText('Edited Resy Guest');
  await expect(editedRow).toContainText(/6:00/);
  await expect(editedRow).toContainText('Host note');
  await expect(editedRow.getByLabel('Reservation visit note')).toContainText('High chair and corner table if possible.');
  await expect(editedRow.getByLabel('Reservation visit note')).toContainText('Marco');
  await expect(editedRow.getByLabel('Reservation visit note')).toContainText('Floor manager');

  await page.reload();
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, booking.date);
  await selectReservationRow(page, booking.reference);
  const restoredSelectedNote = page.locator('.selected-party-panel').getByLabel('Selected party visit note');
  await expect(restoredSelectedNote).toContainText('High chair and corner table if possible.');
  await expect(restoredSelectedNote).toContainText('Marco');
  await expect(restoredSelectedNote).toContainText('Floor manager');
  editedRow = reservationRow(page, booking.reference);
  await expect(editedRow.getByLabel('Reservation visit note')).toContainText('High chair and corner table if possible.');
  await expect(editedRow.getByLabel('Reservation visit note')).toContainText('Marco');
  await expect(editedRow.getByLabel('Reservation visit note')).toContainText('Floor manager');

  const reservationSearch = page.getByLabel('Search guest, mobile, note, or reference');
  await reservationSearch.fill('5550144');
  await expect(editedRow).toBeVisible();
  await reservationSearch.fill('corner table');
  await expect(editedRow).toBeVisible();
  await reservationSearch.fill('not this guest');
  await expect(editedRow).toHaveCount(0);
  await reservationSearch.fill('');

  await page.getByLabel('View controls').getByRole('button', { name: /^Timeline$/i }).click();
  await expect(page.locator('.timeline-reservation-card').filter({ hasText: booking.reference })).toContainText('Edited Resy Guest');

  const list = await request.post('/api/demo/operator/list', { headers: { 'x-demo-operator-token': operatorToken! }, data: {} });
  const body = await list.json().catch(() => null) as { ok?: boolean; bookings?: Array<{ reference: string; guestLabel?: string; partySize?: number; section?: string; contact?: string; operatorNote?: string }> } | null;
  expect(list.ok()).toBeTruthy();
  const edited = (body?.bookings || []).find(item => item.reference === booking.reference);
  expect(edited).toMatchObject({ guestLabel: 'Edited Resy Guest', partySize: 3, section: 'indoor', contact: '2095550144', operatorNote: 'High chair and corner table if possible.' });
});

test('operator can advance seated service stage and see turn-risk reporting', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const booking = await createConfirmedDemoBooking(request, { guestLabel: `Stage Guest ${Date.now()}`, partySize: 2, section: 'outdoor', time: '19:30' });
  await apiPost(request, '/api/demo/operator/status', { reference: booking.reference, status: 'seated', tableCode: 'P2' });

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, booking.date);
  await selectReservationRow(page, booking.reference);

  const stageControls = page.getByLabel('Manual service stage controls');
  await expect(stageControls).toBeVisible();
  await expect(stageControls).toContainText('Not started');
  await stageControls.getByRole('button', { name: /^Entrees$/ }).click();
  await expect(page.getByText(new RegExp(`Updated ${escapeRegex(booking.reference)} service stage to Entrees`))).toBeVisible();
  await expect(stageControls.getByRole('button', { name: /^Entrees$/ })).toHaveAttribute('aria-pressed', 'true');
  const patioMap = page.getByLabel('Patio synthetic floor map');
  const tableP2 = patioMap.getByRole('button', { name: /Table P2, 2 seats/i });
  await expect(tableP2).toBeVisible();
  await expect(tableP2).toContainText('Stage Guest');
  await expect(tableP2).toContainText(/P2 · 2 · 7:30/);
  await expect(tableP2.locator('em')).toContainText('Seated');
  await expect(tableP2.locator('em')).toContainText('Entrees');
  const selectedParty = page.locator('.selected-party-panel');
  await expect(selectedParty).toContainText('Arrival timing');
  await expect(selectedParty).toContainText('Seated');

  await page.getByLabel('View controls').getByRole('button', { name: /^Timeline$/i }).click();
  await expect(page.getByLabel('Reservation timeline board')).toContainText('Seated');
  await expect(page.getByLabel('Reservation timeline board')).toContainText('Entrees');
  await page.getByLabel('Operator sections').getByRole('button', { name: /^Reports$/i }).click();
  await expect(page.getByLabel('Arrival timing report')).toContainText('Seated');
  await expect(page.getByLabel('Service-stage report')).toContainText('Entrees');
  await expect(page.getByLabel('Table turns report')).toContainText('Entrees');
});

test('operator selected party activity timeline summarizes host history on iPad', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const stamp = Date.now();
  const booking = await createConfirmedDemoBooking(request, { guestLabel: `Activity Guest ${stamp}`, partySize: 2, section: 'indoor', time: '19:30' });
  await apiPost(request, '/api/demo/operator/status', { reference: booking.reference, status: 'seated', tableCode: '12' });
  await apiPost(request, '/api/demo/operator/service', { reference: booking.reference, serviceStage: 'ordered' });
  await apiPost(request, '/api/demo/operator/guest', {
    op: 'attach',
    reference: booking.reference,
    guestLabel: `Activity Guest ${stamp}`,
    contact: '(209) 555-0133',
    tags: ['VIP', 'Regular'],
    preferences: ['Window seat', 'Still water'],
    privateNote: 'Likes a slow pace.',
    note: 'Host attached activity profile.'
  });

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, booking.date);
  await selectReservationRow(page, booking.reference);

  const selectedParty = page.locator('.selected-party-panel');
  const serviceControls = selectedParty.getByLabel('Manual service stage controls');
  await expect(serviceControls).toBeVisible();
  await expect(serviceControls.getByRole('button', { name: /^Fired$/ })).toBeVisible();

  const activity = selectedParty.getByLabel('Selected party activity timeline');
  await expect(activity).toBeVisible();
  await expect(activity).toContainText('Activity timeline');
  await expect(activity.locator('.selected-activity-head')).toContainText('Ordered');
  await expect(activity).toContainText('Reservation created');
  await expect(activity).toContainText(booking.reference);
  await expect(activity).toContainText('Arrival');
  await expect(activity).toContainText('Table 12');
  await expect(activity).toContainText('Andrea');
  await expect(activity).toContainText('Guest record');
  await expect(activity).toContainText('VIP');
  await expect(activity).toContainText('Private note');
  await expect(activity).toContainText('Likes a slow pace.');
  await expect(activity).toContainText(/Live|Saving|Needs review/);

  const activityText = await activity.innerText();
  expect(activityText.indexOf('Ordered')).toBeGreaterThanOrEqual(0);
  expect(activityText.indexOf('Ordered')).toBeLessThan(activityText.indexOf('Reservation created'));
});

test('operator selected party activity timeline persists staff-attributed actions after reload', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const serviceDate = await findServiceDateWithExactSlots(request, [{ partySize: 2, section: 'indoor', time: '19:30' }]);
  const booking = await createConfirmedDemoBookingAtExactSlot(request, { date: serviceDate, guestLabel: `Session Action ${Date.now()}`, partySize: 2, section: 'indoor', time: '19:30' });

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  const staffSelect = page.getByLabel('Active demo staff');
  await expect(staffSelect).toBeVisible();
  await staffSelect.selectOption('marco');
  await expect(staffSelect).toHaveValue('marco');
  await expect(page.getByLabel('Operator sync status')).toContainText('Active iPad staff changed to Marco, Floor manager.');
  await chooseOperatorServiceDate(page, serviceDate);
  await selectReservationRow(page, booking.reference);

  const selectedParty = page.locator('.selected-party-panel');
  await selectedParty.locator('.side-actions').getByRole('button', { name: /^Check in$/ }).click();
  const activity = selectedParty.getByLabel('Selected party activity timeline');
  await expect(activity).toContainText('Checked in from this iPad');
  await expect(activity).toContainText('Marco');
  await expect(activity).toContainText('Floor manager');
  await expect(activity).toContainText(/Saved audit|This iPad session/);
  await expect(activity.locator('.selected-activity-head')).toContainText('Checked in from this iPad');
  const activityText = await activity.innerText();
  expect(activityText.indexOf('Checked in from this iPad')).toBeLessThan(activityText.indexOf('Reservation created'));

  await page.reload();
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, serviceDate);
  await selectReservationRow(page, booking.reference);

  const restoredActivity = page.locator('.selected-party-panel').getByLabel('Selected party activity timeline');
  await expect(restoredActivity).toContainText('Checked in from this iPad');
  await expect(restoredActivity).toContainText('Marco');
  await expect(restoredActivity).toContainText('Floor manager');
  await expect(restoredActivity).toContainText('Saved audit');
  const restoredText = await restoredActivity.innerText();
  expect(restoredText.indexOf('Checked in')).toBeLessThan(restoredText.indexOf('Reservation created'));
});

test('operator can drag a reservation to an open floor table', async ({ page, request }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-chromium', 'Mobile uses the tap Move table fallback; drag is verified on desktop and iPad.');
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const serviceDate = await findServiceDateWithExactSlots(request, [{ partySize: 2, section: 'outdoor', time: '19:30' }]);
  const booking = await createConfirmedDemoBookingAtExactSlot(request, { date: serviceDate, guestLabel: `Drag Guest ${Date.now()}`, partySize: 2, section: 'outdoor', time: '19:30' });
  const reference = booking.reference;

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, serviceDate);
  const dragRow = await waitForReservationRow(page, reference);
  const dragSource = dragRow.getByRole('button', { name: new RegExp(`Select .* ${reference}`) });
  const patioTable = page.getByRole('button', { name: /Table P2, 2 seats/i });
  await expect(dragSource).toBeVisible();
  await expect(patioTable).toBeVisible();
  await dragSource.dragTo(patioTable);

  await expect(page.locator('.selected-party-panel')).toContainText(/2 guests · outdoor · table P2/i);
  await expect(page.locator('.selected-party-panel')).toContainText('Seated');
});

test('operator can use Move table mode as a touch fallback', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const serviceDate = await findServiceDateWithExactSlots(request, [{ partySize: 2, section: 'outdoor', time: '19:30' }]);
  const booking = await createConfirmedDemoBookingAtExactSlot(request, { date: serviceDate, guestLabel: `Move Guest ${Date.now()}`, partySize: 2, section: 'outdoor', time: '19:30' });
  const reference = booking.reference;

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, serviceDate);
  await selectReservationRow(page, reference);
  await page.getByRole('button', { name: /move table/i }).click();
  await expect(page.getByText(/drag this party or tap an open highlighted table/i)).toBeVisible();
  await page.getByRole('button', { name: /Table P2, 2 seats at .*open, drop/i }).click();

  await expect(page.locator('.selected-party-panel')).toContainText(/2 guests · outdoor · table P2/i);
  await expect(page.locator('.selected-party-panel')).toContainText('Seated');
});



test('operator can run station readiness before service on iPad', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();

  const station = page.getByLabel('Station readiness');
  await expect(station).toBeVisible();
  await expect(station).toContainText('Not checked');
  await expect(station).toContainText('Host printer');
  await expect(station).toContainText('Check chits');
  await expect(station).toContainText('Card reader');
  await expect(station).toContainText('Offline cache');
  await station.getByRole('button', { name: /^Run station check$/i }).click();
  await expect(station).toContainText('Needs review');
  await expect(station).toContainText('Not paired');
  await expect(station).toContainText('No terminal');

  await station.getByRole('button', { name: /^Acknowledge station setup$/i }).click();
  await expect(page.getByLabel('Manager approval', { exact: true })).toContainText('Manager approval required before acknowledging station setup');
  await unlockManagerApproval(page);
  await station.getByRole('button', { name: /^Acknowledge station setup$/i }).click();
  await expect(station).toContainText('Acknowledged');
  await expect(station).toContainText('Acknowledged by Marco');
  await expect(page.getByText(/Station setup acknowledged by Marco/i).first()).toBeVisible();
  await expectNoDocumentHorizontalOverflow(page);

  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await expect(station).toContainText('Recheck needed');
  await expect(station).toContainText('iPad connection');
  await expect(station).toContainText('Offline');
  await expect(station).toContainText('Disconnected');
});

test('operator can block and clear an open table from the iPad floor', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();

  await expect(page.getByLabel('Floor table controls')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Block table$/i })).toBeDisabled();
  await expect(page.getByText(/Manager approval required to block tables or change pacing caps/i)).toBeVisible();
  await unlockManagerApproval(page);
  await expect(page.getByRole('button', { name: /^Block table$/i })).toBeEnabled();
  await page.getByLabel('Table block start time').selectOption('19:30');
  await page.getByLabel('Table block end time').selectOption('20:00');
  await page.getByLabel('Table block reason').fill('Manager hold for repair.');
  await page.getByRole('button', { name: /^Block table$/i }).click();
  await expect(page.getByText(/Tap an open table to block it from 7:30 to 8:00 for this dinner service/i)).toBeVisible();
  await page.getByRole('button', { name: /Table P1, 2 seats at 7:30, .*open, block this table/i }).click();

  await expect(page.getByText(/Blocked table P1 from 7:30 to 8:00: Manager hold for repair/i)).toBeVisible();
  await expect(page.getByRole('button', { name: /Table P1, 2 seats at 7:30, .*blocked .*Manager hold for repair/i })).toBeVisible();
  await expect(page.getByLabel('Table blocks')).toContainText('Table P1');
  await expect(page.getByLabel('Table blocks')).toContainText(/7:30 PM to 8:00 PM/i);
  await expect(page.getByLabel('Table blocks')).toContainText('Manager hold for repair.');

  await page.getByLabel('View controls').getByRole('button', { name: /^Timeline$/i }).click();
  await expect(page.getByRole('button', { name: /Table P1 blocked from .*Manager hold for repair/i })).toBeVisible();
  await page.getByLabel('Floor snapshot time').selectOption('17:00');
  await page.getByLabel('View controls').getByRole('button', { name: /^Floor$/i }).click();
  await expect(page.getByRole('button', { name: /Table P1, 2 seats at 5:00, .*open/i })).toBeVisible();
  await page.getByLabel('Floor snapshot time').selectOption('19:30');
  await page.getByRole('button', { name: /Table P1, 2 seats at 7:30, .*blocked .*Manager hold for repair/i }).click();
  await expect(page.getByText(/Table P1 is blocked from .*Manager hold for repair/i)).toBeVisible();
  await page.getByRole('button', { name: /Clear block on table P1/i }).click();
  await expect(page.getByText(/Cleared block on table P1/i)).toBeVisible();
  await expect(page.getByLabel('Table blocks')).toContainText('No active table blocks.');
  await expect(page.getByRole('button', { name: /Table P1, 2 seats at 7:30, .*open/i })).toBeVisible();
});

test('operator waitlist quote aging highlights due and over-quote parties on iPad', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const slot = await findOpenDemoSlot(request, 2, 'outdoor', '19:30');
  const stamp = Date.now();
  const overName = `Over Quote ${stamp}`;
  const dueName = `Due Soon ${stamp}`;
  const booking = await createConfirmedDemoBookingAtSlot(request, { date: slot.date, guestLabel: `Combined Queue ${stamp}`, partySize: 2, section: 'outdoor', time: slot.time });
  await apiPost(request, '/api/demo/operator/waitlist', { op: 'create', guestLabel: overName, contact: '2095550103', date: slot.date, time: slot.time, partySize: 2, section: 'outdoor', quotedWaitMinutes: 0, note: 'Over quote iPad test.' });
  await apiPost(request, '/api/demo/operator/waitlist', { op: 'create', guestLabel: dueName, contact: '2095550104', date: slot.date, time: slot.time, partySize: 2, section: 'outdoor', quotedWaitMinutes: 5, note: 'Due soon iPad test.' });

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, slot.date);

  const queue = page.getByLabel('Guest queues');
  await waitForReservationRow(page, booking.reference);
  await expect(queue).toContainText('All queue · sorted by Time · 3 visible');
  await expect(page.locator('.waitlist-row').filter({ hasText: overName }).first()).toBeVisible();
  await expect(page.locator('.waitlist-row').filter({ hasText: dueName }).first()).toBeVisible();

  await page.getByLabel('Operator sections').getByRole('button', { name: /^Wait$/i }).click();

  const board = page.getByLabel('Waitlist quote aging');
  await expect(board.locator('article.attention')).toContainText('Over quote');
  await expect(board.locator('article.attention')).toContainText('1');
  await expect(board.locator('article.due')).toContainText('Due soon');
  await expect(board.locator('article.due')).toContainText('1');

  const overRow = page.locator('.waitlist-row').filter({ hasText: overName }).first();
  const dueRow = page.locator('.waitlist-row').filter({ hasText: dueName }).first();
  await expect(overRow).toContainText(/Over quote/i);
  await expect(dueRow).toContainText(/Due soon/i);
  await overRow.getByRole('button', { name: new RegExp(`Select waitlist ${escapeRegex(overName)}`) }).click();
  await expect(page.getByRole('region', { name: 'Selected waitlist' })).toContainText(/Over quote/i);
});

test('operator can add, notify, and seat a walk-in from the Wait rail', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();

  await page.getByLabel('Operator sections').getByRole('button', { name: /^Wait$/i }).click();
  await expect(page.getByLabel('Add walk-in waitlist party')).toBeVisible();
  const walkName = `Walk In ${Date.now()}`;
  await page.getByLabel('Waitlist guest name').fill(walkName);
  await page.getByLabel('Waitlist requested time').fill('19:30');
  await page.getByLabel('Waitlist party size').selectOption('2');
  await page.getByLabel('Waitlist seating preference').selectOption('either');
  await page.getByLabel('Quoted wait minutes').fill('20');
  await page.getByLabel('Waitlist note').fill('Test walk-in for iPad waitlist.');
  await page.getByRole('button', { name: /add to waitlist/i }).click();

  const waitRow = page.locator('.waitlist-row').filter({ hasText: walkName }).last();
  await expect(page.getByText(new RegExp(`Added ${escapeRegex(walkName)} to the waitlist for 2`, 'i'))).toBeVisible();
  await expect(waitRow).toBeVisible();
  await expect(waitRow).toContainText(/20 min quote/i);
  await waitRow.getByRole('button', { name: /^Notify$/i }).click();
  await expect(waitRow).toContainText(/Notified/i);
  await waitRow.getByRole('button', { name: /seat from floor/i }).click();
  await expect(page.getByText(new RegExp(`Seat ${escapeRegex(walkName)} by tapping an open compatible table`, 'i'))).toBeVisible();
  await page.getByRole('button', { name: new RegExp(`Table P1, 2 seats at .*open, drop ${escapeRegex(walkName)} here`, 'i') }).click();

  await expect(page.getByText(/Seated waitlist party DEMO-[A-Z0-9]+ at table P1/i)).toBeVisible();
  await expect(page.locator('.selected-party-panel')).toContainText(/2 guests · outdoor · table/i);
});

test('guest can join Notify and operator can book it from the iPad queue', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  test.skip(!managerApprovalToken, 'DEMO_MANAGER_TOKEN is required for protected pacing verification');
  await resetDemoData(request);
  const slot = await findOpenDemoSlot(request, 2, 'indoor', '19:30');
  const pacing = await apiPost<{ pacingRule?: { id: string } }>(request, '/api/demo/operator/pacing', { op: 'set', date: slot.date, time: slot.time, maxCovers: 1, reason: 'Notify e2e cap.', actor: managerActor }, operatorToken, managerApprovalToken);

  await page.goto('/reservations');
  await page.locator('#availability input[type="date"]').fill(slot.date);
  await page.locator('#availability select').nth(0).selectOption('2');
  await page.locator('#availability select').nth(1).selectOption(slot.time);
  await page.locator('#availability select').nth(2).selectOption('indoor');
  await page.getByRole('button', { name: /^search$/i }).click();
  await expect(page.getByRole('heading', { name: /join the notify list/i })).toBeVisible();

  const notifyName = `Notify Guest ${Date.now()}`;
  await page.getByLabel('Name').fill(notifyName);
  await page.getByLabel('Mobile').fill('(209) 555-0198');
  await expect(page.locator('#notifySmsConsent')).toHaveCount(0);
  await expect(page.getByText('It does not enroll you in SMS or send Notify follow-up texts.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: /add notify request/i }).click();
  await expect(page.getByRole('heading', { name: /notify request added/i })).toBeVisible();
  await expect(page.getByText(/protected iPad operator Notify queue/i)).toBeVisible();
  const queuedNotify = await operatorNotifyForGuest(request, notifyName);
  expect(queuedNotify.requestedDate).toBe(slot.date);
  await apiPost(request, '/api/demo/operator/pacing', { op: 'clear', ruleId: pacing.pacingRule!.id, actor: managerActor }, operatorToken, managerApprovalToken);

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, slot.date);
  await page.getByRole('button', { name: /^Notify\s+1$/i }).click();
  const notifyRow = page.locator('.notify-row').filter({ hasText: notifyName }).first();
  await expect(notifyRow).toBeVisible();
  await expect(notifyRow).toContainText(/No exact table|Alternates found/i);
  await notifyRow.getByRole('button', { name: /mark notified/i }).click();
  await expect(notifyRow).toContainText(/Notified/i);
  await notifyRow.getByRole('button', { name: /book from notify/i }).click();

  await expect(page.getByLabel('Operator booking source')).toContainText(/Notify request/i);
  await expect(page.getByLabel('Operator guest name')).toHaveValue(notifyName);
  await expect(page.getByLabel('Operator guest mobile')).toHaveValue(/209.*555.*0198|2095550198/);
  await expect(page.getByLabel('Operator booking date')).toHaveValue(slot.date);
  await expect(page.getByLabel('Operator booking time')).toHaveValue(slot.time);
  await expect(page.locator('.operator-book-status')).toContainText(/Ready to book 2 guests at .* from Notify/i);

  await page.getByRole('button', { name: /Book Indoor at/i }).first().click();
  await confirmOperatorReservationLock(page, notifyName);
  await expect(page.getByText(/Booked DEMO-[A-Z0-9]+ for 2 at .*Notify request marked booked/i)).toBeVisible();

  const notifyAfterBook = await apiPost<{ notifyRequests?: Array<{ guestLabel: string; status: string }> }>(request, '/api/demo/operator/notify', { op: 'list' });
  expect(notifyAfterBook.notifyRequests?.find(entry => entry.guestLabel === notifyName)?.status).toBe('booked');
});

test('operator can seat an 8 top with a combined patio table setup', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();

  await page.getByLabel('Operator sections').getByRole('button', { name: /^Wait$/i }).click();
  const comboName = `Combo Eight ${Date.now()}`;
  await page.getByLabel('Waitlist guest name').fill(comboName);
  await page.getByLabel('Waitlist requested time').fill('19:30');
  await page.getByLabel('Waitlist party size').selectOption('8');
  await page.getByLabel('Waitlist seating preference').selectOption('outdoor');
  await page.getByLabel('Quoted wait minutes').fill('30');
  await page.getByLabel('Waitlist note').fill('Needs combined patio tables.');
  await page.getByRole('button', { name: /add to waitlist/i }).click();

  const waitRow = page.locator('.waitlist-row').filter({ hasText: comboName }).last();
  await expect(waitRow).toBeVisible();
  await waitRow.getByRole('button', { name: /seat from floor/i }).click();
  await page.getByRole('button', { name: /^Combine tables$/i }).click();
  await expect(page.getByText(/Choose a combination below/i)).toBeVisible();
  await expect(page.getByLabel('Table combinations')).toContainText('P3+P4');
  await page.getByRole('button', { name: /Seat selected party at combined tables P3\+P4/i }).click();

  await expect(page.getByText(/Seated waitlist party DEMO-[A-Z0-9]+ at tables P3\+P4/i)).toBeVisible();
  await expect(page.locator('.selected-party-panel')).toContainText(/8 guests · outdoor · table P3\+P4/i);
  await expect(page.getByRole('button', { name: /Table P3, 4 seats at .*seated, 8 guests/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /Table P4, 4 seats at .*seated, 8 guests/i })).toBeVisible();
});



test('operator reports show live service pacing on the iPad', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const reportName = `Report Party ${Date.now()}`;
  const reportWaitName = `Report Wait ${Date.now()}`;
  const booking = await createConfirmedDemoBooking(request, { guestLabel: reportName, partySize: 2, section: 'outdoor', time: '19:30' });
  await apiPost(request, '/api/demo/operator/status', { reference: booking.reference, status: 'seated', tableCode: 'P1' });
  await apiPost(request, '/api/demo/operator/waitlist', {
    op: 'create',
    guestLabel: reportWaitName,
    contact: '2095550103',
    date: booking.date,
    time: '19:30',
    partySize: 4,
    section: 'indoor',
    quotedWaitMinutes: 35,
    note: 'Reports e2e waitlist party.'
  });

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await page.getByLabel('Operator sections').getByRole('button', { name: /^Reports$/i }).click();

  const reportBoard = page.getByLabel('Daily cover report');
  await expect(reportBoard).toBeVisible();
  await expect(reportBoard).toContainText('Live service report');
  await expect(reportBoard).toContainText('Total covers');
  await expect(reportBoard).toContainText('2');
  await expect(page.getByLabel('Cover pacing report')).toContainText('covers');
  await expect(page.getByLabel('Live floor status report')).toContainText('Patio');
  await expect(page.getByLabel('Table turns report')).toContainText(booking.reference);
  await expect(page.getByLabel('Reports summary')).toContainText('Table utilization');
  await expect(page.getByLabel('Report insights')).toContainText('2 covers');
});

test('operator server rotation tracks table sections on the iPad floor', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const stamp = Date.now();
  const serviceDate = await findServiceDateWithExactSlots(request, [
    { partySize: 2, section: 'indoor', time: '19:30' },
    { partySize: 4, section: 'outdoor', time: '19:30' },
    { partySize: 4, section: 'indoor', time: '20:00' }
  ]);
  const dining = await createConfirmedDemoBookingAtExactSlot(request, { date: serviceDate, guestLabel: `Andrea Section ${stamp}`, partySize: 2, section: 'indoor', time: '19:30' });
  const patio = await createConfirmedDemoBookingAtExactSlot(request, { date: serviceDate, guestLabel: `Sofia Section ${stamp}`, partySize: 4, section: 'outdoor', time: '19:30' });
  const banquette = await createConfirmedDemoBookingAtExactSlot(request, { date: serviceDate, guestLabel: `Marco Section ${stamp}`, partySize: 4, section: 'indoor', time: '20:00' });
  await apiPost(request, '/api/demo/operator/status', { reference: dining.reference, status: 'seated', tableCode: '12' });
  await apiPost(request, '/api/demo/operator/status', { reference: patio.reference, status: 'seated', tableCode: 'P3' });
  await apiPost(request, '/api/demo/operator/status', { reference: banquette.reference, status: 'checked_in', tableCode: '31' });

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, dining.date);

  const rotation = page.getByLabel('Server rotation');
  await expect(rotation).toBeVisible();
  await expect(rotation).toContainText('Server rotation');
  await expect(rotation).toContainText('Suggested next: Nico');
  await expect(rotation).toContainText('Andrea');
  await expect(rotation).toContainText('2');
  await expect(rotation).toContainText('Sofia');
  await expect(rotation).toContainText('4');
  await expect(rotation).toContainText('Marco');
  await expect(rotation).toContainText('1 upcoming');
  await expect(rotation).toContainText('Recent seated: Andrea at table 12');

  await expect(page.getByRole('button', { name: /Table 12, 2 seats .*server Andrea/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /Table P3, 4 seats .*server Sofia/i })).toBeVisible();
  const recommendedTable = page.getByRole('button', { name: /Table P5, 4 seats .*server Nico.*recommended next server Nico/i });
  await expect(recommendedTable).toBeVisible();
  await expect(recommendedTable).toContainText('Next NC');

  await selectReservationRow(page, dining.reference);
  await expect(page.locator('.selected-party-panel')).toContainText('Andrea · Dining window');

  await selectReservationRow(page, banquette.reference);
  await page.getByLabel('Selected party status controls').getByRole('button', { name: /^Seat$/ }).click();
  const recommendedSeatTarget = page.getByRole('button', { name: new RegExp(`Table P5, 4 seats .*recommended next server Nico.*drop ${escapeRegex(banquette.reference)}`, 'i') });
  await expect(recommendedSeatTarget).toBeVisible();
  await recommendedSeatTarget.click();
  await expect(page.locator('.selected-party-panel')).toContainText('Nico · Garden and counter');
  await expect(rotation).toContainText('Suggested next: Marco');
});

test('operator can tap an occupied floor table to inspect and select that party on iPad', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const stamp = Date.now();
  const serviceDate = await findServiceDateWithExactSlots(request, [
    { partySize: 2, section: 'outdoor', time: '19:30' },
    { partySize: 2, section: 'outdoor', time: '19:30' }
  ]);
  const first = await createConfirmedDemoBookingAtExactSlot(request, { date: serviceDate, guestLabel: `Table Tap One ${stamp}`, partySize: 2, section: 'outdoor', time: '19:30' });
  const second = await createConfirmedDemoBookingAtExactSlot(request, { date: serviceDate, guestLabel: `Table Tap Two ${stamp}`, partySize: 2, section: 'outdoor', time: '19:30' });
  await apiPost(request, '/api/demo/operator/status', { reference: first.reference, status: 'seated', tableCode: 'P1' });
  await apiPost(request, '/api/demo/operator/status', { reference: second.reference, status: 'seated', tableCode: 'P2' });

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, first.date);
  await selectReservationRow(page, first.reference);
  await expect(page.locator('.selected-party-panel')).toContainText(`Table Tap One ${stamp}`);

  await page.getByRole('button', { name: /Table P2, 2 seats .*server Sofia/i }).click();

  const selectedParty = page.locator('.selected-party-panel');
  await expect(selectedParty).toContainText(`Table Tap Two ${stamp}`);
  await expect(selectedParty).toContainText(/2 guests · outdoor · table P2/i);
  const inspector = page.getByLabel('Table inspector');
  await expect(inspector).toContainText('Table P2');
  await expect(inspector).toContainText('Sofia · Patio rail');
  await expect(inspector).toContainText('Current party');
  await expect(inspector).toContainText(`Table Tap Two ${stamp}`);
  await expect(inspector).toContainText(second.reference);
});

test('operator service date controls scope the iPad service context', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const guestName = `Service Date ${Date.now()}`;
  const booking = await createConfirmedDemoBooking(request, { guestLabel: guestName, partySize: 2, section: 'outdoor', time: '19:30' });
  await apiPost(request, '/api/demo/operator/status', { reference: booking.reference, status: 'seated', tableCode: 'P1' });

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, booking.date);

  await waitForReservationRow(page, booking.reference);
  await expect(page.getByLabel('Service summary').locator('article').filter({ hasText: 'Dine-in covers' })).toContainText('2');
  await page.getByLabel('View controls').getByRole('button', { name: /^Timeline$/i }).click();
  await expect(page.locator('.timeline-reservation-card').filter({ hasText: booking.reference })).toBeVisible();
  await page.getByLabel('View controls').getByRole('button', { name: /^Reports$/i }).click();
  await expect(page.getByLabel('Daily cover report')).toContainText('2');
  await expect(page.getByLabel('Table turns report')).toContainText(booking.reference);

  await page.getByLabel('Date and shift controls').getByRole('button', { name: /Next service/i }).click();
  await expect(page.getByLabel('Service summary').locator('article').filter({ hasText: 'Dine-in covers' })).toContainText('0');
  await expect(page.getByLabel('Daily cover report')).toContainText('0');
  await expect(page.getByLabel('Table turns report')).not.toContainText(booking.reference);
  await page.getByLabel('View controls').getByRole('button', { name: /^Timeline$/i }).click();
  await expect(page.locator('.timeline-reservation-card').filter({ hasText: booking.reference })).toHaveCount(0);

  await page.getByLabel('Date and shift controls').getByRole('button', { name: /Previous service/i }).click();
  await waitForReservationRow(page, booking.reference);
});

test('operator guest reliability flags no-show and cancellation history on iPad', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  test.skip(!managerApprovalToken, 'DEMO_MANAGER_TOKEN is required for protected no-show verification');
  await resetDemoData(request);
  const guestLabel = `Reliability Guest ${Date.now()}`;
  const serviceDate = await findServiceDateWithExactSlots(request, [
    { partySize: 2, section: 'outdoor', time: '18:00' },
    { partySize: 2, section: 'outdoor', time: '19:30' },
    { partySize: 2, section: 'outdoor', time: '20:00' }
  ]);
  const noShowBooking = await createConfirmedDemoBookingAtSlot(request, { date: serviceDate, guestLabel, partySize: 2, section: 'outdoor', time: '18:00' });
  const cancelBooking = await createConfirmedDemoBookingAtSlot(request, { date: serviceDate, guestLabel, partySize: 2, section: 'outdoor', time: '19:30' });
  const activeBooking = await createConfirmedDemoBookingAtSlot(request, { date: serviceDate, guestLabel, partySize: 2, section: 'outdoor', time: '20:00' });
  await apiPost(request, '/api/demo/operator/status', { reference: noShowBooking.reference, status: 'no_show', actor: managerActor }, operatorToken, managerApprovalToken);
  await apiPost(request, '/api/demo/cancel', { reference: cancelBooking.reference, manageToken: cancelBooking.manageToken }, undefined);

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, serviceDate);
  const activeRow = await selectReservationRow(page, activeBooking.reference);
  await expect(activeRow).toContainText('1 no-show');

  const selectedParty = page.locator('.selected-party-panel');
  await expect(selectedParty.getByLabel('Guest intelligence')).toContainText('1 no-show · 1 cancellation');
  await expect(selectedParty.getByLabel('Guest intelligence')).toContainText('Review arrival expectations');
  await expect(selectedParty.getByLabel('Guest intelligence')).toContainText('Also 1 cancellation');
  await expect(selectedParty.getByLabel('Selected party activity timeline')).toContainText('Reliability');
  await expect(selectedParty.getByLabel('Selected party activity timeline')).toContainText('1 no-show · 1 cancellation');

  await page.getByLabel('Operator sections').getByRole('button', { name: /^Guests$/i }).click();
  const guestbook = page.getByLabel('Guestbook profiles');
  await expect(guestbook).toContainText(guestLabel);
  await expect(guestbook).toContainText('1 no-show');
  await expect(guestbook).toContainText('Review arrival expectations');
  await expect(guestbook).toContainText('Also 1 cancellation');

  const profilePanel = page.getByLabel('Guestbook profile');
  await expect(profilePanel.getByLabel('Guest profile reliability', { exact: true })).toContainText('1 no-show · 1 cancellation');
  await expect(profilePanel.getByLabel('Guest profile reliability', { exact: true })).toContainText('Also 1 cancellation');
  await expect(profilePanel.getByLabel('Guest visit history')).toContainText(noShowBooking.reference);
  await expect(profilePanel.getByLabel('Guest visit history')).toContainText(cancelBooking.reference);
});

test('operator can load and update a guestbook profile on the iPad', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const booking = await createConfirmedDemoBooking(request, { guestLabel: 'Guestbook Tester', partySize: 2, section: 'indoor', time: '19:30' });
  await apiPost(request, '/api/demo/operator/guest', {
    op: 'attach',
    reference: booking.reference,
    guestLabel: 'Guestbook Tester',
    contact: '2095550188',
    tags: ['Guest'],
    preferences: ['Sparkling water preference.'],
    privateNote: 'Demo note, not saved to a real guest profile.'
  });

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, booking.date);
  await selectReservationRow(page, booking.reference);
  await page.getByRole('button', { name: /Open profile/i }).click();
  const profilePanel = page.locator('.guest-profile-editor');
  await expect(profilePanel).toBeVisible();
  await expect(profilePanel).toContainText('Guestbook Tester');
  await expect(profilePanel).toContainText(booking.reference);
  expect((await page.getByLabel('Guest profile mobile').inputValue()).replace(/\D/g, '')).toBe('2095550188');

  await page.getByLabel('Guest profile tags').fill('VIP, Patio');
  await page.getByLabel('Guest profile preferences').fill('Sparkling water, corner table');
  await page.getByLabel('Guest profile private note').fill('Knows the owner. Keep notes private.');
  await page.getByRole('button', { name: /save profile/i }).click();

  await expect(page.getByText(/Updated Guestbook Tester's guest profile/i)).toBeVisible();
  await expect(page.getByLabel('Guest profile tags')).toHaveValue('VIP, Patio');
  await expect(page.getByLabel('Guest profile preferences')).toHaveValue('Sparkling water, corner table');
  const selectedPartyPanel = page.locator('.selected-party-panel');
  await expect(selectedPartyPanel.getByLabel('Selected party service intelligence')).toContainText('Service plan');
  await expect(selectedPartyPanel.getByLabel('Guest intelligence')).toContainText('Sparkling water, corner table');
  await expect(selectedPartyPanel.getByLabel('Guest intelligence')).toContainText('Knows the owner. Keep notes private.');
  await page.getByLabel('Operator sections').getByRole('button', { name: /^Guests$/i }).click();
  await expect(page.getByLabel('Guestbook profiles')).toContainText('Guestbook Tester');
  await expect(page.getByLabel('Guestbook profiles')).toContainText('VIP');
});

test('operator Book rail recognizes returning guests before booking', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const stamp = Date.now();
  const guestLabel = `Returning Rail ${stamp}`;
  const guestMobile = '2095550188';
  const serviceDate = await findServiceDateWithExactSlots(request, [
    { partySize: 2, section: 'indoor', time: '18:00' },
    { partySize: 2, section: 'indoor', time: '19:30' }
  ]);
  const seedBooking = await createConfirmedDemoBookingAtSlot(request, { date: serviceDate, guestLabel, partySize: 2, section: 'indoor', time: '18:00' });
  await apiPost(request, '/api/demo/operator/guest', {
    op: 'attach',
    reference: seedBooking.reference,
    guestLabel,
    contact: guestMobile,
    tags: ['VIP'],
    preferences: ['Window table'],
    privateNote: 'Prefers quiet table.'
  });

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, serviceDate);
  await page.getByLabel('Operator sections').getByRole('button', { name: /^Book$/i }).click();
  await expect(page.getByLabel('Book rail guest recognition')).toHaveCount(0);

  await page.getByLabel('Operator guest name').fill('Brand New Rail');
  await page.getByLabel('Operator guest mobile').fill('2095550198');
  await expect(page.getByLabel('Book rail guest recognition')).toContainText('New guest profile will be created');

  await page.getByLabel('Operator guest name').fill(guestLabel);
  await page.getByLabel('Operator guest mobile').fill(guestMobile);
  const recognition = page.getByLabel('Book rail guest recognition');
  await expect(recognition).toContainText('Returning guest');
  await expect(recognition).toContainText('Mobile match');
  await expect(recognition).toContainText(guestLabel);
  await expect(recognition).toContainText('VIP');
  await expect(recognition).toContainText('Window table');
  await expect(recognition).toContainText('Prefers quiet table.');
  await recognition.getByRole('button', { name: /Use returning guest profile/i }).click();
  await expect(page.getByLabel('Operator guest name')).toHaveValue(guestLabel);
  await recognition.getByRole('button', { name: /Open returning guest profile/i }).click();
  const profileEditor = page.locator('.guest-profile-editor');
  await expect(profileEditor).toContainText(guestLabel);
  await expect(profileEditor).toContainText('Prefers quiet table.');

  await page.getByLabel('Operator sections').getByRole('button', { name: /^Book$/i }).click();
  await page.getByLabel('Operator booking party size').selectOption('2');
  await page.getByLabel('Operator booking seating').selectOption('indoor');
  await page.getByRole('button', { name: /check availability/i }).click();
  await expect(page.getByLabel('Operator booking availability').getByRole('button', { name: /Book Indoor/i }).first()).toBeVisible();
  await page.getByLabel('Operator booking availability').getByRole('button', { name: /Book Indoor/i }).first().click();
  await confirmOperatorReservationLock(page);
  const bookedMessage = page.getByText(/Booked DEMO-/).last();
  await expect(bookedMessage).toBeVisible();
  const statusText = await bookedMessage.innerText();
  const reference = statusText.match(/Booked (DEMO-[A-Z0-9]+)/)?.[1];
  expect(reference).toBeTruthy();

  const guestList = await apiPost<{ profiles: Array<{ guestLabel: string; contact?: string; tags: string[]; preferences: string[]; privateNote: string; visits: Array<{ reference: string }> }> }>(request, '/api/demo/operator/guest', { op: 'list' });
  const matchedProfile = guestList.profiles.find(profile => profile.guestLabel === guestLabel && (profile.contact || '').replace(/\D/g, '').endsWith(guestMobile));
  expect(matchedProfile?.visits.some(visit => visit.reference === reference)).toBeTruthy();
  expect(matchedProfile?.tags).toContain('VIP');
  expect(matchedProfile?.tags).toContain('Operator');
  expect(matchedProfile?.preferences).toContain('Window table');
  expect(matchedProfile?.preferences).toContain('indoor');
  expect(matchedProfile?.privateNote).toBe('Prefers quiet table.');
});

test('operator can create and seat a booking from the iPad Book rail', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();

  await page.getByLabel('Operator sections').getByRole('button', { name: /^Book$/i }).click();
  await expect(page.getByLabel('Book from operator iPad')).toBeVisible();
  await page.getByLabel('Operator guest name').fill('Operator Walk In');
  await page.getByLabel('Operator booking party size').selectOption('2');
  await page.getByLabel('Operator booking seating').selectOption('outdoor');
  await page.getByRole('button', { name: /check availability/i }).click();
  await expect(page.getByLabel('Operator booking availability').getByRole('button', { name: /Book Outdoor/i }).first()).toBeVisible();
  await page.getByLabel('Operator booking availability').getByRole('button', { name: /Book Outdoor/i }).first().click();
  await confirmOperatorReservationLock(page);

  const bookedMessage = page.getByText(/Booked DEMO-/).last();
  await expect(bookedMessage).toBeVisible();
  const statusText = await bookedMessage.innerText();
  const reference = statusText.match(/Booked (DEMO-[A-Z0-9]+)/)?.[1];
  expect(reference).toBeTruthy();
  await expect(page.locator('.operator-row').filter({ hasText: reference! })).toBeVisible();

  await page.getByLabel('View controls').getByRole('button', { name: /^Timeline$/i }).click();
  await expect(page.getByLabel('Table lane reservation book')).toBeVisible();
  await expect(page.locator('.timeline-reservation-card').filter({ hasText: reference! })).toBeVisible();
  await page.getByRole('button', { name: new RegExp(`Seat ${reference} at table P2 from 5:00`) }).click();

  await expect(page.getByText(new RegExp(`Seated ${reference} at table P2`))).toBeVisible();
  await expect(page.locator('.selected-party-panel')).toContainText(/2 guests · outdoor · table P2/i);
});

test('operator Book rail keeps the confirmed booking when guest profile sync fails', async ({ page, request }) => {
  test.skip(!operatorToken, 'DEMO_OPERATOR_TOKEN is required for protected operator verification');
  await resetDemoData(request);
  const serviceDate = await findServiceDateWithExactSlots(request, [
    { partySize: 2, section: 'indoor', time: '19:00' }
  ]);

  await page.route('**/api/demo/operator/guest', async (route) => {
    let body: { op?: string } | null = null;
    try {
      body = route.request().postDataJSON() as { op?: string } | null;
    } catch {
      body = null;
    }
    if (body?.op === 'attach') {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ ok: false, error: 'Injected guest profile sync outage' })
      });
      return;
    }
    await route.continue();
  });

  await page.goto('/operator');
  await page.getByLabel(/operator passcode/i).fill(operatorToken!);
  await page.getByRole('button', { name: /open operator view/i }).click();
  await chooseOperatorServiceDate(page, serviceDate);
  await page.getByLabel('Operator sections').getByRole('button', { name: /^Book$/i }).click();
  await page.getByLabel('Operator guest name').fill('Profile Outage Guest');
  await page.getByLabel('Operator booking party size').selectOption('2');
  await page.getByLabel('Operator booking seating').selectOption('indoor');
  await page.getByRole('button', { name: /check availability/i }).click();
  await expect(page.getByLabel('Operator booking availability').getByRole('button', { name: /Book Indoor/i }).first()).toBeVisible();
  await page.getByLabel('Operator booking availability').getByRole('button', { name: /Book Indoor/i }).first().click();
  await confirmOperatorReservationLock(page);

  const bookedMessage = page.getByText(/Booked DEMO-/).last();
  await expect(bookedMessage).toBeVisible();
  await expect(bookedMessage).toContainText('Guest profile sync pending');
  await expect(page.getByText(/Book failed/i)).toHaveCount(0);
  const statusText = await bookedMessage.innerText();
  const reference = statusText.match(/Booked (DEMO-[A-Z0-9]+)/)?.[1];
  expect(reference).toBeTruthy();
  await expect(reservationRow(page, reference!)).toBeVisible();
});
