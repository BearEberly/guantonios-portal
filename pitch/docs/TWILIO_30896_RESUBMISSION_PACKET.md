# Twilio Error 30896 correction and resubmission

Prepared September 19, 2026. This replaces the earlier draft that described website-checkbox enrollment, JOIN, and proactive waitlist texts. Those claims did not match the implemented SMS program. The existing campaign is rejected; corrected code and documentation are not carrier approval.

## Scope and registration

- Registered sender: Bear Eberly Photos reservation demo.
- Campaign: CM8d44946c7f70495989a50cad69b9cf3f.
- Approved sole proprietor brand: BN14e9b9a0408d8bbf95e53dd28493d4cb.
- Dedicated messaging service: MG9897218cd0225c713874bc0733f26971.
- Number: +1 (209) 709-4194.
- Preserve the existing use case. Console lists Starter and the detail page identifies SOLE_PROPRIETOR.
- Controlled invited testers and synthetic bookings only. This is a Bear Eberly Photos software pitch, not restaurant-authorized live reservation service.
- No new brand, number, campaign, credentials or paid vetting is required by this correction.

## Public evidence

- Program and keyword call to action: https://res.beareberly.com/sms/
- Privacy: https://res.beareberly.com/sms/privacy/
- Terms: https://res.beareberly.com/sms/terms/
- Screenshot of the actual corrected program page: https://res.beareberly.com/sms-consent-proof.png

Publish and verify the correction and recapture the real page before resubmitting. A screenshot of the former proof-only checkbox is obsolete. A web reservation or Notify request does not enroll anyone in SMS. The tester allowlist limits access; it is not consent.

## Campaign description

Bear Eberly Photos operates an independent AI-assisted reservation software demonstration for invited, approved testers. Testers first review the public SMS disclosures and explicitly enroll by texting START to +12097094194. The assistant replies to their requests for a date, time, party size and seating preference, checks sample availability and offers a synthetic reservation. A booking is created only after YES; cancellation requires CONFIRM CANCEL. This is a controlled software pitch, not a real restaurant reservation service. Restaurant visuals elsewhere in the demo do not indicate restaurant endorsement. The campaign sends no marketing, scheduled reminders or proactive waitlist alerts. Only consented, allowlisted testers receive reservation replies. Message frequency varies with their requests. HELP provides help and STOP opts out.

## Message flow

Opt-in method: tester-initiated SMS keyword only. Invited testers visit https://res.beareberly.com/sms/ before enrollment. The public page identifies Bear Eberly Photos reservation demo, displays +1 (209) 709-4194 and the START call to action, describes automated replies about synthetic reservation availability, confirmation, status and cancellation, and states: message frequency varies; message and data rates may apply; HELP for help; STOP to opt out. Participation is optional and not a condition of purchase or using the web demo. Privacy: https://res.beareberly.com/sms/privacy/. Terms: https://res.beareberly.com/sms/terms/. After the operator confirms activation, a tester chooses to text START from their own approved phone to +12097094194. The program records keyword consent and replies with the enrollment confirmation below. START, UNSTOP and RESUME are supported enrollment/restart keywords. The allowlist only limits access and does not grant consent. No booking request is processed before explicit opt-in. The website publishes the SMS call to action; web reservations and Notify requests do not enroll a phone in SMS. No checkbox, purchased list, verbal or third-party opt-in is used. Public screenshot of the same keyword disclosure: https://res.beareberly.com/sms-consent-proof.png.

## Opt-in keywords and response

START,UNSTOP,RESUME

Bear Eberly Photos reservation demo: You are opted in to automated replies about your demo reservation requests. Synthetic bookings only. Message frequency varies. Message and data rates may apply. Reply HELP for help or STOP to opt out. https://res.beareberly.com/sms/

## Opt-out keywords and response

CANCEL,QUIT,STOP,OPTOUT,UNSUBSCRIBE,STOPALL,REVOKE,END

Bear Eberly Photos reservation demo: you are opted out. No more automated replies. Text START to resume.

## Help keywords and response

HELP,INFO

Bear Eberly Photos reservation demo: synthetic bookings only, no real restaurant table. Text START to opt in, then send date, time with AM/PM, party size and indoor/outdoor. VIEW shows your demo booking. STOP opts out. Help: https://res.beareberly.com/sms/

## Sample messages

1. Bear Eberly Photos reservation demo: You are opted in to automated replies about your demo reservation requests. Synthetic bookings only. Message frequency varies. Message and data rates may apply. Reply HELP for help or STOP to opt out. https://res.beareberly.com/sms/
2. Bear Eberly Photos reservation demo: held 2 guests, 2026-10-01 at 7:30 PM Pacific, indoor. Reply YES before 7:05 PM to confirm this synthetic booking. No real table is reserved. STOP opts out.
3. Bear Eberly Photos reservation demo: CONFIRMED DEMO-1234, 2 guests, 2026-10-01 at 7:30 PM Pacific, indoor. This is a demo only, no real table reserved. Reply VIEW to check it or "cancel reservation" to cancel. STOP opts out.
4. Bear Eberly Photos reservation demo: your demo booking is cancelled. No real restaurant booking was changed. STOP opts out.
5. Bear Eberly Photos reservation demo: synthetic bookings only, no real restaurant table. Text START to opt in, then send date, time with AM/PM, party size and indoor/outdoor. VIEW shows your demo booking. STOP opts out. Help: https://res.beareberly.com/sms/

## Submission and activation controls

- Embedded links: yes. Embedded phone numbers in outbound message content: no. The sender number and the website disclosure do not themselves make outgoing message content contain a phone number.
- Lending/loans and age-gated content: no.
- Match the dedicated service's saved Advanced Opt-Out keyword/response settings to this packet, preserving YES for booking confirmation. Do not enable Advanced Opt-Out before carrier readiness; its replies operate independently of app sending flags.
- Keep SMS_MODE=disabled, SMS_CARRIER_APPROVED=false and SMS_AI_REHEARSAL_ENABLED=false.
- Edit and resubmit the existing campaign, not a duplicate. The current [Twilio Error 30896 guide](https://www.twilio.com/docs/api/errors/30896) states there is no new vetting fee when the same campaign is resubmitted. Inspect the actual console for any unexpected new charge or agreement.
- Verify the submitted status and persisted fields after resubmission. In review is not approved.
- After campaign verification and matching number registration, follow the controlled activation checklist in ../README.md. No live delivery has yet been verified.
