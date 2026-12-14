# Protected operator access

The operator demo lives at `/operator` on the deployed reservation demo site.

Current operator URL:

- `https://res.beareberly.com/operator`

Pages fallback URL:

- `https://res-beareberly.pages.dev/operator`

## Passcode source

The operator passcode is intentionally not committed to Git and should not be pasted into public notes or chat. It is stored in two trusted places:

- Local development: `pitch/.dev.vars` as `DEMO_OPERATOR_TOKEN`
- Production Cloudflare Pages project: `res-beareberly` production secret `DEMO_OPERATOR_TOKEN`

Protected actions also require a distinct `DEMO_MANAGER_TOKEN` and server-configured `DEMO_MANAGER_ID`. The manager token must not be the operator token. The public health response exposes only whether both settings are present as `managerApprovalConfigured`; it never exposes the secret or ID. The iPad verifies this credential before enabling the session approval badge, and each protected mutation checks it again.

## Staff demo flow

1. Open the operator URL on the iPad.
2. Enter the operator passcode.
3. Tap `Open operator view`.
4. Use the live shift health strip to jump to late arrivals, turn alerts, wait pressure, open floor status, and cover pacing. The open floor signal names the suggested next server, and matching open floor tables show a `Next` server marker so hosts can seat into the rotation from the map. Use the compact queue controls, queue facets, guest signal filters, reservation sort controls, and `Name, phone, note, ref` search box to combine views such as Booked plus VIP, Late plus No mobile, or Unseated plus Notes while keeping the first reservation rows visible on the iPad. The `All` queue now combines reservations and active walk-ins, so quote-aged waitlist parties stay visible beside booked parties until the host switches to a narrower queue. Reservation rows and the selected-party header surface actual host or private note text when present; host notes also show the saved staff name, role, and local time so hosts can see visit-note provenance before opening the edit drawer. The Live sync panel now quietly refreshes while the iPad is visible and online, so reservations created from another client can appear without tapping `Refresh`. Use the demo staff selector in the Guantonio's topbar to identify the active host or manager for this iPad session. Then use the selected-party drawer and its Guest, Reservation, Chat, History, and Check tabs to jump between guest intelligence, editable reservation details, preview-only messaging, saved activity, and the policy/payment snapshot. Use the `Keep context` quick navigation card to jump the same selected party to its Floor table, Timeline card, Texts workspace, Guestbook profile, or Edit form without re-searching the queue. Move table mode preserves the selected party as the floor target while live refreshes run, so highlighted tables continue to seat that party instead of silently turning back into Book rail handoffs. The selected-party header now includes Resy-style status controls for `Here`, `Seat`, `Done`, `Cancel`, and `No-show`, so the host can change the selected party from the top guest/profile area before using deeper details. Then use table-aware row seating such as `Seat table P2`, `Seat from floor`, `Move table`, tapping an open floor table or using the table inspector `Book table` button to start an exact Book rail handoff, tapping an occupied floor table to select and inspect that party, manual service-stage buttons, `Finish`, `Cancel`, or `No-show` to rehearse reservation service flow. Use the Shift notes card below the queue controls to save date-level handoff notes such as menu counts, staffing, weather, or service exceptions; saved notes are staff-attributed in the protected audit stream and appear in the host briefing for that service date. Enter manager approval in the right rail or inline confirmation sheet before sensitive actions such as table blocks, pacing caps, cancellations, no-shows, fee review, and station setup acknowledgment. Use the Station readiness card to run a pre-service check for the iPad connection, host printer, check chits, card reader, offline cache, and staff permissions; the demo keeps printer, payment terminal, and offline write-behind work explicitly unavailable.
5. Use the `Wait` rail to add a walk-in, watch over-quote and due-soon quote aging, notify the party, and seat it from the floor map.
6. Use the `Notify` queue filter to review guest Notify requests created from unavailable public search times, then use `Book from Notify` to prefill the Book rail, or mark them notified, booked, or cancelled.
7. Use the `Book` rail to enter a guest name and mobile; the iPad now shows a returning-guest card when the mobile or safe exact-name lookup matches an operator Guestbook profile, including VIP tags, preferences, reliability, private notes, and actions to use or open the profile before booking. Tapping a bookable slot first creates a visible `Reservation lock` with a countdown, target table, staff owner, Confirm booking action, and Close lock action. Table-specific Book rail handoffs keep their source table when `Check availability` is pressed, as long as the date, time, party size, and section still match the original table handoff. When the source is still valid, the iPad sends the exact table code to the hold RPC so the server locks that table or returns `table_unavailable`; generic guest holds still choose any qualifying table in the requested section. While the lock is active, the floor table and timeline lane show locked inventory so another host can see that the table is temporarily held. Confirming the lock waits for the new booking to appear in the live operator book before assigning the preserved table, so a successful exact-table booking does not show a stale `not_found` assignment warning. Closing the lock releases the server hold immediately so the same table can be booked again without waiting for the countdown to expire. Switching the Book rail context with `Check availability`, a service-date change, Availability, Timeline, Floor, Notify, or table-inspector handoff now releases the active server hold before replacing the local card, so abandoned context switches do not orphan table capacity.
8. Use the `Texts` rail to review SMS readiness, the shift messaging inbox, selected-party templates, preview history, and the selected-party messaging workspace. Staff can open message targets for late arrivals, due-now parties, waitlist pressure, Notify requests, or missing mobiles, then load a template into the composer and save it into the protected thread audit. Guest-reply rehearsals are also saved to the same thread with triage labels, so the queue row, selected-party tags, Chat tab, and selected-party unread card show `Unread message` after reload until the host opens that party in the Texts rail. No live SMS is sent while carrier approval is pending.
9. Use `Reset demo data` before a new pitch run.

