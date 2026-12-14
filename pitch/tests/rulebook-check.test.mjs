import { describe, expect, it } from 'vitest';
import { validateRulebook } from '../scripts/rulebook-check.mjs';

function readyRulebook() {
  return {
    version: 'reservation-rulebook-v1',
    verifiedAt: '2026-12-14',
    restaurant: { name: "Guantonio's", timezone: 'America/Los_Angeles' },
    owners: {
      restaurantRuleOwner: 'General Manager',
      cutoverOwner: 'Operations Lead',
      supportOwner: 'Service Lead',
      smsOwner: 'Communications Lead',
      ipadOwner: 'Host Lead',
      staffTrainingOwner: 'Training Lead'
    },
    route: {
      host: 'res.beareberly.com',
      bookingUrl: 'https://res.beareberly.com/reservations/',
      staffUrl: 'https://res.beareberly.com/operator/'
    },
    seatingAreas: [
      { name: 'Indoor', isOnline: true, smsEnabled: true },
      { name: 'Patio', isOnline: true, smsEnabled: true }
    ],
    tables: [
      { code: 'I1', area: 'Indoor', minCover: 1, maxCover: 2, isActive: true, onlineEnabled: true },
      { code: 'I2', area: 'Indoor', minCover: 2, maxCover: 4, isActive: true, onlineEnabled: true },
      { code: 'P1', area: 'Patio', minCover: 1, maxCover: 4, isActive: true, onlineEnabled: true }
    ],
    combinations: [
      { name: 'Indoor I1 + I2', area: 'Indoor', tableCodes: ['I1', 'I2'], minPartySize: 5, maxPartySize: 6, isActive: true }
    ],
    serviceTemplates: [
      { name: 'Dinner', days: ['Friday', 'Saturday'], startTime: '17:00', endTime: '22:00', partyMin: 1, partyMax: 6, diningMinutes: 90, cleanupMinutes: 15, bookingWindowDays: 30, bookingLeadMinutes: 120, isActive: true, onlineBookingEnabled: true }
    ],
    bookingPolicy: { minPartySize: 1, maxPartySize: 6, holdMinutes: 10, defaultDiningMinutes: 90, bookingWindowDays: 30, bookingLeadMinutes: 120 },
    cancellationPolicy: { guestSelfCancelEnabled: true, smsCancelEnabled: true, guestCancellationCutoffMinutes: 0, noShowGraceMinutes: 15, ambiguousSmsCancellation: 'ask_follow_up' },
    walkInPolicy: { enabled: true, inventorySource: 'shared_reservation_inventory', offlineWritePolicy: 'read_only_when_stale' },
    waitlistPolicy: { enabled: true, tableReadySmsEnabled: true, defaultQuoteMinutes: 20 },
    smsPolicy: { provider: 'twilio', confirmationsEnabled: true, remindersEnabled: true, cancellationRepliesEnabled: true, availabilityLookupEnabled: true, guidedBookingEnabled: true, stopStartHandlingEnabled: true, cancelKeywordForwardedToApp: true, twilioCancelRemovedFromOptOutKeywords: true, dryRunAllowedInProduction: false },
    staffPermissionPolicy: { employeeServiceActionsEnabled: true, managerConfigurationRequired: true, managerImportExportRequired: true, managerSmsOperationsRequired: true, inactiveStaffBlocked: true },
    ipadPolicy: { staffSignInRequired: true, physicalDeviceRehearsalRequired: true, distributionMethod: 'testflight', oldestSupportedDevice: 'Restaurant iPad' },
    launchAcceptance: { websiteBookingReachesIpad: true, smsCancellationReopensCapacity: true, textBookingRehearsed: true, importReconciled: true, physicalIpadRehearsed: true, rollbackProcedureAccepted: true, first72HourOwnerAssigned: true }
  };
}

describe('production rulebook gate', () => {
  it('accepts a complete private rulebook without contact data', () => {
    const result = validateRulebook(readyRulebook(), { strict: true });
    expect(result.ok).toBe(true);
    expect(result.summary.fail).toBe(0);
    expect(result.summary.warn).toBe(0);
  });

  it('rejects placeholder and contact-shaped values', () => {
    const rulebook = readyRulebook();
    rulebook.owners.supportOwner = 'opening-manager@example.invalid';
    rulebook.notes = 'Replace with real restaurant table map';
    const result = validateRulebook(rulebook, { strict: true });
    expect(result.ok).toBe(false);
    expect(result.checks.some((check) => check.id === 'privacy.contact_data')).toBe(true);
    expect(result.checks.some((check) => check.category === 'Readiness')).toBe(true);
  });

  it('rejects a rulebook that points to the old host', () => {
    const rulebook = readyRulebook();
    rulebook.route.host = 'reservations.beareberly.com';
    const result = validateRulebook(rulebook, { strict: true });
    expect(result.ok).toBe(false);
    expect(result.checks.some((check) => check.id === 'route.host_expected')).toBe(true);
  });
});
