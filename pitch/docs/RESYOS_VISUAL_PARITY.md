# ResyOS style visual parity checklist

This checklist defines what “look and feel exactly like ResyOS on iPad” means for the Guantonio reservation operator app. It is the baseline before custom Guantonio changes.

## Reference evidence

Current ResyOS reference evidence comes from public Resy sources and visible screenshots, not guesses:

- Resy Helpdesk says the iPad booking flow can start from the Booking Module, Timeline View, or Bookings Panel, and the iPad can toggle between Floor Plan and Timeline. Source: https://helpdesk.resy.com/how-to-book-a-reservation-in-resyos-app-rJxfGvXIu
- Resy Helpdesk describes the Features Summary as a map of Resy OS on iPad for table management, including Floor Plan and Timeline views. Source: https://helpdesk.resy.com/resyos-features-summary-rJ_oZDQIO
- The ResyOS App Store listing describes the operator app as handling reservations, walk-ins, waitlists, guest messaging, personalized profiles, pacing controls, floor plans, table turn tools, cover reports, performance metrics, and live floor status. Source: https://apps.apple.com/us/app/resyos/id1440522249
- Resy Helpdesk FAQ describes reservation times plotted to tables on the floor plan when the turn time icon is enabled. Source: https://helpdesk.resy.com/en_us/resyos-faq-B1ciD7Uu

## What the user means by look

When the user says the app has to look the same, treat look as the complete iPad operator surface that a host sees and touches during service. It includes every visible and tactile design detail below, not only colors. The working acceptance bar is that an employee who already knows ResyOS can pick up this iPad app and feel the same page structure, control rhythm, visual hierarchy, and touch flow before Guantonio-specific changes are introduced.

### Screen geometry

- The app must fill the iPad as one dark host-stand console.
- The main frame must keep the same proportions on every operator page: narrow app rail, left work list, central service canvas, right inspector, and bottom cover strip.
- Column widths, rail width, header height, list height, bottom ticker height, modal width, and panel rhythm are part of the look.
- The floor, timeline, availability, guests, texts, waitlist, and reports pages should feel like one app with different active workspaces.
- The iPad should not feel like a web dashboard squeezed onto a tablet.

### Layout anatomy

- Top bar: restaurant name, staff identity, date, service period, Floor Plan or Timeline toggle, section controls, sync or status indicator.
- Left rail: compact icon buttons with small labels and count badges.
- Left work list: search, filters, category headers, add buttons, compact reservation or waitlist rows.
- Center canvas: floor plan, timeline grid, availability board, or report board.
- Right inspector: context-specific drawer that changes with the active workspace: booking drawer for Book, selected party and table controls for Floor, waitlist and table utilities for Wait, guest profile for Guests, text thread context for Texts, and report insights for Reports.
- Bottom ticker: cover counts by time slot, with dense values and service totals.

### Size, spacing, and density

- Lists must be dense enough for hosts to scan many reservations without scrolling too much.
- Rows, chips, buttons, fields, cards, and tables need consistent heights.
- Gaps should be small and repeated. The app should use tight operational spacing instead of public marketing spacing.
- Touch targets must still be large enough for an iPad finger.
- Long helper copy should be minimized or moved into compact secondary text.

### Typography

- Use a compact system iPad font stack such as SF Pro Text, Inter, and system UI.
- Labels should be small, uppercase, and high contrast.
- Guest names, table numbers, cover totals, and active controls should be bold.
- Times and counts should use tabular numbers.
- Font size, weight, line height, letter spacing, all-caps treatment, and truncation are part of the look.

### Color and material

- The whole operator app should use near-black, charcoal, and slate layers.
- Panels need subtle borders so the shell, list, canvas, and inspector are readable.
- Blue means active, selected, checked in, synced, or focused.
- Orange means seated or active service.
- Green means finished, ready, healthy, or open.
- Red means cancelled, no-show, blocked, destructive, or urgent.
- Yellow means lock, warning, pacing, or manager attention.
- Purple means exception, no-show, or special status.
- White or light gray means neutral open or booked.

### Shapes and visual language

- Floor tables must use simple restaurant-map geometry: circles, squares, rounded rectangles, booths, and narrow bars.
- Table shapes need the same stroke weight, selected outline, shadow, label placement, and status color treatment across sections.
- Queue rows need a left status rail, primary guest text, secondary time and party metadata, table/status chip, and quick actions.
- Controls need compact rectangular shapes, not oversized website buttons.
- Modals need a centered dark raised-panel style with clear primary and secondary actions.

