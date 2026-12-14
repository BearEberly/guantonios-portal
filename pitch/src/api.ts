import type { AvailabilitySlot, BookingResult, GuestProfile, HoldResult, OperatorFeedIssue, OperatorState, NotifyRequest, PacingRule, ReservationSummary, SeatingSection, ServiceStage, SmsReadiness, TableBlock, TableCombination, WaitlistEntry } from './types';

export type OperatorActorPayload = {
  id: string;
  name: string;
  role: string;
  initials?: string;
  canApprove?: boolean;
  managerApprovedBy?: string;
  managerApproved?: boolean;
  managerApproverId?: string;
  managerApproverName?: string;
  managerApproverRole?: string;
};

export type ManagerApprovalGrant = {
  grantId: string;
  operation: string;
  expiresAt?: string;
};

export type ManagerApprovalScope = {
  operation: string;
  payload: Record<string, unknown>;
};

const jsonHeaders = { 'Content-Type': 'application/json' };

async function parseJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(text || `Request failed with ${response.status}`);
  }
}

async function request<T>(path: string, body?: unknown, operatorToken?: string, managerApprovalToken?: string): Promise<T> {
  const response = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: {
      ...jsonHeaders,
      ...(operatorToken ? { 'x-demo-operator-token': operatorToken } : {}),
      ...(managerApprovalToken ? { 'x-demo-manager-approval-token': managerApprovalToken } : {})
    },
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin'
  });
  const data = await parseJson<T>(response);
  if (!response.ok) {
    const anyData = data as { error?: string };
    throw new Error(anyData.error || `Request failed with ${response.status}`);
  }
  return data;
}

export function authorizeManager(token: string, actor: OperatorActorPayload, managerApprovalToken: string, scope?: ManagerApprovalScope) {
  return request<{ ok: boolean; managerApproved?: boolean; grant?: ManagerApprovalGrant; error?: string }>('/api/demo/operator/authorize-manager', { actor, ...(scope ? { scope } : {}) }, token, managerApprovalToken);
}

export function searchAvailability(criteria: { date: string; time: string; partySize: number; section?: string }) {
  return request<{ ok: boolean; available: boolean; reason?: string | null; slots: AvailabilitySlot[]; error?: string }>('/api/demo/search', criteria);
}

export function createHold(input: { date: string; time: string; partySize: number; section: SeatingSection; idempotencyKey: string; targetTableCode?: string }) {
  return request<HoldResult>('/api/demo/hold', input);
}

export function confirmReservation(input: { holdId: string; holdToken: string; idempotencyKey: string; firstName: string; lastName: string; email: string; mobile: string; request?: string }) {
  return request<BookingResult>('/api/demo/confirm', input);
}

export function releaseHold(input: { holdId: string; holdToken: string; actor?: string; source?: string }) {
  return request<{ ok: boolean; holdId?: string; status?: string; tableCode?: string; recovered?: boolean; error?: string }>('/api/demo/release-hold', input);
}


export function createNotifyRequest(input: { date: string; time: string; partySize: number; section?: SeatingSection | 'either' | string; guestLabel: string; contact?: string; note?: string }) {
  return request<{ ok: boolean; notifyRequestId?: string; notifyRequest?: NotifyRequest; error?: string }>('/api/demo/notify', input);
}

export function viewReservation(input: { reference: string; manageToken: string }) {
  return request<{ ok: boolean; reservation?: ReservationSummary; error?: string }>('/api/demo/view', input);
}

export function changeReservation(input: { reference: string; manageToken: string; date: string; time: string; partySize: number; section: SeatingSection }) {
  return request<BookingResult>('/api/demo/change', input);
}

export function cancelReservation(input: { reference: string; manageToken: string }) {
  return request<BookingResult>('/api/demo/cancel', input);
}

function enrichGuestProfile(profile: GuestProfile): GuestProfile {
  const visits = profile.visits || [];
  const noShowVisits = visits.filter(visit => visit.status === 'no_show');
  const cancelledVisits = visits.filter(visit => visit.status === 'cancelled');
  return {
    ...profile,
    visits,
    noShowCount: noShowVisits.length,
    cancelledCount: cancelledVisits.length,
    lastNoShowAt: noShowVisits[0]?.startsAt || null,
    lastCancelledAt: cancelledVisits[0]?.startsAt || null
  };
}

type OperatorFeedResult<T> =
  | { ok: true; data: T }
  | { ok: false; issue: OperatorFeedIssue };

