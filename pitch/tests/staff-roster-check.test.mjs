import { describe, expect, it } from 'vitest';
import { validateStaffRoster } from '../scripts/staff-roster-check.mjs';

const ready = {
  source: 'guantonios_private_staff_roster',
  staff: [
    { email: 'manager@guantoniosrestaurant.com', role: 'manager', active: true, requireConfirmedEmail: true },
    { email: 'host@guantoniosrestaurant.com', role: 'employee', active: true, requireConfirmedEmail: true },
    { email: 'former-host@guantoniosrestaurant.com', role: 'employee', active: false, requireConfirmedEmail: false }
  ]
};

describe('private staff roster gate', () => {
  it('accepts active management, active service, and inactive control rows', () => {
    const result = validateStaffRoster(ready, { strict: true });
    expect(result.ok).toBe(true);
    expect(result.summary.fail).toBe(0);
    expect(result.summary.warn).toBe(0);
    expect(JSON.stringify(result)).not.toContain('manager@');
    expect(JSON.stringify(result)).not.toContain('host@');
  });

  it('rejects test accounts and missing manager coverage', () => {
    const result = validateStaffRoster({ source: 'staff_roster_test_fixture', staff: [{ email: 'host@staff.test', role: 'employee', active: true, requireConfirmedEmail: true }] }, { strict: true });
    expect(result.ok).toBe(false);
    expect(result.checks.some((check) => check.id === 'roster.source_placeholder')).toBe(true);
    expect(result.checks.some((check) => check.id === 'roster.active_manager')).toBe(true);
  });

  it('requires confirmed sign-in for active staff', () => {
    const roster = structuredClone(ready);
    roster.staff[1].requireConfirmedEmail = false;
    const result = validateStaffRoster(roster, { strict: true });
    expect(result.ok).toBe(false);
    expect(result.checks.some((check) => check.id === 'roster.row_2_confirmation')).toBe(true);
  });
});