### State design

- Selected reservation, selected table, active page, active tab, active filter, drag target, locked hold, disabled action, busy action, error, offline, and manager-approved state are all part of the look.
- A host should know what is selected without reading a paragraph.
- The same reservation should look connected across the queue, floor, timeline, inspector, and message thread.
- Status colors must stay consistent when the same booking appears in a row, table, timeline card, report, or right-panel summary.

### Motion and feel

- Taps should feel immediate. Changing Floor, Timeline, Book, Wait, Guests, Texts, or Reports should keep the same shell and swap the work area.
- Selecting a guest should update the queue, center canvas, and right inspector at the same time.
- Tapping and holding timeline space, tapping a table, dragging a reservation, and opening a modal should use obvious visual feedback.
- Loading or disabled states must stay inside the same layout without jumping.

### Page inventory

- Floor must match the ResyOS-style service map: left booking panels, central table map, top service controls, right selected-party inspector, and bottom covers.
- Timeline must match the ResyOS-style grid: table rows, time columns, booked blocks, blocked ranges, lock cards, and cover totals.
- Book must match the operator booking module: date, party size, time, table type, guest lookup, guest create/edit, availability choices, lock, and final reserve action.
- Wait must match the service queue: waitlist rows, quote time, notified state, seated handoff, and aging status.
- Guests must match a guestbook record: visits, contact info, tags, notes, preferences, history, reliability, and profile actions.
- Texts must match a host messaging panel: threads, unread status, guest replies, templates, audit state, and disabled-live-SMS clarity.
- Reports must match a manager glance view: covers, pacing, utilization, section counts, floor status, arrival timing, turns, and warnings.

### Visual item inventory

Use this inventory whenever the user says look, feels the same, or exact iPad match. A pass is incomplete until each item has been checked against screenshots and the live iPad-sized page:

- App frame: full-screen dark canvas, safe-area padding, fixed iPad proportions, no website header, no browser-like page chrome inside the app.
- Navigation: left icon rail width, icon size, label size, active state, badge position, rail spacing, and tap target size.
- Top chrome: venue name, service date, shift selector, staff identity, sync state, view toggle placement, control height, and how much vertical space the header consumes.
- Left work list: list width, search height, filter placement, section labels, reservation row height, status rail thickness, metadata order, action button placement, selected row treatment, hover or pressed feedback.
- Center workspace: floor plan scale, timeline row height, slot list density, availability board density, report card sizing, canvas padding, empty state placement, and scroll behavior.
- Right inspector: drawer width, selected-party summary, table or guest context, action groups, confirmation panels, manager-gated controls, and how deeply nested information is shown.
- Bottom service strip: cover ticker height, time bucket spacing, status color, selected bucket state, and whether it remains anchored during service work.
- Typography: font family, numeric tabular figures, label casing, font size ladder, line height, weight, letter spacing, truncation, and guest-name emphasis.
- Colors: base charcoal layers, panel contrast, border color, selected blue, service orange, success green, warning yellow, blocked red, exception purple, and neutral white or gray table states.
- Shapes: table circles, squares, booths, bars, row cards, chips, pills, inputs, select boxes, buttons, popovers, modals, dividers, and focus rings.
- Icons and badges: icon stroke weight, icon size, count badge shape, unread marker, lock marker, warning marker, server marker, section marker, and table status marker.
- Spacing: column gaps, inner panel padding, row gaps, chip gaps, button groups, card padding, line wrapping, and the amount of information visible without scrolling.
- State language: selected, active, checked in, seated, finished, cancelled, no-show, waitlisted, notified, locked, blocked, disabled, busy, failed, partial sync, offline, manager approved, unread, and due now.
- Gesture feel: tap response, drag target state, table tap state, page switch continuity, modal open and close, drawer updates, and whether the host keeps context after every action.
- Page identity: Book, Floor, Timeline, Availability, Wait, Guests, Texts, and Reports must each have the same overall ResyOS-style shell while changing only the work surface and context drawer.
- Copy density: helper text must be short and operational. Marketing copy, long explanations, and setup instructions should not dominate the first iPad screen.
- Visual evidence: every pass needs fresh 1194 by 834 screenshots for the changed pages, plus notes for anything that still differs from ResyOS.

### What is not enough