function operatorFeedErrorMessage(error: unknown) {
  if (error instanceof Error && error.message) return error.message;
  return 'Feed unavailable';
}

async function loadOptionalOperatorFeed<T>(key: OperatorFeedIssue['key'], label: string, promise: Promise<T>): Promise<OperatorFeedResult<T>> {
  try {
    return { ok: true, data: await promise };
  } catch (error) {
    return {
      ok: false,
      issue: {
        key,
        label,
        message: operatorFeedErrorMessage(error)
      }
    };
  }
}

export async function operatorList(token: string) {
  const state = await request<OperatorState>('/api/demo/operator/list', {}, token);
  const [waitlist, notify, guests, floor, pacing] = await Promise.all([
    loadOptionalOperatorFeed('waitlist', 'Waitlist', request<{ ok: boolean; waitlist: WaitlistEntry[]; error?: string }>('/api/demo/operator/waitlist', { op: 'list' }, token)),
    loadOptionalOperatorFeed('notify', 'Notify', request<{ ok: boolean; notifyRequests: NotifyRequest[]; error?: string }>('/api/demo/operator/notify', { op: 'list' }, token)),
    loadOptionalOperatorFeed('profiles', 'Guest profiles', request<{ ok: boolean; profiles: GuestProfile[]; error?: string }>('/api/demo/operator/guest', { op: 'list' }, token)),
    loadOptionalOperatorFeed('floor', 'Floor blocks', request<{ ok: boolean; tableBlocks: TableBlock[]; tableCombinations: TableCombination[]; error?: string }>('/api/demo/operator/floor', { op: 'list' }, token)),
    loadOptionalOperatorFeed('pacing', 'Pacing caps', request<{ ok: boolean; pacingRules: PacingRule[]; error?: string }>('/api/demo/operator/pacing', { op: 'list' }, token))
  ]);
  const feedIssues = [waitlist, notify, guests, floor, pacing].flatMap((feed) => (feed.ok ? [] : [feed.issue]));
  const rawProfiles = guests.ok ? guests.data.profiles || [] : state.profiles || [];
  const profiles = rawProfiles.map(enrichGuestProfile);
  const profilesByReference = new Map<string, GuestProfile>();
  for (const profile of profiles) {
    for (const visit of profile.visits || []) profilesByReference.set(visit.reference, profile);
  }
  const bookings = (state.bookings || []).map(booking => {
    const profile = profilesByReference.get(booking.reference);
    return profile ? {
      ...booking,
      guestProfileId: profile.id,
      guestTags: profile.tags,
      guestPreferences: profile.preferences,
      visitCount: profile.visitCount,
      noShowCount: profile.noShowCount,
      cancelledCount: profile.cancelledCount,
      lastNoShowAt: profile.lastNoShowAt,
      lastCancelledAt: profile.lastCancelledAt,
      privateNotePreview: profile.privateNote ? 'Private note' : ''
    } : booking;
  });
  return {
    ...state,
    bookings,
    auditEvents: state.auditEvents || [],
    waitlist: waitlist.ok ? waitlist.data.waitlist || [] : state.waitlist || [],
    notifyRequests: notify.ok ? notify.data.notifyRequests || [] : state.notifyRequests || [],
    profiles,
    tableBlocks: floor.ok ? floor.data.tableBlocks || [] : state.tableBlocks || [],
    pacingRules: pacing.ok ? pacing.data.pacingRules || state.pacingRules || [] : state.pacingRules || [],
    tableCombinations: floor.ok ? floor.data.tableCombinations || state.tableCombinations || [] : state.tableCombinations || [],
    feedIssues
  };
}

export function operatorStatus(token: string, reference: string, status: string, tableCode?: string, actor?: OperatorActorPayload, managerApprovalToken?: string, managerApprovalGrant?: ManagerApprovalGrant) {
  return request<{ ok: boolean; reference: string; status: string; tableCode?: string; error?: string }>('/api/demo/operator/status', { reference, status, ...(tableCode ? { tableCode } : {}), ...(actor ? { actor } : {}), ...(managerApprovalGrant ? { managerApprovalGrant } : {}) }, token, managerApprovalToken);
}

export function operatorAudit(token: string, input: { operation: string; reference?: string; serviceDate?: string; note?: string; targetKey?: string; label?: string; body?: string; side?: 'operator' | 'guest' | 'system'; triage?: string; actor?: OperatorActorPayload }) {
  return request<{ ok: boolean; auditEvent?: import('./types').OperatorAuditEvent; error?: string }>('/api/demo/operator/audit', input, token);
}

