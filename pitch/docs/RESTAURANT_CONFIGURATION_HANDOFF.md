# Guantonio's production configuration handoff

This document is the input contract for moving the reservation app from synthetic demo inventory to restaurant-approved configuration. It is intentionally separate from the family hub and from the historical Guantonios Portal checkout. The app must not be switched to production inventory until every required decision below is recorded by the restaurant owner or manager.

## What the restaurant must provide

Provide one private JSON rulebook and one private staff roster. Keep both outside tracked source, outside browser storage, and outside public URLs. Do not place guest phone numbers, guest email addresses, passwords, Twilio secrets, Supabase service-role keys, or manager credentials in either file.

The rulebook must identify:

- the legal operating name used for the reservation program and the venue timezone;
- the named owners for restaurant rules, cutover, support, SMS, iPad operations, and staff training;
- the public reservation host, guest booking URL, and protected staff operator URL;
- every seating area, whether it is online, whether SMS may offer it, and whether it is staff-only;
- every physical table with a stable code, area, minimum covers, maximum covers, active state, and online state;
- every approved joined-table combination, including its member table codes and party-size range;
- each service template, days of week, start and end time, party-size range, dining duration, cleanup buffer, booking horizon, lead time, active state, and online state;
- booking, hold, cancellation, no-show, walk-in, waitlist, offline, and SMS policies;
- employee, manager, administrator, inactive-account, and iPad distribution policies;
- launch acceptance evidence and the named first-72-hour support owner.

## Rulebook format

Use the structure shown below. The values are examples of shape only and are not restaurant configuration:

```json
{
  "version": "reservation-rulebook-v1",
  "verifiedAt": "YYYY-MM-DD",
  "restaurant": {
    "name": "Guantonio's",
    "timezone": "America/Los_Angeles"
  },
  "owners": {
    "restaurantRuleOwner": "Manager name or role",
    "cutoverOwner": "Owner or role",
    "supportOwner": "Support owner or role",
    "smsOwner": "SMS owner or role",
    "ipadOwner": "Host lead or role",
    "staffTrainingOwner": "Training owner or role"
  },
  "route": {
    "host": "res.beareberly.com",
    "bookingUrl": "https://res.beareberly.com/reservations/",
    "staffUrl": "https://res.beareberly.com/operator/"
  },
  "seatingAreas": [],
  "tables": [],
  "combinations": [],
  "serviceTemplates": [],
  "bookingPolicy": {},
  "cancellationPolicy": {},
  "walkInPolicy": {},
  "waitlistPolicy": {},
  "smsPolicy": {},
  "staffPermissionPolicy": {},
  "ipadPolicy": {},
  "launchAcceptance": {}
}
```

Do not copy the historical `reservations.beareberly.com` host, the old `/app/reservations.html` route, or any test fixture from the separate Portal project. The current deployed reservation host is `res.beareberly.com`, and the current staff surface is `/operator/`.

## Staff roster contract

The roster is private and contains only staff account identifiers and role state. It must include at least one active manager or administrator, active employee rows for each host who will use the iPad, and an inactive test or former account proving that revocation is handled. The validator must be run after invited accounts are accepted. Do not commit real email addresses.

## Validation sequence

From the `pitch` checkout:

```bash
npm ci
npm run check:rulebook -- --file /private/path/guantonios-rulebook.json --strict --json
npm run check:staff-roster -- --file /private/path/guantonios-staff-roster.json --strict --json
npm run typecheck
npm test
```

Both checks are read-only. The rulebook check fails when required values are missing, the host is wrong, an area or table is inconsistent, service capacity does not cover the configured maximum party size, launch flags are incomplete, contact-shaped values appear, or placeholder/demo wording remains. The staff roster check requires unique real account identifiers, supported roles, confirmed sign-in for active staff, active employee and manager coverage, and an inactive row for revocation testing. Neither check applies SQL, publishes service dates, creates bookings, or enables SMS.

After the rulebook passes, a separate migration/apply command must be reviewed and approved before it writes staging configuration. That command is not part of this validator. The order is:

1. Review the manager-approved rulebook with the host lead.
2. Run the validator in strict mode and retain its JSON result as evidence.
3. Apply to a disposable staging dataset only.
4. Verify website availability, exact table allocation, iPad visibility, cancellation release, waitlist behavior, and stale/offline safeguards.
5. Complete the physical iPad rehearsal and SMS provider rehearsal.
6. Reconcile future Resy bookings and run the backup and rollback checks.
7. Apply production configuration only after the launch checklist is signed.

The repository now contains `supabase/migrations/20261215000000_reservation_production_baseline.sql`. It creates the private production reservation schema and the normalized venue, section, table, combination, service, guest, hold, reservation, allocation, idempotency, notification-outbox, and audit boundaries. It has no seed inserts, no real restaurant values, and no public or authenticated table grants. The migration is not applied by the demo deployment and must not be applied to the live project until the private rulebook, staff roster, schema review, backup plan, and staging rehearsal are approved.

## Deliberate external gates

The following cannot be inferred from code or historical fixtures:

- actual table codes and seating combinations;
- current service hours, closures, booking horizon, and lead time;
- the manager approver identity and employee roster;
- the oldest supported restaurant iPad and distribution method;
- carrier approval, sender registration, and `CANCEL` forwarding behavior;
- the final Resy export and table mapping;
- backup restoration results and the named first-72-hour operator.

Until those facts are supplied and verified, the production health endpoint must continue to report demo mode, SMS disabled, and the synthetic reset route disabled. That state is intentional and prevents a plausible-looking interface from selling unapproved inventory.
