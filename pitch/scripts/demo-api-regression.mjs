const base = process.env.DEMO_BASE_URL || 'http://localhost:8788';
const operatorToken = process.env.DEMO_OPERATOR_TOKEN;
const managerApprovalToken = process.env.DEMO_MANAGER_TOKEN;
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;

if (!operatorToken) throw new Error('DEMO_OPERATOR_TOKEN is required');
if (!managerApprovalToken) throw new Error('DEMO_MANAGER_TOKEN is required for protected mutation verification');

async function post(path, body, token, managerToken) {
  const response = await fetch(base + path, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { 'x-demo-operator-token': token } : {}),
      ...(managerToken ? { 'x-demo-manager-approval-token': managerToken } : {})
    },
    body: JSON.stringify(body)
  });
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data };
}

function isTransientBackendFailure(result) {
  return result.data?.error === 'demo_backend_error' && ['40P01', '40001', '57014'].includes(result.data?.code);
}

async function postWithTransientRetry(path, body, token) {
  let result;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    result = await post(path, body, token);
    if (!isTransientBackendFailure(result)) return result;
    await new Promise(resolve => setTimeout(resolve, 250 * (attempt + 1)));
  }
  return result;
}

async function postUntil(path, body, token, predicate, label, managerToken) {
  let result;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    result = await post(path, body, token, managerToken);
    if (predicate(result)) return result;
    await new Promise(resolve => setTimeout(resolve, 250 * (attempt + 1)));
  }
  assert(false, label, result);
}

function managerOperationFor(path, body) {
  if (path === '/api/demo/operator/status' && ['cancelled', 'no_show'].includes(body?.status)) return 'operator_status';
  if (path === '/api/demo/operator/floor' && ['block', 'clear'].includes(body?.op)) return 'operator_floor';
  if (path === '/api/demo/operator/pacing' && ['set', 'clear'].includes(body?.op)) return 'operator_pacing';
  return null;
}

async function postWithManagerGrant(path, body) {
  const operation = managerOperationFor(path, body);
  assert(operation && body?.actor, `manager grant scope missing for ${path}`, body);
  const approval = await post('/api/demo/operator/authorize-manager', {
    actor: body.actor,
    scope: { operation, payload: body }
  }, operatorToken, managerApprovalToken);
  assert(approval.status === 200 && approval.data.ok && approval.data.grant?.grantId, `manager grant issuance failed for ${path}`, approval);
  return post(path, { ...body, managerApprovalGrant: approval.data.grant }, operatorToken, managerApprovalToken);
}

function assert(condition, message, details) {
  if (!condition) {
    const error = new Error(message);
    error.details = details;
    throw error;
  }
}

function laDate(offsetDays) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date(Date.now() + offsetDays * 86400000));
}

async function findOpenDate(partySize = 2, section = 'indoor', time = '19:30') {
  for (let i = 0; i < 14; i += 1) {
    const date = laDate(i);
    const result = await post('/api/demo/search', { date, time, partySize, section });
    const slot = (result.data.slots || []).find(item => item.date === date && item.time === time && item.exact);
    if (result.data.available && slot) return { date, result, slot };
  }
  throw new Error(`No open demo date found for ${partySize} ${section} ${time}`);
}