export function operatorEdit(token: string, input: { reference: string; date?: string; time?: string; partySize?: number; section?: SeatingSection; guestLabel?: string; contact?: string; operatorNote?: string; actor?: OperatorActorPayload }) {
  return request<{ ok: boolean; reservation?: ReservationSummary; tableCode?: string; tableCodes?: string[]; error?: string }>('/api/demo/operator/edit', input, token);
}


export function operatorNotify(token: string, input:
  | { op: 'list' }
  | { op: 'status'; notifyRequestId: string; status: 'active' | 'notified' | 'booked' | 'cancelled'; actor?: OperatorActorPayload }
) {
  return request<{ ok: boolean; notifyRequestId?: string; notifyRequest?: NotifyRequest; notifyRequests?: NotifyRequest[]; error?: string }>('/api/demo/operator/notify', input, token);
}

export function operatorWaitlist(token: string, input: { op: 'create'; guestLabel: string; contact?: string; date: string; time: string; partySize: number; section?: SeatingSection | 'either'; quotedWaitMinutes?: number; note?: string; actor?: OperatorActorPayload } | { op: 'status'; waitlistId: string; status: 'waiting' | 'notified' | 'cancelled'; actor?: OperatorActorPayload } | { op: 'seat'; waitlistId: string; tableCode: string; actor?: OperatorActorPayload }) {
  return request<{ ok: boolean; waitlistId?: string; reference?: string; status?: string; tableCode?: string; entry?: WaitlistEntry; error?: string }>('/api/demo/operator/waitlist', input, token);
}

export function operatorFloor(token: string, input:
  | { op: 'list' }
  | { op: 'block'; tableCode: string; date: string; startTime?: string; endTime?: string; reason?: string; actor?: OperatorActorPayload }
  | { op: 'clear'; blockId: string; actor?: OperatorActorPayload },
  managerApprovalToken?: string,
  managerApprovalGrant?: ManagerApprovalGrant
) {
  return request<{ ok: boolean; tableBlock?: TableBlock; tableBlocks?: TableBlock[]; tableCombinations?: TableCombination[]; error?: string }>('/api/demo/operator/floor', { ...input, ...(managerApprovalGrant ? { managerApprovalGrant } : {}) }, token, managerApprovalToken);
}


export function operatorPacing(token: string, input:
  | { op: 'list' }
  | { op: 'set'; date: string; time: string; maxCovers: number; reason?: string; actor?: OperatorActorPayload }
  | { op: 'clear'; ruleId: string; actor?: OperatorActorPayload },
  managerApprovalToken?: string,
  managerApprovalGrant?: ManagerApprovalGrant
) {
  return request<{ ok: boolean; pacingRule?: PacingRule; pacingRules?: PacingRule[]; error?: string }>('/api/demo/operator/pacing', { ...input, ...(managerApprovalGrant ? { managerApprovalGrant } : {}) }, token, managerApprovalToken);
}


export function operatorService(token: string, input: { reference: string; serviceStage: ServiceStage | string; actor?: OperatorActorPayload }) {
  return request<{ ok: boolean; reference?: string; serviceStage?: ServiceStage | string; serviceStageUpdatedAt?: string | null; turnRisk?: string; error?: string }>('/api/demo/operator/service', input, token);
}

export function operatorGuest(token: string, input:
  | { op: 'list' }
  | { op: 'load'; reference?: string; profileId?: string }
  | { op: 'attach'; reference: string; guestLabel: string; contact?: string; tags?: string[]; preferences?: string[]; privateNote?: string; note?: string; actor?: OperatorActorPayload }
  | { op: 'update'; profileId: string; guestLabel?: string; contact?: string; tags: string[]; preferences: string[]; privateNote: string; actor?: OperatorActorPayload }
) {
  return request<{ ok: boolean; profile?: GuestProfile; profiles?: GuestProfile[]; error?: string }>('/api/demo/operator/guest', input, token);
}

export function operatorReset(token: string) {
  return request<{ ok: boolean; reset: boolean; error?: string }>('/api/demo/operator/reset', {}, token);
}

export function operatorSmsReadiness(token: string) {
  return request<SmsReadiness>('/api/demo/sms/rehearse', undefined, token);
}
