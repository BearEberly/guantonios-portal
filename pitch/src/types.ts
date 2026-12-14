export type SeatingSection = 'indoor' | 'outdoor';

export interface AvailabilitySlot {
  slotId: string;
  date: string;
  time: string;
  displayTime: string;
  partySize: number;
  seating: Array<{ section: SeatingSection; label: string }>;
  exact: boolean;
  startsAt: string;
  endsAt: string;
}

export interface HoldResult {
  ok: boolean;
  holdId?: string;
  holdToken?: string;
  expiresAt?: string;
  tableCode?: string;
  section?: SeatingSection;
  startsAt?: string;
  endsAt?: string;
  recovered?: boolean;
  error?: string;
}

export type ServiceStage = 'not_started' | 'ordered' | 'fired' | 'entrees' | 'dessert' | 'check_dropped' | 'paid';
export type TurnRisk = 'not_seated' | 'on_pace' | 'approaching_turn' | 'over_turn' | 'ready_to_turn' | string;

export interface OperatorActor {
  id: string;
  name: string;
  role: string;
  initials: string;
  canApprove?: boolean;
  managerApprovedBy?: string;
}

export interface OperatorAuditEvent {
  id: string;
  actor: string;
  action: string;
  bookingReference?: string | null;
  detail: Record<string, unknown>;
  createdAt: string;
  staffId?: string;
  staffName?: string;
  staffRole?: string;
  staffInitials?: string;
  managerApprovedBy?: string;
  status?: string;
  tableCode?: string;
  serviceStage?: ServiceStage | string;
  partySize?: string;
  section?: SeatingSection | string;
  startsAt?: string;
}

export interface ReservationSummary {
  reference: string;
  status: string;
  partySize: number;
  section: SeatingSection;
  startsAt: string;
  endsAt: string;
  guestLabel?: string;
  contact?: string;
  operatorNote?: string;
  guestProfileId?: string;
  tableCode?: string | null;
  tableCodes?: string[];
  serviceStage?: ServiceStage | string;
  serviceStageUpdatedAt?: string | null;
  turnRisk?: TurnRisk;
  guestTags?: string[];
  guestPreferences?: string[];
  visitCount?: number;
  noShowCount?: number;
  cancelledCount?: number;
  lastNoShowAt?: string | null;
  lastCancelledAt?: string | null;
  privateNotePreview?: string;
  auditEvents?: OperatorAuditEvent[];
  demoDisclaimer?: string;
}

export interface BookingResult {
  ok: boolean;
  reference?: string;
  manageToken?: string;
  reservation?: ReservationSummary;
  status?: string;
  partySize?: number;
  section?: SeatingSection;
  startsAt?: string;
  endsAt?: string;
  message?: string;
  error?: string;
  recovered?: boolean;
}

export interface GuestVisit {
  reference: string;
  status: string;
  partySize: number;
  section: SeatingSection;
  startsAt: string;
  tableCode?: string | null;
}

export interface GuestProfile {
  id: string;
  guestLabel: string;
  contact?: string;
  tags: string[];
  preferences: string[];
  privateNote: string;
  visitCount: number;
  upcomingCount: number;
  noShowCount: number;
  cancelledCount: number;
  lastNoShowAt?: string | null;
  lastCancelledAt?: string | null;
  lastVisitAt?: string | null;
  createdAt: string;
  updatedAt?: string;
  visits: GuestVisit[];
}

export interface TableCombination {
  id: string;
  code: string;
  section: SeatingSection;
  minParty: number;
  maxParty: number;
  capacity: number;
  tableCodes: string[];
  displayOrder: number;
  active: boolean;
  updatedAt?: string;
}

export interface PacingRule {
  id: string;
  serviceDate: string;
  slotTime: string;
  maxCovers: number;
  reason: string;
  status: 'active' | 'cleared' | string;
  createdAt: string;
  updatedAt?: string;
  clearedAt?: string | null;
}

export interface TableBlock {
  id: string;
  tableCode: string;
  section: SeatingSection;
  startsAt: string;
  endsAt: string;
  serviceDate: string;
  reason: string;
  status: 'active' | 'cleared' | string;
  createdAt: string;
  updatedAt?: string;
  clearedAt?: string | null;
}


export interface NotifyRequest {
  id: string;
  status: 'active' | 'notified' | 'booked' | 'cancelled' | string;
  partySize: number;
  section?: SeatingSection | null;
  requestedDate: string;
  requestedTime: string;
  startsAt: string;
  endsAt: string;
  guestLabel: string;
  contact?: string;
  note?: string;
  source?: string;
  availableCountAtRequest?: number;
  createdAt: string;
  updatedAt?: string;
  notifiedAt?: string | null;
  bookedAt?: string | null;
  cancelledAt?: string | null;
}

export interface WaitlistEntry {
  id: string;
  status: 'waiting' | 'notified' | 'seated' | 'cancelled' | string;
  partySize: number;
  section?: SeatingSection | null;
  requestedDate: string;
  requestedTime: string;
  startsAt: string;
  endsAt: string;
  quotedWaitMinutes: number;
  guestLabel: string;
  contact?: string;
  note?: string;
  createdAt: string;
  updatedAt?: string;
  notifiedAt?: string | null;
  seatedAt?: string | null;
  cancelledAt?: string | null;
  reference?: string | null;
  tableCode?: string | null;
}

export interface OperatorState {
  ok: boolean;
  bookings: Array<ReservationSummary & { tableCode?: string; createdAt?: string }>;
  auditEvents: OperatorAuditEvent[];
  holds: Array<{ id: string; partySize: number; section: SeatingSection; startsAt: string; expiresAt: string; status: string }>;
  waitlist: WaitlistEntry[];
  notifyRequests: NotifyRequest[];
  profiles: GuestProfile[];
  tableBlocks: TableBlock[];
  pacingRules: PacingRule[];
  tableCombinations: TableCombination[];
  notifications: Array<{ eventType: string; status: string; adapter: string; preview: Record<string, unknown>; createdAt: string }>;
  feedIssues?: OperatorFeedIssue[];
  error?: string;
}

export type OperatorFeedIssue = {
  key: 'waitlist' | 'notify' | 'profiles' | 'floor' | 'pacing';
  label: string;
  message: string;
};

export interface SmsReadiness {
  ok: boolean;
  enabled?: boolean;
  mode?: 'disabled' | 'test' | string;
  demo?: boolean;
  database?: boolean;
  ai?: boolean;
  webhook?: boolean;
  allowlist?: boolean;
  carrierApproved?: boolean;
  rehearsal?: string;
  error?: string;
}