async function createConfirmedReservation({ partySize = 2, section = 'indoor', time = '18:00', firstName = 'API', lastName = 'Guest', mobile = '(209) 555-0144' } = {}) {
  let lastConfirmResult;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const openSlot = await findOpenDate(partySize, section, time);
    const stamp = `${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const holdResult = await post('/api/demo/hold', { date: openSlot.date, time, partySize, section, idempotencyKey: `hold_extra_${stamp}` });
    assert(holdResult.status === 200 && holdResult.data.ok && holdResult.data.holdToken, 'extra hold failed', holdResult);
    const confirmResult = await post('/api/demo/confirm', {
      holdId: holdResult.data.holdId,
      holdToken: holdResult.data.holdToken,
      idempotencyKey: `confirm_extra_${stamp}`,
      firstName,
      lastName,
      email: `${firstName.toLowerCase()}.${lastName.toLowerCase()}@example.invalid`,
      mobile
    });
    if (confirmResult.status === 200 && confirmResult.data.ok && confirmResult.data.reference) {
      return { date: openSlot.date, time, hold: holdResult, confirm: confirmResult };
    }
    lastConfirmResult = confirmResult;
    if (confirmResult.data?.error !== 'hold_expired_or_unauthorized' && confirmResult.data?.error !== 'hold_expired_or_released') {
      assert(false, 'extra confirm failed', confirmResult);
    }
    await new Promise(resolve => setTimeout(resolve, 260 * (attempt + 1)));
  }
  assert(false, 'extra confirm failed after fresh hold retries', lastConfirmResult);
}

const evidence = [];
const regressionActor = {
  id: 'mia',
  name: 'Mia',
  role: 'Lead host',
  managerApproved: true,
  managerApproverId: 'marco',
  managerApproverName: 'Marco',
  managerApproverRole: 'Floor manager'
};
const reset = await post('/api/demo/operator/reset', {}, operatorToken);
assert(reset.status === 200 && reset.data.ok, 'operator reset failed', reset);
evidence.push(['reset', reset.status, reset.data.ok]);

const open = await findOpenDate(2, 'indoor', '19:30');
const slot = open.slot;
evidence.push(['search', open.result.status, open.result.data.slots.length, open.date]);

const wrongPacing = await post('/api/demo/operator/pacing', { op: 'list' }, 'wrong-token');
assert(wrongPacing.status === 401 && wrongPacing.data.error === 'operator_unauthorized', 'wrong token should reject pacing list', wrongPacing);
const pacingDenied = await post('/api/demo/operator/pacing', { op: 'set', date: slot.date, time: slot.time, maxCovers: 1, reason: 'API regression pacing.' }, operatorToken);
assert(pacingDenied.status === 403 && pacingDenied.data.error === 'manager_approval_required', 'pacing set should require manager approval', pacingDenied);
const pacingSet = await postWithManagerGrant('/api/demo/operator/pacing', { op: 'set', date: slot.date, time: slot.time, maxCovers: 1, reason: 'API regression pacing.', actor: regressionActor });
assert(pacingSet.status === 200 && pacingSet.data.ok && pacingSet.data.pacingRule?.id && pacingSet.data.pacingRule?.maxCovers === 1, 'pacing set failed', pacingSet);
const pacingList = await post('/api/demo/operator/pacing', { op: 'list' }, operatorToken);
assert(pacingList.status === 200 && pacingList.data.pacingRules.some(r => r.id === pacingSet.data.pacingRule.id), 'pacing list missing active rule', pacingList);
const cappedSearch = await post('/api/demo/search', { date: slot.date, time: slot.time, partySize: 2, section: 'indoor' });
assert(!(cappedSearch.data.slots || []).some(s => s.date === slot.date && s.time === slot.time && s.exact), 'paced slot should not return exact availability for a 2-top', cappedSearch);
const notifyCreate = await post('/api/demo/notify', { date: slot.date, time: slot.time, partySize: 2, section: 'indoor', guestLabel: 'API Notify Guest', contact: '2095550198', note: 'API regression notify request.' });
assert(notifyCreate.status === 200 && notifyCreate.data.ok && notifyCreate.data.notifyRequestId && notifyCreate.data.notifyRequest?.status === 'active', 'notify request create failed', notifyCreate);
const wrongNotifyList = await post('/api/demo/operator/notify', { op: 'list' }, 'wrong-token');
assert(wrongNotifyList.status === 401 && wrongNotifyList.data.error === 'operator_unauthorized', 'wrong token should reject notify list', wrongNotifyList);
const notifyList = await post('/api/demo/operator/notify', { op: 'list' }, operatorToken);
assert(notifyList.status === 200 && notifyList.data.notifyRequests.some(n => n.id === notifyCreate.data.notifyRequestId), 'operator notify list missing request', notifyList);
const notifyStatus = await post('/api/demo/operator/notify', { op: 'status', notifyRequestId: notifyCreate.data.notifyRequestId, status: 'notified' }, operatorToken);
assert(notifyStatus.status === 200 && notifyStatus.data.notifyRequest?.status === 'notified', 'operator notify status update failed', notifyStatus);
evidence.push(['operator_notify', notifyCreate.status, notifyStatus.data.notifyRequest.status, notifyList.data.notifyRequests.length]);
const pacingClearDenied = await post('/api/demo/operator/pacing', { op: 'clear', ruleId: pacingSet.data.pacingRule.id }, operatorToken);
assert(pacingClearDenied.status === 403 && pacingClearDenied.data.error === 'manager_approval_required', 'pacing clear should require manager approval', pacingClearDenied);
const pacingClear = await postWithManagerGrant('/api/demo/operator/pacing', { op: 'clear', ruleId: pacingSet.data.pacingRule.id, actor: regressionActor });
const restoredSearch = await post('/api/demo/search', { date: slot.date, time: slot.time, partySize: 2, section: 'indoor' });
assert((restoredSearch.data.slots || []).some(s => s.date === slot.date && s.time === slot.time && s.exact), 'cleared pacing should restore exact availability', restoredSearch);
evidence.push(['operator_pacing', pacingSet.status, pacingClear.status, pacingList.data.pacingRules.length]);

const releaseOpen = await findOpenDate(6, 'indoor', '17:00');
const releaseSlot = releaseOpen.slot;
const releasableHold = await post('/api/demo/hold', { date: releaseSlot.date, time: releaseSlot.time, partySize: 6, section: 'indoor', targetTableCode: '42', idempotencyKey: `release_hold_${Date.now()}` });
assert(releasableHold.status === 200 && releasableHold.data.ok && releasableHold.data.holdToken, 'release hold setup failed', releasableHold);
const blockedHold = await post('/api/demo/hold', { date: releaseSlot.date, time: releaseSlot.time, partySize: 6, section: 'indoor', targetTableCode: '42', idempotencyKey: `blocked_release_hold_${Date.now()}` });
assert(blockedHold.status === 409 && blockedHold.data.error === 'table_unavailable', 'held exact table should reject a competing hold before release', blockedHold);
const releaseHold = await post('/api/demo/release-hold', { holdId: releasableHold.data.holdId, holdToken: releasableHold.data.holdToken, actor: 'API Regression · Host', source: 'API release regression' });
assert(releaseHold.status === 200 && releaseHold.data.ok && releaseHold.data.status === 'released', 'hold release failed', releaseHold);
const freshHoldAfterRelease = await post('/api/demo/hold', { date: releaseSlot.date, time: releaseSlot.time, partySize: 6, section: 'indoor', targetTableCode: '42', idempotencyKey: `fresh_after_release_${Date.now()}` });
assert(freshHoldAfterRelease.status === 200 && freshHoldAfterRelease.data.ok && freshHoldAfterRelease.data.holdToken, 'released slot should accept a fresh hold', freshHoldAfterRelease);
const releaseFreshHold = await post('/api/demo/release-hold', { holdId: freshHoldAfterRelease.data.holdId, holdToken: freshHoldAfterRelease.data.holdToken, actor: 'API Regression · Host', source: 'API release cleanup' });
assert(releaseFreshHold.status === 200 && releaseFreshHold.data.ok && releaseFreshHold.data.status === 'released', 'fresh hold cleanup release failed', releaseFreshHold);
evidence.push(['hold_release', releaseHold.status, blockedHold.status, freshHoldAfterRelease.status]);

const exactTableOpen = await findOpenDate(2, 'outdoor', '19:30');
const exactStamp = Date.now();
const exactP1Hold = await post('/api/demo/hold', { date: exactTableOpen.date, time: '19:30', partySize: 2, section: 'outdoor', targetTableCode: 'P1', idempotencyKey: `exact_p1_${exactStamp}` });
assert(exactP1Hold.status === 200 && exactP1Hold.data.ok && exactP1Hold.data.tableCode === 'P1', 'target table P1 hold should lock P1', exactP1Hold);
const exactP1Blocked = await post('/api/demo/hold', { date: exactTableOpen.date, time: '19:30', partySize: 2, section: 'outdoor', targetTableCode: 'P1', idempotencyKey: `exact_p1_blocked_${exactStamp}` });
assert(exactP1Blocked.status === 409 && exactP1Blocked.data.error === 'table_unavailable', 'target table P1 should fail while P1 is held', exactP1Blocked);
const exactP2Hold = await post('/api/demo/hold', { date: exactTableOpen.date, time: '19:30', partySize: 2, section: 'outdoor', targetTableCode: 'P2', idempotencyKey: `exact_p2_${exactStamp}` });
assert(exactP2Hold.status === 200 && exactP2Hold.data.ok && exactP2Hold.data.tableCode === 'P2', 'target table P2 should remain bookable while P1 is held', exactP2Hold);
const exactP1Release = await post('/api/demo/release-hold', { holdId: exactP1Hold.data.holdId, holdToken: exactP1Hold.data.holdToken, actor: 'API Regression · Host', source: 'Exact table P1 cleanup' });
assert(exactP1Release.status === 200 && exactP1Release.data.ok, 'exact P1 cleanup release failed', exactP1Release);
const exactP2Release = await post('/api/demo/release-hold', { holdId: exactP2Hold.data.holdId, holdToken: exactP2Hold.data.holdToken, actor: 'API Regression · Host', source: 'Exact table P2 cleanup' });
assert(exactP2Release.status === 200 && exactP2Release.data.ok, 'exact P2 cleanup release failed', exactP2Release);
evidence.push(['exact_table_hold', exactP1Hold.data.tableCode, exactP1Blocked.status, exactP2Hold.data.tableCode]);

const holdKey = `hold_reg_${Date.now()}`;
const hold = await post('/api/demo/hold', { date: slot.date, time: slot.time, partySize: 2, section: 'indoor', idempotencyKey: holdKey });
assert(hold.status === 200 && hold.data.ok && hold.data.holdToken, 'hold failed', hold);
const holdRetry = await post('/api/demo/hold', { date: slot.date, time: slot.time, partySize: 2, section: 'indoor', idempotencyKey: holdKey });
assert(holdRetry.status === 200 && holdRetry.data.recovered && holdRetry.data.holdToken === hold.data.holdToken, 'hold retry failed', holdRetry);
evidence.push(['hold_retry', holdRetry.status, holdRetry.data.recovered]);

const confirmKey = `confirm_reg_${Date.now()}`;
const confirmPayload = { holdId: hold.data.holdId, holdToken: hold.data.holdToken, idempotencyKey: confirmKey, firstName: 'Demo', lastName: 'Guest', email: 'demo@example.invalid', mobile: '(209) 555-0199' };
const confirm = await post('/api/demo/confirm', confirmPayload);
assert(confirm.status === 200 && confirm.data.ok && confirm.data.reference && confirm.data.manageToken, 'confirm failed', confirm);
const confirmRetry = await post('/api/demo/confirm', confirmPayload);
assert(confirmRetry.status === 200 && confirmRetry.data.recovered && confirmRetry.data.reference === confirm.data.reference, 'confirm retry failed', confirmRetry);
evidence.push(['confirm_retry', confirmRetry.status, confirmRetry.data.reference]);

const badView = await post('/api/demo/view', { reference: confirm.data.reference, manageToken: 'wrong' });
assert(badView.status === 401, 'wrong management token should fail', badView);
const view = await postUntil('/api/demo/view', { reference: confirm.data.reference, manageToken: confirm.data.manageToken }, undefined, result => result.status === 200 && result.data.reservation?.status === 'confirmed', 'view failed');
evidence.push(['view', view.status, view.data.reservation.status]);

const wrongServiceStage = await post('/api/demo/operator/service', { reference: confirm.data.reference, serviceStage: 'ordered' }, 'wrong-token');
assert(wrongServiceStage.status === 401 && wrongServiceStage.data.error === 'operator_unauthorized', 'wrong token should reject service stage update', wrongServiceStage);
const missingServiceStage = await post('/api/demo/operator/service', { reference: confirm.data.reference }, operatorToken);
assert(missingServiceStage.status === 409 && missingServiceStage.data.error === 'invalid_service_stage', 'missing service stage should return validation error', missingServiceStage);
const unseatedServiceStage = await post('/api/demo/operator/service', { reference: confirm.data.reference, serviceStage: 'ordered' }, operatorToken);
assert(unseatedServiceStage.status === 409 && unseatedServiceStage.data.error === 'service_stage_unavailable', 'unseated booking should reject service stage update', unseatedServiceStage);
const assignTable = await postUntil('/api/demo/operator/status', { reference: confirm.data.reference, status: 'seated', tableCode: 'P1', actor: regressionActor }, operatorToken, result => result.status === 200 && result.data.ok && result.data.tableCode === 'P1', 'operator table assignment failed');
const serviceStage = await post('/api/demo/operator/service', { reference: confirm.data.reference, serviceStage: 'fired' }, operatorToken);
assert(serviceStage.status === 200 && serviceStage.data.ok && serviceStage.data.serviceStage === 'fired', 'operator service stage update failed', serviceStage);
const assignedList = await post('/api/demo/operator/list', {}, operatorToken);
const assignedBooking = assignedList.data.bookings.find(b => b.reference === confirm.data.reference);
assert(assignedBooking?.status === 'seated' && assignedBooking?.tableCode === 'P1' && assignedBooking?.section === 'outdoor', 'operator list missing assigned table', assignedList);
assert(assignedBooking?.serviceStage === 'fired' && assignedBooking?.turnRisk, 'operator list missing service stage state', assignedList);
const staffStatusAudits = (assignedList.data.auditEvents || []).filter(event => {
  const detail = event.detail || {};
  const staffName = detail.staffName || detail.actorName;
  return event.bookingReference === confirm.data.reference && event.action === 'operator_status' && staffName === 'Mia';
});
const staffAudit = staffStatusAudits[0];
const staffAuditRole = staffAudit?.detail?.staffRole || staffAudit?.detail?.actorRole;
assert(staffAudit?.actor?.includes('Mia') && staffAuditRole === 'Lead host', 'operator list missing staff audit event', assignedList);
assert(staffStatusAudits.length === 1, 'operator status audit should be written once by the mutation RPC', assignedList);
evidence.push(['operator_assign_table', assignTable.status, assignedBooking.tableCode, assignedBooking.status]);
evidence.push(['operator_service_stage', serviceStage.status, assignedBooking.serviceStage, assignedBooking.turnRisk]);
evidence.push(['operator_staff_audit', staffAudit.action, staffAudit.actor]);

const textPreview = await post('/api/demo/operator/audit', {
  operation: 'operator_message_preview',
  reference: confirm.data.reference,
  targetKey: confirm.data.reference,
  label: 'API reply',
  body: `API text preview for ${confirm.data.reference}.`,
  side: 'operator',
  actor: regressionActor
}, operatorToken);
assert(textPreview.status === 200 && textPreview.data.ok && textPreview.data.auditEvent?.action === 'operator_message_preview', 'operator text preview audit failed', textPreview);
const guestReplyPreview = await post('/api/demo/operator/audit', {
  operation: 'operator_guest_reply_preview',
  reference: confirm.data.reference,
  targetKey: confirm.data.reference,
  label: 'Guest reply',
  body: `CONFIRM CANCEL ${confirm.data.reference}`,
  side: 'guest',
  triage: 'Cancellation intent · staff must confirm before cancelling',
  actor: regressionActor
}, operatorToken);
assert(guestReplyPreview.status === 200 && guestReplyPreview.data.ok && guestReplyPreview.data.auditEvent?.detail?.side === 'guest', 'operator guest reply audit failed', guestReplyPreview);
const textRead = await post('/api/demo/operator/audit', {
  operation: 'operator_message_read',
  reference: confirm.data.reference,
  targetKey: confirm.data.reference,
  label: 'Thread opened',
  actor: regressionActor
}, operatorToken);
assert(textRead.status === 200 && textRead.data.ok && textRead.data.auditEvent?.action === 'operator_message_read', 'operator text read audit failed', textRead);
const textAuditList = await post('/api/demo/operator/list', {}, operatorToken);
const textAuditActions = (textAuditList.data.auditEvents || []).filter(event => {
  const detail = event.detail || {};
  return ['operator_message_preview', 'operator_guest_reply_preview', 'operator_message_read'].includes(event.action) && (event.bookingReference === confirm.data.reference || detail.reference === confirm.data.reference || detail.targetKey === confirm.data.reference);
});
assert(textAuditActions.length >= 3 && textAuditActions.some(event => event.detail?.body?.includes(confirm.data.reference)), 'operator list missing saved text thread audits', textAuditList);
evidence.push(['operator_text_thread_audit', textPreview.status, guestReplyPreview.status, textRead.status]);

const detailReservation = await createConfirmedReservation({ partySize: 2, section: 'indoor', time: '18:00', firstName: 'API', lastName: 'Detail', mobile: '(209) 555-0144' });
const detailReference = detailReservation.confirm.data.reference;
const wrongDetailEdit = await post('/api/demo/operator/edit', { reference: detailReference, partySize: 3 }, 'wrong-token');
assert(wrongDetailEdit.status === 401 && wrongDetailEdit.data.error === 'operator_unauthorized', 'wrong token should reject operator detail edit', wrongDetailEdit);
const detailEdit = await postUntil('/api/demo/operator/edit', {
  reference: detailReference,
  date: detailReservation.date,
  time: detailReservation.time,
  partySize: 3,
  section: 'indoor',
  guestLabel: 'API Edited Guest',
  contact: '2095550144',
  operatorNote: 'API edit host note.'
}, operatorToken, result => result.status === 200 && result.data.ok && result.data.reservation?.partySize === 3 && result.data.reservation?.section === 'indoor', 'operator detail edit failed');
const detailList = await post('/api/demo/operator/list', {}, operatorToken);
const editedBooking = detailList.data.bookings.find(b => b.reference === detailReference);
assert(editedBooking?.guestLabel === 'API Edited Guest' && editedBooking?.contact === '2095550144' && editedBooking?.operatorNote === 'API edit host note.', 'operator list missing edited details', detailList);
evidence.push(['operator_detail_edit', detailEdit.status, editedBooking.partySize, editedBooking.section, editedBooking.operatorNote]);

const guestLoad = await post('/api/demo/operator/guest', { op: 'load', reference: confirm.data.reference }, operatorToken);
assert(guestLoad.status === 200 && guestLoad.data.profile?.id && guestLoad.data.profile.visits.some(v => v.reference === confirm.data.reference), 'guest profile load failed', guestLoad);
const guestUpdate = await post('/api/demo/operator/guest', { op: 'update', profileId: guestLoad.data.profile.id, tags: ['VIP', 'Patio'], preferences: ['Sparkling water'], privateNote: 'Seat near the pizza oven when possible.' }, operatorToken);
assert(guestUpdate.status === 200 && guestUpdate.data.profile.tags.includes('VIP') && guestUpdate.data.profile.preferences.includes('Sparkling water') && guestUpdate.data.profile.privateNote.includes('pizza oven'), 'guest profile update failed', guestUpdate);
evidence.push(['operator_guest_profile', guestUpdate.status, guestUpdate.data.profile.tags.join('|'), guestUpdate.data.profile.visitCount]);

const change = await post('/api/demo/change', { reference: confirm.data.reference, manageToken: confirm.data.manageToken, date: open.date, time: '18:00', partySize: 2, section: 'outdoor' });
assert(change.status === 200 && change.data.reservation.section === 'outdoor', 'change failed', change);
evidence.push(['change', change.status, change.data.reservation.section]);

const cancel = await post('/api/demo/cancel', { reference: confirm.data.reference, manageToken: confirm.data.manageToken });
assert(cancel.status === 200 && cancel.data.reservation.status === 'cancelled', 'cancel failed', cancel);
evidence.push(['cancel', cancel.status, cancel.data.reservation.status]);

const operatorCancelReservation = await createConfirmedReservation({ partySize: 2, section: 'outdoor', time: '18:00', firstName: 'API', lastName: 'OperatorCancel', mobile: '(209) 555-0156' });
const operatorCancelDenied = await post('/api/demo/operator/status', { reference: operatorCancelReservation.confirm.data.reference, status: 'cancelled' }, operatorToken);
assert(operatorCancelDenied.status === 403 && operatorCancelDenied.data.error === 'manager_approval_required', 'operator cancellation should require manager approval', operatorCancelDenied);
const operatorCancel = await postWithManagerGrant('/api/demo/operator/status', { reference: operatorCancelReservation.confirm.data.reference, status: 'cancelled', actor: regressionActor });
assert(operatorCancel.status === 200 && operatorCancel.data.status === 'cancelled', 'operator cancellation failed with manager approval', operatorCancel);
evidence.push(['operator_cancel_status', operatorCancel.status, operatorCancel.data.status]);

const noShowReservation = await createConfirmedReservation({ partySize: 2, section: 'outdoor', time: '19:30', firstName: 'API', lastName: 'NoShow', mobile: '(209) 555-0155' });
const noShowDenied = await post('/api/demo/operator/status', { reference: noShowReservation.confirm.data.reference, status: 'no_show' }, operatorToken);
assert(noShowDenied.status === 403 && noShowDenied.data.error === 'manager_approval_required', 'operator no-show should require manager approval', noShowDenied);
const noShowStatus = await postWithManagerGrant('/api/demo/operator/status', { reference: noShowReservation.confirm.data.reference, status: 'no_show', actor: regressionActor });
assert(noShowStatus.status === 200 && noShowStatus.data.status === 'no_show', 'operator no-show status failed', noShowStatus);
evidence.push(['operator_no_show_status', noShowStatus.status, noShowStatus.data.status]);

const opList = await post('/api/demo/operator/list', {}, operatorToken);
assert(opList.status === 200 && opList.data.bookings.some(b => b.reference === confirm.data.reference && b.status === 'cancelled'), 'operator list missing cancelled booking', opList);
assert(opList.data.bookings.some(b => b.reference === noShowReservation.confirm.data.reference && b.status === 'no_show'), 'operator list missing no-show booking', opList);
evidence.push(['operator_list', opList.status, opList.data.bookings.length]);

const blockDenied = await post('/api/demo/operator/floor', { op: 'block', tableCode: 'P1', date: open.date, startTime: '19:30', endTime: '20:00', reason: 'API regression block.' }, operatorToken);
assert(blockDenied.status === 403 && blockDenied.data.error === 'manager_approval_required', 'table block should require manager approval', blockDenied);
const block = await postWithManagerGrant('/api/demo/operator/floor', { op: 'block', tableCode: 'P1', date: open.date, startTime: '19:30', endTime: '20:00', reason: 'API regression block.', actor: regressionActor });
assert(block.status === 200 && block.data.ok && block.data.tableBlock?.tableCode === 'P1', 'table block failed', block);
const blockList = await post('/api/demo/operator/floor', { op: 'list' }, operatorToken);
assert(blockList.status === 200 && blockList.data.tableBlocks.some(b => b.tableCode === 'P1' && b.reason === 'API regression block.'), 'table block list missing block', blockList);
assert(block.data.tableBlock.startsAt && block.data.tableBlock.endsAt, 'table block response missing timed window', block);
evidence.push(['operator_table_block', block.status, block.data.tableBlock.tableCode, block.data.tableBlock.startsAt, block.data.tableBlock.endsAt]);

const waitCreate = await post('/api/demo/operator/waitlist', { op: 'create', guestLabel: 'API Walk In', contact: '2095550102', date: open.date, time: '19:30', partySize: 2, section: 'either', quotedWaitMinutes: 20, note: 'API regression waitlist.' }, operatorToken);
assert(waitCreate.status === 200 && waitCreate.data.ok && waitCreate.data.waitlistId, 'waitlist create failed', waitCreate);
const waitNotify = await post('/api/demo/operator/waitlist', { op: 'status', waitlistId: waitCreate.data.waitlistId, status: 'notified' }, operatorToken);
assert(waitNotify.status === 200 && waitNotify.data.entry?.status === 'notified', 'waitlist notify failed', waitNotify);
const blockedSeat = await post('/api/demo/operator/waitlist', { op: 'seat', waitlistId: waitCreate.data.waitlistId, tableCode: 'P1' }, operatorToken);
assert(blockedSeat.status === 409 && blockedSeat.data.error === 'table_unavailable', 'blocked table should reject waitlist seating', blockedSeat);
const clearBlockDenied = await post('/api/demo/operator/floor', { op: 'clear', blockId: block.data.tableBlock.id }, operatorToken);
assert(clearBlockDenied.status === 403 && clearBlockDenied.data.error === 'manager_approval_required', 'clear table block should require manager approval', clearBlockDenied);
const clearBlock = await postWithManagerGrant('/api/demo/operator/floor', { op: 'clear', blockId: block.data.tableBlock.id, actor: regressionActor });
assert(clearBlock.status === 200 && clearBlock.data.ok, 'clear table block failed', clearBlock);
const waitSeat = await post('/api/demo/operator/waitlist', { op: 'seat', waitlistId: waitCreate.data.waitlistId, tableCode: 'P1' }, operatorToken);
assert(waitSeat.status === 200 && waitSeat.data.ok && waitSeat.data.reference && waitSeat.data.tableCode === 'P1', 'waitlist seat failed after clearing block', waitSeat);
const waitList = await post('/api/demo/operator/waitlist', { op: 'list' }, operatorToken);
assert(waitList.status === 200 && waitList.data.waitlist.some(w => w.id === waitCreate.data.waitlistId && w.status === 'seated'), 'waitlist list missing seated entry', waitList);
evidence.push(['operator_waitlist_seat', waitSeat.status, waitSeat.data.tableCode, waitSeat.data.reference]);

const comboFloor = await post('/api/demo/operator/floor', { op: 'list' }, operatorToken);
assert(comboFloor.status === 200 && comboFloor.data.tableCombinations.some(c => c.code === 'P3+P4'), 'operator floor missing table combinations', comboFloor);
const comboWait = await post('/api/demo/operator/waitlist', { op: 'create', guestLabel: 'API Combo Eight', contact: '2095550108', date: open.date, time: '19:30', partySize: 8, section: 'outdoor', quotedWaitMinutes: 30, note: 'API combination waitlist.' }, operatorToken);
assert(comboWait.status === 200 && comboWait.data.ok && comboWait.data.waitlistId, 'combo waitlist create failed', comboWait);
const comboSeat = await post('/api/demo/operator/waitlist', { op: 'seat', waitlistId: comboWait.data.waitlistId, tableCode: 'P3+P4' }, operatorToken);
assert(comboSeat.status === 200 && comboSeat.data.ok && comboSeat.data.reference && comboSeat.data.tableCode === 'P3+P4' && comboSeat.data.tableCodes?.length === 2, 'combo waitlist seat failed', comboSeat);
const comboList = await post('/api/demo/operator/list', {}, operatorToken);
const comboBooking = comboList.data.bookings.find(b => b.reference === comboSeat.data.reference);
assert(comboBooking?.tableCode === 'P3+P4' && comboBooking?.tableCodes?.includes('P3') && comboBooking?.tableCodes?.includes('P4'), 'operator list missing combined table assignment', comboList);
evidence.push(['operator_table_combination', comboSeat.status, comboBooking.tableCode, comboBooking.tableCodes.join('+')]);

const raceOpen = await findOpenDate(6, 'indoor', '17:00');
const raceSlot = raceOpen.slot;
const raceResults = await Promise.all(Array.from({ length: 5 }, (_, i) => post('/api/demo/hold', { date: raceSlot.date, time: raceSlot.time, partySize: 6, section: 'indoor', idempotencyKey: `race_${Date.now()}_${i}` })));
const raceSuccesses = raceResults.filter(r => r.status === 200 && r.data.ok).length;
assert(raceSuccesses === 1, 'concurrent last-table race should allow exactly one hold', raceResults.map(r => ({ status: r.status, data: r.data })));
evidence.push(['concurrency_last_table', raceSuccesses, raceResults.length]);

const wrongOpen = await findOpenDate(1, 'indoor', '17:00');
const wrongSlot = wrongOpen.slot;
const wrongHold = await post('/api/demo/hold', { date: wrongSlot.date, time: wrongSlot.time, partySize: 1, section: 'indoor', idempotencyKey: `hold_wrong_${Date.now()}` });
assert(wrongHold.status === 200 && wrongHold.data.ok && wrongHold.data.holdToken, 'wrong-token hold setup failed', wrongHold);
const wrongConfirm = await postWithTransientRetry('/api/demo/confirm', { holdId: wrongHold.data.holdId, holdToken: 'wrong-token', idempotencyKey: `confirm_wrong_${Date.now()}` });
assert(wrongConfirm.status === 409 && wrongConfirm.data.error === 'hold_expired_or_unauthorized', 'wrong hold token should fail', wrongConfirm);
evidence.push(['wrong_hold_token', wrongConfirm.status, wrongConfirm.data.error]);

if (supabaseUrl && supabaseAnonKey) {
  const direct = await fetch(`${supabaseUrl}/rest/v1/bookings?select=reference&limit=1`, {
    headers: { apikey: supabaseAnonKey, authorization: `Bearer ${supabaseAnonKey}`, accept: 'application/json', 'accept-profile': 'reservation_demo' }
  });
  assert(direct.status >= 400, 'anon key should not directly read reservation_demo.bookings', direct.status);
  const directWaitlist = await fetch(`${supabaseUrl}/rest/v1/waitlist_entries?select=id&limit=1`, {
    headers: { apikey: supabaseAnonKey, authorization: `Bearer ${supabaseAnonKey}`, accept: 'application/json', 'accept-profile': 'reservation_demo' }
  });
  assert(directWaitlist.status >= 400, 'anon key should not directly read reservation_demo.waitlist_entries', directWaitlist.status);
  const directGuests = await fetch(`${supabaseUrl}/rest/v1/guest_profiles?select=id&limit=1`, {
    headers: { apikey: supabaseAnonKey, authorization: `Bearer ${supabaseAnonKey}`, accept: 'application/json', 'accept-profile': 'reservation_demo' }
  });
  assert(directGuests.status >= 400, 'anon key should not directly read reservation_demo.guest_profiles', directGuests.status);
  const directBlocks = await fetch(`${supabaseUrl}/rest/v1/table_blocks?select=id&limit=1`, {
    headers: { apikey: supabaseAnonKey, authorization: `Bearer ${supabaseAnonKey}`, accept: 'application/json', 'accept-profile': 'reservation_demo' }
  });
  assert(directBlocks.status >= 400, 'anon key should not directly read reservation_demo.table_blocks', directBlocks.status);
  const directCombos = await fetch(`${supabaseUrl}/rest/v1/table_combinations?select=id&limit=1`, {
    headers: { apikey: supabaseAnonKey, authorization: `Bearer ${supabaseAnonKey}`, accept: 'application/json', 'accept-profile': 'reservation_demo' }
  });
  assert(directCombos.status >= 400, 'anon key should not directly read reservation_demo.table_combinations', directCombos.status);
  const directPacing = await fetch(`${supabaseUrl}/rest/v1/pacing_rules?select=id&limit=1`, {
    headers: { apikey: supabaseAnonKey, authorization: `Bearer ${supabaseAnonKey}`, accept: 'application/json', 'accept-profile': 'reservation_demo' }
  });
  assert(directPacing.status >= 400, 'anon key should not directly read reservation_demo.pacing_rules', directPacing.status);
  const directNotify = await fetch(`${supabaseUrl}/rest/v1/notify_requests?select=id&limit=1`, {
    headers: { apikey: supabaseAnonKey, authorization: `Bearer ${supabaseAnonKey}`, accept: 'application/json', 'accept-profile': 'reservation_demo' }
  });
  assert(directNotify.status >= 400, 'anon key should not directly read reservation_demo.notify_requests', directNotify.status);
  evidence.push(['direct_private_schema_read', direct.status, directWaitlist.status, directGuests.status, directBlocks.status, directCombos.status, directPacing.status, directNotify.status]);
}

console.log(JSON.stringify({ ok: true, base, evidence }, null, 2));