The reset action clears only synthetic demo rows in the private `reservation_demo` Supabase schema, including Notify requests, and reseeds sample dates and tables.

Sensitive operator actions are also protected at the API boundary. Cancellation, no-show, table-block create or clear, and pacing cap create or clear require both the operator token and a distinct manager approval token sent from an unlocked iPad session. The approving manager identity must be present, must differ from the active host, and is checked again by each protected endpoint. Direct operator API calls that omit manager approval return `manager_approval_required`.

## Timed table availability blocks

The Floor rail can block one table for a specific service window. Set `Floor time`, `Block from`, `Until`, and `Block note`, tap `Block table`, then tap the open table on the floor. The floor map shows the block for the selected service window, and the Timeline view shows the timed block across the matching table row. Clear active blocks from the `Table blocks` section in the right panel.

## No-show handling

Use the selected-party drawer or queue row `No-show` action when a confirmed or checked-in party does not arrive. The iPad keeps no-shows separate from cancellations in queue filters, reports, Guestbook reliability cards, selected-party guest intelligence, and the guest profile editor. It releases table capacity and does not send SMS while carrier approval is pending.


## Saved staff audit rule


Protected operator mutations write staff-attributed audit rows from inside the Supabase mutation RPC. The Pages Functions should not make a separate follow-up audit call for those actions; the reservation, floor, waitlist, Notify, guest, pacing, or service mutation and its staff activity row should succeed or fail together.

When a staff member uses the selected-party actions, the activity timeline should show the active staff name, role, `Saved audit`, and the action after a reload. Duplicate legacy and new audit rows are collapsed in the visible timeline so one check-in shows one saved staff row.


The iPad refresh treats the reservation book as the primary feed and loads secondary rails independently. If waitlist, Notify, guest profiles, floor blocks, or pacing caps are temporarily unavailable, the operator view keeps the live reservation book visible and shows a Partial sync warning naming the affected rail instead of collapsing the whole board.

If a selected-party status save fails after its retry loop, the right rail keeps that reservation selected, shows a `Needs retry` card naming the failed action and reference, adds the failure to the selected-party activity timeline, and offers a party-specific retry button such as `Retry check in`. A successful retry clears the card and returns the sync panel to Live.

Table-specific Book rail handoffs send that exact table into hold creation. The hold only locks the requested table when it is still available; if the table is already held or booked, the operator gets a table-unavailable conflict while generic public booking continues to choose any qualifying table in the requested section.

The selected-party Check tab shows a policy and payment snapshot with the card guarantee, cancellation window, no-show policy, SMS readiness, and a manager-gated demo fee-review panel. Hosts can rehearse late-cancel or no-show fee decisions from the iPad, but no card token, charge, refund, or SMS is created.