- A dark theme alone is not enough.
- A page with the right features but different layout is not enough.
- Matching the guest-facing reservation website is not enough.
- Desktop dashboard cards are not enough.
- Guantonio branding should wait until after the ResyOS-style iPad baseline is approved.
- Resy logos, exact copyrighted images, and Resy brand assets should not be copied into this app. The goal is operational iPad visual and workflow parity for Guantonio's own private tool.

## Visual acceptance checklist

Each completed iPad page should pass this checklist before it is called ResyOS-style ready:

- It renders at 1194 by 834 without horizontal overflow.
- The shell proportions match the reference structure: left icon rail, left list, center canvas, right inspector, bottom cover strip.
- The first five seconds look like an iPad host app, not a public webpage.
- Text density, label scale, row height, button height, and panel spacing are visibly consistent across pages.
- The central canvas dominates the page. The right inspector supports the selected item without swallowing the screen.
- Every status uses the same color vocabulary across rows, tables, cards, and reports.
- All major controls have active, disabled, busy, selected, and error states that preserve layout.
- A screenshot exists for Book, Floor, Timeline, Availability, Wait, Guests, Texts, and Reports.
- Any mismatch against public ResyOS screenshots is listed before approval.

## Overall iPad shell

- The app opens as a dark, full-screen iPad operations console, with no marketing-site styling inside the operator app.
- The screen uses a permanent left icon rail, a reservation or guest queue, a large central service canvas, and a right-side inspector/action panel.
- The layout should feel like one fixed host station tool, not a collection of separate web cards.
- The viewport must avoid horizontal scrolling on iPad landscape and iPad portrait.
- Each page should use the same dark shell, spacing system, border language, and top service controls.

## Navigation and layout

- Left icon rail uses compact square touch targets with simple line icons, labels, and small count badges.
- The active section is visually obvious through contrast, border, and background, not just text color.
- Main pages share the same structure:
  - top bar for venue, staff, date, shift, view mode, and sync state
  - compact queue controls below the top bar
  - left queue for reservations, waitlist, guestbook, text threads, or booking tools
  - central floor, timeline, availability, or report canvas
  - right inspector for selected table, guest, booking, station, or report details
  - bottom cover pacing strip when service context is active
- Book, Floor, Wait, Guests, Texts, and Reports should look like sibling pages inside the same iPad app.

## Typography

- Use a clean iPad operator font stack with compact, high-legibility sans-serif text.
- Text should be dense and functional: small uppercase labels, strong guest names, tabular numbers, and compact supporting copy.
- Font sizes should follow the ResyOS-like density:
  - small labels around 10 to 12px
  - queue rows around 12 to 15px
  - table and status numbers around 18 to 30px
  - page title text only where needed, never oversized marketing headers
- Use bold weights for action labels, guest names, table numbers, counts, and status pills.

## Color and contrast

- The base operator app should be charcoal, slate, and near-black, with white or cool gray text.
- Panels use slightly different dark layers so queue, canvas, and inspector boundaries are clear.
- Important action/status colors are consistent:
  - white or light gray for booked/open neutral states
  - blue for checked-in, selected, sync, and active focus states
  - orange for seated and active service states
  - green for completed, ready, or healthy states
  - red for cancelled, no-show, blocked, destructive, or urgent states
  - purple for no-show or special exception states
  - yellow for warnings, pacing, locks, and manager attention
- Custom Guantonio colors should be held back until after the ResyOS-style baseline is approved.

## Shapes and components

- Tables use simple geometric blocks that read like an iPad floor plan: circles for round tables, rounded rectangles for booths, squares for two-tops, and narrow pills for bar/counter seats.
- Queue rows are compact stacked cards with a left status rail, guest name, time, party size, table, status chip, and quick actions.
- Buttons are compact, rectangular, and highly touchable, with a clear pressed and disabled state.
- Pills and chips are small, dense, and used for tags, statuses, counts, and filters.
- Modals and confirmations use the same dark raised-panel style as the right inspector.
- Inputs and selects should look like operator controls, not public website forms.

## Page-by-page parity

### Book

- Looks like ResyOS internal booking: guest lookup, mobile, date, time, party size, section, notes, live availability, and temporary lock.
- Availability choices appear as compact time cards with indoor/outdoor choices.
- Returning guest recognition looks like an operator guestbook hint, not a public booking checkout.

### Floor

- Central canvas is the primary floor plan with table blocks, status colors, labels, server badges, selected state, and table popover or inspector.
- Right panel shows table inspector, selected party, manager controls, station readiness, floor controls, table combinations, blocks, holds, and SMS status.
- The host can understand table status from shape, color, label, and selected state without reading long copy.

### Timeline

- Looks like an iPad service grid with time headers, table rows, booking cards, blocked cells, locked holds, and cover totals.
- Booking cards should be compact and color-coded by arrival/service state.

### Availability

- Looks like a service availability board, with time slots, cover counts, open/closed seating areas, pacing caps, and direct book action.
- It should share the same table, time, and queue density as Floor and Timeline.

### Wait

- Waitlist form, quote aging, notified state, over-quote state, and seating handoff should look like the same operator queue system.
- Waitlist rows should use the same row anatomy as reservations.

### Guests

- Guestbook profile list and profile editor should feel like a ResyOS guest record: visit count, contact, tags, preferences, private note, reliability, and visit history.
- It should not look like a CRM webpage separate from the iPad app.

### Texts

- Text inbox and thread preview should look like a host messaging panel: message status, guest reply triage, templates, saved preview audit, and no live SMS claim while disabled.
- Thread rows should match the queue density and selected-state rules.

### Reports

- Reports should feel like ResyOS service reporting: cover totals, pacing, utilization, floor status, section counts, arrival timing, turn risks, and table turns.
- Charts and cards should be compact and built for a manager glancing at the iPad.

## Interaction feel

- Touch targets must be large enough for iPad fingers but compact enough for dense host work.
- Selecting a reservation should immediately update the floor, timeline, right inspector, and queue selected state.
- Tapping a table should update the table inspector and selected guest context.
- Switching pages should keep the same app shell and feel instant.
- Busy, locked, disabled, offline, and error states must be visible without breaking the layout.
- Manager-gated actions should feel like protected ResyOS operations, not ordinary form buttons.

## Verification standard

- Every operator page must be checked in iPad landscape at 1194 by 834.
- Key views should also be checked at iPad mini landscape and iPad portrait when practical.
- The browser validation must check page identity, non-blank render, no framework overlay, console health, no horizontal overflow, and a real interaction.
- Screenshots should be captured for the main shell plus each core page: Book, Floor, Timeline, Availability, Wait, Guests, Texts, and Reports.
- Known deviations from public ResyOS screenshots must be listed before the baseline is called approved.


## Current mismatch ledger

These are the remaining visual risks after the floor-first shell and thread-first Texts pass:

- Exact parity still requires a side-by-side pass against real ResyOS screenshots for every surface. The current app is ResyOS-style and closer in structure, but it should not be called exact yet.
- Book has a dedicated booking center and a booking-only right drawer. The center slot picker is denser, and the Book rail stays open while Timeline or Floor is shown during an active table-origin lock. The next pass should remove duplicated Book explanations and compare the slot-picker rhythm, reserve footer, guest lookup, and Add Guest behavior directly against ResyOS booking screenshots.
- Floor has more vertical room because the service summary and live-health chrome are thinner. The remaining risk is that table fills, warm outlines, seat dots, server markers, and room decoration still look more illustrated than the flatter ResyOS floor map.
- Timeline is denser, with shorter rows, flatter cards, visible lock cards, and no visible drag label. The remaining risk is that booking card copy is still more verbose than the ResyOS baseline and too few rows feel visible at once.
- Availability still looks more like a dashboard board than a native ResyOS availability picker. The next pass should convert two-column cards into a single dense slot list with time, covers, seating pills, cap note, and compact Book action.
- Wait is now queue-first: the waitlist row and selected wait detail appear before the add-walk-in form, the full add form collapses when an active wait party exists, and the right drawer now points the host to Seat from floor before a table handoff. The remaining risk is shift notes still appear in the first left-rail scroll area and should become a compact handoff chip or right-rail card.
- Guests now reads more like a guest record, with visit history as the central table and a profile drawer on the right. The remaining risk is the left guest cards and right edit controls still feel slightly CRM-like instead of pure iPad guestbook.
- Texts is now thread-first in the left rail and center workspace. The left rail starts with inbox rows and selected party thread, while readiness evidence sits lower. The remaining risk is that the compose footer still belongs more naturally in the center thread surface than in the left rail.
- Reports keeps the right rail to report insights instead of table utilities. The next pass should tune report-card size, row density, chart language, and manager summary hierarchy against ResyOS screenshots.
- The top view controls no longer show false active Floor or Availability states on Book, Wait, Guests, or Texts. The top status area is thinner, but still carries more service telemetry than ResyOS reference screenshots.
- Fresh 1194 by 834 screenshots must be captured after every tuning pass so differences are judged visually instead of by code review alone.
