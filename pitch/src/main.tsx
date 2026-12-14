import React, { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  cancelReservation,
  changeReservation,
  confirmReservation,
  createHold,
  createNotifyRequest,
  authorizeManager,
  releaseHold,
  operatorAudit,
  operatorEdit,
  operatorFloor,
  operatorGuest,
  operatorList,
  operatorNotify,
  operatorPacing,
  operatorReset,
  operatorService,
  operatorSmsReadiness,
  operatorStatus,
  operatorWaitlist,
  searchAvailability,
  viewReservation
} from './api';
import type { ManagerApprovalGrant, OperatorActorPayload } from './api';
import type { AvailabilitySlot, BookingResult, GuestProfile, HoldResult, NotifyRequest, OperatorAuditEvent, OperatorState, PacingRule, ReservationSummary, SeatingSection, ServiceStage, SmsReadiness, TableBlock, TableCombination, TurnRisk, WaitlistEntry } from './types';
import { formatLocalDate, formatLocalTime, isoDateInLosAngeles, localDateKey, localTimeKey, makeIdempotencyKey, nextBookableDate, statusLabel, venueInstantIso } from './utils';
import './styles.css';
import { SmsInfoPage } from './sms-info';

const OPERATOR_AUTO_REFRESH_MS = 5000;

function App() {
  const path = window.location.pathname.replace(/\/$/, '') || '/';
  if (path === '/') return <HomePage />;
  if (path === '/reservations') return <ReservationsPage />;
  if (path === '/manage') return <ManagePage />;
  if (path === '/operator') return <OperatorPage />;
  if (path === '/sms' || path === '/sms/privacy' || path === '/sms/terms') return <SmsInfoPage path={path} />;
  return <NotFound />;
}

function HomePage() {
  return (
    <main className="home-page">
      <p className="sr-only">Synthetic reservation pitch demo. The homepage mirrors the public Guantonio site and replaces the Resy action with a demo booking flow.</p>
      <header className="home-header" aria-label="Guantonio home header">
        <nav className="home-nav" aria-label="Primary">
          <a href="/" aria-current="page">
            Welcome
          </a>
          <a href="https://www.guantonios.com/menu-2">Menu</a>
          <a href="https://www.guantonios.com/online-store">Gift Card</a>
          <a href="https://www.guantonios.com/features">Features</a>
        </nav>
        <a className="logo-link" href="/" aria-label="Guantonio's Wood Fired home">
          <img src="/assets/official-logo-clean.png" alt="Guantonio's Wood Fired, 600 West Lockeford Street, Lodi, California" />
        </a>
        <span className="cart-copy">Cart (0)</span>
      </header>
      <div className="mobile-topline">
        <span>Cart (0)</span>
        <button type="button" aria-label="Open menu">
          Menu
        </button>
      </div>
      <section className="booking-badge" aria-label="Booking call to action">
        <a href="/reservations" className="resy-replacement">
          Reserve a table <span>Demo</span>
        </a>
      </section>
      <section className="storefront-wrap" aria-label="Guantonio storefront illustration">
        <img src="/assets/storefront-crop.png" alt="Illustrated Guantonio storefront with blue windows, golden patio, and California sky" />
      </section>
      <section className="visit-grid" aria-labelledby="visit-heading">
        <div>
          <h1 id="visit-heading" className="sr-only">
            Visit Guantonio's
          </h1>
          <h2>Contact</h2>
          <p>(209) 263-7152</p>
          <p>guantonios@gmail.com</p>
          <h2>Open Hours</h2>
          <p>Tuesday - Thursday 5 pm - 8 pm</p>
          <p>Friday &amp; Saturday 5 pm - 9 pm</p>
          <h2>Location</h2>
          <p>600 West Lockeford Street</p>
          <p>Lodi, Ca 95240</p>
        </div>
        <a className="map-tile" href="https://maps.google.com/?q=600%20W%20Lockeford%20Street%20Lodi%20CA%2095240" aria-label="Open Guantonio's location in Google Maps">
          <span className="map-pin" aria-hidden="true"></span>
        </a>
      </section>
      <section className="story-copy" aria-label="Restaurant story">
        <p>
          Guantonios is a family owned and operated restaurant. We are focused on, and inspired by, the beauty that is Northern California agriculture. We have catered events all over Northern California for the past 10 years and are excited to open our first restaurant here in Lodi. The medium we
          chose to introduce our food philosophy, is Pizza. We believe it is the perfect canvas to present the beautiful produce grown in the region, as well as our straightforward approach to food (plus who doesn’t love pizza!). Our dough is naturally leavened, using Organic, Non-GMO flour, which
          translates to healthier and more flavorful crust! Both the food and wine menu will be influenced by the current season and what is at its peak quality. Our “Family Style” approach to the restaurant applies not only to the way we hope our guests enjoy the food, but the atmosphere that is
          projected and the basis of how this restaurant came to be. Cheers!
        </p>
      </section>
      <footer className="home-footer">
        <div className="footer-links">
          <a href="https://www.facebook.com/guantonios">Facebook</a>
          <a href="https://www.instagram.com/guantonios">Instagram</a>
          <a href="https://twitter.com/guantonios">Twitter</a>
        </div>
        <h2>GUANTONIOS WOOD FIRED 209-263-7152</h2>
        <p>600 W. Lockeford Street, Lodi, CA 95240</p>
      </footer>
    </main>
  );
}

function ReservationsPage() {
  const [date, setDate] = useState(nextBookableDate());
  const [time, setTime] = useState('19:30');
  const [partySize, setPartySize] = useState(2);
  const [section, setSection] = useState('');
  const [slots, setSlots] = useState<AvailabilitySlot[]>([]);
  const [selected, setSelected] = useState<{
    slot: AvailabilitySlot;
    section: SeatingSection;
  } | null>(null);
  const [hold, setHold] = useState<HoldResult | null>(null);
  const [status, setStatus] = useState('Choose guests, date, and time to search synthetic demo availability.');
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState<BookingResult | null>(null);
  const [searched, setSearched] = useState(false);
  const [exactAvailable, setExactAvailable] = useState(false);
  const [notifyResult, setNotifyResult] = useState<NotifyRequest | null>(null);
  const [notifyBusy, setNotifyBusy] = useState(false);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const dates = useMemo(() => Array.from({ length: 10 }, (_, i) => isoDateInLosAngeles(i)), []);
  const criteriaChangedAfterMount = useRef(false);
  const holdOperationKeyRef = useRef<string | null>(null);
  const confirmOperationKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (!criteriaChangedAfterMount.current) {
      criteriaChangedAfterMount.current = true;
      return;
    }
    setSlots([]);
    setSelected(null);
    setHold(null);
    holdOperationKeyRef.current = null;
    confirmOperationKeyRef.current = null;
    setConfirmed(null);
    setSearched(false);
    setExactAvailable(false);
    setNotifyResult(null);
    setStatus('Criteria changed. Search again so a stale slot cannot be booked.');
  }, [date, time, partySize, section]);

  async function runSearch(event?: FormEvent) {
    event?.preventDefault();
    if (!isOnline) {
      setStatus('Availability cannot be checked while offline. Reconnect and try again.');
      return;
    }
    setBusy(true);
    setSelected(null);
    setHold(null);
    setConfirmed(null);
    setStatus('Checking live demo inventory...');
    try {
      const result = await searchAvailability({
        date,
        time,
        partySize,
        section
      });
      if (!result.ok) throw new Error(result.error || 'Search failed');
      const nextSlots = result.slots || [];
      const exactSlotAvailable = nextSlots.some((slot) => slot.exact && slot.date === date && slot.time === time);
      setSlots(nextSlots);
      setSearched(true);
      setExactAvailable(exactSlotAvailable);
      setNotifyResult(null);
      setStatus(exactSlotAvailable ? 'Choose a demo time and seating area.' : result.available ? 'Exact requested time is unavailable. Choose a nearby demo time or join Notify.' : noAvailabilityCopy(result.reason));
    } catch (error) {
      setStatus(`Backend error: ${error instanceof Error ? error.message : 'Availability could not be checked.'}`);
    } finally {
      setBusy(false);
    }
  }

  async function startHold(slot: AvailabilitySlot, choice: SeatingSection) {
    if (!isOnline) {
      setStatus('A table cannot be held while offline. Reconnect and search again.');
      return;
    }
    const idempotencyKey = holdOperationKeyRef.current || makeIdempotencyKey('hold');
    holdOperationKeyRef.current = idempotencyKey;
    setBusy(true);
    setStatus('Creating a finite demo hold...');
    try {
      const result = await createHold({
        date: slot.date,
        time: slot.time,
        partySize,
        section: choice,
        idempotencyKey
      });
      if (!result.ok || !result.holdId || !result.holdToken) throw new Error(result.error || 'Slot is no longer available');
      setSelected({ slot, section: choice });
      setHold(result);
      setStatus('Hold created. Complete the demo form before the timer expires.');
      window.setTimeout(() => document.getElementById('firstName')?.focus(), 100);
    } catch (error) {
      holdOperationKeyRef.current = null;
      setStatus(`Hold failed: ${error instanceof Error ? error.message : 'The selected slot was taken.'}`);
    } finally {
      setBusy(false);
    }
  }

  async function submitBooking(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hold?.holdId || !hold.holdToken) return;
    if (!isOnline) {
      setStatus('A reservation cannot be confirmed while offline. Reconnect and search again.');
      return;
    }
    const form = new FormData(event.currentTarget);
    const idempotencyKey = confirmOperationKeyRef.current || makeIdempotencyKey('confirm');
    confirmOperationKeyRef.current = idempotencyKey;
    setBusy(true);
    setStatus('Confirming the demo booking transactionally...');
    try {
      const result = await confirmReservation({
        holdId: hold.holdId,
        holdToken: hold.holdToken,
        idempotencyKey,
        firstName: String(form.get('firstName') || ''),
        lastName: String(form.get('lastName') || ''),
        email: String(form.get('email') || ''),
        mobile: String(form.get('mobile') || ''),
        request: String(form.get('request') || '')
      });
      if (!result.ok || !result.reference || !result.manageToken) throw new Error(result.error || 'Confirmation failed');
      sessionStorage.setItem(`demoManage:${result.reference}`, result.manageToken);
      setConfirmed(result);
      confirmOperationKeyRef.current = null;
      setStatus('Demo reservation confirmed. No real table, email, or text was created.');
    } catch (error) {
      confirmOperationKeyRef.current = null;
      setStatus(`Confirmation failed: ${error instanceof Error ? error.message : 'Please search again.'}`);
    } finally {
      setBusy(false);
    }
  }

  async function submitNotify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isOnline) {
      setStatus('Notify cannot be added while offline. Reconnect and try again.');
      return;
    }
    const form = new FormData(event.currentTarget);
    setNotifyBusy(true);
    setStatus('Adding your synthetic Notify request to the iPad queue...');
    try {
      const result = await createNotifyRequest({
        date,
        time,
        partySize,
        section: section || 'either',
        guestLabel: String(form.get('notifyName') || 'Notify Guest'),
        contact: String(form.get('notifyContact') || ''),
        note: String(form.get('notifyNote') || '')
      });
      if (!result.ok || !result.notifyRequest) throw new Error(result.error || 'Notify request failed');
      setNotifyResult(result.notifyRequest);
      setStatus('Notify request added to the protected iPad queue. No live text was sent.');
    } catch (error) {
      setStatus(`Notify request failed: ${error instanceof Error ? error.message : 'Try again.'}`);
    } finally {
      setNotifyBusy(false);
    }
  }

  const showNotifyRequest = searched && !exactAvailable && !hold && !confirmed;

  return (
    <main className="booking-page">
      <header className="booking-topbar" aria-label="Reservation demo header">
        <a className="brand-mark" href="/" aria-label="Return to Guantonio homepage">
          Guantonio's
        </a>
        <nav className="booking-nav" aria-label="Reservation sections">
          <a href="#availability">Book</a>
          <a href="#details">Details</a>
          <a href="/manage">Manage</a>
        </nav>
        <a className="operator-link" href="/operator">
          iPad operator
        </a>
      </header>
      <section className="booking-hero" aria-labelledby="reservation-title">
        <div className="hero-copy">
          <p className="demo-tag">Synthetic demo only</p>
          <h1 id="reservation-title">Guantonio's Wood Fired</h1>
          <p className="venue-meta">Pizza · $ · Lodi · 600 W Lockeford St</p>
          <div className="venue-actions" aria-label="Venue quick facts">
            <span>4.9 demo rating</span>
            <span>Indoor and outdoor seating</span>
            <span>Tuesday through Saturday dinner</span>
          </div>
        </div>
        <div className="hero-card" aria-label="Selected search summary">
          <span>Searching for</span>
          <strong>
            {partySize} {partySize === 1 ? 'guest' : 'guests'} at {time}
          </strong>
          <p>
            {new Date(`${date}T12:00:00`).toLocaleDateString('en-US', {
              weekday: 'long',
              month: 'long',
              day: 'numeric'
            })}
          </p>
        </div>
      </section>
      {!isOnline && <p className="status-line" role="status">You are offline. Availability, holds, confirmations, and Notify are paused until the connection returns.</p>}
      <section className="booking-shell">
        <div className="booking-main">
          <form id="availability" className="search-card" onSubmit={runSearch} aria-label="Search demo reservations">
            <label>
              <span>Guests</span>
              <select value={partySize} onChange={(event) => setPartySize(Number(event.target.value))}>
                {Array.from({ length: 8 }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n} {n === 1 ? 'Guest' : 'Guests'}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Date</span>
              <input type="date" value={date} min={isoDateInLosAngeles(0)} max={isoDateInLosAngeles(30)} onChange={(event) => setDate(event.target.value)} />
            </label>
            <label>
              <span>Time</span>
              <select value={time} onChange={(event) => setTime(event.target.value)}>
                {['17:00', '17:30', '18:00', '18:30', '19:00', '19:30', '20:00', '20:30'].map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Seating</span>
              <select value={section} onChange={(event) => setSection(event.target.value)}>
                <option value="">Any</option>
                <option value="indoor">Indoor</option>
                <option value="outdoor">Outdoor</option>
              </select>
            </label>
            <button type="submit" disabled={busy || !isOnline}>
              {busy ? 'Searching...' : 'Search'}
            </button>
          </form>
          <div className="booking-tabs" aria-label="Venue navigation">
            <a href="#availability" aria-current="page">
              Reservations
            </a>
            <a href="#details">Need to Know</a>
            <a href="#location">Location</a>
          </div>
          <div className="date-ribbon" aria-label="Quick dates">
            {dates.map((d) => (
              <button key={d} className={d === date ? 'active' : ''} onClick={() => setDate(d)} type="button">
                <span>
                  {new Date(`${d}T12:00:00`).toLocaleDateString('en-US', {
                    weekday: 'short'
                  })}
                </span>
                <strong>{new Date(`${d}T12:00:00`).getDate()}</strong>
              </button>
            ))}
          </div>
          <p className="status-line" role="status">
            {status}
          </p>
          <section className="slot-list" aria-label="Available demo times">
            {slots.map((slot) => (
              <article className="slot-card" key={slot.slotId}>
                <div className="slot-time">
                  <strong>{slot.displayTime}</strong>
                  <span>{slot.exact ? 'Matches your search' : 'Nearby demo availability'}</span>
                </div>
                <div className="seat-options">
                  {slot.seating.map((seat) => (
                    <button key={`${slot.slotId}-${seat.section}`} aria-label={seat.label} type="button" onClick={() => startHold(slot, seat.section)} disabled={busy || !isOnline}>
                      <span>{seat.label}</span>
                      <small>{seat.section === 'indoor' ? 'Dining room' : 'Patio'}</small>
                    </button>
                  ))}
                </div>
              </article>
            ))}
          </section>
          {showNotifyRequest && !notifyResult && (
            <section className="notify-request-card" aria-labelledby="notify-request-title">
              <div>
                <p className="demo-tag">Notify demo</p>
                <h2 id="notify-request-title">Join the Notify list for this time</h2>
                <p>No exact table matched {time} for {partySize} {partySize === 1 ? 'guest' : 'guests'}. Add a synthetic request to demonstrate how the iPad host queue tracks interest in a matching table.</p>
              </div>
              <form onSubmit={submitNotify} className="guest-form notify-form">
                <div className="field-row">
                  <label htmlFor="notifyName">
                    Name
                    <input id="notifyName" name="notifyName" required defaultValue="Demo Notify Guest" autoComplete="name" />
                  </label>
                  <label htmlFor="notifyContact">
                    Mobile
                    <input id="notifyContact" name="notifyContact" required defaultValue="(209) 555-0198" autoComplete="tel" />
                  </label>
                </div>
                <label htmlFor="notifyNote">Optional note<textarea id="notifyNote" name="notifyNote" maxLength={180} defaultValue={`Requested ${time} ${section || 'either seating'}.`} /></label>
                <p className="demo-warning">Use sample contact details. This creates a protected iPad queue item only. It does not enroll you in SMS or send Notify follow-up texts.</p>
                <p>Invited SMS testers can review the separate <a href="/sms">SMS program and START opt-in instructions</a>. Texting setup is still pending.</p>
                <button type="submit" disabled={busy || notifyBusy || !isOnline}>{notifyBusy ? 'Adding...' : 'Add Notify request'}</button>
              </form>
            </section>
          )}
          {showNotifyRequest && notifyResult && (
            <section className="notify-confirmation-card" aria-labelledby="notify-confirmed-title">
              <p className="demo-tag">Notify queue</p>
              <h2 id="notify-confirmed-title">Notify request added</h2>
              <p>
                {notifyResult.guestLabel} is queued for {notifyResult.partySize} at {notifyResult.requestedTime} on {notifyResult.requestedDate}, {notifyResult.section || 'either seating'}.
              </p>
              <p>Request {notifyResult.id.slice(0, 8)} is now visible in the protected iPad operator Notify queue. No live text was sent.</p>
            </section>
          )}
          {hold && selected && !confirmed && (
            <section className="booking-dialog" aria-labelledby="booking-form-title">
              <div className="summary-box">
                <p>Held until {hold.expiresAt ? formatLocalTime(hold.expiresAt) : 'soon'}</p>
                <strong>
                  {selected.slot.displayTime}, {formatLocalDate(selected.slot.startsAt)}
                </strong>
                <span>
                  {partySize} guests · {selected.section} · table {hold.tableCode}
                </span>
              </div>
              <form onSubmit={submitBooking} className="guest-form">
                <h2 id="booking-form-title">Confirm demo reservation</h2>
                <p>This form demonstrates proposed fields. Entries are not retained as real guest records.</p>
                <div className="field-row">
                  <label htmlFor="firstName">
                    First name
                    <input id="firstName" name="firstName" required defaultValue="Demo" autoComplete="given-name" />
                  </label>
                  <label htmlFor="lastName">
                    Last name
                    <input id="lastName" name="lastName" required defaultValue="Guest" autoComplete="family-name" />
                  </label>
                </div>
                <label htmlFor="email">Email<input id="email" name="email" required type="email" defaultValue="demo@example.invalid" autoComplete="email" /></label>
                <label htmlFor="mobile">Mobile<input id="mobile" name="mobile" required defaultValue="(209) 555-0199" autoComplete="tel" /></label>
                <label htmlFor="request">Optional request<textarea id="request" name="request" maxLength={160} defaultValue="Demo note, not saved to a real guest profile." /></label>
                <p className="demo-warning">No real reservation, email, text message, payment, or Resy account action will happen. This form does not enroll you in SMS.</p>
                <p>Invited SMS testers can review the separate <a href="/sms">SMS program and START opt-in instructions</a>. Texting setup is still pending.</p>
                <button type="submit" disabled={busy || !isOnline}>{busy ? 'Confirming...' : 'Confirm demo reservation'}</button>
              </form>
            </section>
          )}
          {confirmed?.reference && <Confirmation result={confirmed} />}
          <section id="details" className="info-sections">
            <div>
              <h2>Need to Know</h2>
              <p>This is a synthetic pitch demo using sample Guantonio-style hours and table capacity. It does not create or replace a real restaurant reservation.</p>
              <p>
                <a href="/sms">SMS demo information, consent, and privacy</a>
              </p>
            </div>
            <div>
              <h2>About Guantonio's Wood Fired</h2>
              <p>Family owned, naturally leavened pizza, seasonal Northern California produce, and a warm Lodi dining room.</p>
            </div>
          </section>
        </div>
        <aside className="booking-aside" aria-label="Venue media and location">
          <div className="aside-photo">
            <img src="/assets/storefront-crop.png" alt="Guantonio storefront illustration" />
            <span>Guantonio's Wood Fired</span>
          </div>
          <div id="location" className="aside-map">
            <strong>600 W Lockeford St</strong>
            <span>Lodi, CA 95240</span>
          </div>
          <div className="aside-panel">
            <h2>Demo operations</h2>
            <p>Employees use the protected iPad view to check in, seat, finish, cancel, and reset synthetic bookings.</p>
            <a href="/operator">Protected demo operator view</a>
          </div>
        </aside>
      </section>
    </main>
  );
}

function Confirmation({ result }: { result: BookingResult }) {
  const manageHref = `/manage?ref=${encodeURIComponent(result.reference || '')}`;
  return (
    <section className="confirmation-card" aria-labelledby="confirmation-title">
      <h2 id="confirmation-title">Demo reservation confirmed</h2>
      <p className="reference">{result.reference}</p>
      <p>{result.startsAt ? `${formatLocalDate(result.startsAt)} at ${formatLocalTime(result.startsAt)}` : ''}</p>
      <p>
        {result.partySize} guests · {result.section}
      </p>
      <p>No real table, email, or text was created. The management key is stored only in this browser session.</p>
      <a href={manageHref}>View or change this demo reservation</a>
    </section>
  );
}

function ManagePage() {
  const params = new URLSearchParams(window.location.search);
  const initialRef = params.get('ref') || '';
  const [reference, setReference] = useState(initialRef);
  const [token, setToken] = useState(initialRef ? sessionStorage.getItem(`demoManage:${initialRef}`) || '' : '');
  const [reservation, setReservation] = useState<ReservationSummary | null>(null);
  const [date, setDate] = useState(nextBookableDate());
  const [time, setTime] = useState('19:00');
  const [partySize, setPartySize] = useState(2);
  const [section, setSection] = useState<SeatingSection>('indoor');
  const [status, setStatus] = useState('Enter the demo reference and management key.');
  const [busy, setBusy] = useState(false);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  async function load(event?: FormEvent) {
    event?.preventDefault();
    if (!isOnline) {
      setStatus('Reservation lookup is paused while offline. Reconnect and try again.');
      return;
    }
    setBusy(true);
    try {
      const result = await viewReservation({ reference, manageToken: token });
      if (!result.ok || !result.reservation) throw new Error(result.error || 'Not found');
      setReservation(result.reservation);
      setDate(localDateKey(result.reservation.startsAt));
      setTime(localTimeKey(result.reservation.startsAt));
      setPartySize(result.reservation.partySize);
      setSection(result.reservation.section);
      setStatus('Reservation loaded.');
    } catch (error) {
      setStatus(`Unable to load: ${error instanceof Error ? error.message : 'Check the reference and key.'}`);
    } finally {
      setBusy(false);
    }
  }

  async function change(event: FormEvent) {
    event.preventDefault();
    if (!isOnline) {
      setStatus('Reservation changes are paused while offline. Reconnect and try again.');
      return;
    }
    setBusy(true);
    try {
      const result = await changeReservation({
        reference,
        manageToken: token,
        date,
        time,
        partySize,
        section
      });
      if (!result.ok || !result.reservation) throw new Error(result.error || 'Change failed');
      setReservation(result.reservation);
      setStatus('Demo reservation changed and capacity reallocated.');
    } catch (error) {
      setStatus(`Change failed: ${error instanceof Error ? error.message : 'Selected slot unavailable.'}`);
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    if (!window.confirm('Cancel this synthetic demo reservation?')) return;
    if (!isOnline) {
      setStatus('Reservation cancellation is paused while offline. Reconnect and try again.');
      return;
    }
    setBusy(true);
    try {
      const result = await cancelReservation({ reference, manageToken: token });
      if (!result.ok || !result.reservation) throw new Error(result.error || 'Cancel failed');
      setReservation(result.reservation);
      setStatus('Demo reservation cancelled and capacity returned.');
    } catch (error) {
      setStatus(`Cancel failed: ${error instanceof Error ? error.message : 'Try again.'}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="manage-page">
      <a className="back-home" href="/reservations">
        Back to reservations
      </a>
      <section className="manage-card">
        <h1>Manage demo reservation</h1>
        <p>This route changes only synthetic pitch data.</p>
        {!isOnline && <p className="status-line" role="status">You are offline. Lookup and changes are paused until the connection returns.</p>}
        <form onSubmit={load} className="manage-form">
          <label>
            Reference
            <input value={reference} onChange={(e) => setReference(e.target.value.toUpperCase())} placeholder="DEMO-1234ABCD" required />
          </label>
          <label>
            Management key
            <input value={token} onChange={(e) => setToken(e.target.value)} placeholder="Private browser session key" required />
          </label>
          <button type="submit" disabled={busy || !isOnline}>
            {busy ? 'Loading...' : 'Load reservation'}
          </button>
        </form>
        <p role="status">{status}</p>
        {reservation && (
          <article className="reservation-detail">
            <h2>{reservation.reference}</h2>
            <p>
              {statusLabel(reservation.status)} · {reservation.partySize} guests · {reservation.section}
            </p>
            <p>
              {formatLocalDate(reservation.startsAt)} at {formatLocalTime(reservation.startsAt)}
            </p>
            <form onSubmit={change} className="change-form">
              <label>
                Date
                <input type="date" value={date} min={isoDateInLosAngeles(0)} max={isoDateInLosAngeles(30)} onChange={(e) => setDate(e.target.value)} />
              </label>
              <label>
                Time
                <select value={time} onChange={(e) => setTime(e.target.value)}>
                  {['17:00', '17:30', '18:00', '18:30', '19:00', '19:30', '20:00', '20:30'].map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              <label>
                Guests
                <select value={partySize} onChange={(e) => setPartySize(Number(e.target.value))}>
                  {Array.from({ length: 8 }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Seating
                <select value={section} onChange={(e) => setSection(e.target.value as SeatingSection)}>
                  <option value="indoor">Indoor</option>
                  <option value="outdoor">Outdoor</option>
                </select>
              </label>
              <button type="submit" disabled={busy || !isOnline || ['cancelled', 'no_show', 'completed'].includes(reservation.status)}>
                Change demo reservation
              </button>
            </form>
            <button className="danger" type="button" onClick={cancel} disabled={busy || !isOnline || ['cancelled', 'no_show', 'completed'].includes(reservation.status)}>
              Cancel demo reservation
            </button>
          </article>
        )}
      </section>
    </main>
  );
}

type OperatorRailSection = 'Book' | 'Floor' | 'Wait' | 'Guests' | 'Texts' | 'Reports';
type OperatorMode = 'floor' | 'timeline' | 'availability' | 'reports';
type QueueSortMode = 'time' | 'guest' | 'table' | 'party' | 'status' | 'recent';
type QueueArrivalFilter = 'Late' | 'Due now' | 'Here' | 'Unseated';
type QueueGuestSignalFilter = 'VIP' | 'Notes' | 'No mobile' | 'Replies';
type ConfirmableBookingStatus = 'completed' | 'cancelled' | 'no_show';
type PendingBookingAction = {
  reference: string;
  nextStatus: ConfirmableBookingStatus;
  guestLabel: string;
  partySize: number;
  startsAt: string;
  section: SeatingSection;
  tableLabel: string;
};
type FailedOperatorAction = {
  reference: string;
  nextStatus: string;
  tableCode?: string;
  guestLabel: string;
  tableLabel: string;
  actionLabel: string;
  retryLabel: string;
  detail: string;
  createdAt: number;
};
type DemoFeeReviewKind = 'late_cancel' | 'no_show';
type DemoFeeReview = {
  reference: string;
  kind: DemoFeeReviewKind;
  label: string;
  amountLabel: string;
  staffName: string;
  staffRole: string;
  approverName: string;
  createdAt: number;
};
type StationCheckReport = {
  checkedAt: number;
  checkedBy: string;
  acknowledgedAt?: number;
  acknowledgedBy?: string;
};
type StationReadinessRow = {
  key: string;
  label: string;
  value: string;
  detail: string;
  tone: 'ready' | 'warning' | 'offline';
};

const CLOSED_BOOKING_STATUSES = ['cancelled', 'no_show', 'completed'];
const QUEUE_SORT_OPTIONS: Array<{ label: string; value: QueueSortMode; detail: string }> = [
  { label: 'Time', value: 'time', detail: 'Service order' },
  { label: 'Guest', value: 'guest', detail: 'A to Z' },
  { label: 'Table', value: 'table', detail: 'Floor code' },
  { label: 'Party', value: 'party', detail: 'Largest first' },
  { label: 'Status', value: 'status', detail: 'Lifecycle' },
  { label: 'Updated', value: 'recent', detail: 'Newest action' }
];
const QUEUE_STATUS_SORT_ORDER: Record<string, number> = {
  confirmed: 10,
  checked_in: 20,
  seated: 30,
  completed: 40,
  no_show: 50,
  cancelled: 60
};
type SortableReservationSummary = ReservationSummary & { createdAt?: string | null; updatedAt?: string | null };

function compareQueueText(left: string, right: string) {
  return left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' });
}

function queueTimestamp(value?: string | null) {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function queueTableLabel(booking: ReservationSummary) {
  if (booking.tableCodes?.length) return booking.tableCodes.join('+');
  return booking.tableCode || 'zzz pending';
}

function queueGuestLabel(booking: ReservationSummary) {
  return booking.guestLabel || 'Demo Guest';
}

function compareQueueFallback(left: ReservationSummary, right: ReservationSummary) {
  return (
    queueTimestamp(left.startsAt) - queueTimestamp(right.startsAt) ||
    compareQueueText(queueGuestLabel(left), queueGuestLabel(right)) ||
    compareQueueText(left.reference, right.reference)
  );
}

function queueRecentTimestamp(booking: SortableReservationSummary) {
  return (
    queueTimestamp(booking.serviceStageUpdatedAt) ||
    queueTimestamp(booking.updatedAt) ||
    queueTimestamp(booking.createdAt) ||
    queueTimestamp(booking.startsAt)
  );
}

function compareQueueBookings(left: SortableReservationSummary, right: SortableReservationSummary, sortMode: QueueSortMode) {
  if (sortMode === 'guest') {
    return compareQueueText(queueGuestLabel(left), queueGuestLabel(right)) || compareQueueFallback(left, right);
  }
  if (sortMode === 'table') {
    return compareQueueText(queueTableLabel(left), queueTableLabel(right)) || compareQueueFallback(left, right);
  }
  if (sortMode === 'party') {
    return right.partySize - left.partySize || compareQueueFallback(left, right);
  }
  if (sortMode === 'status') {
    return (QUEUE_STATUS_SORT_ORDER[left.status] || 999) - (QUEUE_STATUS_SORT_ORDER[right.status] || 999) || compareQueueFallback(left, right);
  }
  if (sortMode === 'recent') {
    return queueRecentTimestamp(right) - queueRecentTimestamp(left) || compareQueueFallback(left, right);
  }
  return compareQueueFallback(left, right);
}

function sortBookingsForQueue(bookings: SortableReservationSummary[], sortMode: QueueSortMode) {
  return [...bookings].sort((left, right) => compareQueueBookings(left, right, sortMode));
}

function bookingActionTitle(status: ConfirmableBookingStatus) {
  if (status === 'cancelled') return 'Cancel this reservation?';
  if (status === 'no_show') return 'Mark this party no-show?';
  return 'Finish and close this table?';
}

function bookingActionCopy(status: ConfirmableBookingStatus) {
  if (status === 'cancelled') return 'Moves this party out of live service as a cancellation and keeps the cancellation visible in reports. Fee review is separate and demo-only; no card is charged and no SMS is sent.';
  if (status === 'no_show') return 'Marks the party as a no-show, releases its table capacity, and keeps it separate from ordinary cancellations in the queue and reports. Fee review is separate and demo-only; no card is charged and no SMS is sent.';
  return 'Marks service complete and moves the party to Done. Use this after the table is paid and ready to turn.';
}

function bookingActionConfirmLabel(status: ConfirmableBookingStatus) {
  if (status === 'cancelled') return 'Confirm cancel';
  if (status === 'no_show') return 'Confirm no-show';
  return 'Confirm finish';
}

function isDestructiveBookingAction(status: ConfirmableBookingStatus) {
  return status === 'cancelled' || status === 'no_show';
}

function feeReviewLabel(kind: DemoFeeReviewKind) {
  return kind === 'no_show' ? 'no-show' : 'late-cancel';
}

function feeReviewAmountLabel(kind: DemoFeeReviewKind) {
  return kind === 'no_show' ? '$35 demo no-show' : '$25 demo late-cancel';
}

function feeReviewToneForStatus(status: string, kind: DemoFeeReviewKind) {
  if (kind === 'no_show') {
    if (status === 'no_show') return 'Eligible after no-show';
    if (status === 'cancelled') return 'Use late-cancel instead';
    return 'Estimate before action';
  }
  if (status === 'cancelled') return 'Eligible after cancel';
  if (status === 'no_show') return 'Use no-show instead';
  return 'Estimate before action';
}

function operatorStatusActionLabel(status: string) {
  if (status === 'checked_in') return 'check in';
  if (status === 'seated') return 'seat';
  if (status === 'completed') return 'finish';
  if (status === 'cancelled') return 'cancel';
  if (status === 'no_show') return 'no-show';
  return statusLabel(status).toLowerCase();
}

function operatorStatusFailureTitle(status: string) {
  if (status === 'checked_in') return 'Check in failed';
  if (status === 'seated') return 'Seat failed';
  if (status === 'completed') return 'Finish failed';
  if (status === 'cancelled') return 'Cancel failed';
  if (status === 'no_show') return 'No-show failed';
  return `${statusLabel(status)} save failed`;
}

function operatorStatusRetryLabel(status: string) {
  return `Retry ${operatorStatusActionLabel(status)}`;
}

type AvailabilityMatrixRow = {
  slot: string;
  time: string;
  available: boolean;
  state: 'loading' | 'exact' | 'nearby_only' | 'sold_out' | 'closed' | 'error' | 'unknown';
  indoor: boolean;
  outdoor: boolean;
  sections: SeatingSection[];
  reason: string;
  covers: number;
  limit: number;
  pacingRule?: PacingRule | null;
};

const OPERATOR_TIME_SLOTS = ['5:00', '5:30', '6:00', '6:30', '7:00', '7:30', '8:00', '8:30', '9:00'];
const OPERATOR_TIME_SLOT_KEYS = OPERATOR_TIME_SLOTS.map((_, index) => `${String(17 + Math.floor(index / 2)).padStart(2, '0')}:${index % 2 === 0 ? '00' : '30'}`);
const DEFAULT_FLOOR_FOCUS_TIME = '19:30';

type ServiceStageOption = {
  value: ServiceStage;
  label: string;
  shortLabel: string;
  nextCopy: string;
};
const SERVICE_STAGE_OPTIONS: ServiceStageOption[] = [
  {
    value: 'not_started',
    label: 'Not started',
    shortLabel: 'Start',
    nextCopy: 'Order has not been started.'
  },
  {
    value: 'ordered',
    label: 'Ordered',
    shortLabel: 'Ordered',
    nextCopy: 'Order taken. Watch kitchen pacing.'
  },
  {
    value: 'fired',
    label: 'Fired',
    shortLabel: 'Fired',
    nextCopy: 'Food fired. Check course timing.'
  },
  {
    value: 'entrees',
    label: 'Entrees',
    shortLabel: 'Entrees',
    nextCopy: 'Entrees are on the table.'
  },
  {
    value: 'dessert',
    label: 'Dessert',
    shortLabel: 'Dessert',
    nextCopy: 'Dessert or final course is underway.'
  },
  {
    value: 'check_dropped',
    label: 'Check dropped',
    shortLabel: 'Check',
    nextCopy: 'Check is down. Prepare table turn.'
  },
  {
    value: 'paid',
    label: 'Paid',
    shortLabel: 'Paid',
    nextCopy: 'Payment complete. Table is ready to finish.'
  }
];

function serviceStageLabel(stage?: string | null) {
  return SERVICE_STAGE_OPTIONS.find((option) => option.value === stage)?.label || 'Not started';
}

function serviceStageShortLabel(stage?: string | null) {
  return SERVICE_STAGE_OPTIONS.find((option) => option.value === stage)?.shortLabel || 'Start';
}

function serviceStageCopy(stage?: string | null) {
  return SERVICE_STAGE_OPTIONS.find((option) => option.value === stage)?.nextCopy || 'Order has not been started.';
}

function nextServiceStage(stage?: string | null): ServiceStage | null {
  const currentIndex = Math.max(
    0,
    SERVICE_STAGE_OPTIONS.findIndex((option) => option.value === stage)
  );
  const next = SERVICE_STAGE_OPTIONS[currentIndex + 1];
  return next?.value || null;
}

function turnRiskForBooking(booking?: ReservationSummary | null): TurnRisk {
  if (!booking || booking.status !== 'seated') return 'not_seated';
  if (booking.turnRisk && booking.turnRisk !== 'not_seated') return booking.turnRisk;
  if (booking.serviceStage === 'paid') return 'ready_to_turn';
  const endTime = new Date(booking.endsAt).getTime();
  if (Number.isNaN(endTime)) return 'on_pace';
  const now = Date.now();
  if (now >= endTime) return 'over_turn';
  if (now >= endTime - 15 * 60 * 1000) return 'approaching_turn';
  return 'on_pace';
}


function textFromAuditDetail(event: OperatorAuditEvent, key: string) {
  const direct = (event as unknown as Record<string, unknown>)[key];
  if (typeof direct === 'string') return direct;
  const value = event.detail?.[key];
  return typeof value === 'string' ? value : '';
}

function numberFromAuditDetail(event: OperatorAuditEvent, key: string) {
  const direct = (event as unknown as Record<string, unknown>)[key];
  if (typeof direct === 'number') return direct;
  if (typeof direct === 'string') {
    const parsed = Number(direct);
    if (Number.isFinite(parsed)) return parsed;
  }
  const value = event.detail?.[key];
  return typeof value === 'number' ? value : null;
}

function auditStaffMeta(event: OperatorAuditEvent) {
  const staffName = auditStaffName(event) || event.actor || 'Operator';
  const staffRole = auditStaffRole(event);
  return `${staffName}${staffRole ? ` · ${staffRole}` : ''} · Saved audit · ${formatLocalTime(event.createdAt)}`;
}

function auditStaffName(event: OperatorAuditEvent) {
  return textFromAuditDetail(event, 'staffName') || textFromAuditDetail(event, 'actorName');
}

function auditStaffRole(event: OperatorAuditEvent) {
  return textFromAuditDetail(event, 'staffRole') || textFromAuditDetail(event, 'actorRole');
}

function booleanFromAuditDetail(event: OperatorAuditEvent, key: string) {
  const direct = (event as unknown as Record<string, unknown>)[key];
  if (typeof direct === 'boolean') return direct;
  if (typeof direct === 'string') return ['true', '1', 'yes', 'y'].includes(direct.toLowerCase());
  const value = event.detail?.[key];
  if (typeof value === 'boolean') return value;
  return typeof value === 'string' ? ['true', '1', 'yes', 'y'].includes(value.toLowerCase()) : false;
}

function isOperatorNoteAuditEvent(event: OperatorAuditEvent) {
  return ['operator_edit', 'operator_reservation_edit'].includes(event.action) && (booleanFromAuditDetail(event, 'operatorNoteChanged') || booleanFromAuditDetail(event, 'noteChanged'));
}

function auditNoteProvenanceMeta(event: OperatorAuditEvent) {
  const staffName = auditStaffName(event) || event.actor || 'Operator';
  const staffRole = auditStaffRole(event);
  return `${staffName}${staffRole ? ` · ${staffRole}` : ''} · ${formatLocalTime(event.createdAt)}`;
}

function auditActionTitle(event: OperatorAuditEvent) {
  if (event.action === 'operator_status') {
    const nextStatus = textFromAuditDetail(event, 'status');
    if (nextStatus === 'checked_in') return 'Checked in from this iPad';
    if (nextStatus === 'seated') return 'Seated from this iPad';
    if (nextStatus === 'completed') return 'Finished from this iPad';
    if (nextStatus === 'cancelled') return 'Cancelled from this iPad';
    if (nextStatus === 'no_show') return 'No-show marked from this iPad';
    return `${statusLabel(nextStatus || 'confirmed')} from this iPad`;
  }
  if (event.action === 'operator_service' || event.action === 'operator_service_stage') return `${serviceStageLabel(textFromAuditDetail(event, 'serviceStage') || 'not_started')} from this iPad`;
  if (event.action === 'operator_edit' || event.action === 'operator_reservation_edit') return 'Reservation edited from this iPad';
  if (event.action === 'operator_waitlist' || event.action === 'waitlist_seated') return textFromAuditDetail(event, 'op') === 'seat' || event.action === 'waitlist_seated' ? 'Waitlist seated from this iPad' : 'Waitlist updated from this iPad';
  if (event.action === 'operator_guest' || event.action === 'guest_profile_attached') return 'Guest profile attached from this iPad';
  if (event.action === 'guest_profile_updated') return 'Guest profile saved from this iPad';
  if (event.action === 'waitlist_created') return 'Waitlist added from this iPad';
  if (event.action === 'waitlist_status') return 'Waitlist updated from this iPad';
  if (event.action === 'operator_floor') return textFromAuditDetail(event, 'op') === 'clear' ? 'Table block cleared' : 'Table block saved';
  if (event.action === 'operator_pacing') return textFromAuditDetail(event, 'op') === 'clear' ? 'Pacing cap cleared' : 'Pacing cap saved';
  if (event.action === 'operator_notify') return 'Notify request updated';
  if (event.action === 'operator_shift_note') return 'Shift note saved';
  if (event.action === 'operator_message_preview') return 'Text preview saved';
  if (event.action === 'operator_guest_reply_preview') return 'Guest reply saved';
  if (event.action === 'operator_message_read') return 'Message thread opened';
  return event.action.replace(/_/g, ' ');
}

function isTextAuditEvent(event: OperatorAuditEvent) {
  return ['operator_message_preview', 'operator_guest_reply_preview', 'operator_message_read'].includes(event.action);
}

function textAuditTargetKey(event: OperatorAuditEvent) {
  return textFromAuditDetail(event, 'targetKey') || event.bookingReference || textFromAuditDetail(event, 'reference');
}

function textAuditSide(event: OperatorAuditEvent): 'operator' | 'guest' | 'system' {
  const side = textFromAuditDetail(event, 'side');
  if (side === 'guest' || event.action === 'operator_guest_reply_preview') return 'guest';
  if (side === 'operator' || event.action === 'operator_message_preview') return 'operator';
  return 'system';
}

function textAuditLabel(event: OperatorAuditEvent) {
  if (event.action === 'operator_message_read') return 'Read marker';
  return textFromAuditDetail(event, 'label') || (event.action === 'operator_guest_reply_preview' ? 'Guest reply' : 'Staff preview');
}

function auditActionTone(event: OperatorAuditEvent) {
  const status = textFromAuditDetail(event, 'status');
  if (status === 'cancelled' || status === 'no_show') return status;
  if (event.action === 'operator_status' || event.action === 'operator_service' || event.action === 'operator_service_stage') return 'service';
  if (event.action === 'operator_guest' || event.action === 'guest_profile_attached' || event.action === 'guest_profile_updated') return 'profile';
  if (event.action === 'operator_waitlist' || event.action === 'waitlist_seated' || event.action === 'waitlist_created' || event.action === 'waitlist_status') return 'wait';
  if (event.action === 'operator_floor') return 'table';
  if (event.action === 'operator_pacing') return 'pace';
  if (event.action === 'operator_shift_note') return 'note';
  if (isTextAuditEvent(event)) return 'note';
  return 'booking';
}

function auditActionDetail(event: OperatorAuditEvent) {
  const status = textFromAuditDetail(event, 'status');
  const tableCode = textFromAuditDetail(event, 'tableCode');
  const serviceStage = textFromAuditDetail(event, 'serviceStage');
  const partySize = numberFromAuditDetail(event, 'partySize');
  const section = textFromAuditDetail(event, 'section');
  if (event.action === 'operator_status') {
    if (status === 'seated' && tableCode) return `Saved ${event.bookingReference || 'party'} at table ${tableCode}.`;
    return `Saved ${event.bookingReference || 'party'} as ${statusLabel(status || 'confirmed')}.`;
  }
  if (event.action === 'operator_service' || event.action === 'operator_service_stage') return `Saved ${serviceStageLabel(serviceStage || 'not_started')} for ${event.bookingReference || 'selected party'}.`;
  if (event.action === 'operator_edit' || event.action === 'operator_reservation_edit') return `${partySize ? `${partySize} guests` : 'Party details'}${section ? ` · ${section}` : ''}${tableCode ? ` · table ${tableCode}` : ''}.`;
  if (event.action === 'operator_waitlist' || event.action === 'waitlist_seated') return tableCode ? `Waitlist handoff seated at ${tableCode}.` : 'Waitlist state saved.';
  if (event.action === 'operator_guest' || event.action === 'guest_profile_attached') return 'Guest profile linked to this booking.';
  if (event.action === 'guest_profile_updated') return 'Guest tags, preferences, or private note were saved.';
  if (event.action === 'waitlist_created' || event.action === 'waitlist_status') return 'Waitlist state saved.';
  if (event.action === 'operator_floor') return tableCode ? `Floor action saved for table ${tableCode}.` : 'Floor action saved.';
  if (event.action === 'operator_pacing') return 'Cover pacing action saved for the shift.';
  if (event.action === 'operator_notify') return 'Notify status saved for the shift.';
  if (event.action === 'operator_shift_note') return textFromAuditDetail(event, 'note') || 'Shift note saved for this service date.';
  if (event.action === 'operator_message_preview') return `${textAuditLabel(event)} prepared for ${textAuditTargetKey(event) || 'selected party'}.`;
  if (event.action === 'operator_guest_reply_preview') return `${textAuditLabel(event)} classified as ${textFromAuditDetail(event, 'triage') || 'guest reply'}.`;
  if (event.action === 'operator_message_read') return `Opened ${textAuditTargetKey(event) || 'selected party'} in Texts.`;
  return 'Saved by the protected operator workflow.';
}

function hasStaffAudit(event: OperatorAuditEvent) {
  return Boolean(auditStaffName(event));
}

function isSelectedBookingAuditEvent(event: OperatorAuditEvent) {
  return [
    'operator_status',
    'operator_service',
    'operator_service_stage',
    'operator_edit',
    'operator_reservation_edit',
    'operator_waitlist',
    'waitlist_seated',
    'operator_message_preview',
    'operator_guest_reply_preview',
    'operator_message_read'
  ].includes(event.action);
}

function auditSemanticKey(event: OperatorAuditEvent) {
  const detailKey = event.action === 'operator_status'
    ? textFromAuditDetail(event, 'status')
    : auditActionDetail(event);
  return [
    event.bookingReference || '',
    event.action,
    auditActionTitle(event),
    auditStaffName(event),
    auditStaffRole(event),
    textFromAuditDetail(event, 'status'),
    textFromAuditDetail(event, 'serviceStage'),
    textFromAuditDetail(event, 'op'),
    detailKey
  ].join('|');
}

function turnRiskLabel(risk?: string | null) {
  if (risk === 'ready_to_turn') return 'Ready to turn';
  if (risk === 'over_turn') return 'Over turn';
  if (risk === 'approaching_turn') return 'Approaching turn';
  if (risk === 'on_pace') return 'On pace';
  return 'Not seated';
}

type ArrivalStateKey = 'early' | 'due' | 'late' | 'arrived' | 'seated' | 'done' | 'cancelled' | 'no_show';

type ArrivalState = { key: ArrivalStateKey; label: string; detail: string };

type OperatorSyncState = 'idle' | 'refreshing' | 'saving' | 'error';
type OperatorBookSource = {
  tone: 'availability' | 'timeline' | 'floor' | 'manual' | 'notify';
  label: string;
  detail: string;
  targetTableCode?: string;
  targetDate?: string;
  targetTime?: string;
  targetPartySize?: number;
  targetSection?: SeatingSection;
  notifyRequestId?: string;
} | null;
type OperatorBookLock = {
  holdId: string;
  holdToken: string;
  expiresAt: string;
  tableCode?: string | null;
  slot: AvailabilitySlot;
  section: SeatingSection;
  source: OperatorBookSource;
  guestName: string;
  mobile: string;
  note: string;
  partySize: number;
  createdAt: number;
};
type StagedTextPreview = {
  id: string;
  targetKey: string;
  label: string;
  body: string;
  side?: 'operator' | 'guest';
  triage?: string;
  createdAt: number;
};

type OperatorActionLogEntry = {
  id: string;
  reference?: string;
  targetKey?: string;
  title: string;
  detail: string;
  meta: string;
  tone: string;
  createdAt: number;
};

type DemoStaffMember = {
  id: string;
  name: string;
  role: string;
  initials: string;
  canApprove?: boolean;
};

const DEMO_STAFF_ROSTER: DemoStaffMember[] = [
  { id: 'mia', name: 'Mia', role: 'Lead host', initials: 'MH' },
  { id: 'marco', name: 'Marco', role: 'Floor manager', initials: 'FM', canApprove: true },
  { id: 'sofia', name: 'Sofia', role: 'Patio host', initials: 'SH' },
  { id: 'andrea', name: 'Andrea', role: 'Dining room host', initials: 'AH' }
];

function formatSyncTime(value: number | null) {
  if (!value) return 'No successful sync yet';
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit'
  }).format(new Date(value));
}

function secondsUntil(value: string, nowMs = Date.now()) {
  const expiresAtMs = Date.parse(value);
  if (!Number.isFinite(expiresAtMs)) return 0;
  return Math.max(0, Math.ceil((expiresAtMs - nowMs) / 1000));
}

function formatCountdown(totalSeconds: number) {
  const minutes = Math.floor(Math.max(0, totalSeconds) / 60);
  const seconds = Math.max(0, totalSeconds) % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

function arrivalStateForBooking(booking?: ReservationSummary | null, nowMs = Date.now()): ArrivalState {
  if (!booking) return { key: 'due', label: 'Due', detail: 'No party selected' };
  if (booking.status === 'no_show')
    return {
      key: 'no_show',
      label: 'No-show',
      detail: 'Did not arrive for this service'
    };
  if (booking.status === 'cancelled') return { key: 'cancelled', label: 'Cancelled', detail: 'Inactive party' };
  if (booking.status === 'completed') return { key: 'done', label: 'Done', detail: 'Finished for this service' };
  if (booking.status === 'seated')
    return {
      key: 'seated',
      label: 'Seated',
      detail: `${serviceStageShortLabel(booking.serviceStage)} · ${turnRiskLabel(turnRiskForBooking(booking))}`
    };
  if (booking.status === 'checked_in') return { key: 'arrived', label: 'Here', detail: 'Checked in, seat next' };
  const startsAtMs = new Date(booking.startsAt).getTime();
  if (!Number.isFinite(startsAtMs) || !Number.isFinite(nowMs)) return { key: 'due', label: 'Due', detail: 'Arrival pending' };
  const deltaMinutes = Math.round((startsAtMs - nowMs) / 60000);
  if (deltaMinutes < -10)
    return {
      key: 'late',
      label: 'Late',
      detail: `${Math.abs(deltaMinutes)} min late`
    };
  if (deltaMinutes <= 10)
    return {
      key: 'due',
      label: 'Due now',
      detail: deltaMinutes >= 0 ? (deltaMinutes === 0 ? 'At this slot' : `${deltaMinutes} min out`) : `${Math.abs(deltaMinutes)} min late`
    };
  return { key: 'early', label: 'Early', detail: `${deltaMinutes} min out` };
}

type WaitQuoteKey = 'on_quote' | 'due_soon' | 'over_quote' | 'notified' | 'closed';
type WaitQuoteState = {
  key: WaitQuoteKey;
  label: string;
  detail: string;
  elapsedMinutes: number;
  remainingMinutes: number;
};

function waitQuoteState(entry: WaitlistEntry, nowMs = Date.now()): WaitQuoteState {
  const elapsedMinutes = Math.max(0, Math.floor((nowMs - new Date(entry.createdAt).getTime()) / 60000));
  const remainingMinutes = Math.max(-240, Math.round(entry.quotedWaitMinutes - elapsedMinutes));
  if (!['waiting', 'notified'].includes(entry.status)) {
    return {
      key: 'closed',
      label: statusLabel(entry.status),
      detail: `${elapsedMinutes} min waiting`,
      elapsedMinutes,
      remainingMinutes
    };
  }
  if (remainingMinutes <= 0) {
    return {
      key: 'over_quote',
      label: 'Over quote',
      detail: `${elapsedMinutes} min waiting · ${Math.abs(remainingMinutes)} min over`,
      elapsedMinutes,
      remainingMinutes
    };
  }
  if (remainingMinutes <= 5) {
    return {
      key: 'due_soon',
      label: 'Due soon',
      detail: `${elapsedMinutes} min waiting · ${remainingMinutes} min left`,
      elapsedMinutes,
      remainingMinutes
    };
  }
  if (entry.status === 'notified') {
    return {
      key: 'notified',
      label: 'Notified',
      detail: `${elapsedMinutes} min waiting · ${remainingMinutes} min left`,
      elapsedMinutes,
      remainingMinutes
    };
  }
  return {
    key: 'on_quote',
    label: 'On quote',
    detail: `${elapsedMinutes} min waiting · ${remainingMinutes} min left`,
    elapsedMinutes,
    remainingMinutes
  };
}

function waitQuotePriority(key: WaitQuoteKey) {
  if (key === 'over_quote') return 0;
  if (key === 'due_soon') return 1;
  if (key === 'notified') return 2;
  if (key === 'on_quote') return 3;
  return 4;
}

type GuestReliabilityRecord = Pick<GuestProfile, 'noShowCount' | 'cancelledCount' | 'lastNoShowAt' | 'lastCancelledAt'> | Pick<ReservationSummary, 'noShowCount' | 'cancelledCount' | 'lastNoShowAt' | 'lastCancelledAt'>;
type GuestReliabilitySummary = {
  key: 'clear' | 'caution' | 'watch';
  label: string;
  shortLabel: string;
  detail: string;
  noShowCount: number;
  cancelledCount: number;
};

function pluralizeCount(count: number, singular: string, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function guestReliabilitySummary(record?: GuestReliabilityRecord | null): GuestReliabilitySummary {
  const noShowCount = record?.noShowCount || 0;
  const cancelledCount = record?.cancelledCount || 0;
  if (noShowCount > 0) {
    const lastCopy = record?.lastNoShowAt ? `Last no-show ${formatLocalTime(record.lastNoShowAt)}.` : 'No-show history attached.';
    const cancellationCopy = cancelledCount > 0 ? ` Also ${pluralizeCount(cancelledCount, 'cancellation')}.` : '';
    const label = cancelledCount > 0 ? `${pluralizeCount(noShowCount, 'no-show')} · ${pluralizeCount(cancelledCount, 'cancellation')}` : `${pluralizeCount(noShowCount, 'no-show')} on file`;
    return {
      key: 'watch',
      label,
      shortLabel: pluralizeCount(noShowCount, 'no-show'),
      detail: `${lastCopy}${cancellationCopy} Review arrival expectations before seating.`,
      noShowCount,
      cancelledCount
    };
  }
  if (cancelledCount > 0) {
    const lastCopy = record?.lastCancelledAt ? `Last cancellation ${formatLocalTime(record.lastCancelledAt)}.` : 'Cancellation history attached.';
    return {
      key: 'caution',
      label: `${pluralizeCount(cancelledCount, 'cancellation')} on file`,
      shortLabel: pluralizeCount(cancelledCount, 'cancellation'),
      detail: `${lastCopy} Confirm plans if the book is tight.`,
      noShowCount,
      cancelledCount
    };
  }
  return {
    key: 'clear',
    label: 'Clean reliability history',
    shortLabel: 'Reliable',
    detail: 'No cancellations or no-shows attached to this guest profile.',
    noShowCount,
    cancelledCount
  };
}

const DEFAULT_BOOK_GUEST_NAME = 'Operator Guest';
const DEFAULT_BOOK_GUEST_MOBILE = '(209) 555-0100';

function phoneDigits(value = '') {
  return value.replace(/\D/g, '');
}

function lastTenPhoneDigits(value = '') {
  const digits = phoneDigits(value);
  return digits.length >= 10 ? digits.slice(-10) : '';
}

function normalizeGuestMatchName(value = '') {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function profileContactMatches(input: string, stored = '') {
  const inputLastTen = lastTenPhoneDigits(input);
  const storedLastTen = lastTenPhoneDigits(stored);
  return Boolean(inputLastTen && storedLastTen && inputLastTen === storedLastTen);
}

function mergeProfileLists(...lists: Array<Array<string | undefined> | undefined>) {
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const list of lists) {
    for (const item of list || []) {
      const value = (item || '').trim();
      if (!value) continue;
      const key = value.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(value);
      if (merged.length >= 8) return merged;
    }
  }
  return merged;
}

function floorGuestName(booking?: ReservationSummary | null) {
  const name = (booking?.guestLabel || 'Demo Guest').trim();
  const parts = name.split(/\s+/).filter(Boolean);
  return parts.length > 2 ? parts.slice(0, 2).join(' ') : name;
}

function dateKeyFromTimestamp(value: string) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date(value));
}

function localTimeKeyFromTimestamp(value: string) {
  return new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'America/Los_Angeles'
  }).format(new Date(value));
}

function timeKeyToMinutes(value: string) {
  const [hours, minutes] = value.split(':').map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return 0;
  return hours * 60 + minutes;
}

function rangeOverlapsSlot(startsAt: string, endsAt: string, slotTime: string, slotMinutes = 30) {
  const start = timeKeyToMinutes(localTimeKeyFromTimestamp(startsAt));
  const end = timeKeyToMinutes(localTimeKeyFromTimestamp(endsAt));
  const slotStart = timeKeyToMinutes(slotTime);
  const slotEnd = slotStart + slotMinutes;
  return start < slotEnd && end > slotStart;
}

function dateFromDateKey(dateKey: string) {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
}

function addDaysToDateKey(dateKey: string, days: number) {
  const date = dateFromDateKey(dateKey);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function serviceDateLabel(dateKey: string) {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  }).format(dateFromDateKey(dateKey));
}

function OperatorPage() {
  const defaultServiceDate = nextBookableDate();
  const [token, setToken] = useState(sessionStorage.getItem('demoOperatorToken') || '');
  const [state, setState] = useState<OperatorState | null>(null);
  const [smsReadiness, setSmsReadiness] = useState<SmsReadiness | null>(null);
  const [status, setStatus] = useState('Enter the protected demo operator passcode.');
  const [busy, setBusy] = useState(false);
  const [selectedServiceDate, setSelectedServiceDate] = useState(defaultServiceDate);
  const [selectedReference, setSelectedReference] = useState<string | null>(null);
  const [selectedTableCode, setSelectedTableCode] = useState<string | null>(null);
  const [movingReference, setMovingReference] = useState<string | null>(null);
  const [movingBookingSnapshot, setMovingBookingSnapshot] = useState<ReservationSummary | null>(null);
  const [dragTargetTable, setDragTargetTable] = useState<string | null>(null);
  const [operatorMode, setOperatorMode] = useState<OperatorMode>('floor');
  const [floorAction, setFloorAction] = useState<'seat' | 'block' | 'combine'>('seat');
  const [floorFocusTime, setFloorFocusTime] = useState(DEFAULT_FLOOR_FOCUS_TIME);
  const [operatorNowMs, setOperatorNowMs] = useState(() => Date.now());
  const [tableBlockReason, setTableBlockReason] = useState('Blocked from the iPad floor.');
  const [tableBlockStartTime, setTableBlockStartTime] = useState(DEFAULT_FLOOR_FOCUS_TIME);
  const [tableBlockEndTime, setTableBlockEndTime] = useState('20:00');
  const [blockBusy, setBlockBusy] = useState(false);
  const [activeRail, setActiveRail] = useState<OperatorRailSection>('Floor');
  const [queueFilter, setQueueFilter] = useState('All');
  const [arrivalFilter, setArrivalFilter] = useState<QueueArrivalFilter | null>(null);
  const [guestSignalFilter, setGuestSignalFilter] = useState<QueueGuestSignalFilter | null>(null);
  const [partySizeFilter, setPartySizeFilter] = useState<number | '7+' | null>(null);
  const [queueSearch, setQueueSearch] = useState('');
  const [queueSort, setQueueSort] = useState<QueueSortMode>('time');
  const [bookDate, setBookDate] = useState(defaultServiceDate);
  const [bookTime, setBookTime] = useState('19:30');
  const [bookPartySize, setBookPartySize] = useState(2);
  const [bookSection, setBookSection] = useState<SeatingSection | 'either'>('indoor');
  const [bookGuestName, setBookGuestName] = useState(DEFAULT_BOOK_GUEST_NAME);
  const [bookMobile, setBookMobile] = useState(DEFAULT_BOOK_GUEST_MOBILE);
  const [bookNote, setBookNote] = useState('Booked from the operator iPad demo.');
  const [bookSlots, setBookSlots] = useState<AvailabilitySlot[]>([]);
  const [bookStatus, setBookStatus] = useState('Search live demo availability before booking from the iPad.');
  const [bookSource, setBookSource] = useState<OperatorBookSource>(null);
  const [operatorBookLock, setOperatorBookLock] = useState<OperatorBookLock | null>(null);
  const [bookHoldNowMs, setBookHoldNowMs] = useState(() => Date.now());
  const [bookBusy, setBookBusy] = useState(false);
  const operatorHoldOperationKeyRef = useRef<string | null>(null);
  const operatorConfirmOperationKeyRef = useRef<string | null>(null);
  const [availabilityRows, setAvailabilityRows] = useState<AvailabilityMatrixRow[]>([]);
  const [availabilityBusy, setAvailabilityBusy] = useState(false);
  const [availabilityStatus, setAvailabilityStatus] = useState('Live availability will refresh after the operator view loads.');
  const availabilityGenerationRef = useRef(0);
  const [pacingSlotTime, setPacingSlotTime] = useState('19:30');
  const [pacingMaxCovers, setPacingMaxCovers] = useState(10);
  const [pacingReason, setPacingReason] = useState('Slow the host stand.');
  const [pacingBusy, setPacingBusy] = useState(false);
  const [selectedWaitlistId, setSelectedWaitlistId] = useState<string | null>(null);
  const [waitGuestName, setWaitGuestName] = useState('Walk-in Guest');
  const [waitContact, setWaitContact] = useState('(209) 555-0101');
  const [waitDate, setWaitDate] = useState(defaultServiceDate);
  const [waitTime, setWaitTime] = useState('19:30');
  const [waitPartySize, setWaitPartySize] = useState(2);
  const [waitSection, setWaitSection] = useState<SeatingSection | 'either'>('either');
  const [waitQuote, setWaitQuote] = useState(25);
  const [waitNote, setWaitNote] = useState('Walk-in from the host stand.');
  const [waitBusy, setWaitBusy] = useState(false);
  const [shiftNoteDraft, setShiftNoteDraft] = useState('86 list tonight. Patio heater is touchy.');
  const [shiftNoteBusy, setShiftNoteBusy] = useState(false);
  const [notifyBusy, setNotifyBusy] = useState(false);
  const [selectedGuestProfileId, setSelectedGuestProfileId] = useState<string | null>(null);
  const [profileNameDraft, setProfileNameDraft] = useState('');
  const [profileContactDraft, setProfileContactDraft] = useState('');
  const [profileTagsDraft, setProfileTagsDraft] = useState('');
  const [profilePreferencesDraft, setProfilePreferencesDraft] = useState('');
  const [profileNoteDraft, setProfileNoteDraft] = useState('');
  const [profileBusy, setProfileBusy] = useState(false);
  const [textDraft, setTextDraft] = useState('');
  const [textDraftLabel, setTextDraftLabel] = useState('Manual reply');
  const [textThreadBusy, setTextThreadBusy] = useState(false);
  const [stagedTextPreviews, setStagedTextPreviews] = useState<StagedTextPreview[]>([]);
  const [readTextTargetKeys, setReadTextTargetKeys] = useState<string[]>([]);
  const [operatorActionLog, setOperatorActionLog] = useState<OperatorActionLogEntry[]>([]);
  const [serviceBusy, setServiceBusy] = useState(false);
  const [detailBusy, setDetailBusy] = useState(false);
  const [detailDraftForReference, setDetailDraftForReference] = useState<string | null>(null);
  const [detailDate, setDetailDate] = useState(defaultServiceDate);
  const [detailTime, setDetailTime] = useState(DEFAULT_FLOOR_FOCUS_TIME);
  const [detailPartySize, setDetailPartySize] = useState(2);
  const [detailSection, setDetailSection] = useState<SeatingSection>('indoor');
  const [detailGuestName, setDetailGuestName] = useState('Demo Guest');
  const [detailContact, setDetailContact] = useState('');
  const [detailNote, setDetailNote] = useState('');
  const [profileDraftForId, setProfileDraftForId] = useState<string | null>(null);
  const [lastSyncAtMs, setLastSyncAtMs] = useState<number | null>(null);
  const [syncState, setSyncState] = useState<OperatorSyncState>('idle');
  const [syncMessage, setSyncMessage] = useState('No successful sync yet.');
  const [isOnline, setIsOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [pendingBookingAction, setPendingBookingAction] = useState<PendingBookingAction | null>(null);
  const [failedOperatorAction, setFailedOperatorAction] = useState<FailedOperatorAction | null>(null);
  const [demoFeeReview, setDemoFeeReview] = useState<DemoFeeReview | null>(null);
  const [stationCheck, setStationCheck] = useState<StationCheckReport | null>(null);
  const [managerApprovalPin, setManagerApprovalPin] = useState('');
  const [managerApprovalToken, setManagerApprovalToken] = useState('');
  const [managerApproved, setManagerApproved] = useState(false);
  const [managerApprovalStatus, setManagerApprovalStatus] = useState('Manager approval locked for table blocks, pacing caps, cancellations, no-shows, and station setup.');
  const [activeStaffId, setActiveStaffId] = useState(DEMO_STAFF_ROSTER[0].id);
  const [managerApproverId, setManagerApproverId] = useState<string | null>(null);
  const quietRefreshInFlightRef = useRef(false);
  const activeStaff = DEMO_STAFF_ROSTER.find((staff) => staff.id === activeStaffId) || DEMO_STAFF_ROSTER[0];
  const managerApprover = managerApproverId ? DEMO_STAFF_ROSTER.find((staff) => staff.id === managerApproverId) || null : null;
  const stationRows: StationReadinessRow[] = [
    {
      key: 'ipad',
      label: 'iPad connection',
      value: isOnline ? 'Online' : 'Offline',
      detail: isOnline ? 'Protected reservation book can sync from this device.' : 'Reconnect before relying on the floor or queue.',
      tone: isOnline ? 'ready' : 'offline'
    },
    {
      key: 'printer',
      label: 'Host printer',
      value: 'Not paired',
      detail: 'No real check, host, or kitchen chit is printed in this demo build.',
      tone: 'warning'
    },
    {
      key: 'chits',
      label: 'Check chits',
      value: 'Preview only',
      detail: 'Use the iPad floor and verbal handoff until a printer integration exists.',
      tone: 'warning'
    },
    {
      key: 'reader',
      label: 'Card reader',
      value: 'No terminal',
      detail: 'Payments and deposits are out of scope for the synthetic reservation demo.',
      tone: 'warning'
    },
    {
      key: 'cache',
      label: 'Offline cache',
      value: isOnline ? 'Live only' : 'Disconnected',
      detail: isOnline ? 'Keep the iPad online for live table and queue changes.' : 'Offline edits are not queued for later sync.',
      tone: isOnline ? 'warning' : 'offline'
    },
    {
      key: 'permissions',
      label: 'Staff permissions',
      value: managerApproved ? 'Manager approved' : 'Host mode',
      detail: managerApproved ? `${managerApprover?.name || activeStaff.name} unlocked protected actions.` : 'Manager approval is required for sensitive station handoff.',
      tone: managerApproved ? 'ready' : 'warning'
    }
  ];
  const stationIssueCount = stationRows.filter((row) => row.tone !== 'ready').length;
  const stationRecheckNeeded = Boolean(stationCheck?.acknowledgedAt && !isOnline);
  const stationStatusLabel = !stationCheck ? 'Not checked' : stationRecheckNeeded ? 'Recheck needed' : stationCheck.acknowledgedAt ? 'Acknowledged' : stationIssueCount ? 'Needs review' : 'Ready';
  const stationStatusDetail = !stationCheck
    ? 'Run a local station check before service.'
    : stationRecheckNeeded
      ? `The iPad went offline after ${stationCheck.acknowledgedBy} acknowledged station setup. Reconnect and run station check again.`
      : stationCheck.acknowledgedAt
        ? `Acknowledged by ${stationCheck.acknowledgedBy} at ${formatSyncTime(stationCheck.acknowledgedAt)}.`
        : `Checked by ${stationCheck.checkedBy} at ${formatSyncTime(stationCheck.checkedAt)}. ${stationIssueCount} setup items need review.`;

  function showPrimaryQueue(label: string) {
    setQueueFilter(label);
    setArrivalFilter(null);
    setGuestSignalFilter(null);
  }

  function selectQueueTab(label: string) {
    setQueueFilter(label);
    if (label === 'Notify' || label === 'Waitlist') {
      setArrivalFilter(null);
      setGuestSignalFilter(null);
    }
  }

  function showArrivalQueue(label: QueueArrivalFilter) {
    setQueueFilter('All');
    setArrivalFilter(label);
    setGuestSignalFilter(null);
  }

  function toggleArrivalFacet(label: QueueArrivalFilter) {
    if (queueFilter === 'Notify' || queueFilter === 'Waitlist') setQueueFilter('All');
    setArrivalFilter((current) => (current === label ? null : label));
  }

  function toggleGuestSignalFacet(label: QueueGuestSignalFilter) {
    if (queueFilter === 'Notify' || queueFilter === 'Waitlist') setQueueFilter('All');
    setGuestSignalFilter((current) => (current === label ? null : label));
  }

  function clearQueueFacets() {
    setQueueFilter('All');
    setArrivalFilter(null);
    setGuestSignalFilter(null);
  }

  function recordOperatorAction(input: Omit<OperatorActionLogEntry, 'id' | 'createdAt' | 'meta'> & { meta?: string }) {
    const createdAt = Date.now();
    setOperatorActionLog((current) =>
      [
        {
          id: `operator_action_${createdAt}_${current.length}`,
          createdAt,
          meta: input.meta || `${activeStaff.name} · ${activeStaff.role} · This iPad session · ${formatSyncTime(createdAt)}`,
          reference: input.reference,
          targetKey: input.targetKey,
          title: input.title,
          detail: input.detail,
          tone: input.tone
        },
        ...current
      ].slice(0, 18)
    );
  }

  function currentOperatorActor(): OperatorActorPayload {
    return {
      id: activeStaff.id,
      name: activeStaff.name,
      role: activeStaff.role,
      initials: activeStaff.initials,
      canApprove: Boolean(activeStaff.canApprove),
      managerApprovedBy: managerApproved ? managerApprover?.name : undefined,
      managerApproved,
      managerApproverId: managerApproved ? managerApprover?.id : undefined,
      managerApproverName: managerApproved ? managerApprover?.name : undefined,
      managerApproverRole: managerApproved ? managerApprover?.role : undefined
    };
  }

  function switchActiveStaff(nextStaffId: string) {
    const nextStaff = DEMO_STAFF_ROSTER.find((staff) => staff.id === nextStaffId) || DEMO_STAFF_ROSTER[0];
    if (nextStaff.id !== activeStaff.id && managerApproved) lockManagerApproval();
    setActiveStaffId(nextStaff.id);
    setStatus(`Active iPad staff changed to ${nextStaff.name}, ${nextStaff.role}.`);
  }

  function markSyncSaving(message: string) {
    setSyncState('saving');
    setSyncMessage(message);
  }

  function isRetryableOperatorMutation(error: unknown) {
    const message = error instanceof Error ? error.message.toLowerCase() : '';
    return ['not_found', 'deadlock', 'timeout', 'failed to fetch', 'network', 'connection'].some((value) => message.includes(value));
  }

  async function waitForOperatorMutationRetry(attempt: number) {
    await new Promise((resolve) => window.setTimeout(resolve, 220 * (attempt + 1)));
  }

  async function waitForConfirmedBookingInOperatorBook(reference: string) {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      try {
        const next = await operatorList(token);
        if (!next.ok) throw new Error(next.error || 'Operator book unavailable');
        if ((next.bookings || []).some((booking) => booking.reference === reference)) return true;
      } catch (error) {
        if (!isRetryableOperatorMutation(error) && attempt >= 2) return false;
      }
      await waitForOperatorMutationRetry(Math.min(attempt, 4));
    }
    return false;
  }

  async function assignConfirmedBookingTable(reference: string, tableCode: string) {
    await waitForConfirmedBookingInOperatorBook(reference);
    let lastError: unknown = null;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      try {
        const assignment = await operatorStatus(token, reference, 'confirmed', tableCode, currentOperatorActor());
        if (!assignment.ok) throw new Error(assignment.error || 'Table assignment failed');
        return assignment;
      } catch (error) {
        lastError = error;
        if (!isRetryableOperatorMutation(error) || attempt === 5) break;
        await waitForOperatorMutationRetry(attempt);
      }
    }
    throw lastError instanceof Error ? lastError : new Error('Table assignment failed');
  }

  async function approveManagerAction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const approvalStaff = DEMO_STAFF_ROSTER.find((staff) => staff.canApprove && staff.id !== activeStaff.id) || null;
    if (managerApprovalPin && approvalStaff) {
      const actor: OperatorActorPayload = {
        id: activeStaff.id,
        name: activeStaff.name,
        role: activeStaff.role,
        initials: activeStaff.initials,
        canApprove: Boolean(activeStaff.canApprove),
        managerApproved: true,
        managerApproverId: approvalStaff.id,
        managerApproverName: approvalStaff.name,
        managerApproverRole: approvalStaff.role,
        managerApprovedBy: approvalStaff.name
      };
      try {
        await authorizeManager(token, actor, managerApprovalPin);
      } catch {
        setManagerApproved(false);
        setManagerApprovalToken('');
        setManagerApproverId(null);
        setManagerApprovalStatus('Approval failed. Enter the separate manager approval token and use a different approving manager.');
        setStatus('Manager approval failed. Sensitive actions remain locked.');
        return;
      }
      setManagerApproved(true);
      setManagerApprovalToken(managerApprovalPin);
      setManagerApproverId(approvalStaff.id);
      setManagerApprovalPin('');
      setManagerApprovalStatus(`Manager approval active for this iPad session by ${approvalStaff.name}.`);
      setStatus(`Manager approval active for sensitive operator actions by ${approvalStaff.name}.`);
      return;
    }
    setManagerApproved(false);
    setManagerApprovalToken('');
    setManagerApproverId(null);
    setManagerApprovalStatus(approvalStaff ? 'Approval failed. Enter the separate manager approval token.' : 'A different manager must approve this iPad session.');
    setStatus('Manager approval failed. Sensitive actions remain locked.');
  }

  function lockManagerApproval() {
    setManagerApproved(false);
    setManagerApprovalToken('');
    setManagerApproverId(null);
    setManagerApprovalPin('');
    setManagerApprovalStatus('Manager approval locked for table blocks, pacing caps, cancellations, no-shows, and station setup.');
    setStatus('Manager approval locked.');
  }

  function runStationCheck() {
    const checkedAt = Date.now();
    setStationCheck({
      checkedAt,
      checkedBy: activeStaff.name
    });
    recordOperatorAction({
      targetKey: 'station-readiness',
      title: 'Station check run',
      detail: `${activeStaff.name} checked iPad connection, host printer, check chits, card reader, offline cache, and staff permissions.`,
      tone: isOnline ? 'attention' : 'error'
    });
    setStatus(isOnline ? 'Station check complete. Review printer, check chit, and card reader readiness before service.' : 'Station check found the iPad offline. Reconnect before service.');
  }

  function acknowledgeStationSetup() {
    if (requireManagerApproval('acknowledging station setup')) return;
    const now = Date.now();
    const approverName = managerApprover?.name || activeStaff.name;
    setStationCheck({
      checkedAt: stationCheck?.checkedAt || now,
      checkedBy: stationCheck?.checkedBy || activeStaff.name,
      acknowledgedAt: now,
      acknowledgedBy: approverName
    });
    recordOperatorAction({
      targetKey: 'station-readiness',
      title: 'Station setup acknowledged',
      detail: `${approverName} acknowledged demo printer, check chit, card reader, and offline-cache limitations for this iPad station.`,
      tone: 'service'
    });
    setStatus(`Station setup acknowledged by ${approverName}. No printer, card reader, or payment terminal was paired.`);
  }

  function requireManagerApproval(action: string) {
    if (managerApproved && managerApprovalToken) return false;
    const message = `Manager approval required before ${action}.`;
    setManagerApprovalStatus(message);
    setStatus(message);
    return true;
  }

  function managerApprovalTokenForRequest() {
    return managerApproved && managerApprovalToken ? managerApprovalToken : undefined;
  }

  async function managerApprovalGrantFor(operation: string, payload: Record<string, unknown>): Promise<ManagerApprovalGrant | undefined> {
    if (!managerApproved || !managerApprovalToken) return undefined;
    const result = await authorizeManager(token, currentOperatorActor(), managerApprovalToken, { operation, payload });
    if (!result.ok || !result.grant) throw new Error(result.error || 'Manager approval grant unavailable');
    return result.grant;
  }

  function blockOfflineMutation(action: string) {
    if (isOnline) return false;
    const message = `Cannot ${action} while this iPad is offline. Reconnect before saving changes.`;
    setSyncState('error');
    setSyncMessage(message);
    setStatus(message);
    return true;
  }

  function operatorFeedIssueSummary(issues: OperatorState['feedIssues'] = []) {
    if (!issues.length) return '';
    const labels = issues.map((issue) => issue.label);
    if (labels.length === 1) return `${labels[0]} unavailable`;
    if (labels.length === 2) return `${labels[0]} and ${labels[1]} unavailable`;
    return `${labels.slice(0, -1).join(', ')}, and ${labels[labels.length - 1]} unavailable`;
  }

  async function load(event?: FormEvent, loadedStatus = 'Service book synced.', syncMessageText = 'Refreshing live service data.', syncPhase: Extract<OperatorSyncState, 'refreshing' | 'saving'> = 'refreshing', expectedReference?: string) {
    event?.preventDefault();
    setBusy(true);
    setSyncState(syncPhase);
    setSyncMessage(syncMessageText);
    try {
      let result: OperatorState | null = null;
      let lastError: unknown = null;
      let expectedReferenceVisible = !expectedReference;
      const maxAttempts = expectedReference ? 6 : 3;
      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        try {
          const next = await operatorList(token);
          if (!next.ok) throw new Error(next.error || 'Unauthorized');
          result = next;
          if (!expectedReference || (next.bookings || []).some((booking) => booking.reference === expectedReference)) {
            expectedReferenceVisible = true;
            break;
          }
          if (attempt < maxAttempts - 1) {
            await new Promise((resolve) => window.setTimeout(resolve, 180 * (attempt + 1)));
            continue;
          }
        } catch (error) {
          lastError = error;
          const message = error instanceof Error ? error.message.toLowerCase() : '';
          const retryableLoadFailure = ['deadlock', 'timeout', 'failed to fetch', 'network', 'connection'].some((value) => message.includes(value));
          if (!retryableLoadFailure) throw error;
          await new Promise((resolve) => window.setTimeout(resolve, 160 * (attempt + 1)));
        }
      }
      if (!result) throw lastError instanceof Error ? lastError : new Error('Operator data unavailable');
      const feedIssueSummary = operatorFeedIssueSummary(result.feedIssues);
      sessionStorage.setItem('demoOperatorToken', token);
      setState(result);
      try {
        setSmsReadiness(await operatorSmsReadiness(token));
      } catch (error) {
        setSmsReadiness({
          ok: false,
          error: error instanceof Error ? error.message : 'SMS readiness unavailable'
        });
      }
      setLastSyncAtMs(Date.now());
      const finalStatus = expectedReference && !expectedReferenceVisible
        ? `${loadedStatus} Waiting for ${expectedReference} to appear in the live book.`
        : feedIssueSummary
          ? `${loadedStatus} Reservations are live. ${feedIssueSummary}.`
          : loadedStatus;
      setSyncState(expectedReferenceVisible ? 'idle' : 'refreshing');
      setSyncMessage(finalStatus);
      setStatus(finalStatus);
      return expectedReferenceVisible;
    } catch (error) {
      const failure = `Operator access failed: ${error instanceof Error ? error.message : 'Check passcode.'}`;
      setSyncState('error');
      setSyncMessage(failure);
      setStatus(failure);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function refreshOperatorStateQuietly() {
    if (!state?.ok || !token || quietRefreshInFlightRef.current || busy || syncState === 'saving' || !isOnline) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    quietRefreshInFlightRef.current = true;
    try {
      const next = await operatorList(token);
      if (!next.ok) throw new Error(next.error || 'Background refresh failed');
      const refreshedAt = Date.now();
      const feedIssueSummary = operatorFeedIssueSummary(next.feedIssues);
      setState(next);
      setLastSyncAtMs(refreshedAt);
      setSyncState('idle');
      setSyncMessage(feedIssueSummary ? `Auto-synced reservations at ${formatSyncTime(refreshedAt)}. ${feedIssueSummary}.` : `Auto-synced ${formatSyncTime(refreshedAt)}.`);
    } catch (error) {
      const failure = `Background refresh failed: ${error instanceof Error ? error.message : 'Try manual Refresh.'}`;
      setSyncState('error');
      setSyncMessage(failure);
    } finally {
      quietRefreshInFlightRef.current = false;
    }
  }

  function requestBookingActionConfirmation(booking: ReservationSummary, nextStatus: ConfirmableBookingStatus) {
    const codes = booking.tableCodes?.length ? booking.tableCodes : booking.tableCode ? [booking.tableCode] : [];
    setPendingBookingAction({
      reference: booking.reference,
      nextStatus,
      guestLabel: booking.guestLabel || 'Demo Guest',
      partySize: booking.partySize,
      startsAt: booking.startsAt,
      section: booking.section,
      tableLabel: booking.tableCode || (codes.length ? codes.join('+') : 'pending')
    });
  }

  async function confirmPendingBookingAction() {
    if (!pendingBookingAction) return;
    if (blockOfflineMutation('change reservation status')) return;
    const pending = pendingBookingAction;
    if (isDestructiveBookingAction(pending.nextStatus) && requireManagerApproval(pending.nextStatus === 'cancelled' ? 'cancelling this reservation' : 'marking this party no-show')) return;
    const updated = await setBookingStatus(pending.reference, pending.nextStatus);
    if (updated) setPendingBookingAction(null);
  }

  function stageDemoFeeReview(booking: ReservationSummary, kind: DemoFeeReviewKind) {
    const label = feeReviewLabel(kind);
    if (requireManagerApproval(`reviewing a ${label} fee for ${booking.reference}`)) return;
    const approverName = managerApprover?.name || activeStaff.name;
    const amountLabel = feeReviewAmountLabel(kind);
    setDemoFeeReview({
      reference: booking.reference,
      kind,
      label,
      amountLabel,
      staffName: activeStaff.name,
      staffRole: activeStaff.role,
      approverName,
      createdAt: Date.now()
    });
    recordOperatorAction({
      reference: booking.reference,
      title: `Demo ${label} fee review staged`,
      detail: `${amountLabel} review opened by ${activeStaff.name}, approved by ${approverName}. No card was charged and no SMS was sent.`,
      tone: 'attention'
    });
    setStatus(`Demo ${label} fee review staged for ${booking.reference}. No card was charged and no SMS was sent.`);
  }

  async function setBookingStatus(reference: string, nextStatus: string, tableCode?: string) {
    if (blockOfflineMutation('change reservation status')) return false;
    setBusy(true);
    setFailedOperatorAction((current) => (current?.reference === reference && current.nextStatus === nextStatus && current.tableCode === tableCode ? null : current));
    markSyncSaving(tableCode ? `Saving ${reference} at table ${tableCode}.` : `Saving ${reference} as ${statusLabel(nextStatus)}.`);
    try {
      let result: Awaited<ReturnType<typeof operatorStatus>> | null = null;
      for (let attempt = 0; attempt < 4; attempt += 1) {
        try {
          const actor = currentOperatorActor();
          const statusPayload: Record<string, unknown> = { reference, status: nextStatus, ...(tableCode ? { tableCode } : {}), actor };
          const managerGrant = ['cancelled', 'no_show'].includes(nextStatus)
            ? await managerApprovalGrantFor('operator_status', statusPayload)
            : undefined;
          const next = await operatorStatus(token, reference, nextStatus, tableCode, actor, managerApprovalTokenForRequest(), managerGrant);
          if (!next.ok) throw new Error(next.error || 'Operator update failed');
          result = next;
          break;
        } catch (error) {
          if (!isRetryableOperatorMutation(error) || attempt === 3) throw error;
          await waitForOperatorMutationRetry(attempt);
        }
      }
      if (!result) throw new Error('Operator update failed');
      selectReservation(reference);
      if (nextStatus === 'seated') showPrimaryQueue('Seated');
      if (nextStatus === 'completed') showPrimaryQueue('Done');
      if (nextStatus === 'cancelled') showPrimaryQueue('Cancelled');
      if (nextStatus === 'no_show') showPrimaryQueue('No-show');
      const actionTitle =
        nextStatus === 'checked_in'
          ? 'Checked in from this iPad'
          : nextStatus === 'seated'
            ? 'Seated from this iPad'
            : nextStatus === 'completed'
              ? 'Finished from this iPad'
              : nextStatus === 'cancelled'
                ? 'Cancelled from this iPad'
                : nextStatus === 'no_show'
                  ? 'No-show marked from this iPad'
                  : 'Updated from this iPad';
      recordOperatorAction({
        reference,
        title: actionTitle,
        detail: tableCode ? `Saved ${reference} at table ${tableCode}.` : `Saved ${reference} as ${statusLabel(nextStatus)}.`,
        tone: nextStatus === 'seated' ? 'service' : nextStatus
      });
      await load(undefined, tableCode ? `Seated ${reference} at table ${tableCode}.` : `Updated ${reference} to ${statusLabel(nextStatus)}.`, tableCode ? `Saving ${reference} at table ${tableCode}.` : `Saving ${reference} as ${statusLabel(nextStatus)}.`, 'saving');
      setFailedOperatorAction((current) => (current?.reference === reference && current.nextStatus === nextStatus && current.tableCode === tableCode ? null : current));
      return true;
    } catch (error) {
      const failure = `Update failed: ${error instanceof Error ? error.message : 'Try again.'}`;
      const failedBooking = state?.bookings?.find((booking) => booking.reference === reference) || (selectedBooking?.reference === reference ? selectedBooking : null);
      const tableLabel = tableCode || failedBooking?.tableCode || (failedBooking?.tableCodes?.length ? failedBooking.tableCodes.join('+') : 'pending');
      setFailedOperatorAction({
        reference,
        nextStatus,
        tableCode,
        guestLabel: failedBooking?.guestLabel || 'Selected party',
        tableLabel,
        actionLabel: operatorStatusFailureTitle(nextStatus),
        retryLabel: operatorStatusRetryLabel(nextStatus),
        detail: `${reference} did not save as ${statusLabel(nextStatus)}${tableCode ? ` at table ${tableCode}` : ''}. ${error instanceof Error ? error.message : 'Try again from this iPad.'}`,
        createdAt: Date.now()
      });
      selectReservation(reference);
      setSyncState('error');
      setSyncMessage(failure);
      setStatus(failure);
      setBusy(false);
      return false;
    }
  }

  async function retryFailedOperatorAction(action: FailedOperatorAction) {
    await setBookingStatus(action.reference, action.nextStatus, action.tableCode);
  }

  async function updateServiceStage(reference: string, nextStage: ServiceStage) {
    if (blockOfflineMutation('change service stage')) return false;
    setServiceBusy(true);
    markSyncSaving(`Saving ${reference} service stage as ${serviceStageLabel(nextStage)}.`);
    try {
      let result: Awaited<ReturnType<typeof operatorService>> | null = null;
      for (let attempt = 0; attempt < 4; attempt += 1) {
        try {
          const next = await operatorService(token, {
            reference,
            serviceStage: nextStage,
            actor: currentOperatorActor()
          });
          if (!next.ok) throw new Error(next.error || 'Service stage update failed');
          result = next;
          break;
        } catch (error) {
          if (!isRetryableOperatorMutation(error) || attempt === 3) throw error;
          await waitForOperatorMutationRetry(attempt);
        }
      }
      if (!result) throw new Error('Service stage update failed');
      selectReservation(reference);
      recordOperatorAction({
        reference,
        title: `${serviceStageLabel(nextStage)} from this iPad`,
        detail: `Manual service stage saved for ${reference}.`,
        tone: 'service'
      });
      await load(undefined, `Updated ${reference} service stage to ${serviceStageLabel(nextStage)}.`, `Saving ${reference} service stage as ${serviceStageLabel(nextStage)}.`, 'saving');
      return true;
    } catch (error) {
      const failure = `Service stage update failed: ${error instanceof Error ? error.message : 'Try again.'}`;
      setSyncState('error');
      setSyncMessage(failure);
      setStatus(failure);
      return false;
    } finally {
      setServiceBusy(false);
    }
  }

  async function saveReservationDetail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedBooking) return;
    if (blockOfflineMutation('edit reservation details')) return false;
    setDetailBusy(true);
    markSyncSaving(`Saving ${selectedBooking.reference} details from the iPad drawer.`);
    try {
      let result: Awaited<ReturnType<typeof operatorEdit>> | null = null;
      for (let attempt = 0; attempt < 4; attempt += 1) {
        try {
          const next = await operatorEdit(token, {
            reference: selectedBooking.reference,
            date: detailDate,
            time: detailTime,
            partySize: detailPartySize,
            section: detailSection,
            guestLabel: detailGuestName,
            contact: normalizeDemoMobile(detailContact),
            operatorNote: detailNote,
            actor: currentOperatorActor()
          });
          if (!next.ok || !next.reservation) throw new Error(next.error || 'Reservation detail update failed');
          result = next;
          break;
        } catch (error) {
          if (!isRetryableOperatorMutation(error) || attempt === 3) throw error;
          await waitForOperatorMutationRetry(attempt);
        }
      }
      if (!result) throw new Error('Reservation detail update failed');
      setSelectedServiceDate(detailDate);
      setBookDate(detailDate);
      setWaitDate(detailDate);
      setFloorFocusTime(detailTime);
      selectReservation(selectedBooking.reference);
      setDetailDraftForReference(null);
      recordOperatorAction({
        reference: selectedBooking.reference,
        title: 'Reservation edited from this iPad',
        detail: `Saved ${detailGuestName || selectedBooking.guestLabel} for ${detailPartySize} at ${slotLabelForTime(detailTime)}.`,
        tone: 'note'
      });
      await load(undefined, `Updated ${selectedBooking.reference} details from the iPad drawer.`, `Saving ${selectedBooking.reference} details from the iPad drawer.`, 'saving');
      return true;
    } catch (error) {
      const failure = `Reservation detail update failed: ${error instanceof Error ? error.message : 'Try again.'}`;
      setSyncState('error');
      setSyncMessage(failure);
      setStatus(failure);
      return false;
    } finally {
      setDetailBusy(false);
    }
  }

  async function resetDemo() {
    if (blockOfflineMutation('reset demo data')) return;
    if (!window.confirm('Reset all synthetic demo reservations?')) return;
    setBusy(true);
    markSyncSaving('Resetting synthetic demo data.');
    try {
      await operatorReset(token);
      setSelectedReference(null);
      setSelectedWaitlistId(null);
      setSelectedGuestProfileId(null);
      setProfileDraftForId(null);
      setDetailDraftForReference(null);
      setOperatorActionLog([]);
      setManagerApproved(false);
      setManagerApprovalToken('');
      setManagerApproverId(null);
      setManagerApprovalPin('');
      setManagerApprovalStatus('Manager approval locked for table blocks, pacing caps, cancellations, no-shows, and station setup.');
      setOperatorBookLock(null);
      setFloorAction('seat');
      showPrimaryQueue('All');
      await load(undefined, 'Synthetic demo data reset.', 'Resetting synthetic demo data.', 'saving');
    } catch (error) {
      const failure = `Reset failed: ${error instanceof Error ? error.message : 'Try again.'}`;
      setSyncState('error');
      setSyncMessage(failure);
      setStatus(failure);
      setBusy(false);
    }
  }

  async function changeServiceDate(nextDate: string) {
    if (!nextDate) return;
    if (!(await releaseActiveOperatorBookLock('changing the service date'))) return;
    setSelectedServiceDate(nextDate);
    setBookDate(nextDate);
    setWaitDate(nextDate);
    setBookSlots([]);
    setBookSource(null);
    setSelectedReference(null);
    setSelectedWaitlistId(null);
    setDetailDraftForReference(null);
    setMovingReference(null);
    setDragTargetTable(null);
    setFloorAction('seat');
    const label = serviceDateLabel(nextDate);
    setStatus(`Viewing ${label} dinner service.`);
    setBookStatus(`Ready to search ${label} dinner availability from the iPad.`);
  }

  function shiftServiceDate(days: number) {
    void changeServiceDate(addDaysToDateKey(selectedServiceDate, days));
  }

  async function runOperatorBookSearch(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (blockOfflineMutation('check availability')) return;
    const preservedTableSource = bookSource?.targetTableCode
      && bookSource.targetDate === bookDate
      && bookSource.targetTime === bookTime
      && bookSource.targetPartySize === bookPartySize
      && bookSource.targetSection === bookSection
      ? bookSource
      : null;
    setBookBusy(true);
    setBookStatus('Searching current demo availability...');
    if (!(await releaseActiveOperatorBookLock('checking availability'))) {
      setBookBusy(false);
      return;
    }
    setBookSource(preservedTableSource);
    try {
      const result = await searchAvailability({
        date: bookDate,
        time: bookTime,
        partySize: bookPartySize,
        ...(bookSection === 'either' ? {} : { section: bookSection })
      });
      if (!result.ok) throw new Error(result.error || 'Search failed');
      setBookSlots(result.slots || []);
      const message = result.slots.length ? `Found ${result.slots.length} demo time ${result.slots.length === 1 ? 'option' : 'options'} for ${bookPartySize}.` : noAvailabilityCopy(result.reason);
      setBookStatus(message);
      setStatus(message);
    } catch (error) {
      const message = `Book search failed: ${error instanceof Error ? error.message : 'Try again.'}`;
      setBookStatus(message);
      setStatus(message);
    } finally {
      setBookBusy(false);
    }
  }

  async function bookOperatorSlot(slot: AvailabilitySlot, section: SeatingSection) {
    if (blockOfflineMutation('hold a table')) return;
    const idempotencyKey = operatorHoldOperationKeyRef.current || makeIdempotencyKey('operator_hold');
    operatorHoldOperationKeyRef.current = idempotencyKey;
    const currentBookSource = bookSource;
    const targetTableCode = currentBookSource?.targetTableCode
      && currentBookSource.targetDate === slot.date
      && currentBookSource.targetTime === slot.time
      && currentBookSource.targetPartySize === bookPartySize
      && currentBookSource.targetSection === section
      ? currentBookSource.targetTableCode
      : undefined;
    setBookBusy(true);
    setStatus(`Locking ${slot.displayTime} ${section} inventory for ${bookPartySize}.`);
    setBookStatus(`Locking ${slot.displayTime} ${section} inventory for ${bookPartySize}.`);
    markSyncSaving(`Locking ${slot.displayTime} ${section} inventory for ${bookPartySize}.`);
    try {
      const hold = await createHold({
        date: slot.date,
        time: slot.time,
        partySize: bookPartySize,
        section,
        idempotencyKey,
        ...(targetTableCode ? { targetTableCode } : {})
      });
      if (!hold.ok || !hold.holdId || !hold.holdToken || !hold.expiresAt) throw new Error(hold.error || 'Hold failed');
      const nextLock: OperatorBookLock = {
        holdId: hold.holdId,
        holdToken: hold.holdToken,
        expiresAt: hold.expiresAt,
        tableCode: hold.tableCode || targetTableCode || null,
        slot,
        section,
        source: currentBookSource,
        guestName: bookGuestName.trim() || 'Operator Guest',
        mobile: normalizeDemoMobile(bookMobile),
        note: bookNote || 'Booked from the operator iPad demo.',
        partySize: bookPartySize,
        createdAt: Date.now()
      };
      setOperatorBookLock(nextLock);
      setBookHoldNowMs(Date.now());
      const tableCopy = nextLock.tableCode ? ` table ${nextLock.tableCode}` : `${section} inventory`;
      const lockMessage = `Reservation lock active for ${tableCopy}. Confirm ${nextLock.guestName} before ${formatLocalTime(nextLock.expiresAt)}.`;
      setBookStatus(lockMessage);
      setStatus(lockMessage);
      await load(undefined, lockMessage, `Locking ${slot.displayTime} ${section} inventory.`, 'saving');
    } catch (error) {
      operatorHoldOperationKeyRef.current = null;
      const message = `Book lock failed: ${error instanceof Error ? error.message : 'Try again.'}`;
      setBookStatus(message);
      setSyncState('error');
      setSyncMessage(message);
      setStatus(message);
    } finally {
      setBookBusy(false);
    }
  }

  async function confirmOperatorBookLock(lock: OperatorBookLock) {
    if (blockOfflineMutation('confirm a reservation')) return;
    if (secondsUntil(lock.expiresAt) <= 0) {
      const message = `Reservation lock expired for ${lock.slot.displayTime}. Search again for fresh inventory.`;
      setOperatorBookLock(null);
      setBookStatus(message);
      setStatus(message);
      return;
    }
    const currentBookSource = lock.source;
    setBookBusy(true);
    setStatus(`Confirming locked ${lock.slot.displayTime} booking for ${lock.guestName}.`);
    setBookStatus(`Confirming locked ${lock.slot.displayTime} booking for ${lock.guestName}.`);
    markSyncSaving(`Confirming locked ${lock.slot.displayTime} booking for ${lock.guestName}.`);
    const idempotencyKey = operatorConfirmOperationKeyRef.current || makeIdempotencyKey('operator_confirm');
    operatorConfirmOperationKeyRef.current = idempotencyKey;
    try {
      const [firstName, ...lastParts] = lock.guestName.split(/\s+/).filter(Boolean);
      const result = await confirmReservation({
        holdId: lock.holdId,
        holdToken: lock.holdToken,
        idempotencyKey,
        firstName: firstName || 'Operator',
        lastName: lastParts.join(' ') || 'Guest',
        email: `operator.${Date.now()}@demo.guantonios.local`,
        mobile: lock.mobile,
        request: lock.note
      });
      if (!result.ok || !result.reference) throw new Error(result.error || 'Confirm failed');
      operatorConfirmOperationKeyRef.current = null;
      const targetTableCode = lock.tableCode || currentBookSource?.targetTableCode || null;
      const notifyRequestId = currentBookSource?.tone === 'notify' ? currentBookSource.notifyRequestId : null;
      let bookedTableCode: string | null = null;
      let assignmentWarning = '';
      let notifyWarning = '';
      let notifyCopy = '';
      if (targetTableCode) {
        try {
          const assignment = await assignConfirmedBookingTable(result.reference, targetTableCode);
          bookedTableCode = assignment.tableCode || targetTableCode;
        } catch (assignmentError) {
          assignmentWarning = ` Table ${targetTableCode} assignment failed: ${assignmentError instanceof Error ? assignmentError.message : 'try again from the floor.'}`;
        }
      }
      setSelectedServiceDate(lock.slot.date);
      setBookDate(lock.slot.date);
      setWaitDate(lock.slot.date);
      const operatorAttachTags = currentBookSource?.tone === 'notify' ? ['Operator', 'Notify'] : currentBookSource?.tone === 'floor' ? ['Operator', 'Floor'] : ['Operator'];
      const operatorAttachPreferences = [lock.section];
      let profileWarning = '';
      try {
        const profileAttach = await operatorGuest(token, {
          op: 'attach',
          reference: result.reference,
          guestLabel: lock.guestName,
          contact: lock.mobile,
          tags: mergeProfileLists(bookProfileMatch?.tags, operatorAttachTags),
          preferences: mergeProfileLists(bookProfileMatch?.preferences, operatorAttachPreferences),
          privateNote: bookProfileMatch?.privateNote || lock.note || 'Booked from the operator iPad demo.',
          actor: currentOperatorActor()
        });
        if (!profileAttach.ok) throw new Error(profileAttach.error || 'Guest profile sync failed');
      } catch (profileError) {
        profileWarning = ` Guest profile sync pending: ${profileError instanceof Error ? profileError.message : 'try again from Guestbook.'}`;
      }
      if (notifyRequestId) {
        try {
          const notifyUpdate = await operatorNotify(token, {
            op: 'status',
            notifyRequestId,
            status: 'booked',
            actor: currentOperatorActor()
          });
          if (!notifyUpdate.ok) throw new Error(notifyUpdate.error || 'Notify update failed');
          notifyCopy = ' Notify request marked booked.';
        } catch (notifyError) {
          notifyWarning = ` Notify request could not be marked booked: ${notifyError instanceof Error ? notifyError.message : 'try again from Notify.'}`;
        }
      }
      selectReservation(result.reference);
      showPrimaryQueue('Booked');
      setOperatorMode('floor');
      setActiveRail('Floor');
      setBookSlots([]);
      setBookSource(null);
      setOperatorBookLock(null);
      const tableCopy = bookedTableCode ? ` at table ${bookedTableCode}` : '';
      const successMessage = `Booked ${result.reference} for ${lock.partySize} at ${lock.slot.displayTime}${tableCopy}.${profileWarning}${notifyCopy}${assignmentWarning}${notifyWarning}`;
      recordOperatorAction({
        reference: result.reference,
        title: 'Booked from this iPad',
        detail: `Created ${lock.partySize}-top from a visible operator lock for ${lock.slot.displayTime}${tableCopy || ` in ${lock.section}`}.`,
        tone: 'booking'
      });
      setBookStatus(successMessage);
      await load(undefined, successMessage, `Saving ${result.reference} into the live service.`, 'saving', result.reference);
    } catch (error) {
      operatorConfirmOperationKeyRef.current = null;
      const message = `Book failed: ${error instanceof Error ? error.message : 'Try again.'}`;
      if (message.includes('hold_expired')) setOperatorBookLock(null);
      setBookStatus(message);
      setSyncState('error');
      setSyncMessage(message);
      setStatus(message);
    } finally {
      setBookBusy(false);
    }
  }

  async function releaseActiveOperatorBookLock(reason: string, options: { refresh?: boolean } = {}) {
    const lock = operatorBookLock;
    if (!lock) return true;
    if (blockOfflineMutation('release the reservation lock')) return false;
    if (secondsUntil(lock.expiresAt) <= 0) {
      setOperatorBookLock((current) => (current?.holdId === lock.holdId ? null : current));
      operatorHoldOperationKeyRef.current = null;
      operatorConfirmOperationKeyRef.current = null;
      return true;
    }
    const releasing = `Releasing ${lock.slot.displayTime} lock for ${lock.guestName} before ${reason}.`;
    setBookStatus(releasing);
    setStatus(releasing);
    try {
      const result = await releaseHold({
        holdId: lock.holdId,
        holdToken: lock.holdToken,
        actor: `${activeStaff.name} · ${activeStaff.role}`,
        source: lock.source?.label || reason
      });
      if (!result.ok) throw new Error(result.error || 'release_failed');
      setOperatorBookLock((current) => (current?.holdId === lock.holdId ? null : current));
      operatorHoldOperationKeyRef.current = null;
      operatorConfirmOperationKeyRef.current = null;
      const message = `Released the ${lock.slot.displayTime} reservation lock${result.tableCode ? ` for table ${result.tableCode}` : ''}.`;
      setBookStatus(message);
      setStatus(message);
      if (options.refresh) await load(undefined, message, `Releasing ${lock.slot.displayTime} lock.`, 'saving');
      return true;
    } catch (error) {
      const message = `Could not release the ${lock.slot.displayTime} lock before ${reason}: ${error instanceof Error ? error.message : 'try again from Recent holds.'}`;
      setBookStatus(message);
      setStatus(message);
      setSyncState('error');
      setSyncMessage(message);
      if (options.refresh) await load(undefined, undefined, undefined, 'refreshing');
      return false;
    }
  }

  async function clearOperatorBookLock() {
    await releaseActiveOperatorBookLock('closing the lock', { refresh: true });
  }

  async function saveShiftNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (blockOfflineMutation('save a shift note')) return;
    const note = shiftNoteDraft.trim();
    if (!note) {
      setStatus('Add a shift note before saving.');
      return;
    }
    setShiftNoteBusy(true);
    const saving = `Saving shift note for ${selectedServiceLabel}.`;
    setStatus(saving);
    markSyncSaving(saving);
    try {
      const result = await operatorAudit(token, {
        operation: 'operator_shift_note',
        serviceDate: selectedServiceDate,
        note,
        actor: currentOperatorActor()
      });
      if (!result.ok) throw new Error(result.error || 'Shift note save failed');
      setShiftNoteDraft('');
      const message = `Saved shift note for ${selectedServiceLabel}.`;
      setStatus(message);
      await load(undefined, message, saving, 'saving');
    } catch (error) {
      const message = `Shift note failed: ${error instanceof Error ? error.message : 'Try again.'}`;
      setSyncState('error');
      setSyncMessage(message);
      setStatus(message);
    } finally {
      setShiftNoteBusy(false);
    }
  }

  async function createWaitlistEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (blockOfflineMutation('add a waitlist party')) return;
    setWaitBusy(true);
    const message = `Adding ${waitPartySize}-top to the waitlist.`;
    setStatus(message);
    markSyncSaving(message);
    try {
      const result = await operatorWaitlist(token, {
        op: 'create',
        guestLabel: waitGuestName,
        contact: normalizeDemoMobile(waitContact),
        date: waitDate,
        time: waitTime,
        partySize: waitPartySize,
        section: waitSection,
        quotedWaitMinutes: waitQuote,
        note: waitNote,
        actor: currentOperatorActor()
      });
      if (!result.ok || !result.waitlistId) throw new Error(result.error || 'Waitlist add failed');
      setSelectedWaitlistId(result.waitlistId);
      setSelectedReference(null);
      setSelectedGuestProfileId(null);
      showPrimaryQueue('Waitlist');
      setActiveRail('Wait');
      setOperatorMode('floor');
      await load(undefined, `Added ${result.entry?.guestLabel || waitGuestName} to the waitlist for ${waitPartySize}.`, message, 'saving');
    } catch (error) {
      const failure = `Waitlist add failed: ${error instanceof Error ? error.message : 'Try again.'}`;
      setSyncState('error');
      setSyncMessage(failure);
      setStatus(failure);
    } finally {
      setWaitBusy(false);
    }
  }

  async function updateWaitlistStatus(entry: WaitlistEntry, nextStatus: 'waiting' | 'notified' | 'cancelled') {
    if (blockOfflineMutation('update the waitlist')) return;
    setWaitBusy(true);
    markSyncSaving(`Saving ${entry.guestLabel} as ${statusLabel(nextStatus)} on the waitlist.`);
    try {
      const result = await operatorWaitlist(token, {
        op: 'status',
        waitlistId: entry.id,
        status: nextStatus,
        actor: currentOperatorActor()
      });
      if (!result.ok) throw new Error(result.error || 'Waitlist update failed');
      if (nextStatus === 'cancelled') setSelectedWaitlistId(null);
      await load(undefined, `${entry.guestLabel} marked ${statusLabel(nextStatus)} on the waitlist.`, `Saving ${entry.guestLabel} as ${statusLabel(nextStatus)} on the waitlist.`, 'saving');
    } catch (error) {
      const failure = `Waitlist update failed: ${error instanceof Error ? error.message : 'Try again.'}`;
      setSyncState('error');
      setSyncMessage(failure);
      setStatus(failure);
    } finally {
      setWaitBusy(false);
    }
  }

  async function updateNotifyStatus(entry: NotifyRequest, nextStatus: 'active' | 'notified' | 'booked' | 'cancelled') {
    if (blockOfflineMutation('update Notify')) return;
    setNotifyBusy(true);
    markSyncSaving(`Saving ${entry.guestLabel} as ${statusLabel(nextStatus)} in Notify.`);
    try {
      const result = await operatorNotify(token, {
        op: 'status',
        notifyRequestId: entry.id,
        status: nextStatus,
        actor: currentOperatorActor()
      });
      if (!result.ok) throw new Error(result.error || 'Notify update failed');
      await load(undefined, `${entry.guestLabel} marked ${statusLabel(nextStatus)} in Notify.`, `Saving ${entry.guestLabel} as ${statusLabel(nextStatus)} in Notify.`, 'saving');
    } catch (error) {
      const failure = `Notify update failed: ${error instanceof Error ? error.message : 'Try again.'}`;
      setSyncState('error');
      setSyncMessage(failure);
      setStatus(failure);
    } finally {
      setNotifyBusy(false);
    }
  }

  async function startWaitlistSeating(entry: WaitlistEntry) {
    setSelectedWaitlistId(entry.id);
    setSelectedReference(null);
    setSelectedGuestProfileId(null);
    setMovingReference(null);
    setOperatorMode('floor');
    setActiveRail('Floor');
    showPrimaryQueue('Waitlist');
    setFloorFocusTime(entry.requestedTime || localTimeKeyFromTimestamp(entry.startsAt));
    setStatus(`Seat ${entry.guestLabel} by tapping an open compatible table.`);
  }

  async function seatWaitlistAtTable(entry: WaitlistEntry, table: (typeof floorTables)[number]) {
    if (blockOfflineMutation('seat a waitlist party')) return;
    if (!['waiting', 'notified'].includes(entry.status)) {
      setStatus(`${entry.guestLabel} is ${statusLabel(entry.status)} and cannot be seated.`);
      return;
    }
    if (entry.partySize > table.seats) {
      setStatus(`Table ${table.code} only seats ${table.seats}; choose a larger table for ${entry.partySize}.`);
      return;
    }
    setWaitBusy(true);
    markSyncSaving(`Seating waitlist party ${entry.guestLabel} at table ${table.code}.`);
    try {
      const result = await operatorWaitlist(token, {
        op: 'seat',
        waitlistId: entry.id,
        tableCode: table.code,
        actor: currentOperatorActor()
      });
      if (!result.ok || !result.reference) throw new Error(result.error || 'Waitlist seating failed');
      await operatorGuest(token, {
        op: 'attach',
        reference: result.reference,
        guestLabel: entry.guestLabel,
        contact: normalizeDemoMobile(entry.contact || ''),
        tags: ['Walk-in'],
        preferences: [entry.section || 'either'],
        privateNote: entry.note || 'Seated from the iPad waitlist.',
        actor: currentOperatorActor()
      });
      selectReservation(result.reference);
      showPrimaryQueue('Seated');
      setActiveRail('Floor');
      recordOperatorAction({
        reference: result.reference,
        targetKey: entry.id,
        title: 'Waitlist seated from this iPad',
        detail: `${entry.guestLabel} became ${result.reference} at table ${table.code}.`,
        tone: 'wait'
      });
      await load(undefined, `Seated waitlist party ${result.reference} at table ${table.code}.`, `Seating waitlist party ${entry.guestLabel} at table ${table.code}.`, 'saving');
    } catch (error) {
      const failure = `Waitlist seating failed: ${error instanceof Error ? error.message : 'Try again.'}`;
      setSyncState('error');
      setSyncMessage(failure);
      setStatus(failure);
    } finally {
      setWaitBusy(false);
    }
  }

  useEffect(() => {
    const tick = window.setInterval(() => setOperatorNowMs(Date.now()), 60000);
    return () => window.clearInterval(tick);
  }, []);

  useEffect(() => {
    if (!operatorBookLock) return undefined;
    setBookHoldNowMs(Date.now());
    const tick = window.setInterval(() => setBookHoldNowMs(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, [operatorBookLock?.holdId]);

  useEffect(() => {
    if (!operatorBookLock) return;
    if (secondsUntil(operatorBookLock.expiresAt, bookHoldNowMs) > 0) return;
    const message = `Reservation lock expired for ${operatorBookLock.slot.displayTime}. Search again for fresh inventory.`;
    setOperatorBookLock(null);
    setBookStatus(message);
    setStatus(message);
  }, [operatorBookLock, bookHoldNowMs]);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (!state?.ok || !token) return undefined;
    const refreshIfVisible = () => {
      void refreshOperatorStateQuietly();
    };
    const quietRefreshTimer = window.setInterval(refreshIfVisible, OPERATOR_AUTO_REFRESH_MS);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') refreshIfVisible();
    };
    window.addEventListener('focus', refreshIfVisible);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.clearInterval(quietRefreshTimer);
      window.removeEventListener('focus', refreshIfVisible);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [state?.ok, token, busy, syncState, isOnline]);

  const allBookings = state?.bookings || [];
  const allHolds = state?.holds || [];
  const allWaitlist = state?.waitlist || [];
  const profiles = state?.profiles || [];
  const allTableBlocks = state?.tableBlocks || [];
  const allPacingRules = state?.pacingRules || [];
  const tableCombinations = state?.tableCombinations || [];
  const notifications = state?.notifications || [];
  const allNotifyRequests = state?.notifyRequests || [];
  const feedIssues = state?.feedIssues || [];
  const hasFeedIssues = feedIssues.length > 0;
  const feedIssueDetail = operatorFeedIssueSummary(feedIssues);
  const timeSlots = OPERATOR_TIME_SLOTS;
  const timeSlotKeys = OPERATOR_TIME_SLOT_KEYS;
  const slotLabelForTime = (time: string) => timeSlots[timeSlotKeys.indexOf(time)] || time;
  const nextSlotAfter = (time: string) => timeSlotKeys.find((slot) => timeKeyToMinutes(slot) > timeKeyToMinutes(time)) || timeSlotKeys[timeSlotKeys.length - 1];
  const blockWindowLabel = (block: TableBlock) => `${formatLocalTime(block.startsAt)} to ${formatLocalTime(block.endsAt)}`;
  const bookingIsOnSelectedService = (booking: ReservationSummary) => dateKeyFromTimestamp(booking.startsAt) === selectedServiceDate;
  const holdIsOnSelectedService = (hold: { startsAt: string }) => dateKeyFromTimestamp(hold.startsAt) === selectedServiceDate;
  const waitlistIsOnSelectedService = (entry: WaitlistEntry) => entry.requestedDate === selectedServiceDate || dateKeyFromTimestamp(entry.startsAt) === selectedServiceDate;
  const notifyRequestIsOnSelectedService = (entry: NotifyRequest) => entry.requestedDate === selectedServiceDate || dateKeyFromTimestamp(entry.startsAt) === selectedServiceDate;
  const blockIsOnSelectedService = (block: TableBlock) => block.serviceDate === selectedServiceDate || dateKeyFromTimestamp(block.startsAt) === selectedServiceDate;
  const pacingRuleIsOnSelectedService = (rule: PacingRule) => rule.serviceDate === selectedServiceDate && rule.status === 'active';
  const bookings = allBookings.filter(bookingIsOnSelectedService);
  const holds = allHolds.filter(holdIsOnSelectedService);
  const waitlist = allWaitlist.filter(waitlistIsOnSelectedService);
  const notifyRequests = allNotifyRequests.filter(notifyRequestIsOnSelectedService);
  const tableBlocks = allTableBlocks.filter(blockIsOnSelectedService);
  const pacingRules = allPacingRules.filter(pacingRuleIsOnSelectedService);
  const syncStatusClass = !isOnline ? 'offline' : hasFeedIssues && syncState === 'idle' ? 'partial' : syncState;
  const syncStatusLabel = !isOnline ? 'Offline' : hasFeedIssues && syncState === 'idle' ? 'Partial sync' : syncState === 'refreshing' ? 'Refreshing' : syncState === 'saving' ? 'Saving' : syncState === 'error' ? 'Sync issue' : lastSyncAtMs ? 'Live' : 'Not synced';
  const syncStatusDetail = !isOnline ? 'Network unavailable. Keep this iPad open and retry when service returns.' : hasFeedIssues && syncState === 'idle' ? `Reservations loaded. ${feedIssueDetail}.` : syncState === 'idle' && lastSyncAtMs ? `Synced ${formatSyncTime(lastSyncAtMs)}` : syncMessage;
  const syncRecordSummary = `${bookings.length} bookings · ${waitlist.length} waitlist · ${notifyRequests.length} notify`;
  const selectedServiceLabel = serviceDateLabel(selectedServiceDate);
  const shiftNotesForService = (state?.auditEvents || [])
    .filter((event) => event.action === 'operator_shift_note' && textFromAuditDetail(event, 'serviceDate') === selectedServiceDate)
    .slice(0, 4);
  const latestShiftNote = shiftNotesForService[0] || null;
  const activeBookings = bookings.filter((booking) => !CLOSED_BOOKING_STATUSES.includes(booking.status));
  const activeCount = activeBookings.reduce((total, booking) => total + booking.partySize, 0);
  const bookedCount = bookings.filter((booking) => booking.status === 'confirmed').length;
  const seatedCount = bookings.filter((booking) => booking.status === 'seated').length;
  const checkInCount = bookings.filter((booking) => booking.status === 'checked_in').length;
  const completedCount = bookings.filter((booking) => booking.status === 'completed').length;
  const cancelledCount = bookings.filter((booking) => booking.status === 'cancelled').length;
  const noShowCount = bookings.filter((booking) => booking.status === 'no_show').length;
  const previewCount = notifications.length;
  const openWaitlist = waitlist.filter((entry) => ['waiting', 'notified'].includes(entry.status));
  const waitQuoteRows = openWaitlist.map((entry) => ({ entry, quote: waitQuoteState(entry, operatorNowMs) })).sort((a, b) => waitQuotePriority(a.quote.key) - waitQuotePriority(b.quote.key) || a.entry.createdAt.localeCompare(b.entry.createdAt));
  const selectedWaitlistIsOpen = Boolean(selectedWaitlistId && openWaitlist.some((entry) => entry.id === selectedWaitlistId));
  const overQuoteWaitlist = waitQuoteRows.filter((row) => row.quote.key === 'over_quote').length;
  const dueSoonWaitlist = waitQuoteRows.filter((row) => row.quote.key === 'due_soon').length;
  const activeNotifyRequests = notifyRequests.filter((entry) => ['active', 'notified'].includes(entry.status));
  const waitlistCount = openWaitlist.length;
  const notifyRequestCount = activeNotifyRequests.length;
  const arrivalAttentionCount = bookings.filter((booking) => ['late', 'due', 'arrived'].includes(arrivalStateForBooking(booking, operatorNowMs).key)).length;
  const reportAttentionCount = arrivalAttentionCount + waitlistCount + notifyRequestCount + tableBlocks.length;
  const explicitSelectedBooking = selectedReference ? bookings.find((booking) => booking.reference === selectedReference) || null : null;
  const selectedWaitlistEntry = selectedWaitlistId ? waitlist.find((entry) => entry.id === selectedWaitlistId) || null : null;
  const selectedBooking = selectedWaitlistEntry
    ? null
    : explicitSelectedBooking || (movingReference && movingBookingSnapshot?.reference === selectedReference ? movingBookingSnapshot : null) || (!selectedReference ? activeBookings[0] || bookings[0] || null : null);
  const selectedGuestProfile = selectedGuestProfileId ? profiles.find((profile) => profile.id === selectedGuestProfileId) || null : null;
  const selectedBookingProfile = selectedBooking?.guestProfileId ? profiles.find((profile) => profile.id === selectedBooking.guestProfileId) || null : null;
  const activeGuestProfile = selectedGuestProfile || selectedBookingProfile || null;
  const movingBooking = movingReference
    ? bookings.find((booking) => booking.reference === movingReference) || allBookings.find((booking) => booking.reference === movingReference) || (movingBookingSnapshot?.reference === movingReference ? movingBookingSnapshot : null)
    : null;
  const moveCandidate = movingBooking || explicitSelectedBooking;
  const waitlistSeatCandidate = selectedWaitlistEntry && ['waiting', 'notified'].includes(selectedWaitlistEntry.status) ? selectedWaitlistEntry : null;
  const activeSeatCandidate = moveCandidate || waitlistSeatCandidate;
  const bookMatchName = normalizeGuestMatchName(bookGuestName);
  const defaultBookMatchName = normalizeGuestMatchName(DEFAULT_BOOK_GUEST_NAME);
  const bookMobileLastTen = lastTenPhoneDigits(bookMobile);
  const defaultBookMobileLastTen = lastTenPhoneDigits(DEFAULT_BOOK_GUEST_MOBILE);
  const bookUsesDefaultMobile = bookMobileLastTen === defaultBookMobileLastTen;
  const bookHasCustomName = Boolean(bookMatchName && bookMatchName !== defaultBookMatchName);
  const bookHasCustomMobile = Boolean(bookMobileLastTen && !bookUsesDefaultMobile);
  const bookLookupActive = bookHasCustomName || bookHasCustomMobile;
  const bookProfileMobileMatch = bookLookupActive && bookHasCustomMobile ? profiles.find((profile) => profileContactMatches(bookMobile, profile.contact)) || null : null;
  const bookProfileNameMatch = bookLookupActive && !bookHasCustomMobile && bookHasCustomName && bookMatchName.length >= 4 ? profiles.find((profile) => normalizeGuestMatchName(profile.guestLabel) === bookMatchName) || null : null;
  const bookProfileMatch = bookProfileMobileMatch || bookProfileNameMatch;
  const bookProfileMatchReason = bookProfileMobileMatch ? 'Mobile match' : bookProfileNameMatch ? 'Name match' : '';
  const bookProfileReliability = guestReliabilitySummary(bookProfileMatch);
  const bookLatestVisit = bookProfileMatch?.visits?.[0] || null;
  const operatorBookLockSeconds = operatorBookLock ? secondsUntil(operatorBookLock.expiresAt, bookHoldNowMs) : 0;
  const operatorBookLockActive = Boolean(operatorBookLock && operatorBookLockSeconds > 0);
  const operatorBookLockCountdown = formatCountdown(operatorBookLockSeconds);
  const operatorBookLockTableCode = operatorBookLockActive ? operatorBookLock?.tableCode || operatorBookLock?.source?.targetTableCode || null : null;
  const operatorBookLockMatchesFloorFocus = Boolean(operatorBookLockActive && operatorBookLock?.slot.date === selectedServiceDate && rangeOverlapsSlot(operatorBookLock.slot.startsAt, operatorBookLock.slot.endsAt, floorFocusTime));
  const operatorBookLockTableLabel = operatorBookLockTableCode ? `table ${operatorBookLockTableCode}` : operatorBookLock?.section || 'selected inventory';
  const operatorBookLockSourceLabel = operatorBookLock?.source?.label || 'Book rail';
  const bookLockCoversTableAtTime = (tableCode: string, slotTime: string) => Boolean(operatorBookLockActive && operatorBookLockTableCode === tableCode && operatorBookLock?.slot.date === selectedServiceDate && rangeOverlapsSlot(operatorBookLock.slot.startsAt, operatorBookLock.slot.endsAt, slotTime));
  const selectedBookingDetailKey = selectedBooking
    ? [selectedBooking.reference, selectedBooking.startsAt, selectedBooking.partySize, selectedBooking.section, selectedBooking.guestLabel || '', selectedBooking.contact || selectedBookingProfile?.contact || '', selectedBooking.operatorNote || ''].join('|')
    : null;

  useEffect(() => {
    if (!selectedBooking || !selectedBookingDetailKey) {
      if (detailDraftForReference !== null) setDetailDraftForReference(null);
      return;
    }
    if (detailDraftForReference === selectedBookingDetailKey) return;
    setDetailDraftForReference(selectedBookingDetailKey);
    setDetailDate(dateKeyFromTimestamp(selectedBooking.startsAt));
    setDetailTime(localTimeKeyFromTimestamp(selectedBooking.startsAt));
    setDetailPartySize(selectedBooking.partySize);
    setDetailSection(selectedBooking.section);
    setDetailGuestName(selectedBooking.guestLabel || 'Demo Guest');
    setDetailContact(selectedBooking.contact || selectedBookingProfile?.contact || '');
    setDetailNote(selectedBooking.operatorNote || '');
  }, [selectedBooking, selectedBookingProfile, selectedBookingDetailKey, detailDraftForReference]);

  useEffect(() => {
    if (!activeGuestProfile) {
      if (profileDraftForId !== null) setProfileDraftForId(null);
      return;
    }
    if (profileDraftForId === activeGuestProfile.id) return;
    setProfileNameDraft(activeGuestProfile.guestLabel);
    setProfileContactDraft(activeGuestProfile.contact || '');
    setProfileTagsDraft(activeGuestProfile.tags.join(', '));
    setProfilePreferencesDraft(activeGuestProfile.preferences.join(', '));
    setProfileNoteDraft(activeGuestProfile.privateNote || '');
    setProfileDraftForId(activeGuestProfile.id);
  }, [activeGuestProfile, profileDraftForId]);
  const floorTables = [
    {
      code: '12',
      section: 'Dining Room',
      seats: 2,
      shape: 'round',
      zone: 'front-window',
      x: 10,
      y: 18,
      w: 12,
      h: 17,
      rotation: -2,
      seatsVisual: 2
    },
    {
      code: '14',
      section: 'Dining Room',
      seats: 4,
      shape: 'round',
      zone: 'front-window',
      x: 27,
      y: 18,
      w: 13,
      h: 18,
      rotation: 2,
      seatsVisual: 4
    },
    {
      code: '21',
      section: 'Dining Room',
      seats: 2,
      shape: 'square',
      zone: 'center-aisle',
      x: 10,
      y: 47,
      w: 12,
      h: 17,
      rotation: 3,
      seatsVisual: 2
    },
    {
      code: '22',
      section: 'Dining Room',
      seats: 2,
      shape: 'square',
      zone: 'center-aisle',
      x: 27,
      y: 47,
      w: 12,
      h: 17,
      rotation: -3,
      seatsVisual: 2
    },
    {
      code: '31',
      section: 'Dining Room',
      seats: 4,
      shape: 'booth',
      zone: 'banquette',
      x: 47,
      y: 13,
      w: 14,
      h: 15,
      rotation: 0,
      seatsVisual: 4
    },
    {
      code: '32',
      section: 'Dining Room',
      seats: 4,
      shape: 'booth',
      zone: 'banquette',
      x: 65,
      y: 13,
      w: 14,
      h: 15,
      rotation: 0,
      seatsVisual: 4
    },
    {
      code: '33',
      section: 'Dining Room',
      seats: 4,
      shape: 'booth',
      zone: 'banquette',
      x: 47,
      y: 35,
      w: 14,
      h: 15,
      rotation: 0,
      seatsVisual: 4
    },
    {
      code: '34',
      section: 'Dining Room',
      seats: 4,
      shape: 'booth',
      zone: 'banquette',
      x: 65,
      y: 35,
      w: 14,
      h: 15,
      rotation: 0,
      seatsVisual: 4
    },
    {
      code: '35',
      section: 'Dining Room',
      seats: 4,
      shape: 'booth',
      zone: 'banquette',
      x: 47,
      y: 58,
      w: 14,
      h: 15,
      rotation: 0,
      seatsVisual: 4
    },
    {
      code: '36',
      section: 'Dining Room',
      seats: 4,
      shape: 'booth',
      zone: 'banquette',
      x: 65,
      y: 58,
      w: 14,
      h: 15,
      rotation: 0,
      seatsVisual: 4
    },
    {
      code: '37',
      section: 'Dining Room',
      seats: 2,
      shape: 'square',
      zone: 'oven-rail',
      x: 84,
      y: 20,
      w: 10,
      h: 15,
      rotation: -4,
      seatsVisual: 2
    },
    {
      code: '38',
      section: 'Dining Room',
      seats: 2,
      shape: 'square',
      zone: 'oven-rail',
      x: 84,
      y: 45,
      w: 10,
      h: 15,
      rotation: 4,
      seatsVisual: 2
    },
    {
      code: '39',
      section: 'Dining Room',
      seats: 2,
      shape: 'square',
      zone: 'oven-rail',
      x: 84,
      y: 70,
      w: 10,
      h: 15,
      rotation: -3,
      seatsVisual: 2
    },
    {
      code: '40',
      section: 'Dining Room',
      seats: 4,
      shape: 'round',
      zone: 'front-window',
      x: 10,
      y: 73,
      w: 12,
      h: 17,
      rotation: 2,
      seatsVisual: 4
    },
    {
      code: '41',
      section: 'Dining Room',
      seats: 4,
      shape: 'round',
      zone: 'front-window',
      x: 27,
      y: 73,
      w: 12,
      h: 17,
      rotation: -2,
      seatsVisual: 4
    },
    {
      code: '42',
      section: 'Dining Room',
      seats: 6,
      shape: 'booth',
      zone: 'family-booth',
      x: 47,
      y: 80,
      w: 32,
      h: 12,
      rotation: 0,
      seatsVisual: 6
    },
    {
      code: 'P1',
      section: 'Patio',
      seats: 2,
      shape: 'round',
      zone: 'patio-rail',
      x: 10,
      y: 23,
      w: 12,
      h: 23,
      rotation: -3,
      seatsVisual: 2
    },
    {
      code: 'P2',
      section: 'Patio',
      seats: 2,
      shape: 'round',
      zone: 'patio-rail',
      x: 28,
      y: 23,
      w: 12,
      h: 23,
      rotation: 2,
      seatsVisual: 2
    },
    {
      code: 'P3',
      section: 'Patio',
      seats: 4,
      shape: 'round',
      zone: 'patio-rail',
      x: 46,
      y: 23,
      w: 13,
      h: 24,
      rotation: -1,
      seatsVisual: 4
    },
    {
      code: 'P4',
      section: 'Patio',
      seats: 4,
      shape: 'round',
      zone: 'patio-rail',
      x: 64,
      y: 23,
      w: 13,
      h: 24,
      rotation: 3,
      seatsVisual: 4
    },
    {
      code: 'P5',
      section: 'Patio',
      seats: 4,
      shape: 'square',
      zone: 'garden',
      x: 20,
      y: 63,
      w: 18,
      h: 22,
      rotation: 2,
      seatsVisual: 4
    },
    {
      code: 'P6',
      section: 'Patio',
      seats: 6,
      shape: 'square',
      zone: 'garden',
      x: 48,
      y: 63,
      w: 26,
      h: 22,
      rotation: -2,
      seatsVisual: 6
    },
    {
      code: 'B1',
      section: 'Patio',
      seats: 1,
      shape: 'bar',
      zone: 'counter',
      x: 82,
      y: 17,
      w: 9,
      h: 31,
      rotation: 0,
      seatsVisual: 1
    },
    {
      code: 'B2',
      section: 'Patio',
      seats: 1,
      shape: 'bar',
      zone: 'counter',
      x: 82,
      y: 56,
      w: 9,
      h: 31,
      rotation: 0,
      seatsVisual: 1
    }
  ] as const;
  const serverSections = [
    {
      id: 'andrea',
      name: 'Andrea',
      initials: 'AR',
      station: 'Dining window',
      tableCodes: ['12', '14', '21', '22', '40', '41']
    },
    {
      id: 'marco',
      name: 'Marco',
      initials: 'MO',
      station: 'Banquette wall',
      tableCodes: ['31', '32', '33', '34', '35', '36', '37', '38', '39', '42']
    },
    {
      id: 'sofia',
      name: 'Sofia',
      initials: 'SF',
      station: 'Patio rail',
      tableCodes: ['P1', 'P2', 'P3', 'P4']
    },
    {
      id: 'nico',
      name: 'Nico',
      initials: 'NC',
      station: 'Garden and counter',
      tableCodes: ['P5', 'P6', 'B1', 'B2']
    }
  ] as const;
  const bookingTableCodes = (booking?: { tableCodes?: string[]; tableCode?: string | null } | null) => (booking ? (booking.tableCodes?.length ? booking.tableCodes : booking.tableCode ? [booking.tableCode] : []) : []);
  const serverForTableCode = (tableCode?: string | null) => (tableCode ? serverSections.find((server) => (server.tableCodes as readonly string[]).includes(tableCode)) || null : null);
  const serverForBooking = (booking?: ReservationSummary | null) => bookingTableCodes(booking).map(serverForTableCode).find(Boolean) || null;
  const activeFloorBookings = activeBookings.filter((booking) => rangeOverlapsSlot(booking.startsAt, booking.endsAt, floorFocusTime));
  const activeFloorBlocks = tableBlocks.filter((block) => block.status === 'active' && rangeOverlapsSlot(block.startsAt, block.endsAt, floorFocusTime));
  const bookingsByTable = new Map(activeFloorBookings.flatMap((booking) => (booking.tableCodes?.length ? booking.tableCodes : booking.tableCode ? [booking.tableCode] : []).map((code) => [code, booking] as const)));
  const tableBlocksByTable = new Map(activeFloorBlocks.map((block) => [block.tableCode, block]));
  const selectedTableCodes = selectedBooking ? (selectedBooking.tableCodes?.length ? selectedBooking.tableCodes : selectedBooking.tableCode ? [selectedBooking.tableCode] : []) : [];
  const selectedDisplayTable = selectedBooking?.tableCode || (selectedTableCodes.length ? selectedTableCodes.join('+') : 'pending');
  const selectedServer = serverForBooking(selectedBooking);
  const selectedTurnMinutes = selectedBooking ? Math.round(Math.max(0, new Date(selectedBooking.endsAt).getTime() - new Date(selectedBooking.startsAt).getTime()) / 60000) : 0;
  const selectedTableBlock = selectedTableCodes.map((code) => tableBlocksByTable.get(code)).find(Boolean);
  const inspectedTableCode = selectedTableCode || selectedTableCodes[0] || null;
  const inspectedTable = inspectedTableCode ? floorTables.find((table) => table.code === inspectedTableCode) || null : null;
  const inspectedTableBooking = inspectedTable ? bookingsByTable.get(inspectedTable.code) || null : null;
  const inspectedTableBlock = inspectedTable ? tableBlocksByTable.get(inspectedTable.code) || null : null;
  const inspectedTableServer = inspectedTable ? serverForTableCode(inspectedTable.code) : null;
  const inspectedTableCombos = inspectedTable ? tableCombinations.filter((combo) => combo.tableCodes.includes(inspectedTable.code)) : [];
  const inspectedTableBookings = inspectedTable ? activeBookings.filter((booking) => bookingTableCodes(booking).includes(inspectedTable.code)).sort((a, b) => a.startsAt.localeCompare(b.startsAt)) : [];
  const inspectedNextBooking = inspectedTable ? inspectedTableBookings.find((booking) => booking.reference !== inspectedTableBooking?.reference && timeKeyToMinutes(localTimeKeyFromTimestamp(booking.startsAt)) >= timeKeyToMinutes(floorFocusTime)) || null : null;
  const inspectedTableState = !inspectedTable
    ? 'No table selected'
    : inspectedTableBooking
      ? `${statusLabel(inspectedTableBooking.status)} · ${inspectedTableBooking.guestLabel || floorGuestName(inspectedTableBooking)}`
      : inspectedTableBlock
        ? `Blocked · ${blockWindowLabel(inspectedTableBlock)}`
        : activeSeatCandidate && activeSeatCandidate.partySize <= inspectedTable.seats
          ? 'Ready to seat selected party'
          : activeSeatCandidate && activeSeatCandidate.partySize > inspectedTable.seats
            ? `Too small for ${activeSeatCandidate.partySize} guests`
            : 'Open for booking';
  const selectedServiceStage = selectedBooking?.serviceStage || 'not_started';
  const selectedNextServiceStage = selectedBooking?.status === 'seated' ? nextServiceStage(selectedServiceStage) : null;
  const selectedTurnRisk = turnRiskForBooking(selectedBooking);
  const selectedArrivalState = arrivalStateForBooking(selectedBooking, operatorNowMs);
  const selectedServiceAction = selectedBooking
    ? selectedBooking.status === 'confirmed'
      ? {
          label: 'Next: check in',
          detail: 'Greet the party, confirm guest notes, then check in before seating.'
        }
      : selectedBooking.status === 'checked_in'
        ? {
            label: 'Next: seat from floor',
            detail: selectedTableCodes.length ? `Confirm table ${selectedDisplayTable} or move to another open table.` : 'Tap an open compatible table from the floor map.'
          }
        : selectedBooking.status === 'seated'
          ? selectedNextServiceStage
            ? {
                label: `Next: ${serviceStageLabel(selectedNextServiceStage)}`,
                detail: `${turnRiskLabel(selectedTurnRisk)}. ${serviceStageCopy(selectedServiceStage)}`
              }
            : {
                label: 'Next: finish table',
                detail: `${turnRiskLabel(selectedTurnRisk)}. Payment is complete and the table can be closed.`
              }
          : selectedBooking.status === 'completed'
            ? {
                label: 'Turn complete',
                detail: 'Table is closed out for this synthetic service.'
              }
            : selectedBooking.status === 'no_show'
              ? {
                  label: 'No-show',
                  detail: 'This party was marked no-show and removed from live service.'
                }
              : {
                  label: 'No active action',
                  detail: 'This party is cancelled or inactive.'
                }
    : null;
  const selectedLifecycleClosed = selectedBooking ? CLOSED_BOOKING_STATUSES.includes(selectedBooking.status) : true;
  const selectedCanCheckIn = Boolean(selectedBooking && selectedBooking.status === 'confirmed');
  const selectedCanSeatFromFloor = Boolean(selectedBooking && ['confirmed', 'checked_in'].includes(selectedBooking.status));
  const selectedCanFinish = Boolean(selectedBooking && ['checked_in', 'seated'].includes(selectedBooking.status));
  const selectedCanCancel = Boolean(selectedBooking && !selectedLifecycleClosed);
  const selectedCanNoShow = Boolean(selectedBooking && ['confirmed', 'checked_in'].includes(selectedBooking.status));
  const selectedCommandState = selectedBooking
    ? selectedBooking.status === 'confirmed'
      ? { label: 'Arrival', value: selectedArrivalState.label }
      : selectedBooking.status === 'checked_in'
        ? {
            label: 'Floor',
            value: selectedDisplayTable === 'pending' ? 'Pick table' : selectedDisplayTable
          }
        : selectedBooking.status === 'seated'
          ? { label: 'Stage', value: serviceStageLabel(selectedServiceStage) }
          : { label: 'State', value: statusLabel(selectedBooking.status) }
    : null;
  const selectedPreferenceTags = selectedBookingProfile?.preferences?.length ? selectedBookingProfile.preferences : selectedBooking?.guestPreferences || [];
  const selectedProfileTags = selectedBookingProfile?.tags?.length ? selectedBookingProfile.tags : selectedBooking?.guestTags || [];
  const selectedPrivateNote = selectedBookingProfile?.privateNote || selectedBooking?.privateNotePreview || '';
  const selectedRecentVisits = selectedBookingProfile?.visits?.slice(0, 3) || [];
  const selectedReliability = guestReliabilitySummary(selectedBookingProfile || selectedBooking);
  const selectedBookingCreatedAt = selectedBooking ? (selectedBooking as ReservationSummary & { createdAt?: string }).createdAt : null;
  const selectedPolicyCutoffLabel = selectedBooking ? formatLocalTime(new Date(new Date(selectedBooking.startsAt).getTime() - 2 * 60 * 60 * 1000).toISOString()) : '';
  const selectedDemoFeeReview = selectedBooking && demoFeeReview?.reference === selectedBooking.reference ? demoFeeReview : null;
  const selectedFeeReviewRows = selectedBooking
    ? [
        {
          label: 'Late-cancel review',
          value: feeReviewAmountLabel('late_cancel'),
          detail: `${feeReviewToneForStatus(selectedBooking.status, 'late_cancel')}. Manager review only; no card charge exists in this demo.`
        },
        {
          label: 'No-show review',
          value: feeReviewAmountLabel('no_show'),
          detail: `${feeReviewToneForStatus(selectedBooking.status, 'no_show')}. Manager review only; no card charge exists in this demo.`
        }
      ]
    : [];
  const selectedPolicyRows = selectedBooking
    ? [
        {
          label: 'Card guarantee',
          value: 'Demo only',
          detail: 'No card token, deposit, or Resy payment is collected in this pitch build.'
        },
        {
          label: 'Cancellation window',
          value: selectedPolicyCutoffLabel ? `Until ${selectedPolicyCutoffLabel}` : 'Policy pending',
          detail: selectedBooking.status === 'cancelled' ? 'Cancelled parties are closed and capacity is released.' : 'Cancel requires confirmation. Fee review stays manager-only and demo-only.'
        },
        {
          label: 'No-show policy',
          value: selectedBooking.status === 'no_show' ? 'No-show logged' : 'Host review',
          detail: selectedBooking.status === 'no_show' ? 'No-show is separate from cancellation and the table is back in inventory.' : 'Use No-show only for missed arrivals so reports separate it from cancellations.'
        },
        {
          label: 'SMS status',
          value: smsReadiness?.enabled ? 'Approved test' : 'Off',
          detail: smsReadiness?.enabled ? 'Only allowlisted tester messages are enabled.' : 'No confirmation, fee, refund, or cancellation text is sent while carrier approval is pending.'
        }
      ]
    : [];
  const selectedFailedOperatorAction = selectedBooking && failedOperatorAction?.reference === selectedBooking.reference ? failedOperatorAction : null;
  const selectedPersistentActionRows = selectedBooking
    ? (() => {
        const seenIds = new Set<string>();
        const seenActions = new Set<string>();
        return [...(selectedBooking.auditEvents || []), ...(state?.auditEvents || []).filter((event) => event.bookingReference === selectedBooking.reference)]
          .map((event) => ({ ...event, bookingReference: selectedBooking.reference }))
          .filter((event) => hasStaffAudit(event))
          .filter((event) => isSelectedBookingAuditEvent(event))
          .sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime())
          .filter((event) => {
            const idKey = event.id ? `id:${event.id}` : '';
            const actionKey = auditSemanticKey(event);
            if ((idKey && seenIds.has(idKey)) || seenActions.has(actionKey)) return false;
            if (idKey) seenIds.add(idKey);
            seenActions.add(actionKey);
            return true;
          })
          .slice(0, 4)
          .map((event) => {
            return {
              key: `audit-${event.id}`,
              tone: auditActionTone(event),
              title: auditActionTitle(event),
              meta: auditStaffMeta(event),
              detail: auditActionDetail(event)
            };
          });
      })()
    : [];
  const persistedActivityTitles = new Set(selectedPersistentActionRows.map((row) => row.title));
  const selectedSessionActionRows = selectedBooking
    ? operatorActionLog
        .filter((entry) => entry.reference === selectedBooking.reference || entry.targetKey === selectedBooking.reference)
        .filter((entry) => !persistedActivityTitles.has(entry.title))
        .slice(0, 4)
        .map((entry) => ({
          key: entry.id,
          tone: entry.tone,
          title: entry.title,
          meta: entry.meta,
          detail: entry.detail
        }))
    : [];
  const selectedActivityRows = selectedBooking
    ? [
        ...selectedSessionActionRows,
        ...selectedPersistentActionRows,
        selectedFailedOperatorAction
          ? {
              key: `failed-${selectedFailedOperatorAction.createdAt}`,
              tone: 'error',
              title: selectedFailedOperatorAction.actionLabel,
              meta: `Needs retry · ${formatSyncTime(selectedFailedOperatorAction.createdAt)}`,
              detail: selectedFailedOperatorAction.detail
            }
          : null,
        {
          key: 'service',
          tone: selectedBooking.status === 'seated' ? 'service' : selectedBooking.status,
          title: selectedBooking.status === 'seated' ? serviceStageLabel(selectedServiceStage) : statusLabel(selectedBooking.status),
          meta: selectedBooking.serviceStageUpdatedAt ? `Updated ${formatLocalTime(selectedBooking.serviceStageUpdatedAt)}` : 'Current state',
          detail: selectedBooking.status === 'seated' ? `${turnRiskLabel(selectedTurnRisk)} · ${selectedServiceAction?.label || 'Track course timing'}` : selectedServiceAction?.detail || 'No active service action.'
        },
        {
          key: 'table',
          tone: selectedTableCodes.length ? 'table' : 'attention',
          title: selectedTableCodes.length ? `Table ${selectedDisplayTable}` : 'Needs table',
          meta: selectedServer ? selectedServer.name : 'Floor',
          detail: selectedTableCodes.length ? `${selectedServer ? `${selectedServer.station} · ` : ''}${selectedBooking.section === 'indoor' ? 'Dining room' : 'Patio'} assignment` : 'Seat from the floor map or Timeline.'
        },
        {
          key: 'arrival',
          tone: selectedArrivalState.key,
          title: selectedArrivalState.label,
          meta: 'Arrival',
          detail: selectedArrivalState.detail
        },
        selectedBookingProfile
          ? {
              key: 'profile',
              tone: 'profile',
              title: `${selectedBookingProfile.visitCount} ${selectedBookingProfile.visitCount === 1 ? 'visit' : 'visits'}`,
              meta: 'Guest record',
              detail: [...selectedProfileTags.slice(0, 2), ...selectedPreferenceTags.slice(0, 2)].join(' · ') || 'No saved tags or preferences.'
            }
          : null,
        selectedBookingProfile
          ? {
              key: 'reliability',
              tone: selectedReliability.key === 'watch' ? 'no_show' : selectedReliability.key === 'caution' ? 'cancelled' : 'profile',
              title: selectedReliability.label,
              meta: 'Reliability',
              detail: selectedReliability.detail
            }
          : null,
        selectedBooking.operatorNote || selectedPrivateNote
          ? {
              key: 'note',
              tone: 'note',
              title: selectedBooking.operatorNote ? 'Host note' : 'Private note',
              meta: 'Staff intel',
              detail: selectedBooking.operatorNote || selectedPrivateNote
            }
          : null,
        {
          key: 'booking',
          tone: 'booking',
          title: 'Reservation created',
          meta: selectedBookingCreatedAt ? formatLocalTime(selectedBookingCreatedAt) : selectedServiceLabel,
          detail: `${selectedBooking.reference} · ${selectedBooking.partySize} guests · ${formatLocalTime(selectedBooking.startsAt)}`
        },
        {
          key: 'sync',
          tone: syncStatusClass,
          title: syncStatusLabel,
          meta: lastSyncAtMs ? formatSyncTime(lastSyncAtMs) : 'Pending',
          detail: syncStatusDetail
        }
      ].filter(
        (
          row
        ): row is {
          key: string;
          tone: string;
          title: string;
          meta: string;
          detail: string;
        } => Boolean(row)
      )
    : [];
  const hasVipSignal = (booking: ReservationSummary) => (booking.guestTags || []).some((tag) => tag.toLowerCase().includes('vip'));
  const hasNoteSignal = (booking: ReservationSummary) => Boolean(booking.operatorNote || booking.privateNotePreview || (booking.guestPreferences || []).length);
  const hasMissingMobileSignal = (booking: ReservationSummary) => !lastTenPhoneDigits(booking.contact || '');
  const textAuditEventsForTarget = (targetKey: string, booking?: ReservationSummary | null) => {
    const seen = new Set<string>();
    return [...(booking?.auditEvents || []), ...(state?.auditEvents || [])]
      .filter(isTextAuditEvent)
      .filter((event) => textAuditTargetKey(event) === targetKey || event.bookingReference === targetKey)
      .sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime())
      .filter((event) => {
        const key = event.id || `${event.action}|${event.createdAt}|${textAuditTargetKey(event)}|${textFromAuditDetail(event, 'body')}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  };
  const latestTextReadMsForTarget = (targetKey: string, booking?: ReservationSummary | null) => textAuditEventsForTarget(targetKey, booking)
    .filter((event) => event.action === 'operator_message_read')
    .reduce((latest, event) => Math.max(latest, new Date(event.createdAt).getTime() || 0), 0);
  const latestGuestReplyForBooking = (booking: ReservationSummary): StagedTextPreview | null => {
    const event = textAuditEventsForTarget(booking.reference, booking).find((item) => item.action === 'operator_guest_reply_preview');
    if (!event) return null;
    return {
      id: event.id || `audit_guest_reply_${booking.reference}_${event.createdAt}`,
      targetKey: booking.reference,
      label: textAuditLabel(event),
      body: textFromAuditDetail(event, 'body') || 'Guest reply saved.',
      side: 'guest',
      triage: textFromAuditDetail(event, 'triage') || 'Needs host review',
      createdAt: new Date(event.createdAt).getTime() || Date.now()
    };
  };
  const guestReplyForBooking = (booking: ReservationSummary) => stagedTextPreviews.find((message) => message.side === 'guest' && message.targetKey === booking.reference) || latestGuestReplyForBooking(booking);
  const hasUnreadGuestReplySignal = (booking: ReservationSummary) => {
    const localUnread = stagedTextPreviews.some((message) => message.side === 'guest' && message.targetKey === booking.reference) && !readTextTargetKeys.includes(booking.reference);
    const latestReply = latestGuestReplyForBooking(booking);
    const latestReplyMs = latestReply ? new Date(latestReply.createdAt).getTime() || 0 : 0;
    return localUnread || (latestReplyMs > latestTextReadMsForTarget(booking.reference, booking));
  };

  const queueMatches = (booking: ReservationSummary & { tableCode?: string; createdAt?: string }) => {
    if (queueFilter === 'Notify' || queueFilter === 'Waitlist') return false;
    const arrivalState = arrivalStateForBooking(booking, operatorNowMs);
    const queueBucketMatches =
      queueFilter === 'Booked'
        ? booking.status === 'confirmed'
        : queueFilter === 'Seated'
          ? booking.status === 'seated'
          : queueFilter === 'Done'
            ? booking.status === 'completed'
            : queueFilter === 'Cancelled'
              ? booking.status === 'cancelled'
              : queueFilter === 'No-show'
                ? booking.status === 'no_show'
                : true;
    if (!queueBucketMatches) return false;
    if (arrivalFilter === 'Late' && arrivalState.key !== 'late') return false;
    if (arrivalFilter === 'Due now' && arrivalState.key !== 'due') return false;
    if (arrivalFilter === 'Here' && arrivalState.key !== 'arrived') return false;
    if (arrivalFilter === 'Unseated' && ['seated', ...CLOSED_BOOKING_STATUSES].includes(booking.status)) return false;
    if (guestSignalFilter === 'VIP' && !hasVipSignal(booking)) return false;
    if (guestSignalFilter === 'Notes' && !hasNoteSignal(booking)) return false;
    if (guestSignalFilter === 'No mobile' && !hasMissingMobileSignal(booking)) return false;
    if (guestSignalFilter === 'Replies' && !hasUnreadGuestReplySignal(booking)) return false;
    return true;
  };
  const partyMatches = (booking: ReservationSummary) => {
    if (!partySizeFilter) return true;
    if (partySizeFilter === '7+') return booking.partySize >= 7;
    return booking.partySize === partySizeFilter;
  };
  const searchMatches = (booking: ReservationSummary & { tableCode?: string }) => {
    const rawQuery = queueSearch.trim();
    const query = rawQuery.toLowerCase();
    if (!query) return true;
    const queryDigits = lastTenPhoneDigits(rawQuery);
    const textFields = [
      booking.reference,
      booking.guestLabel || 'Demo Guest',
      booking.contact || '',
      booking.section,
      booking.tableCode || '',
      ...(booking.tableCodes || []),
      ...(booking.guestTags || []),
      ...(booking.guestPreferences || []),
      booking.operatorNote || '',
      booking.privateNotePreview || '',
      formatLocalTime(booking.startsAt)
    ];
    if (textFields.some((value) => value.toLowerCase().includes(query))) return true;
    return Boolean(queryDigits && lastTenPhoneDigits(booking.contact || '').includes(queryDigits));
  };
  const queueNoteForBooking = (booking: ReservationSummary) => booking.operatorNote || booking.privateNotePreview || '';
  const noteAuditEventsForBooking = (booking: ReservationSummary) => {
    const seen = new Set<string>();
    return [...(booking.auditEvents || []), ...(state?.auditEvents || []).filter((event) => event.bookingReference === booking.reference)]
      .map((event) => ({ ...event, bookingReference: booking.reference }))
      .filter((event) => ['operator_edit', 'operator_reservation_edit'].includes(event.action))
      .sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime())
      .filter((event) => {
        const key = event.id || auditSemanticKey(event);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  };
  const noteProvenanceForBooking = (booking: ReservationSummary) => {
    if (!booking.operatorNote) return '';
    const events = noteAuditEventsForBooking(booking);
    const event = events.find(isOperatorNoteAuditEvent) || events.find((entry) => Boolean(auditStaffName(entry) || entry.actor));
    return event ? auditNoteProvenanceMeta(event) : '';
  };
  const selectedNoteProvenance = selectedBooking ? noteProvenanceForBooking(selectedBooking) : '';
  const visibleBookings = sortBookingsForQueue(bookings.filter((booking) => queueMatches(booking) && partyMatches(booking) && searchMatches(booking)), queueSort);
  const activeQueueSort = QUEUE_SORT_OPTIONS.find((option) => option.value === queueSort) || QUEUE_SORT_OPTIONS[0];
  const activeQueueFacetChips = [
    queueFilter !== 'All' && queueFilter !== 'Notify' && queueFilter !== 'Waitlist'
      ? {
          key: 'queue',
          label: `${queueFilter} queue`,
          onClear: () => setQueueFilter('All')
        }
      : null,
    arrivalFilter
      ? {
          key: 'arrival',
          label: arrivalFilter,
          onClear: () => setArrivalFilter(null)
        }
      : null,
    guestSignalFilter
      ? {
          key: 'signal',
          label: guestSignalFilter,
          onClear: () => setGuestSignalFilter(null)
        }
      : null
  ].filter((chip): chip is { key: string; label: string; onClear: () => void } => Boolean(chip));
  const queueSummaryLabel = [`${queueFilter} queue`, arrivalFilter, guestSignalFilter].filter(Boolean).join(' + ');
  const openHolds = holds.filter((hold) => !['confirmed', 'cancelled', 'expired'].includes(hold.status));
  const waitlistMatches = (entry: WaitlistEntry) => {
    const query = queueSearch.trim().toLowerCase();
    if (!query) return true;
    return [entry.guestLabel, entry.id, entry.section || 'either', entry.requestedTime, entry.reference || '', entry.tableCode || ''].some((value) => value.toLowerCase().includes(query));
  };
  const waitlistPartyMatches = (entry: WaitlistEntry) => {
    if (!partySizeFilter) return true;
    if (partySizeFilter === '7+') return entry.partySize >= 7;
    return entry.partySize === partySizeFilter;
  };
  const notifyMatches = (entry: NotifyRequest) => {
    const query = queueSearch.trim().toLowerCase();
    if (!query) return true;
    return [entry.guestLabel, entry.id, entry.section || 'either', entry.requestedTime, entry.note || '', entry.status].some((value) => value.toLowerCase().includes(query));
  };
  const notifyPartyMatches = (entry: NotifyRequest) => {
    if (!partySizeFilter) return true;
    if (partySizeFilter === '7+') return entry.partySize >= 7;
    return entry.partySize === partySizeFilter;
  };
  const visibleWaitlist = queueFilter === 'Waitlist' || queueFilter === 'All' ? waitQuoteRows.map((row) => row.entry).filter((entry) => waitlistPartyMatches(entry) && waitlistMatches(entry)) : [];
  const visibleHolds = queueFilter === 'Waitlist' ? openHolds : [];
  const visibleNotifyRequests = queueFilter === 'Notify' ? activeNotifyRequests.filter((entry) => notifyPartyMatches(entry) && notifyMatches(entry)) : [];
  const visibleQueueRowCount = visibleBookings.length + visibleWaitlist.length + visibleHolds.length + visibleNotifyRequests.length;
  const visibleActiveCovers = visibleBookings.filter((booking) => !CLOSED_BOOKING_STATUSES.includes(booking.status)).reduce((total, booking) => total + booking.partySize, 0);
  const profileMatches = (profile: GuestProfile) => {
    const query = queueSearch.trim().toLowerCase();
    if (!query) return true;
    return [profile.guestLabel, profile.contact || '', ...profile.tags, ...profile.preferences, ...profile.visits.map((visit) => visit.reference)].some((value) => value.toLowerCase().includes(query));
  };
  const visibleProfiles = profiles.filter(profileMatches);
  const smsStatusLabel = smsReadiness?.enabled ? 'Ready for approved test texts' : smsReadiness?.ok ? 'Disabled until carrier approval' : 'Readiness unavailable';
  const smsModeLabel = smsReadiness?.mode === 'test' ? 'Test mode' : 'Disabled mode';
  const smsReadinessRows = [
    {
      label: 'Conversation DB',
      ready: Boolean(smsReadiness?.database),
      detail: 'Private SMS state'
    },
    {
      label: 'AI interpreter',
      ready: Boolean(smsReadiness?.ai),
      detail: 'Reservation intent parsing'
    },
    {
      label: 'Webhook secret',
      ready: Boolean(smsReadiness?.webhook),
      detail: 'Signed Twilio callbacks'
    },
    {
      label: 'Test allowlist',
      ready: Boolean(smsReadiness?.allowlist),
      detail: 'Approved tester only'
    },
    {
      label: 'Carrier approval',
      ready: Boolean(smsReadiness?.carrierApproved),
      detail: 'Required before live SMS'
    }
  ];
  const lateTextBookings = activeBookings.filter((booking) => arrivalStateForBooking(booking, operatorNowMs).key === 'late');
  const dueTextBookings = activeBookings.filter((booking) => arrivalStateForBooking(booking, operatorNowMs).key === 'due');
  const textNoMobileCount = activeBookings.filter((booking) => !lastTenPhoneDigits(booking.contact || '')).length + openWaitlist.filter((entry) => !lastTenPhoneDigits(entry.contact || '')).length + activeNotifyRequests.filter((entry) => !lastTenPhoneDigits(entry.contact || '')).length;
  const textTemplates = [
    ...(selectedBooking
      ? [
          {
            label: 'Confirm reservation',
            body: `Guantonio's: ${selectedBooking.guestLabel || 'Guest'} is confirmed for ${selectedBooking.partySize} at ${formatLocalTime(selectedBooking.startsAt)} ${selectedBooking.section}. Reservation ${selectedBooking.reference}. Reply HELP for help or STOP to opt out.`
          },
          {
            label: 'Running behind',
            body: `Guantonio's: We are running a few minutes behind for ${formatLocalTime(selectedBooking.startsAt)}. We will keep your table status updated. Reservation ${selectedBooking.reference}.`
          },
          {
            label: 'Cancel help',
            body: `Guantonio's: Reply CONFIRM CANCEL only if you want to cancel ${selectedBooking.reference}. Reply VIEW to keep the reservation.`
          }
        ]
      : []),
    ...(selectedWaitlistEntry
      ? [
          {
            label: 'Table ready',
            body: `Guantonio's: ${selectedWaitlistEntry.guestLabel}, your table is ready. Please check in at the host stand. Reply HELP for help or STOP to opt out.`
          },
          {
            label: 'Wait update',
            body: `Guantonio's: ${selectedWaitlistEntry.guestLabel}, your quoted wait is about ${selectedWaitlistEntry.quotedWaitMinutes} minutes. Reply CANCEL to leave the waitlist.`
          }
        ]
      : [])
  ];
  const textMessageTarget = selectedBooking
    ? {
        key: selectedBooking.reference,
        reference: selectedBooking.reference,
        booking: selectedBooking,
        waitlistEntry: null as WaitlistEntry | null,
        label: selectedBooking.guestLabel || 'Guest',
        contact: selectedBooking.contact || selectedBookingProfile?.contact || 'No mobile',
        context: `${selectedBooking.reference} · ${selectedBooking.partySize} guests · ${formatLocalTime(selectedBooking.startsAt)} · ${selectedBooking.section}`,
        note: selectedBooking.operatorNote || selectedPrivateNote || ''
      }
    : selectedWaitlistEntry
      ? {
          key: `wait-${selectedWaitlistEntry.id}`,
          reference: undefined,
          booking: null as ReservationSummary | null,
          waitlistEntry: selectedWaitlistEntry,
          label: selectedWaitlistEntry.guestLabel,
          contact: selectedWaitlistEntry.contact || 'No mobile',
          context: `Waitlist · ${selectedWaitlistEntry.partySize} guests · ${formatLocalTime(selectedWaitlistEntry.startsAt)} · ${selectedWaitlistEntry.section || 'either'}`,
          note: selectedWaitlistEntry.note || ''
        }
      : null;
  const inboundReplyOptions = textMessageTarget
    ? selectedBooking
      ? [
          {
            label: 'On the way',
            body: `On our way to ${formatLocalTime(selectedBooking.startsAt)}. We are about 5 minutes out.`,
            triage: 'Arrival reply · keep reservation active'
          },
          {
            label: 'Confirm cancel',
            body: `CONFIRM CANCEL ${selectedBooking.reference}`,
            triage: 'Cancellation intent · staff must confirm before cancelling'
          },
          {
            label: 'Change request',
            body: `Can we move ${selectedBooking.reference} to a later time tonight?`,
            triage: 'Change request · check Availability before editing'
          }
        ]
      : selectedWaitlistEntry
        ? [
            {
              label: 'Still waiting',
              body: 'Still nearby and waiting for the table.',
              triage: 'Waitlist reply · keep party waiting'
            },
            {
              label: 'Cancel wait',
              body: 'Cancel our waitlist spot please.',
              triage: 'Waitlist cancel intent · staff must review before closing'
            },
            {
              label: 'Need ETA',
              body: 'How much longer is the wait?',
              triage: 'Wait update request · send quote update preview'
            }
          ]
        : []
    : [];
  const textTargetAuditEvents = textMessageTarget ? textAuditEventsForTarget(textMessageTarget.key, textMessageTarget.booking).filter((event) => event.action !== 'operator_message_read') : [];
  const textTargetPersistedMessages = textTargetAuditEvents.slice(0, 6);
  const textTargetStagedPreviews = textMessageTarget ? stagedTextPreviews.filter((message) => message.targetKey === textMessageTarget.key).slice(0, 3) : [];
  const textTargetPreviewEvents = textMessageTarget
    ? notifications
        .filter((notification) => {
          const message = typeof notification.preview.message === 'string' ? notification.preview.message : '';
          return !message || message.includes(textMessageTarget.key) || message.includes(textMessageTarget.label);
        })
        .slice(0, 2)
    : [];
  const textThreadRows = textMessageTarget
    ? [
        {
          key: 'target',
          side: 'system',
          label: 'Selected party',
          body: textMessageTarget.context,
          meta: 'Live iPad context'
        },
        textMessageTarget.note
          ? {
              key: 'note',
              side: 'guest',
              label: 'Guest or staff note',
              body: textMessageTarget.note,
              meta: 'Attached to profile or booking'
            }
          : null,
        ...textTargetPreviewEvents.map((notification, index) => ({
          key: `preview-${notification.createdAt}-${index}`,
          side: 'operator',
          label: notification.eventType.replace(/_/g, ' '),
          body: typeof notification.preview.message === 'string' ? notification.preview.message : 'Preview event created. No live text was sent.',
          meta: `${formatLocalTime(notification.createdAt)} · ${statusLabel(notification.status)}`
        })),
        ...textTargetPersistedMessages.map((event) => ({
          key: `audit-message-${event.id}`,
          side: textAuditSide(event),
          label: textAuditLabel(event),
          body: textFromAuditDetail(event, 'body') || 'Preview message saved.',
          meta: `${auditStaffMeta(event)} · ${textFromAuditDetail(event, 'triage') || 'saved to operator thread'}`
        })),
        ...textTargetStagedPreviews.map((message) => ({
          key: message.id,
          side: message.side || 'operator',
          label: message.label,
          body: message.body,
          meta: `${formatSyncTime(message.createdAt)} · ${message.triage || 'staged preview only'}`
        }))
      ].filter(
        (
          row
        ): row is {
          key: string;
          side: string;
          label: string;
          body: string;
          meta: string;
        } => Boolean(row)
      )
    : [];
  const arrivalTriageGroups: Array<{ label: QueueArrivalFilter; stateKey: string; count: number; detail: string }> = [
    {
      label: 'Late',
      stateKey: 'late',
      count: activeBookings.filter((booking) => arrivalStateForBooking(booking, operatorNowMs).key === 'late').length,
      detail: 'Need attention'
    },
    {
      label: 'Due now',
      stateKey: 'due',
      count: activeBookings.filter((booking) => arrivalStateForBooking(booking, operatorNowMs).key === 'due').length,
      detail: 'At this slot'
    },
    {
      label: 'Here',
      stateKey: 'arrived',
      count: activeBookings.filter((booking) => arrivalStateForBooking(booking, operatorNowMs).key === 'arrived').length,
      detail: 'Checked in'
    },
    {
      label: 'Unseated',
      stateKey: 'unseated',
      count: activeBookings.filter((booking) => !['seated', ...CLOSED_BOOKING_STATUSES].includes(booking.status)).length,
      detail: 'Seat next'
    }
  ];
  const guestSignalGroups: Array<{ label: QueueGuestSignalFilter; stateKey: string; count: number; detail: string }> = [
    { label: 'VIP', stateKey: 'vip', count: bookings.filter(hasVipSignal).length, detail: 'Guest tags' },
    { label: 'Notes', stateKey: 'notes', count: bookings.filter(hasNoteSignal).length, detail: 'Host context' },
    { label: 'No mobile', stateKey: 'mobile', count: activeBookings.filter(hasMissingMobileSignal).length, detail: 'Capture phone' },
    { label: 'Replies', stateKey: 'replies', count: bookings.filter(hasUnreadGuestReplySignal).length, detail: 'Unread guest text' }
  ];
  const railGroups = [
    { label: 'All', count: bookings.length },
    { label: 'Notify', count: notifyRequestCount },
    { label: 'Waitlist', count: waitlistCount },
    { label: 'Booked', count: bookedCount },
    { label: 'Seated', count: seatedCount },
    { label: 'Done', count: completedCount },
    { label: 'Cancelled', count: cancelledCount },
    { label: 'No-show', count: noShowCount }
  ];
  const defaultPacingLimit = 10;
  const pacingRulesBySlot = new Map(pacingRules.map((rule) => [rule.slotTime, rule]));
  const selectedPacingRule = pacingRulesBySlot.get(pacingSlotTime) || null;
  const availabilityPartySize = explicitSelectedBooking?.partySize || selectedWaitlistEntry?.partySize || (typeof partySizeFilter === 'number' ? partySizeFilter : partySizeFilter === '7+' ? 7 : bookPartySize || 2);
  const partyContextLabel = operatorMode === 'availability' ? `Showing ${availabilityPartySize} tops` : partySizeFilter ? `Showing ${partySizeFilter} tops` : 'View';
  const operatorViewLabel =
    activeRail === 'Book'
      ? 'Book'
      : activeRail === 'Wait'
        ? 'Waitlist'
        : activeRail === 'Guests'
          ? 'Guests'
          : activeRail === 'Texts'
            ? 'Messages'
            : operatorMode === 'availability'
              ? 'Availability Board'
              : operatorMode === 'timeline'
                ? 'Timeline'
                : operatorMode === 'reports'
                  ? 'Daily Report'
                  : 'Floor Plan';
  const timelineGridTemplate = `96px repeat(${timeSlots.length}, minmax(76px, 1fr))`;
  const serviceCountedBookings = bookings.filter((booking) => !['cancelled', 'no_show'].includes(booking.status));
  const reportCovers = serviceCountedBookings.reduce((total, booking) => total + booking.partySize, 0);
  const completedCovers = bookings.filter((booking) => booking.status === 'completed').reduce((total, booking) => total + booking.partySize, 0);
  const cancelledCovers = bookings.filter((booking) => booking.status === 'cancelled').reduce((total, booking) => total + booking.partySize, 0);
  const noShowCovers = bookings.filter((booking) => booking.status === 'no_show').reduce((total, booking) => total + booking.partySize, 0);
  const lostCovers = cancelledCovers + noShowCovers;
  const averagePartySize = serviceCountedBookings.length ? (reportCovers / serviceCountedBookings.length).toFixed(1) : '0.0';
  const statusCoverReport = [
    {
      label: 'Booked',
      parties: bookings.filter((booking) => booking.status === 'confirmed').length,
      covers: bookings.filter((booking) => booking.status === 'confirmed').reduce((total, booking) => total + booking.partySize, 0)
    },
    {
      label: 'Checked in',
      parties: bookings.filter((booking) => booking.status === 'checked_in').length,
      covers: bookings.filter((booking) => booking.status === 'checked_in').reduce((total, booking) => total + booking.partySize, 0)
    },
    {
      label: 'Seated',
      parties: bookings.filter((booking) => booking.status === 'seated').length,
      covers: bookings.filter((booking) => booking.status === 'seated').reduce((total, booking) => total + booking.partySize, 0)
    },
    {
      label: 'Finished',
      parties: bookings.filter((booking) => booking.status === 'completed').length,
      covers: completedCovers
    },
    { label: 'Cancelled', parties: cancelledCount, covers: cancelledCovers },
    { label: 'No-show', parties: noShowCount, covers: noShowCovers }
  ];
  const sectionCoverReport = (['indoor', 'outdoor'] as SeatingSection[]).map((section) => {
    const sectionBookings = serviceCountedBookings.filter((booking) => booking.section === section);
    return {
      section,
      label: section === 'indoor' ? 'Dining room' : 'Patio',
      parties: sectionBookings.length,
      covers: sectionBookings.reduce((total, booking) => total + booking.partySize, 0)
    };
  });
  const reportOccupiedTableCodes = new Set(Array.from(bookingsByTable.keys()));
  const reportTotalSeats = floorTables.reduce((total, table) => total + table.seats, 0);
  const reportOccupiedSeats = floorTables.filter((table) => reportOccupiedTableCodes.has(table.code)).reduce((total, table) => total + table.seats, 0);
  const reportBlockedTables = tableBlocks.filter((block) => block.status === 'active').length;
  const reportOpenTables = Math.max(0, floorTables.length - reportOccupiedTableCodes.size - reportBlockedTables);
  const reportUtilization = reportTotalSeats ? Math.round((reportOccupiedSeats / reportTotalSeats) * 100) : 0;
  const floorServerRows = serverSections.map((server) => {
    const tableCodes = server.tableCodes as readonly string[];
    const assignedBookings = bookings.filter((booking) => bookingTableCodes(booking).some((code) => tableCodes.includes(code)));
    const activeAssigned = activeFloorBookings.filter((booking) => bookingTableCodes(booking).some((code) => tableCodes.includes(code)));
    const seatedBookings = activeAssigned.filter((booking) => booking.status === 'seated');
    const upcomingBookings = assignedBookings.filter((booking) => ['confirmed', 'checked_in'].includes(booking.status));
    const completedBookings = assignedBookings.filter((booking) => booking.status === 'completed');
    const openTables = tableCodes.filter((code) => !bookingsByTable.has(code) && !tableBlocksByTable.has(code)).length;
    const turnAlerts = seatedBookings.filter((booking) => ['approaching_turn', 'over_turn', 'ready_to_turn'].includes(turnRiskForBooking(booking))).length;
    return {
      ...server,
      tableCount: tableCodes.length,
      activeCovers: activeAssigned.reduce((total, booking) => total + booking.partySize, 0),
      seatedTables: seatedBookings.length,
      upcomingParties: upcomingBookings.length,
      completedCovers: completedBookings.reduce((total, booking) => total + booking.partySize, 0),
      openTables,
      turnAlerts
    };
  });
  const nextServerRow =
    [...floorServerRows]
      .filter((row) => row.openTables > 0)
      .sort((a, b) => a.activeCovers - b.activeCovers || a.upcomingParties - b.upcomingParties || a.seatedTables - b.seatedTables || a.name.localeCompare(b.name))[0] || floorServerRows[0];
  const inspectedTableIsNextServer = Boolean(inspectedTable && inspectedTableServer && nextServerRow && inspectedTableServer.id === nextServerRow.id && !inspectedTableBooking && !inspectedTableBlock);
  const lastSeatedServerBooking = [...activeBookings].filter((booking) => booking.status === 'seated' && serverForBooking(booking)).sort((a, b) => (new Date(b.serviceStageUpdatedAt || b.startsAt).getTime() || 0) - (new Date(a.serviceStageUpdatedAt || a.startsAt).getTime() || 0))[0] || null;
  const lastSeatedServer = serverForBooking(lastSeatedServerBooking);
  const averageWaitQuote = openWaitlist.length ? Math.round(openWaitlist.reduce((total, entry) => total + entry.quotedWaitMinutes, 0) / openWaitlist.length) : 0;
  const notifiedWaitlist = openWaitlist.filter((entry) => entry.status === 'notified').length;
  const railItems: Array<{
    icon: string;
    label: OperatorRailSection;
    count: number;
  }> = [
    { icon: 'book', label: 'Book', count: bookedCount },
    {
      icon: 'floor',
      label: 'Floor',
      count: activeBookings.length + tableBlocks.length + tableCombinations.length
    },
    { icon: 'wait', label: 'Wait', count: waitlistCount },
    { icon: 'guest', label: 'Guests', count: profiles.length },
    { icon: 'texts', label: 'Texts', count: previewCount },
    {
      icon: 'reports',
      label: 'Reports',
      count: reportAttentionCount || reportCovers
    }
  ];
  const floorRoomDetails = {
    'Dining Room': {
      mapClass: 'dining',
      summary: 'Host stand · window two tops · banquette wall · pizza oven',
      zones: [
        { className: 'front-window', label: 'Window tables' },
        { className: 'center-aisle', label: 'Main aisle' },
        { className: 'banquette', label: 'Banquette wall' },
        { className: 'oven-rail', label: 'Oven rail' }
      ],
      landmarks: [
        { className: 'host', label: 'Host stand' },
        { className: 'kitchen', label: 'Kitchen pass' },
        { className: 'bar', label: 'Pizza oven' }
      ]
    },
    Patio: {
      mapClass: 'patio',
      summary: 'Patio rail · garden tables · counter · gate',
      zones: [
        { className: 'patio-rail', label: 'Patio rail' },
        { className: 'garden', label: 'Garden tables' },
        { className: 'counter', label: 'Counter' }
      ],
      landmarks: [
        { className: 'host', label: 'Patio entry' },
        { className: 'kitchen', label: 'Gate' },
        { className: 'bar', label: 'Bar rail' }
      ]
    }
  } as const;
  const sectionNames = ['Dining Room', 'Patio'] as const;
  const timelineBookings = [...visibleBookings].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const timelineTableCodes = new Set<string>(floorTables.map((table) => table.code));
  const timelineBookingsByTable = new Map<string, typeof timelineBookings>();
  timelineBookings.forEach((booking) => {
    const firstTableCode = (booking.tableCodes || []).find((code) => timelineTableCodes.has(code));
    const key = firstTableCode || (booking.tableCode && timelineTableCodes.has(booking.tableCode) ? booking.tableCode : `${booking.section}-unassigned`);
    timelineBookingsByTable.set(key, [...(timelineBookingsByTable.get(key) || []), booking]);
  });
  const timelineBlocksByTable = new Map<string, TableBlock[]>();
  tableBlocks
    .filter((block) => block.status === 'active')
    .forEach((block) => {
      timelineBlocksByTable.set(block.tableCode, [...(timelineBlocksByTable.get(block.tableCode) || []), block]);
    });
  const timelineBlockCount = tableBlocks.filter((block) => block.status === 'active').length;
  const showTimelineGrid = true;
  const timelineSectionGroups = sectionNames.map((sectionName) => ({
    sectionName,
    tables: floorTables.filter((table) => table.section === sectionName),
    covers: timelineBookings.filter((booking) => (sectionName === 'Patio' ? booking.section === 'outdoor' : booking.section === 'indoor')).reduce((total, booking) => total + booking.partySize, 0)
  }));
  const timelineCoversBySlot = timeSlotKeys.map((slotTime, index) => {
    const covers = timelineBookings
      .filter((booking) => !CLOSED_BOOKING_STATUSES.includes(booking.status))
      .filter((booking) => localTimeKeyFromTimestamp(booking.startsAt) === slotTime)
      .reduce((total, booking) => total + booking.partySize, 0);
    return { slot: timeSlots[index], covers };
  });
  const capacityBySlot = timeSlots.map((slot, index) => {
    const slotTime = timeSlotKeys[index];
    const covers = bookings
      .filter((booking) => !CLOSED_BOOKING_STATUSES.includes(booking.status))
      .filter((booking) => localTimeKeyFromTimestamp(booking.startsAt) === slotTime)
      .reduce((total, booking) => total + booking.partySize, 0);
    const rule = pacingRulesBySlot.get(slotTime) || null;
    const limit = rule?.maxCovers ?? defaultPacingLimit;
    return {
      slot,
      time: slotTime,
      covers,
      limit,
      rule,
      remaining: Math.max(0, limit - covers)
    };
  });
  const capacityByTime = new Map(capacityBySlot.map((slot) => [slot.time, slot]));
  useEffect(() => {
    if (!state) return;
    let cancelled = false;
    const generation = ++availabilityGenerationRef.current;
    async function refreshAvailability() {
      setAvailabilityBusy(true);
      setAvailabilityStatus(`Checking live inventory for ${availabilityPartySize}-tops.`);
      const rows = await Promise.all(timeSlotKeys.map(async (time, index): Promise<AvailabilityMatrixRow> => {
        const capacity = capacityByTime.get(time);
        const base: AvailabilityMatrixRow = {
          slot: timeSlots[index],
          time,
          available: false,
          state: 'unknown',
          indoor: false,
          outdoor: false,
          sections: [],
          reason: 'unknown',
          covers: capacity?.covers ?? 0,
          limit: capacity?.limit ?? defaultPacingLimit,
          pacingRule: capacity?.rule ?? null
        };
        try {
          const result = await searchAvailability({ date: selectedServiceDate, time, partySize: availabilityPartySize });
          if (!result.ok) return { ...base, state: 'error', reason: result.error || 'availability_error' };
          const exact = (result.slots || []).find((slot) => slot.exact && slot.date === selectedServiceDate && slot.time === time && slot.partySize === availabilityPartySize) || null;
          const sections = Array.from(new Set((exact?.seating || []).map((choice) => choice.section).filter((section): section is SeatingSection => section === 'indoor' || section === 'outdoor')));
          const state = exact && sections.length ? 'exact' : result.available ? 'nearby_only' : result.reason === 'closed' ? 'closed' : 'sold_out';
          return {
            ...base,
            available: state === 'exact',
            state,
            indoor: sections.includes('indoor'),
            outdoor: sections.includes('outdoor'),
            sections,
            reason: exact && sections.length ? 'open' : result.reason || state
          };
        } catch (error) {
          return { ...base, state: 'error', reason: error instanceof Error ? error.message : 'availability_error' };
        }
      }));
      if (!cancelled && generation === availabilityGenerationRef.current) {
        setAvailabilityRows(rows);
        const failed = rows.filter((row) => row.state === 'error' || row.state === 'unknown').length;
        setAvailabilityStatus(failed ? `Availability checked with ${failed} time${failed === 1 ? '' : 's'} needing retry.` : `Live availability checked for ${availabilityPartySize}-tops.`);
        setAvailabilityBusy(false);
      }
    }
    refreshAvailability();
    return () => {
      cancelled = true;
    };
  }, [state, selectedServiceDate, availabilityPartySize]);
  const reportPacingRows = timeSlots.map((slot, index) => {
    const slotData = capacityBySlot[index];
    const state = slotData.remaining <= 0 ? 'full' : slotData.remaining <= 2 ? 'tight' : slotData.rule || slotData.covers > 0 ? 'paced' : 'open';
    const fill = slotData.limit > 0 ? Math.min(100, Math.round((slotData.covers / slotData.limit) * 100)) : 100;
    return { ...slotData, slot, state, fill };
  });
  const serviceStageReport = SERVICE_STAGE_OPTIONS.filter((option) => option.value !== 'not_started').map((option) => {
    const parties = bookings.filter((booking) => booking.status === 'seated' && booking.serviceStage === option.value);
    return {
      ...option,
      parties: parties.length,
      covers: parties.reduce((total, booking) => total + booking.partySize, 0)
    };
  });
  const turnRiskReport = ['on_pace', 'approaching_turn', 'over_turn', 'ready_to_turn'].map((risk) => {
    const parties = activeBookings.filter((booking) => turnRiskForBooking(booking) === risk);
    return {
      risk,
      label: turnRiskLabel(risk),
      parties: parties.length,
      covers: parties.reduce((total, booking) => total + booking.partySize, 0)
    };
  });
  const arrivalStateReport = (['late', 'due', 'arrived', 'seated'] as ArrivalStateKey[]).map((key) => {
    const parties = activeBookings.filter((booking) => arrivalStateForBooking(booking, operatorNowMs).key === key);
    const sample = parties[0] ? arrivalStateForBooking(parties[0], operatorNowMs) : null;
    return {
      key,
      label: sample?.label || (key === 'arrived' ? 'Here' : key === 'due' ? 'Due now' : key === 'seated' ? 'Seated' : 'Late'),
      parties: parties.length,
      covers: parties.reduce((total, booking) => total + booking.partySize, 0)
    };
  });
  const busiestSlot = reportPacingRows.reduce(
    (best, slot) => (slot.covers > best.covers ? slot : best),
    reportPacingRows[0] || {
      slot: '5:00',
      covers: 0,
      limit: defaultPacingLimit,
      remaining: defaultPacingLimit,
      state: 'open',
      fill: 0,
      time: '17:00',
      rule: null
    }
  );
  const pacingAlert =
    busiestSlot.remaining <= 0
      ? `${busiestSlot.slot} is capped at ${busiestSlot.limit} covers.`
      : busiestSlot.rule
        ? `${busiestSlot.slot} is paced to ${busiestSlot.limit} covers with ${busiestSlot.remaining} open.`
        : busiestSlot.remaining <= 2
          ? `${busiestSlot.slot} is tight with ${busiestSlot.remaining} covers left.`
          : reportCovers > 0
            ? `${busiestSlot.slot} is the busiest slot.`
            : 'No covers are booked yet.';
  const nextTableTurns = activeBookings
    .filter((booking) => booking.tableCode)
    .sort((a, b) => a.endsAt.localeCompare(b.endsAt))
    .slice(0, 5);
  const lateArrivalParties = activeBookings.filter((booking) => arrivalStateForBooking(booking, operatorNowMs).key === 'late').sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const turnAlertParties = activeBookings
    .filter((booking) => booking.status === 'seated')
    .filter((booking) => ['approaching_turn', 'over_turn', 'ready_to_turn'].includes(turnRiskForBooking(booking)))
    .sort((a, b) => a.endsAt.localeCompare(b.endsAt));
  const waitPressureCount = overQuoteWaitlist + dueSoonWaitlist;
  const pacingAttentionSlot = reportPacingRows.find((row) => row.rule || row.remaining <= 2) || busiestSlot;
  const pacingAttentionCopy =
    pacingAttentionSlot.rule
      ? `${pacingAttentionSlot.slot} is paced to ${pacingAttentionSlot.limit} covers with ${pacingAttentionSlot.remaining} open.`
      : pacingAttentionSlot.remaining <= 0
        ? `${pacingAttentionSlot.slot} is capped at ${pacingAttentionSlot.limit} covers.`
        : pacingAttentionSlot.remaining <= 2
          ? `${pacingAttentionSlot.slot} is tight with ${pacingAttentionSlot.remaining} covers left.`
          : reportCovers > 0
            ? `${pacingAttentionSlot.slot} is the busiest slot.`
            : 'No covers are booked yet.';
  const serviceHealthRows = [
    {
      key: 'late',
      tone: lateArrivalParties.length ? 'urgent' : 'clear',
      label: 'Late arrivals',
      value: String(lateArrivalParties.length),
      detail: lateArrivalParties[0] ? `${floorGuestName(lateArrivalParties[0])} · ${arrivalStateForBooking(lateArrivalParties[0], operatorNowMs).detail}` : 'No parties are late.',
      action: lateArrivalParties.length ? 'Review late' : 'Queue clear',
      onClick: () => {
        setActiveRail('Floor');
        setOperatorMode('floor');
        if (lateArrivalParties.length) showArrivalQueue('Late');
        else showPrimaryQueue('All');
        setMovingReference(null);
        if (lateArrivalParties[0]) selectReservation(lateArrivalParties[0].reference);
      }
    },
    {
      key: 'turns',
      tone: turnAlertParties.length ? 'turn' : 'clear',
      label: 'Turn alerts',
      value: String(turnAlertParties.length),
      detail: turnAlertParties[0] ? `${turnAlertParties[0].tableCode || 'Table'} · ${turnRiskLabel(turnRiskForBooking(turnAlertParties[0]))}` : 'No table turns need attention.',
      action: turnAlertParties.length ? 'Review turn' : 'Turns clear',
      onClick: () => {
        setActiveRail('Floor');
        setOperatorMode('floor');
        setMovingReference(null);
        if (turnAlertParties[0]) selectReservation(turnAlertParties[0].reference);
      }
    },
    {
      key: 'wait',
      tone: waitPressureCount ? 'wait' : 'clear',
      label: 'Wait pressure',
      value: String(waitPressureCount),
      detail: waitPressureCount ? `${overQuoteWaitlist} over quote · ${dueSoonWaitlist} due soon` : `${openWaitlist.length} open waitlist parties.`,
      action: waitPressureCount ? 'Open Wait' : 'Wait clear',
      onClick: () => {
        selectOperatorRail('Wait');
      }
    },
    {
      key: 'floor',
      tone: reportOpenTables > 0 ? 'seat' : 'urgent',
      label: 'Open floor',
      value: String(reportOpenTables),
      detail: nextServerRow ? `${nextServerRow.name} next · ${nextServerRow.openTables} open tables` : 'No open floor sections.',
      action: 'View floor',
      onClick: () => {
        setActiveRail('Floor');
        setOperatorMode('floor');
        setMovingReference(null);
      }
    },
    {
      key: 'pace',
      tone: pacingAttentionSlot.remaining <= 0 ? 'urgent' : pacingAttentionSlot.remaining <= 2 || pacingAttentionSlot.rule ? 'pace' : 'clear',
      label: 'Cover pace',
      value: `${pacingAttentionSlot.covers}/${pacingAttentionSlot.limit}`,
      detail: pacingAttentionCopy,
      action: 'View pacing',
      onClick: () => {
        setActiveRail('Floor');
        setOperatorMode('availability');
        setPacingSlotTime(pacingAttentionSlot.time);
        setFloorFocusTime(pacingAttentionSlot.time);
        setMovingReference(null);
      }
    }
  ];
  const timelineGridColumn = (booking: { startsAt: string; endsAt: string; tableCode?: string | null }) => {
    const startsAt = localTimeKeyFromTimestamp(booking.startsAt);
    return timelineGridColumnForRange(startsAt, booking.startsAt, booking.endsAt);
  };
  const timelineGridColumnForRange = (fallbackStartTime: string, startsAt: string, endsAt: string) => {
    const startsAtKey = localTimeKeyFromTimestamp(startsAt) || fallbackStartTime;
    const startIndex = Math.max(0, timeSlotKeys.indexOf(startsAtKey));
    const durationMs = Math.max(30 * 60 * 1000, new Date(endsAt).getTime() - new Date(startsAt).getTime());
    const durationSlots = Math.max(1, Math.round(durationMs / (30 * 60 * 1000)));
    const span = Math.min(4, durationSlots, timeSlots.length - startIndex);
    return `${startIndex + 2} / span ${span}`;
  };
  function selectOperatorRail(label: OperatorRailSection) {
    setActiveRail(label);
    if (label === 'Book') {
      setOperatorMode('availability');
      setMovingReference(null);
      showPrimaryQueue('All');
      return;
    }
    if (label === 'Floor') {
      setOperatorMode('floor');
      setFloorAction('seat');
      showPrimaryQueue('All');
      return;
    }
    if (label === 'Wait') {
      setOperatorMode('floor');
      setFloorAction('seat');
      setMovingReference(null);
      setSelectedReference(null);
      setSelectedGuestProfileId(null);
      if (!selectedWaitlistIsOpen && waitQuoteRows[0]) setSelectedWaitlistId(waitQuoteRows[0].entry.id);
      showPrimaryQueue('Waitlist');
      return;
    }
    if (label === 'Guests') {
      setOperatorMode('floor');
      setSelectedReference(null);
      setSelectedWaitlistId(null);
      if (!activeGuestProfile && profiles[0]) selectGuestProfile(profiles[0]);
      return;
    }
    if (label === 'Texts') {
      showPrimaryQueue('Notify');
      setOperatorMode('floor');
      return;
    }
    setOperatorMode('reports');
    showPrimaryQueue('All');
    setSelectedWaitlistId(null);
  }
  function selectReservation(reference: string) {
    const booking = bookings.find((item) => item.reference === reference) || allBookings.find((item) => item.reference === reference);
    setSelectedReference(reference);
    setSelectedWaitlistId(null);
    setSelectedGuestProfileId(null);
    setFloorAction('seat');
    if (booking) {
      const tableCodes = bookingTableCodes(booking);
      if (tableCodes[0]) setSelectedTableCode(tableCodes[0]);
      setFloorFocusTime(localTimeKeyFromTimestamp(booking.startsAt));
    }
  }

  function seedOperatorBook(time: string, section?: SeatingSection, partySize?: number) {
    setActiveRail('Book');
    setBookDate(selectedServiceDate);
    setBookTime(time);
    setFloorFocusTime(time);
    setBookSlots([]);
    setOperatorBookLock(null);
    setBookSource(
      section
        ? {
            tone: 'manual',
            label: `${section === 'indoor' ? 'Indoor' : 'Patio'} table search`,
            detail: `${slotLabelForTime(time)} · ${partySize || bookPartySize} guests`
          }
        : null
    );
    if (section) setBookSection(section);
    if (partySize) setBookPartySize(Math.min(Math.max(partySize, 1), 8));
    setBookStatus(`Ready to search ${partySize || bookPartySize} guests at ${slotLabelForTime(time)}.`);
  }

  function makeOperatorHandoffSlot(source: string, date: string, time: string, displayTime: string, partySize: number, seating: { section: SeatingSection; label: string }[]): AvailabilitySlot {
    const startsAt = venueInstantIso(date, time);
    const endsAtDate = new Date(new Date(startsAt).getTime() + 90 * 60 * 1000);
    return {
      slotId: `${source}_${date}_${time}_${partySize}`,
      date,
      time,
      displayTime,
      partySize,
      seating,
      exact: true,
      startsAt,
      endsAt: endsAtDate.toISOString()
    };
  }

  async function startOperatorBookFromAvailability(slot: AvailabilityMatrixRow) {
    if (slot.state !== 'exact' || !slot.sections.length) {
      setStatus(slot.state === 'error' || slot.state === 'unknown' ? 'This time could not be verified. Retry availability before booking.' : 'This time has no verified exact table. Choose another time.');
      setBookStatus('A verified exact seating option is required before booking.');
      return;
    }
    if (!(await releaseActiveOperatorBookLock('booking from Availability'))) return;
    const preferredSection: SeatingSection = slot.sections[0];
    const seating = slot.sections.map((section) => ({
      section,
      label: section === 'indoor' ? 'Indoor' : 'Patio'
    }));
    const handoffSlot = makeOperatorHandoffSlot('operator_availability', selectedServiceDate, slot.time, slot.slot, availabilityPartySize, seating);
    setActiveRail('Book');
    setBookDate(selectedServiceDate);
    setBookTime(slot.time);
    setFloorFocusTime(slot.time);
    setBookPartySize(Math.min(Math.max(availabilityPartySize, 1), 8));
    setBookSection(preferredSection);
    setBookSlots([handoffSlot]);
    setBookSource({
      tone: 'availability',
      label: 'Availability',
      detail: `${slot.slot} · ${availabilityPartySize} guests · live exact match`
    });
    setBookStatus(`Ready to book ${availabilityPartySize} guests at ${slot.slot} from live availability.`);
    setStatus(`Ready to book ${availabilityPartySize} guests at ${slot.slot} from Availability.`);
  }

  async function startOperatorBookFromTimelineCell(table: (typeof floorTables)[number], time: string, displayTime: string) {
    if (!(await releaseActiveOperatorBookLock(`booking table ${table.code} from Timeline`))) return;
    const section: SeatingSection = table.section === 'Patio' ? 'outdoor' : 'indoor';
    const partySize = Math.min(Math.max(table.seats, 1), 8);
    const seating = [{ section, label: section === 'indoor' ? 'Indoor' : 'Patio' }];
    const handoffSlot = makeOperatorHandoffSlot(`operator_timeline_${table.code}`, selectedServiceDate, time, displayTime, partySize, seating);
    setActiveRail('Book');
    setBookDate(selectedServiceDate);
    setBookTime(time);
    setFloorFocusTime(time);
    setBookPartySize(partySize);
    setBookSection(section);
    setBookSlots([handoffSlot]);
    setBookSource({
      tone: 'timeline',
      label: `Timeline · table ${table.code} · ${displayTime}`,
      detail: `${table.section} · ${table.seats} seats · exact table lane`,
      targetTableCode: table.code,
      targetDate: selectedServiceDate,
      targetTime: time,
      targetPartySize: partySize,
      targetSection: section
    });
    setBookStatus(`Ready to book ${partySize} guests at ${displayTime} from table ${table.code}.`);
    setStatus(`Ready to book ${partySize} guests at ${displayTime} from Timeline table ${table.code}.`);
  }

  async function startOperatorBookFromFloorTable(table: (typeof floorTables)[number]) {
    if (!(await releaseActiveOperatorBookLock(`booking table ${table.code} from Floor`))) return;
    const section: SeatingSection =
      table.section === "Patio" ? "outdoor" : "indoor";
    const partySize = Math.min(Math.max(table.seats, 1), 8);
    const displayTime = slotLabelForTime(floorFocusTime);
    const seating = [
      { section, label: section === "indoor" ? "Indoor" : "Patio" },
    ];
    const handoffSlot = makeOperatorHandoffSlot(
      `operator_floor_${table.code}`,
      selectedServiceDate,
      floorFocusTime,
      displayTime,
      partySize,
      seating,
    );
    setActiveRail("Book");
    setBookDate(selectedServiceDate);
    setBookTime(floorFocusTime);
    setBookPartySize(partySize);
    setBookSection(section);
    setBookSlots([handoffSlot]);
    setBookSource({
      tone: "floor",
      label: `Floor · table ${table.code} · ${displayTime}`,
      detail: `${table.section} · ${table.seats} seats · visual table tap`,
      targetTableCode: table.code,
      targetDate: selectedServiceDate,
      targetTime: floorFocusTime,
      targetPartySize: partySize,
      targetSection: section,
    });
    setBookStatus(
      `Ready to book ${partySize} guests at ${displayTime} from open table ${table.code}.`,
    );
    setStatus(
      `Ready to book ${partySize} guests at ${displayTime} from Floor table ${table.code}.`,
    );
  }

  async function startOperatorBookFromNotify(entry: NotifyRequest) {
    if (!(await releaseActiveOperatorBookLock('booking from Notify'))) return;
    const section = entry.section || 'either';
    const displayTime = slotLabelForTime(entry.requestedTime);
    const noteParts = [entry.note, `Notify request ${entry.id.slice(0, 8)}.`].filter(Boolean);
    setActiveRail('Book');
    showPrimaryQueue('Notify');
    setSelectedReference(null);
    setSelectedWaitlistId(null);
    setSelectedGuestProfileId(null);
    setMovingReference(null);
    setSelectedServiceDate(entry.requestedDate);
    setBookDate(entry.requestedDate);
    setWaitDate(entry.requestedDate);
    setBookTime(entry.requestedTime);
    setFloorFocusTime(entry.requestedTime);
    setBookPartySize(Math.min(Math.max(entry.partySize, 1), 8));
    setBookSection(section);
    setBookGuestName(entry.guestLabel || 'Notify Guest');
    setBookMobile(entry.contact || '');
    setBookNote(`Booked from Notify. ${noteParts.join(' ')}`.trim());
    setBookSlots([]);
    setBookSource({
      tone: 'notify',
      label: 'Notify request',
      detail: `${displayTime} · ${entry.partySize} guests · ${section}`,
      notifyRequestId: entry.id
    });
    const checking = `Checking current availability for ${entry.guestLabel} from Notify.`;
    setBookStatus(checking);
    setStatus(checking);
    setBookBusy(true);
    try {
      const result = await searchAvailability({
        date: entry.requestedDate,
        time: entry.requestedTime,
        partySize: entry.partySize,
        ...(entry.section ? { section: entry.section } : {})
      });
      if (!result.ok) throw new Error(result.error || 'Search failed');
      setBookSlots(result.slots || []);
      const message = result.slots.length ? `Ready to book ${entry.partySize} guests at ${displayTime} from Notify.` : noAvailabilityCopy(result.reason);
      setBookStatus(message);
      setStatus(message);
    } catch (error) {
      const failure = `Notify handoff failed: ${error instanceof Error ? error.message : 'Try again.'}`;
      setBookStatus(failure);
      setStatus(failure);
    } finally {
      setBookBusy(false);
    }
  }

  function selectGuestProfile(profile: GuestProfile, options: { preserveSelectedParty?: boolean } = {}) {
    const activeProfileBooking = selectedBooking;
    setSelectedGuestProfileId(profile.id);
    if (!options.preserveSelectedParty) {
      setSelectedReference(null);
      setDetailDraftForReference(null);
    }
    setSelectedWaitlistId(null);
    setProfileNameDraft(profile.guestLabel);
    setProfileContactDraft(profile.contact || '');
    setProfileTagsDraft(profile.tags.join(', '));
    setProfilePreferencesDraft(profile.preferences.join(', '));
    setProfileNoteDraft(profile.privateNote || '');
    setProfileDraftForId(profile.id);
    setActiveRail('Guests');
    if (activeProfileBooking) {
      recordOperatorAction({
        reference: activeProfileBooking.reference,
        targetKey: profile.id,
        title: 'Profile opened from this iPad',
        detail: `Opened ${profile.guestLabel}'s guestbook record from ${activeProfileBooking.reference}.`,
        tone: 'profile'
      });
    }
    setStatus(`Opened ${profile.guestLabel}'s guest profile.`);
  }

  function useBookGuestProfile(profile: GuestProfile) {
    setBookGuestName(profile.guestLabel);
    setBookMobile(profile.contact || bookMobile);
    setStatus(`Using ${profile.guestLabel}'s profile for the Book rail.`);
    setBookStatus(`Returning guest loaded: ${profile.guestLabel}. Search availability to continue.`);
  }

  function useTextTemplate(label: string, body: string) {
    setTextDraft(body);
    setTextDraftLabel(label);
    setStatus(`Loaded ${label} as a preview-only text draft.`);
  }

  function scrollSelectedPartyDetail(targetId: string) {
    document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function jumpToSelectedPartySurface(surface: 'floor' | 'timeline' | 'texts' | 'profile' | 'edit') {
    if (!selectedBooking) return;
    if (surface === 'floor') {
      setOperatorMode('floor');
      setActiveRail('Floor');
      setFloorAction('seat');
      setFloorFocusTime(localTimeKeyFromTimestamp(selectedBooking.startsAt));
      const tableCode = selectedTableCodes[0] || selectedTableCode;
      if (tableCode) setSelectedTableCode(tableCode);
      setStatus(tableCode ? `Showing ${selectedBooking.reference} on floor table ${tableCode}.` : `Showing floor context for ${selectedBooking.reference}.`);
      window.setTimeout(() => document.getElementById(tableCode ? `floor-table-${tableCode}` : 'operator-floor-board')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 0);
      return;
    }
    if (surface === 'timeline') {
      setOperatorMode('timeline');
      setActiveRail('Floor');
      setFloorFocusTime(localTimeKeyFromTimestamp(selectedBooking.startsAt));
      setStatus(`Showing ${selectedBooking.reference} on the service timeline.`);
      window.setTimeout(() => document.getElementById(`timeline-card-${selectedBooking.reference}`)?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' }), 0);
      return;
    }
    if (surface === 'texts') {
      setActiveRail('Texts');
      setOperatorMode('floor');
      void markTextThreadRead(selectedBooking.reference, selectedBooking.reference);
      setStatus(`Opened Texts rail for ${selectedBooking.reference}.`);
      window.setTimeout(() => document.getElementById('text-message-workspace')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 0);
      return;
    }
    if (surface === 'profile') {
      if (selectedBookingProfile) selectGuestProfile(selectedBookingProfile, { preserveSelectedParty: true });
      return;
    }
    setOperatorMode('floor');
    setActiveRail('Floor');
    window.setTimeout(() => scrollSelectedPartyDetail('selected-party-reservation-detail'), 0);
    setStatus(`Editing reservation details for ${selectedBooking.reference}.`);
  }

  async function markTextThreadRead(targetKey: string, reference?: string) {
    if (!targetKey) return;
    if (blockOfflineMutation('save the message read marker')) return;
    setReadTextTargetKeys((current) => (current.includes(targetKey) ? current : [...current, targetKey].slice(-24)));
    try {
      const result = await operatorAudit(token, {
        operation: 'operator_message_read',
        reference,
        targetKey,
        label: 'Thread opened',
        actor: currentOperatorActor()
      });
      if (!result.ok) throw new Error(result.error || 'Text read marker failed');
      await load(undefined, `Opened Texts thread for ${targetKey}.`, `Saving Texts read marker for ${targetKey}.`, 'saving', reference);
    } catch (error) {
      const message = `Texts read marker failed: ${error instanceof Error ? error.message : 'Try again.'}`;
      setSyncState('error');
      setSyncMessage(message);
    }
  }

  async function stageTextPreview(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (!textMessageTarget || !textDraft.trim() || textThreadBusy) return;
    if (blockOfflineMutation('save a text preview')) return;
    const body = textDraft.trim();
    const createdAt = Date.now();
    setTextThreadBusy(true);
    markSyncSaving(`Saving text preview for ${textMessageTarget.label}.`);
    try {
      const result = await operatorAudit(token, {
        operation: 'operator_message_preview',
        reference: textMessageTarget.reference,
        targetKey: textMessageTarget.key,
        label: textDraftLabel,
        body,
        side: 'operator',
        actor: currentOperatorActor()
      });
      if (!result.ok) throw new Error(result.error || 'Text preview failed');
      setStagedTextPreviews((messages) => messages.filter((message) => message.targetKey !== textMessageTarget.key || message.body !== body));
      setTextDraft('');
      recordOperatorAction({
        reference: textMessageTarget.reference,
        targetKey: textMessageTarget.key,
        title: 'Text preview saved from this iPad',
        detail: `${textDraftLabel} prepared for ${textMessageTarget.label}. No SMS was sent.`,
        tone: 'note',
        meta: `${activeStaff.name} · ${activeStaff.role} · Saved audit · ${formatSyncTime(createdAt)}`
      });
      await load(undefined, `Saved preview text for ${textMessageTarget.label}. No SMS was sent.`, `Saving text preview for ${textMessageTarget.label}.`, 'saving', textMessageTarget.reference);
    } catch (error) {
      setStagedTextPreviews((messages) =>
        [
          {
            id: `text_preview_${createdAt}_${messages.length}`,
            targetKey: textMessageTarget.key,
            label: textDraftLabel,
            body,
            side: 'operator' as const,
            createdAt
          },
          ...messages
        ].slice(0, 12)
      );
      const message = `Text preview save failed: ${error instanceof Error ? error.message : 'Try again.'}`;
      setSyncState('error');
      setSyncMessage(message);
      setStatus(message);
    } finally {
      setTextThreadBusy(false);
    }
  }

  async function stageGuestReplyPreview(label: string, body: string, triage: string) {
    if (!textMessageTarget || textThreadBusy) return;
    if (blockOfflineMutation('save a guest reply preview')) return;
    const createdAt = Date.now();
    setTextThreadBusy(true);
    markSyncSaving(`Saving guest reply rehearsal for ${textMessageTarget.label}.`);
    try {
      const result = await operatorAudit(token, {
        operation: 'operator_guest_reply_preview',
        reference: textMessageTarget.reference,
        targetKey: textMessageTarget.key,
        label: 'Guest reply',
        body,
        side: 'guest',
        triage,
        actor: currentOperatorActor()
      });
      if (!result.ok) throw new Error(result.error || 'Guest reply failed');
      setReadTextTargetKeys((current) => current.filter((key) => key !== textMessageTarget.key));
      setStagedTextPreviews((messages) => messages.filter((message) => message.targetKey !== textMessageTarget.key || message.body !== body));
      recordOperatorAction({
        reference: textMessageTarget.reference,
        targetKey: textMessageTarget.key,
        title: 'Guest reply saved from this iPad',
        detail: `${label} reply classified as ${triage}. No booking was changed and no SMS was sent.`,
        tone: 'note',
        meta: `${activeStaff.name} · ${activeStaff.role} · Saved audit · ${formatSyncTime(createdAt)}`
      });
      await load(undefined, `Saved ${label} reply for ${textMessageTarget.label}. No booking was changed and no SMS was sent.`, `Saving guest reply rehearsal for ${textMessageTarget.label}.`, 'saving', textMessageTarget.reference);
    } catch (error) {
      setStagedTextPreviews((messages) =>
        [
          {
            id: `guest_reply_${createdAt}_${messages.length}`,
            targetKey: textMessageTarget.key,
            label: 'Guest reply',
            body,
            side: 'guest' as const,
            triage,
            createdAt
          },
          ...messages
        ].slice(0, 12)
      );
      setReadTextTargetKeys((current) => current.filter((key) => key !== textMessageTarget.key));
      const message = `Guest reply save failed: ${error instanceof Error ? error.message : 'Try again.'}`;
      setSyncState('error');
      setSyncMessage(message);
      setStatus(message);
    } finally {
      setTextThreadBusy(false);
    }
  }

  async function saveGuestProfile(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (!activeGuestProfile) return;
    if (blockOfflineMutation('save the guest profile')) return;
    setProfileBusy(true);
    markSyncSaving(`Saving ${profileNameDraft || activeGuestProfile.guestLabel}'s guest profile.`);
    try {
      const result = await operatorGuest(token, {
        op: 'update',
        profileId: activeGuestProfile.id,
        guestLabel: profileNameDraft || activeGuestProfile.guestLabel,
        contact: profileContactDraft,
        tags: profileListFromText(profileTagsDraft),
        preferences: profileListFromText(profilePreferencesDraft),
        privateNote: profileNoteDraft,
        actor: currentOperatorActor()
      });
      if (!result.ok) throw new Error(result.error || 'Profile update failed');
      setSelectedGuestProfileId(activeGuestProfile.id);
      recordOperatorAction({
        targetKey: activeGuestProfile.id,
        title: 'Guest profile saved from this iPad',
        detail: `Updated ${profileNameDraft || activeGuestProfile.guestLabel}'s tags, preferences, or private note.`,
        tone: 'profile'
      });
      await load(undefined, `Updated ${profileNameDraft || activeGuestProfile.guestLabel}'s guest profile.`, `Saving ${profileNameDraft || activeGuestProfile.guestLabel}'s guest profile.`, 'saving');
    } catch (error) {
      const failure = `Profile update failed: ${error instanceof Error ? error.message : 'Try again.'}`;
      setSyncState('error');
      setSyncMessage(failure);
      setStatus(failure);
    } finally {
      setProfileBusy(false);
    }
  }
  const canMoveBooking = (booking?: ReservationSummary | null) => Boolean(booking && !CLOSED_BOOKING_STATUSES.includes(booking.status));
  const canSeatBookingAtTable = (booking: ReservationSummary | null | undefined, table: (typeof floorTables)[number]) => Boolean(booking && canMoveBooking(booking) && booking.partySize <= table.seats);
  const canSeatWaitlistAtTable = (entry: WaitlistEntry | null | undefined, table: (typeof floorTables)[number]) =>
    Boolean(entry && ['waiting', 'notified'].includes(entry.status) && entry.partySize <= table.seats && (!entry.section || entry.section === (table.section === 'Patio' ? 'outdoor' : 'indoor')));
  const canSeatAtTable = (table: (typeof floorTables)[number]) => (moveCandidate ? canSeatBookingAtTable(moveCandidate, table) : canSeatWaitlistAtTable(waitlistSeatCandidate, table));
  const canSeatBookingAtCombination = (booking: ReservationSummary | null | undefined, combination: TableCombination) => Boolean(booking && canMoveBooking(booking) && booking.partySize >= combination.minParty && booking.partySize <= combination.maxParty);
  const canSeatWaitlistAtCombination = (entry: WaitlistEntry | null | undefined, combination: TableCombination) =>
    Boolean(entry && ['waiting', 'notified'].includes(entry.status) && entry.partySize >= combination.minParty && entry.partySize <= combination.maxParty && (!entry.section || entry.section === combination.section));
  const canSeatAtCombination = (combination: TableCombination) => (moveCandidate ? canSeatBookingAtCombination(moveCandidate, combination) : canSeatWaitlistAtCombination(waitlistSeatCandidate, combination));
  const combinationStatus = (combination: TableCombination) => {
    const blocked = combination.tableCodes.map((code) => tableBlocksByTable.get(code)).find(Boolean) || null;
    const occupied = combination.tableCodes.map((code) => bookingsByTable.get(code)).find((booking) => booking && booking.reference !== moveCandidate?.reference) || null;
    const selectedAlreadyThere = Boolean(moveCandidate && combination.tableCodes.every((code) => bookingsByTable.get(code)?.reference === moveCandidate.reference));
    return {
      blocked,
      occupied,
      selectedAlreadyThere,
      open: !blocked && !occupied
    };
  };

  function beginMoveMode(booking: ReservationSummary) {
    selectReservation(booking.reference);
    setMovingBookingSnapshot(booking);
    setMovingReference(booking.reference);
    setOperatorMode('floor');
    setActiveRail('Floor');
    setFloorAction('seat');
    setStatus(`Moving ${booking.reference}. Drag or tap a compatible open table.`);
  }

  const rowSeatTableCode = (booking: ReservationSummary) => {
    const codes = bookingTableCodes(booking);
    return booking.tableCode || (codes.length ? codes.join('+') : '');
  };

  const rowSeatLabel = (booking: ReservationSummary) => {
    const tableCode = rowSeatTableCode(booking);
    return tableCode ? `Seat table ${tableCode}` : 'Seat from floor';
  };

  async function seatBookingFromRow(booking: ReservationSummary) {
    const tableCode = rowSeatTableCode(booking);
    if (tableCode) {
      await setBookingStatus(booking.reference, 'seated', tableCode);
      return;
    }
    beginMoveMode(booking);
  }

  type HostBriefingItem = {
    key: string;
    tone: 'urgent' | 'seat' | 'turn' | 'wait' | 'notify' | 'pace' | 'clear';
    label: string;
    detail: string;
    meta: string;
    action: string;
    onClick: () => void;
  };

  const activeHostBookings = [...activeBookings].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const lateHostBooking = activeHostBookings.find((booking) => arrivalStateForBooking(booking, operatorNowMs).key === 'late');
  const dueHostBooking = activeHostBookings.find((booking) => arrivalStateForBooking(booking, operatorNowMs).key === 'due');
  const checkedInHostBooking = activeHostBookings.find((booking) => booking.status === 'checked_in');
  const turnRiskHostBooking = activeHostBookings.find((booking) => ['ready_to_turn', 'over_turn', 'approaching_turn'].includes(turnRiskForBooking(booking)));
  const waitHostRow = waitQuoteRows[0] || null;
  const notifyHostEntry = activeNotifyRequests[0] || null;
  const textInboxRows = [
    {
      key: 'late-arrivals',
      tone: lateTextBookings.length ? 'urgent' : 'clear',
      label: 'Late arrivals',
      value: String(lateTextBookings.length),
      detail: lateTextBookings[0] ? `${floorGuestName(lateTextBookings[0])} · ${arrivalStateForBooking(lateTextBookings[0], operatorNowMs).detail}` : 'No late text targets.',
      action: lateTextBookings[0] ? 'Open text' : 'Clear',
      onClick: () => {
        if (!lateTextBookings[0]) return;
        selectReservation(lateTextBookings[0].reference);
        setActiveRail('Texts');
        showArrivalQueue('Late');
        setTextDraft(`Guantonio's: We are holding your ${formatLocalTime(lateTextBookings[0].startsAt)} reservation for a few more minutes. Reply if you are on the way.`);
        setTextDraftLabel('Late arrival check-in');
      }
    },
    {
      key: 'due-now',
      tone: dueTextBookings.length ? 'seat' : 'clear',
      label: 'Due now',
      value: String(dueTextBookings.length),
      detail: dueTextBookings[0] ? `${floorGuestName(dueTextBookings[0])} · ${arrivalStateForBooking(dueTextBookings[0], operatorNowMs).detail}` : 'No arrival texts due.',
      action: dueTextBookings[0] ? 'Open text' : 'Clear',
      onClick: () => {
        if (!dueTextBookings[0]) return;
        selectReservation(dueTextBookings[0].reference);
        setActiveRail('Texts');
        showArrivalQueue('Due now');
        setTextDraft(`Guantonio's: Your reservation at ${formatLocalTime(dueTextBookings[0].startsAt)} is coming up. Please check in with the host when you arrive.`);
        setTextDraftLabel('Arrival reminder');
      }
    },
    {
      key: 'wait-pressure',
      tone: waitPressureCount ? 'wait' : 'clear',
      label: 'Waitlist texts',
      value: String(waitPressureCount),
      detail: waitHostRow ? `${waitHostRow.entry.guestLabel} · ${waitHostRow.quote.label}` : `${openWaitlist.length} open waitlist parties.`,
      action: waitHostRow ? 'Open wait text' : 'Open Wait',
      onClick: () => {
        setActiveRail('Texts');
        showPrimaryQueue('Waitlist');
        if (waitHostRow) {
          setSelectedWaitlistId(waitHostRow.entry.id);
          setSelectedReference(null);
          setSelectedGuestProfileId(null);
          setTextDraft(`Guantonio's: ${waitHostRow.entry.guestLabel}, your waitlist quote is ${waitHostRow.quote.detail}. We will update you when a table is ready.`);
          setTextDraftLabel('Waitlist update');
        }
      }
    },
    {
      key: 'notify-requests',
      tone: notifyRequestCount ? 'notify' : 'clear',
      label: 'Notify requests',
      value: String(notifyRequestCount),
      detail: notifyHostEntry ? `${notifyHostEntry.guestLabel} · ${notifyHostEntry.requestedTime}` : 'No active Notify requests.',
      action: notifyHostEntry ? 'Open Notify' : 'Clear',
      onClick: () => {
        setActiveRail('Texts');
        showPrimaryQueue('Notify');
        setSelectedWaitlistId(null);
        setSelectedReference(null);
        setSelectedGuestProfileId(null);
      }
    },
    {
      key: 'no-mobile',
      tone: textNoMobileCount ? 'urgent' : 'clear',
      label: 'No mobile',
      value: String(textNoMobileCount),
      detail: textNoMobileCount ? 'Some guests need phone capture before texting.' : 'All active message targets have mobiles.',
      action: textNoMobileCount ? 'Review' : 'Clear',
      onClick: () => {
        setActiveRail('Texts');
        setStatus(textNoMobileCount ? `${textNoMobileCount} active message targets need a mobile number before SMS preview can move live.` : 'All active message targets have mobile numbers.');
      }
    }
  ];
  const pacingHostSlot = reportPacingRows.find((row) => row.state === 'full' || row.state === 'tight' || row.rule) || null;
  const hostBriefingItems: HostBriefingItem[] = [];
  const pushHostBriefingItem = (item: HostBriefingItem) => {
    if (!hostBriefingItems.some((existing) => existing.key === item.key)) hostBriefingItems.push(item);
  };

  if (lateHostBooking) {
    const arrivalState = arrivalStateForBooking(lateHostBooking, operatorNowMs);
    pushHostBriefingItem({
      key: `late-${lateHostBooking.reference}`,
      tone: 'urgent',
      label: `${floorGuestName(lateHostBooking)} is late`,
      detail: `${arrivalState.detail} · ${lateHostBooking.partySize} guests · ${lateHostBooking.section} · table ${lateHostBooking.tableCode || 'pending'}`,
      meta: `${formatLocalTime(lateHostBooking.startsAt)} · ${lateHostBooking.reference}`,
      action: 'Review late',
      onClick: () => {
        setActiveRail('Floor');
        showArrivalQueue('Late');
        setMovingReference(null);
        selectReservation(lateHostBooking.reference);
      }
    });
  }

  if (checkedInHostBooking) {
    pushHostBriefingItem({
      key: `seat-${checkedInHostBooking.reference}`,
      tone: 'seat',
      label: `Seat ${floorGuestName(checkedInHostBooking)}`,
      detail: `${checkedInHostBooking.partySize} guests checked in · ${checkedInHostBooking.section} · table ${checkedInHostBooking.tableCode || 'pending'}`,
      meta: `${formatLocalTime(checkedInHostBooking.startsAt)} · ${checkedInHostBooking.reference}`,
      action: 'Seat now',
      onClick: () => beginMoveMode(checkedInHostBooking)
    });
  }

  if (turnRiskHostBooking) {
    pushHostBriefingItem({
      key: `turn-${turnRiskHostBooking.reference}`,
      tone: 'turn',
      label: `${turnRiskLabel(turnRiskForBooking(turnRiskHostBooking))} at ${turnRiskHostBooking.tableCode || 'pending'}`,
      detail: `${floorGuestName(turnRiskHostBooking)} · ${serviceStageLabel(turnRiskHostBooking.serviceStage)} · ${formatLocalTime(turnRiskHostBooking.startsAt)} to ${formatLocalTime(turnRiskHostBooking.endsAt)}`,
      meta: `${turnRiskHostBooking.partySize} guests · ${turnRiskHostBooking.reference}`,
      action: 'Open turn',
      onClick: () => {
        setActiveRail('Floor');
        setOperatorMode('floor');
        setMovingReference(null);
        selectReservation(turnRiskHostBooking.reference);
      }
    });
  }

  if (!lateHostBooking && dueHostBooking) {
    const arrivalState = arrivalStateForBooking(dueHostBooking, operatorNowMs);
    pushHostBriefingItem({
      key: `due-${dueHostBooking.reference}`,
      tone: 'seat',
      label: `${floorGuestName(dueHostBooking)} due now`,
      detail: `${arrivalState.detail} · ${dueHostBooking.partySize} guests · ${dueHostBooking.section} · table ${dueHostBooking.tableCode || 'pending'}`,
      meta: `${formatLocalTime(dueHostBooking.startsAt)} · ${dueHostBooking.reference}`,
      action: 'Review due',
      onClick: () => {
        setActiveRail('Floor');
        showArrivalQueue('Due now');
        setMovingReference(null);
        selectReservation(dueHostBooking.reference);
      }
    });
  }

  if (waitHostRow) {
    pushHostBriefingItem({
      key: `wait-${waitHostRow.entry.id}`,
      tone: waitHostRow.quote.key === 'over_quote' ? 'urgent' : 'wait',
      label: `${waitHostRow.entry.guestLabel} waitlist`,
      detail: `${waitHostRow.quote.label} · ${waitHostRow.quote.detail} · ${waitHostRow.entry.partySize} guests · ${waitHostRow.entry.section || 'either'}`,
      meta: `${formatLocalTime(waitHostRow.entry.startsAt)} · ${statusLabel(waitHostRow.entry.status)}`,
      action: 'Open wait',
      onClick: () => {
        setActiveRail('Wait');
        showPrimaryQueue('Waitlist');
        setSelectedWaitlistId(waitHostRow.entry.id);
        setSelectedReference(null);
        setSelectedGuestProfileId(null);
        setMovingReference(null);
      }
    });
  }

  if (notifyHostEntry) {
    pushHostBriefingItem({
      key: `notify-${notifyHostEntry.id}`,
      tone: 'notify',
      label: `${notifyHostEntry.guestLabel} wants ${notifyHostEntry.requestedTime}`,
      detail: `${notifyHostEntry.partySize} guests · ${notifyHostEntry.section || 'either'} · ${notifyHostEntry.note || 'Notify request'}`,
      meta: `${statusLabel(notifyHostEntry.status)} · ${notifyHostEntry.id.slice(0, 8)}`,
      action: 'Open Notify',
      onClick: () => {
        selectOperatorRail('Texts');
        showPrimaryQueue('Notify');
        setMovingReference(null);
      }
    });
  }

  if (pacingHostSlot && hostBriefingItems.length < 4) {
    pushHostBriefingItem({
      key: `pace-${pacingHostSlot.time}`,
      tone: 'pace',
      label: pacingHostSlot.rule ? `${pacingHostSlot.slot} pacing cap` : `${pacingHostSlot.slot} pacing ${pacingHostSlot.state}`,
      detail: `${pacingHostSlot.covers}/${pacingHostSlot.limit} covers · ${pacingHostSlot.remaining} open`,
      meta: pacingHostSlot.rule ? pacingHostSlot.rule.reason : 'Live cover pace',
      action: 'View board',
      onClick: () => {
        setActiveRail('Floor');
        setOperatorMode('availability');
        setPacingSlotTime(pacingHostSlot.time);
        setFloorFocusTime(pacingHostSlot.time);
        setMovingReference(null);
      }
    });
  }

  if (hostBriefingItems.length === 0) {
    hostBriefingItems.push({
      key: 'clear',
      tone: 'clear',
      label: 'Service is clear',
      detail: 'No urgent arrivals, waitlist parties, Notify requests, or pacing caps need attention.',
      meta: latestShiftNote ? `Shift note: ${textFromAuditDetail(latestShiftNote, 'note')}` : `${selectedServiceLabel} dinner`,
      action: 'View floor',
      onClick: () => {
        setActiveRail('Floor');
        setOperatorMode('floor');
        showPrimaryQueue('All');
        setMovingReference(null);
      }
    });
  }

  const hostBriefingHeadline = hostBriefingItems.some((item) => item.tone === 'urgent')
    ? 'Late arrival needs attention'
    : hostBriefingItems.some((item) => item.tone === 'seat')
      ? 'Seat the next party'
      : hostBriefingItems.some((item) => item.tone === 'turn')
        ? 'Watch table turns'
        : hostBriefingItems.some((item) => item.tone !== 'clear')
          ? 'Host stand next actions'
          : 'Host stand clear';

  function beginReservationDrag(event: React.DragEvent<HTMLElement>, booking: ReservationSummary) {
    if (!canMoveBooking(booking)) {
      event.preventDefault();
      return;
    }
    selectReservation(booking.reference);
    setMovingBookingSnapshot(booking);
    setMovingReference(booking.reference);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', booking.reference);
    setStatus(`Dragging ${booking.reference}. Drop on an open compatible table.`);
  }

  function endReservationDrag() {
    setDragTargetTable(null);
  }

  function tableDragOver(event: React.DragEvent<HTMLElement>, table: (typeof floorTables)[number]) {
    const booking = moveCandidate;
    if (!booking || !canSeatBookingAtTable(booking, table)) return;
    const tableBooking = bookingsByTable.get(table.code);
    const tableBlock = tableBlocksByTable.get(table.code);
    if (tableBlock) return;
    if (tableBooking && tableBooking.reference !== booking.reference) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setDragTargetTable(table.code);
  }

  function tableDragLeave(table: (typeof floorTables)[number]) {
    if (dragTargetTable === table.code) setDragTargetTable(null);
  }

  async function dropBookingAtTable(event: React.DragEvent<HTMLElement>, table: (typeof floorTables)[number]) {
    event.preventDefault();
    const reference = event.dataTransfer.getData('text/plain') || movingReference || selectedReference;
    const booking = bookings.find((item) => item.reference === reference) || moveCandidate;
    setDragTargetTable(null);
    if (!booking) return;
    await seatBookingAtTable(booking, table, true);
  }

  async function seatBookingAtTable(booking: ReservationSummary, table: (typeof floorTables)[number], fromDrag = false) {
    const tableBlock = tableBlocksByTable.get(table.code);
    if (tableBlock) {
      setStatus(`Table ${table.code} is blocked from ${blockWindowLabel(tableBlock)}: ${tableBlock.reason}. Clear the block before seating.`);
      return;
    }
    const tableBooking = bookingsByTable.get(table.code);
    if (tableBooking && tableBooking.reference !== booking.reference) {
      selectReservation(tableBooking.reference);
      setStatus(`Selected ${tableBooking.reference} at table ${table.code}.`);
      return;
    }
    if (!canMoveBooking(booking)) {
      setStatus(`${booking.reference} is ${statusLabel(booking.status)} and cannot be moved.`);
      return;
    }
    if (!canSeatBookingAtTable(booking, table)) {
      setStatus(`Table ${table.code} only seats ${table.seats}; select a larger table for ${booking.partySize} guests.`);
      return;
    }
    setMovingReference(null);
    const updated = await setBookingStatus(booking.reference, 'seated', table.code);
    if (updated && fromDrag) setStatus(`Dropped ${booking.reference} at table ${table.code}.`);
  }

  async function seatBookingAtCombination(booking: ReservationSummary, combination: TableCombination) {
    const state = combinationStatus(combination);
    if (state.blocked) {
      setStatus(`Table ${state.blocked.tableCode} is blocked from ${blockWindowLabel(state.blocked)}: ${state.blocked.reason}. Clear the block before combining.`);
      return;
    }
    if (state.occupied) {
      selectReservation(state.occupied.reference);
      setStatus(`Combination ${combination.code} includes occupied table ${state.occupied.tableCode || combination.code}.`);
      return;
    }
    if (!canSeatBookingAtCombination(booking, combination)) {
      setStatus(`${combination.code} fits ${combination.minParty}-${combination.maxParty}; select a different combination for ${booking.partySize} guests.`);
      return;
    }
    setMovingReference(null);
    const updated = await setBookingStatus(booking.reference, 'seated', combination.code);
    if (updated) setStatus(`Combined tables ${combination.code} for ${booking.reference}.`);
  }

  async function seatWaitlistAtCombination(entry: WaitlistEntry, combination: TableCombination) {
    if (blockOfflineMutation('seat a waitlist party')) return;
    const state = combinationStatus(combination);
    if (state.blocked) {
      setStatus(`Table ${state.blocked.tableCode} is blocked from ${blockWindowLabel(state.blocked)}: ${state.blocked.reason}. Clear the block before combining.`);
      return;
    }
    if (state.occupied) {
      selectReservation(state.occupied.reference);
      setStatus(`Combination ${combination.code} includes an occupied table.`);
      return;
    }
    if (!canSeatWaitlistAtCombination(entry, combination)) {
      setStatus(`${combination.code} fits ${combination.minParty}-${combination.maxParty}; choose a different combination for ${entry.partySize}.`);
      return;
    }
    setWaitBusy(true);
    markSyncSaving(`Seating waitlist party ${entry.guestLabel} at tables ${combination.code}.`);
    try {
      const result = await operatorWaitlist(token, {
        op: 'seat',
        waitlistId: entry.id,
        tableCode: combination.code,
        actor: currentOperatorActor()
      });
      if (!result.ok || !result.reference) throw new Error(result.error || 'Waitlist seating failed');
      await operatorGuest(token, {
        op: 'attach',
        reference: result.reference,
        guestLabel: entry.guestLabel,
        contact: normalizeDemoMobile(entry.contact || ''),
        tags: ['Walk-in'],
        preferences: [combination.section],
        privateNote: entry.note || 'Seated at combined tables from the iPad waitlist.',
        actor: currentOperatorActor()
      });
      selectReservation(result.reference);
      showPrimaryQueue('Seated');
      setActiveRail('Floor');
      recordOperatorAction({
        reference: result.reference,
        targetKey: entry.id,
        title: 'Waitlist seated from this iPad',
        detail: `${entry.guestLabel} became ${result.reference} at tables ${combination.code}.`,
        tone: 'wait'
      });
      await load(undefined, `Seated waitlist party ${result.reference} at tables ${combination.code}.`, `Seating waitlist party ${entry.guestLabel} at tables ${combination.code}.`, 'saving');
    } catch (error) {
      const failure = `Waitlist seating failed: ${error instanceof Error ? error.message : 'Try again.'}`;
      setSyncState('error');
      setSyncMessage(failure);
      setStatus(failure);
    } finally {
      setWaitBusy(false);
    }
  }

  async function seatSelectedAtCombination(combination: TableCombination) {
    if (moveCandidate) {
      await seatBookingAtCombination(moveCandidate, combination);
      return;
    }
    if (waitlistSeatCandidate) {
      await seatWaitlistAtCombination(waitlistSeatCandidate, combination);
      return;
    }
    setStatus(`Select a booked party or waitlist party before combining ${combination.code}.`);
  }

  async function handleTableTap(table: (typeof floorTables)[number]) {
    setSelectedTableCode(table.code);
    const tableBooking = bookingsByTable.get(table.code);
    const tableBlock = tableBlocksByTable.get(table.code);
    if (floorAction === 'combine') {
      const matches = tableCombinations.filter((combo) => combo.tableCodes.includes(table.code));
      if (matches.length === 1) {
        await seatSelectedAtCombination(matches[0]);
        return;
      }
      if (matches.length > 1) {
        setStatus(`Table ${table.code} belongs to ${matches.map((combo) => combo.code).join(', ')}. Choose the combination card on the right.`);
        return;
      }
      setStatus(`Table ${table.code} has no configured combination.`);
      return;
    }
    if (floorAction === 'block') {
      if (tableBlock) {
        setStatus(`Table ${table.code} is already blocked: ${tableBlock.reason}.`);
        return;
      }
      await blockTable(table);
      return;
    }
    if (tableBlock) {
      setStatus(`Table ${table.code} is blocked from ${blockWindowLabel(tableBlock)}: ${tableBlock.reason}. Clear the block before seating or booking.`);
      return;
    }
    if (tableBooking) {
      if (moveCandidate?.reference === tableBooking.reference) {
        await seatSelectedAtTable(table);
        return;
      }
      selectReservation(tableBooking.reference);
      if (activeSeatCandidate && tableBooking.reference !== moveCandidate?.reference) {
        setStatus(`Table ${table.code} is occupied by ${tableBooking.reference}. Select an open highlighted table to seat the active party.`);
      } else {
        setStatus(`Opened table ${table.code} with ${tableBooking.reference}.`);
      }
      return;
    }
    await seatSelectedAtTable(table);
  }

  async function seatSelectedAtTable(table: (typeof floorTables)[number]) {
    if (moveCandidate) {
      await seatBookingAtTable(moveCandidate, table);
      return;
    }
    if (waitlistSeatCandidate) {
      await seatWaitlistAtTable(waitlistSeatCandidate, table);
      return;
    }
    await startOperatorBookFromFloorTable(table);
  }

  async function blockTable(table: (typeof floorTables)[number]) {
    if (blockOfflineMutation('block a table')) return;
    if (requireManagerApproval(`blocking table ${table.code}`)) return;
    const tableBooking = bookingsByTable.get(table.code);
    if (tableBooking) {
      selectReservation(tableBooking.reference);
      setStatus(`Table ${table.code} has ${tableBooking.reference}; finish or move that party before blocking.`);
      return;
    }
    if (timeKeyToMinutes(tableBlockEndTime) <= timeKeyToMinutes(tableBlockStartTime)) {
      setStatus('Table block end time must be after the start time.');
      return;
    }
    setBlockBusy(true);
    markSyncSaving(`Blocking table ${table.code} from ${slotLabelForTime(tableBlockStartTime)} to ${slotLabelForTime(tableBlockEndTime)}.`);
    try {
      const floorPayload = {
        op: 'block',
        tableCode: table.code,
        date: selectedServiceDate,
        startTime: tableBlockStartTime,
        endTime: tableBlockEndTime,
        reason: tableBlockReason,
        actor: currentOperatorActor()
      } as const;
      const managerGrant = await managerApprovalGrantFor('operator_floor', floorPayload);
      const result = await operatorFloor(token, floorPayload, managerApprovalTokenForRequest(), managerGrant);
      if (!result.ok || !result.tableBlock) throw new Error(result.error || 'Table block failed');
      setFloorAction('seat');
      setFloorFocusTime(tableBlockStartTime);
      await load(
        undefined,
        `Blocked table ${table.code} from ${slotLabelForTime(tableBlockStartTime)} to ${slotLabelForTime(tableBlockEndTime)}: ${result.tableBlock.reason}.`,
        `Blocking table ${table.code} from ${slotLabelForTime(tableBlockStartTime)} to ${slotLabelForTime(tableBlockEndTime)}.`,
        'saving'
      );
    } catch (error) {
      const failure = `Table block failed: ${error instanceof Error ? error.message : 'Try again.'}`;
      setSyncState('error');
      setSyncMessage(failure);
      setStatus(failure);
    } finally {
      setBlockBusy(false);
    }
  }

  async function clearTableBlock(block: TableBlock) {
    if (blockOfflineMutation('clear a table block')) return;
    if (requireManagerApproval(`clearing the block on table ${block.tableCode}`)) return;
    setBlockBusy(true);
    markSyncSaving(`Clearing block on table ${block.tableCode}.`);
    try {
      const floorPayload = {
        op: 'clear',
        blockId: block.id,
        actor: currentOperatorActor()
      } as const;
      const managerGrant = await managerApprovalGrantFor('operator_floor', floorPayload);
      const result = await operatorFloor(token, floorPayload, managerApprovalTokenForRequest(), managerGrant);
      if (!result.ok) throw new Error(result.error || 'Clear block failed');
      await load(undefined, `Cleared block on table ${block.tableCode}.`, `Clearing block on table ${block.tableCode}.`, 'saving');
    } catch (error) {
      const failure = `Clear block failed: ${error instanceof Error ? error.message : 'Try again.'}`;
      setSyncState('error');
      setSyncMessage(failure);
      setStatus(failure);
    } finally {
      setBlockBusy(false);
    }
  }

  async function savePacingRule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (blockOfflineMutation('save a pacing cap')) return;
    if (requireManagerApproval(`saving a pacing cap for ${slotLabelForTime(pacingSlotTime)}`)) return;
    setPacingBusy(true);
    markSyncSaving(`Saving pacing cap for ${slotLabelForTime(pacingSlotTime)}.`);
    try {
      const maxCovers = Math.max(0, Math.min(99, Number.isFinite(pacingMaxCovers) ? pacingMaxCovers : defaultPacingLimit));
      const pacingPayload = {
        op: 'set',
        date: selectedServiceDate,
        time: pacingSlotTime,
        maxCovers,
        reason: pacingReason,
        actor: currentOperatorActor()
      } as const;
      const managerGrant = await managerApprovalGrantFor('operator_pacing', pacingPayload);
      const result = await operatorPacing(token, pacingPayload, managerApprovalTokenForRequest(), managerGrant);
      if (!result.ok || !result.pacingRule) throw new Error(result.error || 'Pacing update failed');
      await load(undefined, `Capped ${slotLabelForTime(pacingSlotTime)} at ${maxCovers} covers.`, `Saving pacing cap for ${slotLabelForTime(pacingSlotTime)}.`, 'saving');
    } catch (error) {
      const failure = `Pacing update failed: ${error instanceof Error ? error.message : 'Try again.'}`;
      setSyncState('error');
      setSyncMessage(failure);
      setStatus(failure);
    } finally {
      setPacingBusy(false);
    }
  }

  async function clearPacingRule(rule: PacingRule) {
    if (blockOfflineMutation('clear a pacing cap')) return;
    if (requireManagerApproval(`clearing the pacing cap for ${slotLabelForTime(rule.slotTime)}`)) return;
    setPacingBusy(true);
    markSyncSaving(`Clearing pacing cap for ${slotLabelForTime(rule.slotTime)}.`);
    try {
      const pacingPayload = {
        op: 'clear',
        ruleId: rule.id,
        actor: currentOperatorActor()
      } as const;
      const managerGrant = await managerApprovalGrantFor('operator_pacing', pacingPayload);
      const result = await operatorPacing(token, pacingPayload, managerApprovalTokenForRequest(), managerGrant);
      if (!result.ok) throw new Error(result.error || 'Clear pacing failed');
      await load(undefined, `Cleared pacing cap for ${slotLabelForTime(rule.slotTime)}.`, `Clearing pacing cap for ${slotLabelForTime(rule.slotTime)}.`, 'saving');
    } catch (error) {
      const failure = `Clear pacing failed: ${error instanceof Error ? error.message : 'Try again.'}`;
      setSyncState('error');
      setSyncMessage(failure);
      setStatus(failure);
    } finally {
      setPacingBusy(false);
    }
  }

  const isBookSideRail = activeRail === 'Book';
  const isReportsSideRail = activeRail === 'Reports';
  const isGuestsSideRail = activeRail === 'Guests';
  const isTextsSideRail = activeRail === 'Texts';
  const isWaitSideRail = activeRail === 'Wait';
  const showOperationalFloorControls = !isBookSideRail && !isReportsSideRail && !isGuestsSideRail && !isTextsSideRail && !isWaitSideRail;
  const showReservationDetailRail = showOperationalFloorControls;
  const showGuestProfileRail = isGuestsSideRail && Boolean(activeGuestProfile);
  const activeGuestContactDigits = (activeGuestProfile?.contact || '').replace(/\D/g, '');
  const selectedGuestContactDigits = (selectedBooking?.contact || '').replace(/\D/g, '');
  const activeGuestIdentityMatchesSelectedBooking = Boolean(
    activeGuestProfile &&
      selectedBooking &&
      (normalizeGuestMatchName(activeGuestProfile.guestLabel) === normalizeGuestMatchName(selectedBooking.guestLabel || '') ||
        (activeGuestContactDigits && selectedGuestContactDigits && activeGuestContactDigits === selectedGuestContactDigits))
  );
  const activeGuestMatchesSelectedBooking = Boolean(activeGuestProfile && selectedBookingProfile && activeGuestProfile.id === selectedBookingProfile.id && activeGuestIdentityMatchesSelectedBooking);
  const showWaitlistDetailRail = isWaitSideRail && Boolean(selectedWaitlistEntry);
  const showTableUtilityRail = showOperationalFloorControls;
  const showSmsOperationsRail = showOperationalFloorControls;

  return (
    <main className="operator-page">
      {!state && (
        <>
          <section className="operator-login">
            <div>
              <p className="demo-tag operator-demo-tag">iPad operator demo</p>
              <h1>Tonight's demo service</h1>
              <p>Protected view for check-in, seating rehearsal, cancellation, waitlist holds, Notify requests, and text readiness.</p>
            </div>
            <form onSubmit={load}>
              <label>
                Operator passcode
                <input type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" />
              </label>
              <button type="submit" disabled={busy}>
                {busy ? 'Loading...' : 'Open operator view'}
              </button>
            </form>
          </section>
          <p className="operator-status" role="status">
            {status}
          </p>
        </>
      )}
      {state && (
        <section className="resyos-shell" aria-label="ResyOS style service console">
          <h1 className="sr-only">Tonight's demo service</h1>
          <nav className="resyos-app-rail" aria-label="Operator sections">
            {railItems.map((item) => (
              <button type="button" key={item.label} className={activeRail === item.label ? 'active' : ''} aria-label={item.label} aria-pressed={activeRail === item.label} onClick={() => selectOperatorRail(item.label)}>
                <span aria-hidden="true">
                  <OperatorIcon name={item.icon} />
                </span>
                <small>{item.label}</small>
                {item.count > 0 && <strong>{item.count}</strong>}
              </button>
            ))}
            <button type="button" className="rail-reset" onClick={resetDemo} disabled={busy} aria-label="Reset demo data">
              <span aria-hidden="true">
                <OperatorIcon name="reset" />
              </span>
              <small>Reset</small>
            </button>
          </nav>
          <div className="resyos-main-console">
            <header className="resyos-topbar">
              <div className="resyos-venue">
                <span className="staff-initials" aria-hidden="true">{activeStaff.initials}</span>
                <div className="resyos-venue-copy">
                  <strong>Guantonio's</strong>
                  <label className="resyos-staff-select">
                    <span className="sr-only">Demo staff session</span>
                    <select aria-label="Active demo staff" value={activeStaff.id} onChange={(event) => switchActiveStaff(event.target.value)}>
                      {DEMO_STAFF_ROSTER.map((staff) => (
                        <option key={staff.id} value={staff.id}>
                          {staff.name} · {staff.role}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
              <div className="resyos-date-controls" aria-label="Date and shift controls">
                <button type="button" aria-label="Previous service" onClick={() => shiftServiceDate(-1)}>
                  ‹
                </button>
                <label className="resyos-service-date-picker" aria-label="Service date">
                  <span>{selectedServiceLabel}</span>
                  <input id="operator-service-date" type="date" value={selectedServiceDate} onChange={(event) => void changeServiceDate(event.target.value)} aria-label="Choose service date" />
                </label>
                <button type="button" aria-label="Open date picker" onClick={() => document.getElementById('operator-service-date')?.focus()}>
                  ▣
                </button>
                <strong>Dinner</strong>
                <button type="button" aria-label="Next service" onClick={() => shiftServiceDate(1)}>
                  ›
                </button>
              </div>
              <div className="resyos-mode-controls" aria-label="View controls">
                {(['floor', 'timeline', 'availability', 'reports'] as const).map((mode) => {
                  const modeIsActive =
                    mode === 'floor'
                      ? activeRail === 'Floor' && operatorMode === 'floor'
                      : mode === 'availability'
                        ? activeRail !== 'Book' && operatorMode === 'availability'
                        : mode === 'reports'
                          ? activeRail === 'Reports' || operatorMode === 'reports'
                          : operatorMode === mode;
                  return (
                    <button
                      type="button"
                      key={mode}
                      className={modeIsActive ? 'active' : ''}
                      aria-pressed={modeIsActive}
                      onClick={() => {
                        if (mode === 'reports') {
                          selectOperatorRail('Reports');
                          return;
                        }
                        setOperatorMode(mode);
                        if (activeRail !== 'Floor' && activeRail !== 'Book') setActiveRail('Floor');
                      }}
                    >
                      {mode === 'floor' ? 'Floor' : mode === 'timeline' ? 'Timeline' : mode === 'availability' ? 'Availability' : 'Reports'}
                    </button>
                  );
                })}
              </div>
              <div className={`resyos-sync-panel ${syncStatusClass}`} aria-label="Operator sync status" role="status" aria-live="polite">
                <div className="resyos-sync-line">
                  <span>
                    <i aria-hidden="true"></i>
                    {syncStatusLabel}
                  </span>
                  <button type="button" className="resyos-refresh-button" disabled={busy} onClick={() => load(undefined, 'Service book refreshed.', 'Refreshing live service data.', 'refreshing')}>
                    {syncState === 'refreshing' ? 'Refreshing' : 'Refresh'}
                  </button>
                </div>
                <strong>{syncStatusDetail}</strong>
                <small title={status}>
                  {syncRecordSummary} · {status}
                </small>
                {hasFeedIssues && syncState === 'idle' && (
                  <div className="resyos-feed-issues" aria-label="Operator feed issues">
                    {feedIssues.map((issue) => (
                      <span key={issue.key} title={issue.message}>
                        {issue.label}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </header>
            <div className="resyos-party-row" aria-label="Party size filters">
              <span>Party Size</span>
              {[1, 2, 3, 4, 5, 6, '7+'].map((size) => (
                <button type="button" key={size} className={partySizeFilter === size ? 'active' : ''} aria-pressed={partySizeFilter === size} onClick={() => setPartySizeFilter(partySizeFilter === size ? null : (size as number | '7+'))}>
                  {size}
                </button>
              ))}
              <p>
                {partyContextLabel}: <strong>{operatorViewLabel}</strong>
              </p>
            </div>
            <section className="service-strip" aria-label="Service summary">
              <article>
                <span>Dine-in covers</span>
                <strong>{activeCount}</strong>
              </article>
              <article>
                <span>Booked</span>
                <strong>{bookedCount}</strong>
              </article>
              <article>
                <span>Checked in</span>
                <strong>{checkInCount}</strong>
              </article>
              <article>
                <span>Seated</span>
                <strong>{seatedCount}</strong>
              </article>
              <article>
                <span>Waitlist</span>
                <strong>{waitlistCount}</strong>
              </article>
              <article>
                <span>Notify</span>
                <strong>{notifyRequestCount}</strong>
              </article>
              <article>
                <span>Profiles</span>
                <strong>{profiles.length}</strong>
              </article>
              <article>
                <span>Blocks</span>
                <strong>{tableBlocks.length}</strong>
              </article>
              <article>
                <span>Combos</span>
                <strong>{tableCombinations.length}</strong>
              </article>
              <article>
                <span>Messages</span>
                <strong>{previewCount}</strong>
              </article>
            </section>
            <section className="service-health-strip" aria-label="Live shift health">
              {serviceHealthRows.map((row) => (
                <article key={row.key} className={`service-health-card ${row.tone}`}>
                  <button type="button" onClick={row.onClick} aria-label={`${row.action}: ${row.label}`}>
                    <span>{row.label}</span>
                    <strong>{row.value}</strong>
                    <small>{row.detail}</small>
                    <em>{row.action}</em>
                  </button>
                </article>
              ))}
            </section>
            <section className="resyos-workbench">
              <aside className={`resyos-left-rail rail-${activeRail.toLowerCase()}`} aria-label="Guest queues">
                {activeRail !== 'Book' && activeRail !== 'Reports' && activeRail !== 'Texts' && (
                  <>
                    <div className="queue-control-deck" aria-label={activeRail === 'Guests' ? 'Guestbook controls' : 'Reservation book controls'}>
                      <label className="queue-search">
                        <span className="sr-only">{activeRail === 'Guests' ? 'Search guestbook' : 'Search guest, mobile, note, or reference'}</span>
                        <input value={queueSearch} onChange={(event) => setQueueSearch(event.target.value)} placeholder={activeRail === 'Guests' ? 'Search guestbook' : 'Name, phone, note, ref'} aria-label={activeRail === 'Guests' ? 'Search guestbook' : 'Search guest, mobile, note, or reference'} />
                      </label>
                      {activeRail !== 'Guests' && (
                        <div className="queue-tabs" aria-label="Reservation queues">
                          {railGroups.map((group) => (
                            <button type="button" key={group.label} className={queueFilter === group.label ? 'active' : ''} aria-pressed={queueFilter === group.label} onClick={() => selectQueueTab(group.label)}>
                              <span>{group.label}</span>
                              <strong>{group.count}</strong>
                            </button>
                          ))}
                        </div>
                      )}
                      {activeRail !== 'Guests' && (
                        <div className="arrival-triage-strip" aria-label="Arrival triage filters">
                          {arrivalTriageGroups.map((group) => (
                            <button
                              type="button"
                              key={group.label}
                              className={`arrival-${group.stateKey} ${arrivalFilter === group.label ? 'active' : ''}`}
                              aria-pressed={arrivalFilter === group.label}
                              onClick={() => {
                                setActiveRail('Floor');
                                toggleArrivalFacet(group.label);
                              }}
                            >
                              <span>{group.label}</span>
                              <strong>{group.count}</strong>
                              <small>{group.detail}</small>
                            </button>
                          ))}
                        </div>
                      )}
                      {activeRail !== 'Guests' && (
                        <div className="guest-signal-strip" aria-label="Guest signal filters">
                          {guestSignalGroups.map((group) => (
                            <button
                              type="button"
                              key={group.label}
                              className={`signal-${group.stateKey} ${guestSignalFilter === group.label ? 'active' : ''}`}
                              aria-pressed={guestSignalFilter === group.label}
                              onClick={() => {
                                setActiveRail('Floor');
                                toggleGuestSignalFacet(group.label);
                              }}
                            >
                              <span>{group.label}</span>
                              <strong>{group.count}</strong>
                              <small>{group.detail}</small>
                            </button>
                          ))}
                        </div>
                      )}
                      {activeRail !== 'Guests' && (
                        <div className="queue-sort-strip" aria-label="Reservation sort controls">
                          <span>Sort reservations</span>
                          {QUEUE_SORT_OPTIONS.map((option) => (
                            <button
                              type="button"
                              key={option.value}
                              className={queueSort === option.value ? 'active' : ''}
                              aria-label={`${option.label} ${option.detail}`}
                              aria-pressed={queueSort === option.value}
                              onClick={() => setQueueSort(option.value)}
                            >
                              <strong>{option.label}</strong>
                              <small>{option.detail}</small>
                            </button>
                          ))}
                        </div>
                      )}
                      {activeRail !== 'Guests' && activeQueueFacetChips.length > 0 && (
                        <div className="queue-facet-summary" aria-label="Active reservation filters">
                          {activeQueueFacetChips.map((chip) => (
                            <button type="button" key={chip.key} onClick={chip.onClear} aria-label={`Remove ${chip.label} filter`}>
                              <span>{chip.label}</span>
                              <strong>×</strong>
                            </button>
                          ))}
                          <button type="button" className="clear" onClick={clearQueueFacets}>
                            Clear facets
                          </button>
                        </div>
                      )}
                    </div>
                  </>
                )}
                {activeRail === 'Book' ? (
                  <div className="operator-book-panel" aria-label="Book from operator iPad">
                    <div className="section-heading">
                      <div>
                        <h2>Book a party</h2>
                        <p>Create a reservation from the internal iPad console.</p>
                      </div>
                    </div>
                    <form className="operator-book-form" onSubmit={runOperatorBookSearch}>
                      <label>
                        Guest name
                        <input value={bookGuestName} onChange={(event) => setBookGuestName(event.target.value)} aria-label="Operator guest name" />
                      </label>
                      <label>
                        Mobile
                        <input value={bookMobile} onChange={(event) => setBookMobile(event.target.value)} aria-label="Operator guest mobile" />
                      </label>
                      <div className="operator-book-inline">
                        <label>
                          Date
                          <input type="date" value={bookDate} onChange={(event) => void changeServiceDate(event.target.value)} aria-label="Operator booking date" />
                        </label>
                        <label>
                          Time
                          <input type="time" value={bookTime} onChange={(event) => setBookTime(event.target.value)} aria-label="Operator booking time" />
                        </label>
                      </div>
                      <div className="operator-book-inline">
                        <label>
                          Party
                          <select value={bookPartySize} onChange={(event) => setBookPartySize(Number(event.target.value))} aria-label="Operator booking party size">
                            {[1, 2, 3, 4, 5, 6, 7, 8].map((size) => (
                              <option key={size} value={size}>
                                {size}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Area
                          <select value={bookSection} onChange={(event) => setBookSection(event.target.value as SeatingSection | 'either')} aria-label="Operator booking seating">
                            <option value="indoor">Indoor</option>
                            <option value="outdoor">Outdoor</option>
                            <option value="either">Either</option>
                          </select>
                        </label>
                      </div>
                      <label>
                        Note
                        <textarea value={bookNote} onChange={(event) => setBookNote(event.target.value)} maxLength={160} aria-label="Operator booking note" />
                      </label>
                      <button type="submit" disabled={busy || bookBusy}>
                        {bookBusy ? 'Searching...' : 'Check availability'}
                      </button>
                    </form>
                    {bookLookupActive && (
                      <section className={`book-guest-match-card ${bookProfileMatch ? `returning reliability-${bookProfileReliability.key}` : 'new'}`} aria-label="Book rail guest recognition">
                        {bookProfileMatch ? (
                          <>
                            <div className="book-guest-match-head">
                              <span>Returning guest · {bookProfileMatchReason}</span>
                              <strong>{bookProfileMatch.guestLabel}</strong>
                            </div>
                            <p>
                              {bookProfileMatch.contact || 'No mobile'} · {bookProfileMatch.visitCount} {bookProfileMatch.visitCount === 1 ? 'visit' : 'visits'} · {bookProfileMatch.upcomingCount} active
                            </p>
                            <div className="guest-profile-meta">
                              <span className={`reliability-chip reliability-${bookProfileReliability.key}`}>{bookProfileReliability.shortLabel}</span>
                              {bookLatestVisit ? <span>Last {formatLocalTime(bookLatestVisit.startsAt)}</span> : <span>First attached visit pending</span>}
                            </div>
                            <div className="operator-tags" aria-label="Book rail returning guest tags">
                              {(bookProfileMatch.tags.length ? bookProfileMatch.tags : ['Guest']).slice(0, 3).map((tag) => (
                                <span key={`${bookProfileMatch.id}-book-tag-${tag}`}>{tag}</span>
                              ))}
                              {bookProfileMatch.preferences.slice(0, 3).map((pref) => (
                                <span key={`${bookProfileMatch.id}-book-pref-${pref}`}>{pref}</span>
                              ))}
                            </div>
                            <p className={`guest-reliability-copy reliability-${bookProfileReliability.key}`}>{bookProfileReliability.detail}</p>
                            {bookProfileMatch.privateNote ? <p className="book-guest-note">Private note: {bookProfileMatch.privateNote}</p> : null}
                            {bookLatestVisit ? (
                              <p className="book-guest-note">
                                Latest visit: {bookLatestVisit.reference} · {statusLabel(bookLatestVisit.status)} · {formatLocalTime(bookLatestVisit.startsAt)}
                              </p>
                            ) : null}
                            <div className="book-guest-match-actions">
                              <button type="button" onClick={() => useBookGuestProfile(bookProfileMatch)} aria-label={`Use returning guest profile ${bookProfileMatch.guestLabel}`}>
                                Use profile
                              </button>
                              <button type="button" onClick={() => selectGuestProfile(bookProfileMatch)} aria-label={`Open returning guest profile ${bookProfileMatch.guestLabel}`}>
                                Open profile
                              </button>
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="book-guest-match-head">
                              <span>New guest</span>
                              <strong>New guest profile will be created</strong>
                            </div>
                            <p>Confirmation will attach this booking to the entered mobile or exact guest name.</p>
                          </>
                        )}
                      </section>
                    )}
                    {bookSource && (
                      <div className={`operator-book-source ${bookSource.tone}`} aria-label="Operator booking source">
                        <span>{bookSource.label}</span>
                        <strong>{bookSource.detail}</strong>
                      </div>
                    )}
                    {operatorBookLock && (
                      <section className={`operator-book-lock-card ${operatorBookLockActive ? 'active' : 'expired'}`} aria-label="Operator reservation lock">
                        <div className="operator-book-lock-head">
                          <span>Reservation lock</span>
                          <strong>{operatorBookLockActive ? operatorBookLockCountdown : 'Expired'}</strong>
                        </div>
                        <p>
                          {operatorBookLock.guestName} · {operatorBookLock.partySize} guests · {operatorBookLock.slot.displayTime} · {operatorBookLock.section} · {operatorBookLockTableLabel}
                        </p>
                        <small>
                          {operatorBookLockSourceLabel} · held by {activeStaff.name} · expires {formatLocalTime(operatorBookLock.expiresAt)}
                        </small>
                        <div className="operator-book-lock-actions">
                          <button type="button" disabled={busy || bookBusy || !operatorBookLockActive} onClick={() => confirmOperatorBookLock(operatorBookLock)}>
                            Confirm booking
                          </button>
                          <button type="button" disabled={bookBusy} onClick={clearOperatorBookLock}>
                            Close lock
                          </button>
                        </div>
                      </section>
                    )}
                    <p className="operator-book-status" role="status">
                      {bookStatus}
                    </p>
                    <div className="operator-book-results" aria-label="Operator booking availability">
                      {bookSlots.map((slot) => (
                        <article key={slot.slotId}>
                          <span>{slot.displayTime}</span>
                          <strong>{slot.exact ? 'Exact match' : 'Nearby time'}</strong>
                          {slot.seating.map((choice) => (
                            <button type="button" key={`${slot.slotId}-${choice.section}`} disabled={busy || bookBusy} onClick={() => bookOperatorSlot(slot, choice.section)} aria-label={`Book ${choice.label} at ${slot.displayTime}`}>
                              Book {choice.label}
                            </button>
                          ))}
                        </article>
                      ))}
                    </div>
                  </div>
                ) : activeRail === 'Guests' ? (
                  <div className="guestbook-panel" aria-label="Guestbook profiles">
                    <div className="section-heading">
                      <div>
                        <h2>Guestbook</h2>
                        <p>
                          {visibleProfiles.length} visible profiles · {profiles.length} synthetic guest records.
                        </p>
                      </div>
                    </div>
                    {profiles.length === 0 && <p>No guest profiles yet. Book from the iPad or seat a waitlist party to create one.</p>}
                    {profiles.length > 0 && visibleProfiles.length === 0 && <p>No profiles match this search.</p>}
                    <div className="guest-profile-list">
                      {visibleProfiles.map((profile) => {
                        const reliability = guestReliabilitySummary(profile);
                        return (
                          <article key={profile.id} className={`guest-profile-card ${activeGuestProfile?.id === profile.id ? 'selected' : ''}`}>
                            <button type="button" className="guest-profile-select" onClick={() => selectGuestProfile(profile)} aria-label={`Open guest profile ${profile.guestLabel}`}>
                              <strong>{profile.guestLabel}</strong>
                              <span>
                                {profile.contact || 'No mobile'} · {profile.visitCount} {profile.visitCount === 1 ? 'visit' : 'visits'}
                              </span>
                            </button>
                            <div className="guest-profile-meta">
                              <span>{profile.upcomingCount} active</span>
                              {profile.lastVisitAt && <span>Last {formatLocalTime(profile.lastVisitAt)}</span>}
                              {reliability.noShowCount || reliability.cancelledCount ? <span className={`reliability-chip reliability-${reliability.key}`}>{reliability.shortLabel}</span> : <span className="reliability-chip reliability-clear">Reliable</span>}
                            </div>
                            <div className="operator-tags" aria-label={`${profile.guestLabel} tags`}>
                              {(profile.tags.length ? profile.tags : ['Guest']).map((tag) => (
                                <span key={`${profile.id}-tag-${tag}`}>{tag}</span>
                              ))}
                              {(profile.preferences.length ? profile.preferences : []).slice(0, 2).map((pref) => (
                                <span key={`${profile.id}-pref-${pref}`}>{pref}</span>
                              ))}
                            </div>
                            <p className={`guest-reliability-copy reliability-${reliability.key}`}>{reliability.detail}</p>
                            {profile.visits[0] && (
                              <p>
                                {profile.visits[0].reference} · {profile.visits[0].partySize} guests · {statusLabel(profile.visits[0].status)}
                              </p>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  </div>
                ) : activeRail === 'Texts' ? (
                  <div className="texts-panel" aria-label="Text message command center">
                    <div className="section-heading">
                      <div>
                        <h2>Texts</h2>
                        <p>Guest messaging command center for confirmations, waitlist updates, and SMS setup status.</p>
                      </div>
                    </div>
                    <article className={`sms-command-card ${smsReadiness?.enabled ? 'ready' : 'disabled'}`} aria-label="SMS readiness status">
                      <span>{smsModeLabel}</span>
                      <strong>{smsStatusLabel}</strong>
                      <p>Program number: +1 (209) 709-4194. Live sending stays disabled until carrier approval and controlled test activation.</p>
                    </article>
                    <section className="text-inbox-board" aria-label="Shift messaging inbox">
                      {textInboxRows.map((row) => (
                        <button key={row.key} type="button" className={`text-inbox-card tone-${row.tone}`} onClick={row.onClick}>
                          <span>{row.label}</span>
                          <strong>{row.value}</strong>
                          <small>{row.detail}</small>
                          <em>{row.action}</em>
                        </button>
                      ))}
                    </section>
                    <div className="sms-readiness-grid" aria-label="SMS readiness checks">
                      {smsReadinessRows.map((row) => (
                        <article key={row.label} className={row.ready ? 'ready' : 'blocked'}>
                          <span>{row.ready ? 'Ready' : 'Pending'}</span>
                          <strong>{row.label}</strong>
                          <small>{row.detail}</small>
                        </article>
                      ))}
                    </div>
                    <section id="text-message-workspace" className="text-conversation-workspace" aria-label="Selected party message workspace">
                      <div className="messages-panel-head">
                        <h3>Selected party thread</h3>
                        <span>{textMessageTarget ? 'Preview only' : 'No party selected'}</span>
                      </div>
                      {textMessageTarget ? (
                        <>
                          <article className="text-target-card" aria-label="Text message recipient">
                            <div>
                              <span>Recipient</span>
                              <strong>{textMessageTarget.label}</strong>
                              <p>
                                {textMessageTarget.contact} · {textMessageTarget.context}
                              </p>
                            </div>
                            <em>{smsReadiness?.enabled ? 'Ready' : 'SMS off'}</em>
                          </article>
                          <div className="message-thread-list" aria-label="Selected party message thread">
                            {textThreadRows.map((row) => (
                              <article key={row.key} className={`message-thread-row ${row.side}`}>
                                <span>{row.label}</span>
                                <p>{row.body}</p>
                                <small>{row.meta}</small>
                              </article>
                            ))}
                          </div>
                          <section className="incoming-reply-rehearsal" aria-label="Incoming reply rehearsal">
                            <div className="messages-panel-head">
                              <h3>Guest reply rehearsal</h3>
                              <span>Preview only</span>
                            </div>
                            <p>Stage common inbound replies and review the host triage without changing the reservation or sending SMS.</p>
                            <div className="incoming-reply-actions">
                              {inboundReplyOptions.map((reply) => (
                                <button
                                  key={reply.label}
                                  type="button"
                                  disabled={textThreadBusy}
                                  onClick={() => void stageGuestReplyPreview(reply.label, reply.body, reply.triage)}
                                  aria-label={`Stage guest reply ${reply.label}`}
                                >
                                  <span>{reply.label}</span>
                                  <small>{reply.triage}</small>
                                </button>
                              ))}
                            </div>
                          </section>
                          <form className="text-compose-box" onSubmit={stageTextPreview} aria-label="Preview text composer">
                            <label>
                              Preview reply
                              <textarea
                                value={textDraft}
                                onChange={(event) => {
                                  setTextDraft(event.target.value);
                                  setTextDraftLabel('Manual reply');
                                }}
                                maxLength={240}
                                aria-label="Preview text draft"
                                placeholder="Choose a template or write a staff reply preview."
                              />
                            </label>
                            <div className="text-compose-footer">
                              <span>
                                {textDraft.trim().length}/240 · {textThreadBusy ? 'saving thread' : smsReadiness?.enabled ? 'test send pending implementation' : 'no live SMS while carrier approval is pending'}
                              </span>
                              <button type="submit" disabled={textThreadBusy || !textDraft.trim()} aria-label="Stage preview text">
                                Stage preview
                              </button>
                            </div>
                          </form>
                        </>
                      ) : (
                        <p>Select a reservation or waitlist party to open its messaging workspace.</p>
                      )}
                    </section>
                    <section className="text-template-list" aria-label="Selected party text templates">
                      <div className="messages-panel-head">
                        <h3>Selected party templates</h3>
                        <span>{textTemplates.length ? `${textTemplates.length} ready` : 'Select a party'}</span>
                      </div>
                      {textTemplates.length === 0 ? (
                        <p>Select a reservation or waitlist party to preview staff message templates.</p>
                      ) : (
                        textTemplates.map((template) => (
                          <article key={template.label}>
                            <strong>{template.label}</strong>
                            <p>{template.body}</p>
                            <button type="button" onClick={() => useTextTemplate(template.label, template.body)} aria-label={`Use text template ${template.label}`}>
                              Use template
                            </button>
                          </article>
                        ))
                      )}
                    </section>
                    <section className="notification-preview-list" aria-label="Notification preview history">
                      <div className="messages-panel-head">
                        <h3>Preview history</h3>
                        <span>{notifications.length} previews</span>
                      </div>
                      {notifications.length === 0 ? (
                        <p>No confirmation or cancellation previews have been created yet.</p>
                      ) : (
                        notifications.map((notification, index) => (
                          <article key={`${notification.createdAt}-${index}`}>
                            <div>
                              <strong>{notification.eventType.replace(/_/g, ' ')}</strong>
                              <span>
                                {formatLocalTime(notification.createdAt)} · {notification.adapter}
                              </span>
                            </div>
                            <p>{typeof notification.preview.message === 'string' ? notification.preview.message : 'Preview event created. No live text was sent.'}</p>
                            <em>{statusLabel(notification.status)}</em>
                          </article>
                        ))
                      )}
                    </section>
                  </div>
                ) : activeRail === 'Reports' ? (
                  <div className="reports-summary-panel" aria-label="Reports summary">
                    <div className="section-heading">
                      <div>
                        <h2>Reports</h2>
                        <p>Live cover report, pacing, waitlist, and table-turn readout.</p>
                      </div>
                    </div>
                    <article className="report-mini-card primary">
                      <span>Total covers</span>
                      <strong>{reportCovers}</strong>
                      <small>
                        {serviceCountedBookings.length} parties · avg {averagePartySize}
                      </small>
                    </article>
                    <article className="report-mini-card">
                      <span>Pacing alert</span>
                      <strong>{busiestSlot.slot}</strong>
                      <small>{pacingAlert}</small>
                    </article>
                    <article className="report-mini-card">
                      <span>Table utilization</span>
                      <strong>{reportUtilization}%</strong>
                      <small>
                        {reportOccupiedTableCodes.size} occupied · {reportOpenTables} open · {reportBlockedTables} blocked
                      </small>
                    </article>
                    <article className="report-mini-card">
                      <span>Waitlist health</span>
                      <strong>{waitlistCount}</strong>
                      <small>
                        {overQuoteWaitlist} over · {dueSoonWaitlist} due soon · {notifiedWaitlist} notified
                      </small>
                    </article>
                    <button type="button" className="report-open-button" onClick={() => setOperatorMode('reports')}>
                      Open daily report
                    </button>
                  </div>
                ) : (
                  <div className={`operator-list ${activeRail === 'Wait' ? 'wait-rail-list' : ''}`}>
                    <div className="section-heading">
                      <div>
                        <h2>Reservations</h2>
                        <p>
                          {queueSummaryLabel} · sorted by {activeQueueSort.label} · {visibleQueueRowCount} visible · {visibleActiveCovers} active covers.
                        </p>
                      </div>
                    </div>
                    {activeRail === 'Wait' && (
                      <details className="waitlist-form-drawer" open={openWaitlist.length === 0}>
                        <summary>
                          <span>Add walk-in</span>
                          <strong>{openWaitlist.length === 0 ? 'Open' : '+'}</strong>
                        </summary>
                        <form className="waitlist-form" aria-label="Add walk-in waitlist party" onSubmit={createWaitlistEntry}>
                        <div className="waitlist-form-head">
                          <strong>Add walk-in</strong>
                          <span>Quote, notify, and seat from the floor.</span>
                        </div>
                        <label>
                          Guest
                          <input value={waitGuestName} onChange={(event) => setWaitGuestName(event.target.value)} aria-label="Waitlist guest name" />
                        </label>
                        <label>
                          Mobile
                          <input value={waitContact} onChange={(event) => setWaitContact(event.target.value)} aria-label="Waitlist guest mobile" />
                        </label>
                        <div className="operator-book-inline">
                          <label>
                            Date
                            <input type="date" value={waitDate} onChange={(event) => void changeServiceDate(event.target.value)} aria-label="Waitlist requested date" />
                          </label>
                          <label>
                            Time
                            <input type="time" value={waitTime} onChange={(event) => setWaitTime(event.target.value)} aria-label="Waitlist requested time" />
                          </label>
                        </div>
                        <div className="operator-book-inline">
                          <label>
                            Quote
                            <input type="number" min="0" max="240" value={waitQuote} onChange={(event) => setWaitQuote(Number(event.target.value))} aria-label="Quoted wait minutes" />
                          </label>
                          <label>
                            Party
                            <select value={waitPartySize} onChange={(event) => setWaitPartySize(Number(event.target.value))} aria-label="Waitlist party size">
                              {[1, 2, 3, 4, 5, 6, 7, 8].map((size) => (
                                <option key={size} value={size}>
                                  {size}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                        <div className="operator-book-inline">
                          <label>
                            Area
                            <select value={waitSection} onChange={(event) => setWaitSection(event.target.value as SeatingSection | 'either')} aria-label="Waitlist seating preference">
                              <option value="either">Either</option>
                              <option value="indoor">Indoor</option>
                              <option value="outdoor">Outdoor</option>
                            </select>
                          </label>
                          <span className="operator-service-note">{selectedServiceLabel} dinner</span>
                        </div>
                        <label>
                          Note
                          <textarea value={waitNote} onChange={(event) => setWaitNote(event.target.value)} maxLength={180} aria-label="Waitlist note" />
                        </label>
                        <button type="submit" disabled={busy || waitBusy}>
                          {waitBusy ? 'Adding...' : 'Add to waitlist'}
                        </button>
                        </form>
                      </details>
                    )}
                    {activeRail === 'Wait' && openWaitlist.length > 0 && (
                      <section className="wait-quote-board" aria-label="Waitlist quote aging">
                        <article className={overQuoteWaitlist > 0 ? 'attention' : ''}>
                          <span>Over quote</span>
                          <strong>{overQuoteWaitlist}</strong>
                          <p>Seat or update quote now.</p>
                        </article>
                        <article className={dueSoonWaitlist > 0 ? 'due' : ''}>
                          <span>Due soon</span>
                          <strong>{dueSoonWaitlist}</strong>
                          <p>Within five minutes of quote.</p>
                        </article>
                        <article>
                          <span>Avg quote</span>
                          <strong>{averageWaitQuote || 0}m</strong>
                          <p>
                            {notifiedWaitlist} notified · {waitlistCount} waiting.
                          </p>
                        </article>
                      </section>
                    )}
                    {queueFilter === 'All' && visibleQueueRowCount === 0 && <p>No reservations or waitlist parties yet.</p>}
                    {queueFilter === 'Waitlist' && visibleWaitlist.length === 0 && <p>No active walk-ins on the waitlist.</p>}
                    {queueFilter === 'Notify' && visibleNotifyRequests.length === 0 && <p>No active Notify requests match this service, party size, or search.</p>}
                    {queueFilter !== 'All' && queueFilter !== 'Waitlist' && queueFilter !== 'Notify' && visibleBookings.length === 0 && <p>No parties match this queue, filter, party size, or search.</p>}
                    {visibleWaitlist.length > 0 && (
                      <div className="queue-section-label">
                        <span>Waitlist</span>
                        <strong>{visibleWaitlist.length}</strong>
                      </div>
                    )}
                    {visibleWaitlist.map((entry) => {
                      const quote = waitQuoteState(entry, operatorNowMs);
                      return (
                        <article key={entry.id} className={`operator-row waitlist-row ${entry.status} wait-${quote.key} ${selectedWaitlistId === entry.id ? 'selected' : ''}`}>
                          <button
                            type="button"
                            className="operator-row-select"
                            onClick={() => {
                              setSelectedWaitlistId(entry.id);
                              setSelectedReference(null);
                              setSelectedGuestProfileId(null);
                            }}
                            aria-label={`Select waitlist ${entry.guestLabel}`}
                          >
                            <span className="sr-only">Select waitlist party</span>
                          </button>
                          <div className="operator-guest">
                            <strong>{entry.guestLabel}</strong>
                            <span>
                              {entry.id.slice(0, 8)} · {entry.quotedWaitMinutes} min quote · {quote.detail}
                            </span>
                          </div>
                          <div className="operator-time">
                            <strong>{formatLocalTime(entry.startsAt)}</strong>
                            <span>
                              {entry.partySize} guests · {entry.section || 'either'} · {quote.label} · {entry.note || 'Walk-in'}
                            </span>
                          </div>
                          <div className="operator-tags" aria-label="Waitlist service notes">
                            <span>Walk-in</span>
                            <span>{entry.section || 'either'}</span>
                            <span>{entry.partySize} top</span>
                            <span className={`wait-quote-chip ${quote.key}`}>{quote.label}</span>
                          </div>
                          <span className="status-pill">{statusLabel(entry.status)}</span>
                          <div className="operator-actions">
                            <button disabled={busy || waitBusy || entry.status === 'notified'} onClick={() => updateWaitlistStatus(entry, 'notified')}>
                              Notify
                            </button>
                            <button disabled={busy || waitBusy} onClick={() => startWaitlistSeating(entry)}>
                              Seat from floor
                            </button>
                            <button disabled={busy || waitBusy} onClick={() => updateWaitlistStatus(entry, 'cancelled')}>
                              Cancel
                            </button>
                          </div>
                        </article>
                      );
                    })}
                    {visibleHolds.length > 0 && (
                      <div className="queue-section-label queue-section-holds">
                        <span>Held inventory</span>
                        <strong>{visibleHolds.length}</strong>
                      </div>
                    )}
                    {visibleHolds.map((hold) => (
                      <article key={hold.id} className="operator-row hold-row">
                        <div className="operator-guest">
                          <strong>{hold.partySize} top hold</strong>
                          <span>{hold.id.slice(0, 8)}</span>
                        </div>
                        <div className="operator-time">
                          <strong>{formatLocalTime(hold.startsAt)}</strong>
                          <span>
                            {hold.section} · {statusLabel(hold.status)} · expires {formatLocalTime(hold.expiresAt)}
                          </span>
                        </div>
                        <span className="status-pill">{statusLabel(hold.status)}</span>
                      </article>
                    ))}
                    {visibleNotifyRequests.length > 0 && (
                      <div className="queue-section-label queue-section-notify">
                        <span>Notify</span>
                        <strong>{visibleNotifyRequests.length}</strong>
                      </div>
                    )}
                    {visibleNotifyRequests.map((entry) => (
                      <article key={entry.id} className={`operator-row notify-row ${entry.status}`}>
                        <div className="operator-guest">
                          <strong>{entry.guestLabel}</strong>
                          <span>{entry.id.slice(0, 8)} · Notify request</span>
                        </div>
                        <div className="operator-time">
                          <strong>{entry.requestedTime}</strong>
                          <span>
                            {entry.partySize} guests · {entry.section || 'either'} · {entry.note || 'Requested exact slot'}
                          </span>
                        </div>
                        <div className="operator-tags" aria-label="Notify service notes">
                          <span>Notify</span>
                          <span>{entry.section || 'either'}</span>
                          <span>{entry.partySize} top</span>
                          <span>{(entry.availableCountAtRequest ?? 0) > 0 ? 'Alternates found' : 'No exact table'}</span>
                        </div>
                        <span className="status-pill">{statusLabel(entry.status)}</span>
                        <div className="operator-actions">
                          <button disabled={busy || notifyBusy || entry.status === 'notified'} onClick={() => updateNotifyStatus(entry, 'notified')}>
                            Mark notified
                          </button>
                          <button disabled={busy || bookBusy} onClick={() => void startOperatorBookFromNotify(entry)}>
                            Book from Notify
                          </button>
                          <button disabled={busy || notifyBusy} onClick={() => updateNotifyStatus(entry, 'booked')}>
                            Mark booked
                          </button>
                          <button disabled={busy || notifyBusy} onClick={() => updateNotifyStatus(entry, 'cancelled')}>
                            Cancel
                          </button>
                        </div>
                      </article>
                    ))}
                    {visibleBookings.length > 0 && (
                      <div className="queue-section-label queue-section-booked">
                        <span>Booked</span>
                        <strong>{visibleBookings.length}</strong>
                      </div>
                    )}
                    {visibleBookings.map((booking) => (
                      <article
                        key={booking.reference}
                        className={`operator-row ${booking.status} arrival-${arrivalStateForBooking(booking, operatorNowMs).key} ${selectedBooking?.reference === booking.reference ? 'selected' : ''} ${movingReference === booking.reference ? 'moving' : ''}`}
                        draggable={canMoveBooking(booking)}
                        onDragStart={(event) => beginReservationDrag(event, booking)}
                        onDragEnd={endReservationDrag}
                      >
                        <button
                          type="button"
                          className="operator-row-select"
                          draggable={canMoveBooking(booking)}
                          onDragStart={(event) => beginReservationDrag(event, booking)}
                          onDragEnd={endReservationDrag}
                          onClick={() => selectReservation(booking.reference)}
                          aria-label={`Select ${booking.guestLabel || 'Demo Guest'} ${booking.reference}`}
                        >
                          <span className="sr-only">Select reservation</span>
                        </button>
                        <div className="operator-guest">
                          <strong>{booking.guestLabel || 'Demo Guest'}</strong>
                          <span>{booking.reference}</span>
                        </div>
                        <div className="operator-time">
                          <strong>{formatLocalTime(booking.startsAt)}</strong>
                          <span>
                            {booking.partySize} guests · {booking.section} · table {booking.tableCode || 'pending'}
                          </span>
                        </div>
                        <div className="operator-tags" aria-label="Guest service notes">
                          {hasUnreadGuestReplySignal(booking) && <span className="unread-message-chip">Unread message</span>}
                          {(booking.guestTags?.length ? booking.guestTags.slice(0, 2) : [booking.visitCount && booking.visitCount > 1 ? `${booking.visitCount} visits` : 'First visit']).map((tag) => (
                            <span key={tag}>{tag}</span>
                          ))}
                          <span>{booking.section}</span>
                          <span>{booking.partySize} top</span>
                          <span className={`arrival-chip arrival-${arrivalStateForBooking(booking, operatorNowMs).key}`}>{arrivalStateForBooking(booking, operatorNowMs).label}</span>
                          <span>{arrivalStateForBooking(booking, operatorNowMs).detail}</span>
                          {booking.status === 'seated' && <span>{serviceStageShortLabel(booking.serviceStage)}</span>}
                          {booking.status === 'seated' && <span>{turnRiskLabel(turnRiskForBooking(booking))}</span>}
                          {booking.noShowCount || booking.cancelledCount ? <span className={`reliability-chip reliability-${guestReliabilitySummary(booking).key}`}>{guestReliabilitySummary(booking).shortLabel}</span> : null}
                          {booking.privateNotePreview && <span>Private note</span>}
                          {booking.operatorNote && <span>Host note</span>}
                        </div>
                        {queueNoteForBooking(booking) && (
                          <p className="operator-row-note" aria-label="Reservation visit note">
                            <span className="operator-row-note-label">{booking.operatorNote ? 'Host note' : 'Private note'}</span>
                            <span className="operator-row-note-copy">{queueNoteForBooking(booking)}</span>
                            {noteProvenanceForBooking(booking) && <small>{noteProvenanceForBooking(booking)}</small>}
                          </p>
                        )}
                        <span className="status-pill">{statusLabel(booking.status)}</span>
                        <div className="operator-actions">
                          <button aria-label="Check in" disabled={busy || booking.status !== 'confirmed'} onClick={() => setBookingStatus(booking.reference, 'checked_in')}>
                            Check
                          </button>
                          <button aria-label={rowSeatLabel(booking)} disabled={busy || !['confirmed', 'checked_in'].includes(booking.status)} onClick={() => seatBookingFromRow(booking)}>
                            Seat
                          </button>
                          <button disabled={busy || !['checked_in', 'seated'].includes(booking.status)} onClick={() => requestBookingActionConfirmation(booking, 'completed')}>
                            Finish
                          </button>
                          <button disabled={busy || CLOSED_BOOKING_STATUSES.includes(booking.status)} onClick={() => requestBookingActionConfirmation(booking, 'cancelled')}>
                            Cancel
                          </button>
                          <button disabled={busy || !['confirmed', 'checked_in'].includes(booking.status)} onClick={() => requestBookingActionConfirmation(booking, 'no_show')}>
                            No-show
                          </button>
                        </div>
                      </article>
                    ))}
                    {
                      <section className="shift-notes-card" aria-label="Shift notes">
                        <div className="shift-notes-head">
                          <span>Shift notes</span>
                          <strong>{selectedServiceLabel}</strong>
                          <p>Date-level host notes for handoff, weather, staffing, menu counts, or service exceptions.</p>
                        </div>
                        <form onSubmit={saveShiftNote}>
                          <textarea value={shiftNoteDraft} onChange={(event) => setShiftNoteDraft(event.target.value)} maxLength={240} aria-label="Shift note" />
                          <button type="submit" disabled={busy || shiftNoteBusy || !shiftNoteDraft.trim()}>
                            {shiftNoteBusy ? 'Saving...' : 'Save shift note'}
                          </button>
                        </form>
                        <div className="shift-note-list" aria-label="Saved shift notes">
                          {shiftNotesForService.length === 0 ? (
                            <p>No shift notes saved for this service date.</p>
                          ) : (
                            shiftNotesForService.map((event) => (
                              <article key={event.id}>
                                <strong>{textFromAuditDetail(event, 'note')}</strong>
                                <span>{auditNoteProvenanceMeta(event)}</span>
                              </article>
                            ))
                          )}
                        </div>
                      </section>
                    }
                    {
                      <section className="host-briefing-card queue-briefing-card" aria-label="Host briefing">
                        <div className="host-briefing-head">
                          <span>Now</span>
                          <strong>{hostBriefingHeadline}</strong>
                        </div>
                        <div className="host-briefing-list">
                          {hostBriefingItems.slice(0, 4).map((item) => (
                            <article key={item.key} className={`host-briefing-item ${item.tone}`}>
                              <button type="button" onClick={item.onClick} aria-label={`${item.action}: ${item.label}`}>
                                <span>{item.label}</span>
                                <strong>{item.detail}</strong>
                                <small>{item.meta}</small>
                              </button>
                              <em>{item.action}</em>
                            </article>
                          ))}
                        </div>
                      </section>
                    }
                  </div>
                )}
              </aside>
              <section id="operator-floor-board" className="resyos-floor-stage" aria-label="Floor plan timeline">
                <div className="timeline-head" aria-label="Service timeline">
                  {timeSlots.map((slot, index) => (
                    <span key={slot} className={timeSlotKeys[index] === floorFocusTime ? 'now' : ''}>
                      {slot}
                      <small>{timeSlotKeys[index] === floorFocusTime ? 'active' : `${Math.max(0, activeCount - index)}/10`}</small>
                    </span>
                  ))}
                </div>
                <div className={`floor-plan-panel mode-${activeRail === 'Reports' ? 'reports' : activeRail === 'Wait' && operatorMode === 'floor' ? 'wait' : activeRail === 'Guests' && operatorMode === 'floor' ? 'guests' : activeRail === 'Texts' && operatorMode === 'floor' ? 'texts' : operatorMode}`}>
                  {activeRail === 'Wait' && operatorMode === 'floor' && (
                    <section className="operator-focus-board wait-center-board" aria-label="Waitlist service board">
                      <div className="operator-focus-head">
                        <div>
                          <span>Wait</span>
                          <h2>Service queue</h2>
                        </div>
                        <strong>{waitlistCount} waiting</strong>
                      </div>
                      <div className="operator-focus-metrics" aria-label="Waitlist pacing metrics">
                        <article className={overQuoteWaitlist > 0 ? 'attention' : ''}>
                          <span>Over quote</span>
                          <strong>{overQuoteWaitlist}</strong>
                          <small>Seat or update</small>
                        </article>
                        <article className={dueSoonWaitlist > 0 ? 'due' : ''}>
                          <span>Due soon</span>
                          <strong>{dueSoonWaitlist}</strong>
                          <small>Within five min</small>
                        </article>
                        <article>
                          <span>Avg quote</span>
                          <strong>{averageWaitQuote || 0}m</strong>
                          <small>{notifiedWaitlist} notified</small>
                        </article>
                      </div>
                      <div className="wait-center-list" aria-label="Center waitlist queue">
                        {waitQuoteRows.length === 0 ? (
                          <p>No active walk-ins. Add a party from the left list.</p>
                        ) : (
                          waitQuoteRows.slice(0, 8).map(({ entry, quote }) => (
                            <article key={`center-${entry.id}`} className={`operator-center-row wait-${quote.key} ${selectedWaitlistId === entry.id ? 'selected' : ''}`}>
                              <button
                                type="button"
                                className="operator-center-row-main"
                                onClick={() => {
                                  setSelectedWaitlistId(entry.id);
                                  setSelectedReference(null);
                                  setSelectedGuestProfileId(null);
                                  setMovingReference(null);
                                }}
                                aria-label={`Open waitlist party ${entry.guestLabel}`}
                              >
                                <span>{formatLocalTime(entry.startsAt)}</span>
                                <strong>{entry.guestLabel}</strong>
                                <em>{entry.partySize} guests · {entry.section || 'either'} · {quote.detail}</em>
                              </button>
                              <div className="operator-center-row-status">
                                <span className={`wait-quote-chip ${quote.key}`}>{quote.label}</span>
                                <small>{statusLabel(entry.status)}</small>
                              </div>
                              <div className="operator-center-row-actions">
                                <button type="button" disabled={busy || waitBusy || entry.status === 'notified'} onClick={() => updateWaitlistStatus(entry, 'notified')}>
                                  Notify
                                </button>
                                <button type="button" disabled={busy || waitBusy} onClick={() => startWaitlistSeating(entry)}>
                                  Seat
                                </button>
                              </div>
                            </article>
                          ))
                        )}
                      </div>
                    </section>
                  )}
                  {activeRail === 'Guests' && operatorMode === 'floor' &&
                    (() => {
                      const profile = activeGuestProfile || visibleProfiles[0] || null;
                      const reliability = guestReliabilitySummary(profile);
                      return (
                        <section className="operator-focus-board guest-center-board" aria-label="Guestbook service record">
                          <div className="operator-focus-head">
                            <div>
                              <span>Guests</span>
                              <h2>{profile ? profile.guestLabel : 'Guestbook'}</h2>
                            </div>
                            <strong>{visibleProfiles.length} profiles</strong>
                          </div>
                          {profile ? (
                            <>
                              <div className="guest-center-hero">
                                <article>
                                  <span>Contact</span>
                                  <strong>{profile.contact || 'No mobile'}</strong>
                                  <small>{profile.visitCount} visits · {profile.upcomingCount} active</small>
                                </article>
                                <article className={`reliability-${reliability.key}`}>
                                  <span>Reliability</span>
                                  <strong>{reliability.shortLabel}</strong>
                                  <small>{reliability.detail}</small>
                                </article>
                              </div>
                              <div className="guest-center-tags" aria-label="Guest tags and preferences">
                                {(profile.tags.length ? profile.tags : ['Guest']).slice(0, 5).map((tag) => (
                                  <span key={`center-tag-${tag}`}>{tag}</span>
                                ))}
                                {profile.preferences.slice(0, 5).map((preference) => (
                                  <span key={`center-pref-${preference}`}>{preference}</span>
                                ))}
                              </div>
                              <div className="guest-center-history" aria-label="Guest visit history">
                                {profile.visits.slice(0, 5).map((visit) => (
                                  <article key={`center-visit-${visit.reference}`}>
                                    <button type="button" onClick={() => selectReservation(visit.reference)} aria-label={`Open visit ${visit.reference}`}>
                                      <strong>{visit.reference}</strong>
                                      <span>{visit.partySize} guests · {statusLabel(visit.status)}</span>
                                      <small>{formatLocalTime(visit.startsAt)}</small>
                                    </button>
                                  </article>
                                ))}
                              </div>
                            </>
                          ) : (
                            <p>No guest profile matches this search.</p>
                          )}
                        </section>
                      );
                    })()}
                  {activeRail === 'Texts' && operatorMode === 'floor' && (
                    <section className="operator-focus-board texts-center-board" aria-label="Host texting board">
                      <div className="operator-focus-head">
                        <div>
                          <span>Texts</span>
                          <h2>{textMessageTarget ? textMessageTarget.label : 'Messaging queue'}</h2>
                        </div>
                        <strong>{smsReadiness?.enabled ? 'Test ready' : 'SMS off'}</strong>
                      </div>
                      <div className="text-center-grid">
                        <div className="text-center-inbox" aria-label="Center messaging inbox">
                          {textInboxRows.map((row) => (
                            <button key={`center-${row.key}`} type="button" className={`text-center-inbox-row tone-${row.tone}`} onClick={row.onClick}>
                              <span>{row.label}</span>
                              <strong>{row.value}</strong>
                              <small>{row.detail}</small>
                            </button>
                          ))}
                        </div>
                        <div className="text-center-thread" aria-label="Center selected message thread">
                          {textMessageTarget ? (
                            <>
                              <article className="text-center-target">
                                <span>{textMessageTarget.contact}</span>
                                <strong>{textMessageTarget.context}</strong>
                                <small>{smsReadiness?.enabled ? 'Approved test mode only' : 'Preview only until carrier approval'}</small>
                              </article>
                              <div className="text-center-bubbles">
                                {textThreadRows.slice(0, 5).map((row) => (
                                  <article key={`center-thread-${row.key}`} className={`message-thread-row ${row.side}`}>
                                    <span>{row.label}</span>
                                    <p>{row.body}</p>
                                    <small>{row.meta}</small>
                                  </article>
                                ))}
                              </div>
                              <div className="text-center-template-row" aria-label="Center text templates">
                                {textTemplates.slice(0, 3).map((template) => (
                                  <button key={`center-template-${template.label}`} type="button" onClick={() => useTextTemplate(template.label, template.body)}>
                                    {template.label}
                                  </button>
                                ))}
                              </div>
                            </>
                          ) : (
                            <p>Select a reservation or waitlist party to open its thread.</p>
                          )}
                        </div>
                      </div>
                    </section>
                  )}
                  {activeRail !== 'Reports' && activeRail !== 'Wait' && activeRail !== 'Guests' && activeRail !== 'Texts' && operatorMode === 'floor' && (
                    <>
                      {sectionNames.map((sectionName) => {
                        const floorRoom = floorRoomDetails[sectionName];
                        return (
                          <section key={sectionName} className="floor-section" aria-label={`${sectionName} table map`}>
                            <div className="floor-section-head">
                              <h2>{sectionName}</h2>
                              <span>{floorRoom.summary}</span>
                            </div>
                            <div className={`floor-map floor-map-${floorRoom.mapClass}`} aria-label={`${sectionName} synthetic floor map`}>
                              <div className="floor-room-shell" aria-hidden="true">
                                {floorRoom.zones.map((zone) => (
                                  <span key={zone.className} className={`floor-zone floor-zone-${zone.className}`}>
                                    {zone.label}
                                  </span>
                                ))}
                                {floorRoom.landmarks.map((landmark) => (
                                  <span key={landmark.className} className={`floor-landmark ${landmark.className}`}>
                                    {landmark.label}
                                  </span>
                                ))}
                              </div>
                              {floorTables
                                .filter((table) => table.section === sectionName)
                                .map((table) => {
                                  const booking = bookingsByTable.get(table.code);
                                  const server = serverForTableCode(table.code);
                                  const arrivalState = arrivalStateForBooking(booking, operatorNowMs);
                                  const tableBlock = tableBlocksByTable.get(table.code);
                                  const pendingBookLock = operatorBookLockMatchesFloorFocus && operatorBookLockTableCode === table.code ? operatorBookLock : null;
                                  const tileStatus = booking ? booking.status : tableBlock ? 'blocked' : pendingBookLock ? 'locked' : 'open';
                                  const assignable = floorAction === 'seat' && !booking && !tableBlock && !pendingBookLock && canSeatAtTable(table);
                                  const blockable = !booking && !tableBlock && !pendingBookLock && floorAction === 'block';
                                  const bookableOpen = floorAction === 'seat' && !booking && !tableBlock && !pendingBookLock && !activeSeatCandidate;
                                  const dropReady = assignable && Boolean(activeSeatCandidate);
                                  const dragOver = dragTargetTable === table.code;
                                  const comboMember = floorAction === 'combine' && tableCombinations.some((combo) => combo.tableCodes.includes(table.code));
                                  const tooSmall = floorAction === 'seat' && !booking && !tableBlock && Boolean(activeSeatCandidate && activeSeatCandidate.partySize > table.seats);
                                  const recommendedNextServer = Boolean(server && nextServerRow && server.id === nextServerRow.id && !booking && !tableBlock && !pendingBookLock);
                                  const tableStyle = {
                                    left: `${table.x}%`,
                                    top: `${table.y}%`,
                                    width: `${table.w}%`,
                                    height: `${table.h}%`,
                                    '--table-rotate': `${table.rotation}deg`
                                  } as React.CSSProperties & {
                                    '--table-rotate': string;
                                  };
                                  return (
                                    <button
                                      type="button"
                                      key={table.code}
                                      id={`floor-table-${table.code}`}
                                      className={`floor-table ${table.shape} zone-${table.zone} ${server ? `server-${server.id}` : ''} ${tileStatus} ${booking ? `occupied arrival-${arrivalState.key} service-${booking.serviceStage || 'not_started'} risk-${turnRiskForBooking(booking)}` : ''} ${assignable ? 'assignable' : ''} ${bookableOpen ? 'bookable' : ''} ${blockable ? 'blockable' : ''} ${dropReady ? 'drop-ready' : ''} ${dragOver ? 'drag-over' : ''} ${tooSmall ? 'too-small' : ''} ${comboMember ? 'combo-member' : ''} ${recommendedNextServer ? 'next-server' : ''} ${selectedTableCode === table.code ? 'inspected' : ''} ${booking && selectedBooking?.reference === booking.reference ? 'selected' : ''}`}
                                      style={tableStyle}
                                      onClick={() => handleTableTap(table)}
                                      onDragOver={(event) => tableDragOver(event, table)}
                                      onDragLeave={() => tableDragLeave(table)}
                                      onDrop={(event) => dropBookingAtTable(event, table)}
                                      aria-pressed={Boolean(booking && selectedBooking?.reference === booking.reference)}
                                      aria-label={`Table ${table.code}, ${table.seats} seats at ${slotLabelForTime(floorFocusTime)}${server ? `, server ${server.name}` : ''}${recommendedNextServer && server ? `, recommended next server ${server.name}` : ''}${booking ? `, ${floorGuestName(booking)}, ${arrivalState.label}, ${arrivalState.detail}, ${statusLabel(booking.status)}, ${booking.partySize} guests at ${formatLocalTime(booking.startsAt)}, ${serviceStageLabel(booking.serviceStage)}, ${turnRiskLabel(turnRiskForBooking(booking))}` : tableBlock ? `, blocked ${blockWindowLabel(tableBlock)}, ${tableBlock.reason}` : pendingBookLock ? `, locked by ${activeStaff.name} for ${pendingBookLock.guestName}, ${operatorBookLockCountdown} remaining` : assignable ? `, open, drop ${moveCandidate?.reference || selectedWaitlistEntry?.guestLabel || 'selected party'} here` : bookableOpen ? ', open, tap to book this table' : floorAction === 'block' ? ', open, block this table' : ', open'}`}
                                    >
                                      {booking && <small className="floor-table-code">{table.code}</small>}
                                      {server && <small className="floor-server-badge">{server.initials}</small>}
                                      {recommendedNextServer && server && <small className="floor-next-server-badge">Next {server.initials}</small>}
                                      <strong className={booking ? 'floor-table-guest' : undefined}>{booking ? floorGuestName(booking) : table.code}</strong>
                                      <span>
                                        {booking
                                          ? `${table.code} · ${booking.partySize} · ${formatLocalTime(booking.startsAt)}`
                                            : tableBlock
                                              ? `Blocked ${slotLabelForTime(floorFocusTime)}`
                                              : pendingBookLock
                                                ? `Locked ${operatorBookLockCountdown}`
                                              : assignable
                                                ? movingReference
                                                  ? 'Drop here'
                                                : 'Seat here'
                                              : blockable
                                                ? 'Block'
                                                : comboMember
                                                  ? 'Combo'
                                                  : `${table.seats}p`}
                                      </span>
                                      {booking ? (
                                        <em>
                                          {arrivalState.label} · {serviceStageShortLabel(booking.serviceStage)} · {turnRiskLabel(turnRiskForBooking(booking))}
                                        </em>
                                      ) : (
                                        !tableBlock &&
                                        !pendingBookLock &&
                                        !assignable &&
                                        !blockable &&
                                        !comboMember && (
                                          <i className="floor-seat-dots" aria-hidden="true">
                                            {Array.from(
                                              {
                                                length: Math.min(table.seatsVisual, 6)
                                              },
                                              (_, index) => (
                                                <b key={index} />
                                              )
                                            )}
                                          </i>
                                        )
                                      )}
                                    </button>
                                  );
                                })}
                            </div>
                          </section>
                        );
                      })}
                      {selectedBooking && (
                        <aside className={`guest-popover ${selectedBooking.status}`} aria-label="Selected reservation preview">
                          <span>
                            {formatLocalTime(selectedBooking.startsAt)} · {selectedArrivalState.label}
                          </span>
                          <strong>{selectedBooking.guestLabel || 'Demo Guest'}</strong>
                          <p>
                            {selectedArrivalState.detail} · {selectedBooking.partySize} guests · {selectedBooking.section} · table {selectedBooking.tableCode || 'pending'} · {statusLabel(selectedBooking.status)} · {serviceStageLabel(selectedBooking.serviceStage)}
                          </p>
                        </aside>
                      )}
                      {selectedWaitlistEntry && (
                        <aside className={`guest-popover waitlist ${selectedWaitlistEntry.status}`} aria-label="Selected waitlist preview">
                          <span>{formatLocalTime(selectedWaitlistEntry.startsAt)}</span>
                          <strong>{selectedWaitlistEntry.guestLabel}</strong>
                          <p>
                            {selectedWaitlistEntry.partySize} guests · {selectedWaitlistEntry.section || 'either'} · {selectedWaitlistEntry.quotedWaitMinutes} min quote · {statusLabel(selectedWaitlistEntry.status)}
                          </p>
                        </aside>
                      )}
                    </>
                  )}
                  {activeRail !== 'Reports' && operatorMode === 'timeline' && (
                    <section className="operator-timeline-board" aria-label="Reservation timeline board">
                      <div className="timeline-board-head">
                        <h2>Timeline</h2>
                        <span>
                          {timelineBookings.length} visible parties · {timelineBlockCount} timed blocks · 90 min turns
                        </span>
                      </div>
                      {timelineBookings.length === 0 && timelineBlockCount === 0 && <p>No parties booked yet. Tap an open table cell to start a reservation from the book.</p>}
                      {timelineBookings.length === 0 && timelineBlockCount > 0 && <p>No parties match the current filters. Showing timed table blocks.</p>}
                      {showTimelineGrid && (
                        <div className="timeline-grid-wrap">
                          <div className="timeline-grid" aria-label="Table lane reservation book">
                            <div
                              className="timeline-grid-header"
                              style={{
                                gridTemplateColumns: timelineGridTemplate
                              }}
                              role="row"
                            >
                              <strong>Table</strong>
                              {timeSlots.map((slot, index) => (
                                <span key={slot} className={timeSlotKeys[index] === floorFocusTime ? 'active' : ''}>
                                  {slot}
                                </span>
                              ))}
                            </div>
                            {timelineSectionGroups.map((group) => (
                              <div key={group.sectionName} className="timeline-section-group">
                                <div className="timeline-section-band">
                                  <strong>{group.sectionName}</strong>
                                  <span>{group.covers} covers</span>
                                </div>
                                {group.tables.map((table) => {
                                  const rowBookings = timelineBookingsByTable.get(table.code) || [];
                                  const rowBlocks = timelineBlocksByTable.get(table.code) || [];
                                  const tableBooking = bookingsByTable.get(table.code);
                                  const focusedBlock = tableBlocksByTable.get(table.code);
                                  const rowBookLock = bookLockCoversTableAtTime(table.code, floorFocusTime) ? operatorBookLock : null;
                                  const rowCanSeat = !tableBooking && !focusedBlock && !rowBookLock && canSeatAtTable(table);
                                  return (
                                    <div
                                      key={table.code}
                                      className={`timeline-table-row ${rowCanSeat ? 'assignable' : ''} ${focusedBlock ? 'blocked' : ''} ${rowBookLock ? 'locked' : ''} ${rowBlocks.length ? 'has-blocks' : ''}`}
                                      style={{
                                        gridTemplateColumns: timelineGridTemplate
                                      }}
                                      role="row"
                                    >
                                      <button
                                        type="button"
                                        className={`timeline-table-label ${rowCanSeat ? 'assignable' : ''} ${focusedBlock ? 'blocked' : ''} ${rowBookLock ? 'locked' : ''}`}
                                        onClick={() => (focusedBlock ? setStatus(`Table ${table.code} is blocked from ${blockWindowLabel(focusedBlock)}: ${focusedBlock.reason}.`) : rowBookLock ? setStatus(`Table ${table.code} is locked for ${rowBookLock.guestName}. ${operatorBookLockCountdown} remaining.`) : void seatSelectedAtTable(table))}
                                        aria-label={`Timeline table ${table.code}, ${table.seats} seats${focusedBlock ? `, blocked ${blockWindowLabel(focusedBlock)}` : rowBookLock ? `, locked for ${rowBookLock.guestName}, ${operatorBookLockCountdown} remaining` : ''}`}
                                      >
                                        <strong>{table.code}</strong>
                                        <span>{focusedBlock ? `Blocked ${slotLabelForTime(floorFocusTime)}` : rowBookLock ? `Locked ${operatorBookLockCountdown}` : `${table.seats}p`}</span>
                                      </button>
                                      {timeSlots.map((slot, index) => {
                                        const slotTime = timeSlotKeys[index];
                                        const cellBlock = rowBlocks.find((block) => rangeOverlapsSlot(block.startsAt, block.endsAt, slotTime));
                                        const cellBookLock = bookLockCoversTableAtTime(table.code, slotTime) ? operatorBookLock : null;
                                        const cellCanSeat = !tableBooking && !focusedBlock && !cellBlock && !cellBookLock && canSeatAtTable(table);
                                        return (
                                          <button
                                            type="button"
                                            key={`${table.code}-${slot}`}
                                            className={`timeline-cell ${cellBlock ? 'blocked' : ''} ${cellBookLock ? 'locked' : ''}`}
                                            onClick={() => (cellBlock ? setStatus(`Table ${table.code} is blocked from ${blockWindowLabel(cellBlock)}: ${cellBlock.reason}.`) : cellBookLock ? setStatus(`Table ${table.code} is locked for ${cellBookLock.guestName}. ${operatorBookLockCountdown} remaining.`) : cellCanSeat ? void seatSelectedAtTable(table) : void startOperatorBookFromTimelineCell(table, slotTime, slot))}
                                            aria-label={cellBlock ? `Table ${table.code} blocked at ${slot}: ${cellBlock.reason}` : cellBookLock ? `Table ${table.code} locked at ${slot} for ${cellBookLock.guestName}, ${operatorBookLockCountdown} remaining` : cellCanSeat ? `Seat ${selectedBooking?.reference} at table ${table.code} from ${slot}` : `Book table ${table.code} at ${slot}`}
                                          />
                                        );
                                      })}
                                      {rowBlocks.map((block) => (
                                        <button
                                          type="button"
                                          key={block.id}
                                          className="timeline-block-card"
                                          style={{
                                            gridColumn: timelineGridColumnForRange(localTimeKeyFromTimestamp(block.startsAt), block.startsAt, block.endsAt)
                                          }}
                                          onClick={() => {
                                            setFloorFocusTime(localTimeKeyFromTimestamp(block.startsAt));
                                            setStatus(`Table ${table.code} is blocked from ${blockWindowLabel(block)}: ${block.reason}.`);
                                          }}
                                          aria-label={`Table ${table.code} blocked from ${blockWindowLabel(block)}: ${block.reason}`}
                                        >
                                          <span>Blocked</span>
                                          <strong>{block.reason}</strong>
                                          <em>{blockWindowLabel(block)}</em>
                                        </button>
                                      ))}
                                      {rowBookLock && (
                                        <button
                                          type="button"
                                          className="timeline-reservation-card locked"
                                          style={{
                                            gridColumn: timelineGridColumnForRange(rowBookLock.slot.time, rowBookLock.slot.startsAt, rowBookLock.slot.endsAt)
                                          }}
                                          onClick={() => {
                                            setActiveRail('Book');
                                            setOperatorMode('timeline');
                                            setFloorFocusTime(rowBookLock.slot.time);
                                            setStatus(`Reservation lock open for ${rowBookLock.guestName} at ${rowBookLock.slot.displayTime}.`);
                                          }}
                                          aria-label={`Reservation lock for ${rowBookLock.guestName}, ${rowBookLock.partySize} guests at ${rowBookLock.slot.displayTime}, ${operatorBookLockCountdown} remaining`}
                                        >
                                          <span>Locked · {operatorBookLockCountdown}</span>
                                          <strong>{rowBookLock.guestName}</strong>
                                          <em>
                                            {rowBookLock.partySize} guests · {rowBookLock.section} · held by {activeStaff.name}
                                          </em>
                                        </button>
                                      )}
                                      {rowBookings.map((booking) => (
                                        <button
                                          type="button"
                                          key={booking.reference}
                                          id={`timeline-card-${booking.reference}`}
                                          className={`timeline-reservation-card ${booking.status} arrival-${arrivalStateForBooking(booking, operatorNowMs).key} service-${booking.serviceStage || 'not_started'} risk-${turnRiskForBooking(booking)} ${selectedBooking?.reference === booking.reference ? 'selected' : ''}`}
                                          style={{
                                            gridColumn: timelineGridColumn(booking)
                                          }}
                                          draggable={canMoveBooking(booking)}
                                          onDragStart={(event) => beginReservationDrag(event, booking)}
                                          onDragEnd={endReservationDrag}
                                          onClick={() => selectReservation(booking.reference)}
                                          aria-label={`${booking.guestLabel || 'Demo Guest'} ${booking.reference}, ${arrivalStateForBooking(booking, operatorNowMs).label}, ${arrivalStateForBooking(booking, operatorNowMs).detail}, ${booking.partySize} guests at ${formatLocalTime(booking.startsAt)}, table ${booking.tableCode || 'pending'}`}
                                        >
                                          <span>
                                            {formatLocalTime(booking.startsAt)} · {arrivalStateForBooking(booking, operatorNowMs).label}
                                          </span>
                                          <strong>{booking.guestLabel || 'Demo Guest'}</strong>
                                          <em>
                                            {booking.reference} · {booking.partySize} · {arrivalStateForBooking(booking, operatorNowMs).detail} · {statusLabel(booking.status)} · {serviceStageShortLabel(booking.serviceStage)} · {turnRiskLabel(turnRiskForBooking(booking))}
                                          </em>
                                        </button>
                                      ))}
                                    </div>
                                  );
                                })}
                              </div>
                            ))}
                            {(['indoor', 'outdoor'] as SeatingSection[]).map((section) => {
                              const rowBookings = timelineBookingsByTable.get(`${section}-unassigned`) || [];
                              if (rowBookings.length === 0) return null;
                              return (
                                <div key={`${section}-pending`} className="timeline-section-group">
                                  <div className="timeline-section-band pending">
                                    <strong>{section === 'indoor' ? 'Indoor pending table' : 'Outdoor pending table'}</strong>
                                    <span>{rowBookings.length} parties</span>
                                  </div>
                                  {rowBookings.map((booking) => (
                                    <div
                                      key={booking.reference}
                                      className="timeline-table-row pending-row"
                                      style={{
                                        gridTemplateColumns: timelineGridTemplate
                                      }}
                                      role="row"
                                    >
                                      <div className="timeline-table-label">
                                        <strong>Open</strong>
                                        <span>{booking.section}</span>
                                      </div>
                                      {timeSlots.map((slot) => (
                                        <span key={`${booking.reference}-${slot}`} className="timeline-cell" aria-hidden="true" />
                                      ))}
                                      <button
                                        type="button"
                                        id={`timeline-card-${booking.reference}`}
                                        className={`timeline-reservation-card ${booking.status} arrival-${arrivalStateForBooking(booking, operatorNowMs).key} service-${booking.serviceStage || 'not_started'} risk-${turnRiskForBooking(booking)} ${selectedBooking?.reference === booking.reference ? 'selected' : ''}`}
                                        style={{
                                          gridColumn: timelineGridColumn(booking)
                                        }}
                                        draggable={canMoveBooking(booking)}
                                        onDragStart={(event) => beginReservationDrag(event, booking)}
                                        onDragEnd={endReservationDrag}
                                        onClick={() => selectReservation(booking.reference)}
                                        aria-label={`${booking.guestLabel || 'Demo Guest'} ${booking.reference}, ${arrivalStateForBooking(booking, operatorNowMs).label}, pending table`}
                                      >
                                        <span>
                                          {formatLocalTime(booking.startsAt)} · {arrivalStateForBooking(booking, operatorNowMs).label}
                                        </span>
                                        <strong>{booking.guestLabel || 'Demo Guest'}</strong>
                                        <em>
                                          {booking.reference} · {booking.partySize} · {arrivalStateForBooking(booking, operatorNowMs).detail} · {statusLabel(booking.status)} · {serviceStageShortLabel(booking.serviceStage)} · {turnRiskLabel(turnRiskForBooking(booking))}
                                        </em>
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              );
                            })}
                            <div
                              className="timeline-covers-row"
                              style={{
                                gridTemplateColumns: timelineGridTemplate
                              }}
                              aria-label="Cover count by time"
                            >
                              <strong>Covers</strong>
                              {timelineCoversBySlot.map((slot) => (
                                <span key={slot.slot}>
                                  {slot.covers}
                                  <small>{slot.slot}</small>
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>
                      )}
                    </section>
                  )}
                  {activeRail === 'Book' && operatorMode === 'availability' && (
                    <section className="operator-book-center" aria-label="Operator booking module">
                      <div className="book-module-head">
                        <div>
                          <span>Booking module</span>
                          <h2>New reservation</h2>
                        </div>
                        <strong>{selectedServiceLabel} dinner</strong>
                      </div>
                      <div className="book-module-summary" aria-label="Current booking criteria">
                        <article>
                          <span>Guest</span>
                          <strong>{bookGuestName.trim() || 'Add guest'}</strong>
                          <small>{normalizeDemoMobile(bookMobile) || 'No mobile entered'}</small>
                        </article>
                        <article>
                          <span>Visit</span>
                          <strong>
                            {bookPartySize} top · {bookSection === 'either' ? 'Either' : bookSection === 'indoor' ? 'Indoor' : 'Patio'}
                          </strong>
                          <small>{serviceDateLabel(bookDate)} · {slotLabelForTime(bookTime)}</small>
                        </article>
                        <article>
                          <span>Guestbook</span>
                          <strong>{bookProfileMatch ? bookProfileMatch.guestLabel : bookLookupActive ? 'New profile' : 'Lookup ready'}</strong>
                          <small>{bookProfileMatch ? `${bookProfileMatch.visitCount} visits · ${bookProfileReliability.shortLabel}` : bookLookupActive ? 'Profile will attach after confirm' : 'Enter name or mobile'}</small>
                        </article>
                      </div>
                      <div className="book-module-flow">
                        <section className="book-module-slots" aria-label="Booking module slot choices">
                          <div className="book-module-section-head">
                            <span>Availability</span>
                            <strong>{bookSlots.length ? `${bookSlots.length} search options` : 'Live service slots'}</strong>
                          </div>
                          <div className="book-module-slot-list">
                            {bookSlots.length > 0
                              ? bookSlots.map((slot) => (
                                  <article key={`module-${slot.slotId}`} className={slot.exact ? 'exact' : 'nearby'}>
                                    <button type="button" className="book-module-slot-main" onClick={() => setBookTime(slot.time)} aria-label={`Use ${slot.displayTime} in Book rail`}>
                                      <span>{slot.displayTime}</span>
                                      <strong>{slot.exact ? 'Exact match' : 'Nearby'}</strong>
                                      <small>{slot.seating.map((choice) => choice.label).join(' + ')}</small>
                                    </button>
                                    <div className="book-module-slot-actions">
                                      {slot.seating.map((choice) => (
                                        <button type="button" key={`module-${slot.slotId}-${choice.section}`} disabled={busy || bookBusy} onClick={() => bookOperatorSlot(slot, choice.section)} aria-label={`Lock ${choice.label} at ${slot.displayTime}`}>
                                          Lock {choice.label}
                                        </button>
                                      ))}
                                    </div>
                                  </article>
                                ))
                              : (availabilityRows.length ? availabilityRows : capacityBySlot.map((slot) => ({
                                  slot: slot.slot,
                                  time: slot.time,
                                  available: false,
                                  state: 'unknown' as const,
                                  indoor: false,
                                  outdoor: false,
                                  sections: [] as SeatingSection[],
                                  reason: 'checking',
                                  covers: slot.covers,
                                  limit: slot.limit,
                                  pacingRule: slot.rule
                                }))).map((slot) => (
                                  <article key={`module-live-${slot.slot}`} className={!slot.available ? 'full' : ''}>
                                    <button type="button" className="book-module-slot-main" disabled={!slot.available || slot.state !== 'exact' || availabilityBusy} onClick={() => void startOperatorBookFromAvailability(slot)} aria-label={`Use ${slot.slot} availability for Book rail`}>
                                      <span>{slot.slot}</span>
                                      <strong>{slot.covers}/{slot.limit}</strong>
                                      <small>{slot.state === 'exact' ? `${slot.sections.map((section) => (section === 'indoor' ? 'Indoor' : 'Patio')).join(' + ')} available` : slot.state === 'nearby_only' ? 'Nearby only' : slot.state === 'error' || slot.state === 'unknown' ? 'Unable to verify' : 'No exact table'}</small>
                                    </button>
                                    <div className="book-module-slot-actions" aria-label={`${slot.slot} seating summary`}>
                                      <span className={slot.indoor ? 'open' : 'closed'}>Indoor</span>
                                      <span className={slot.outdoor ? 'open' : 'closed'}>Patio</span>
                                    </div>
                                  </article>
                                ))}
                          </div>
                        </section>
                        <aside className={`book-module-confirm ${operatorBookLockActive ? 'locked' : ''}`} aria-label="Booking module confirmation">
                          <div className="book-module-section-head">
                            <span>Reserve</span>
                            <strong>{operatorBookLock ? (operatorBookLockActive ? operatorBookLockCountdown : 'Expired') : 'Ready'}</strong>
                          </div>
                          {operatorBookLock ? (
                            <>
                              <p>
                                {operatorBookLock.guestName} · {operatorBookLock.partySize} guests · {operatorBookLock.slot.displayTime} · {operatorBookLock.section} · {operatorBookLockTableLabel}
                              </p>
                              <small>{operatorBookLockSourceLabel} · held by {activeStaff.name}</small>
                              <button type="button" disabled={busy || bookBusy || !operatorBookLockActive} onClick={() => confirmOperatorBookLock(operatorBookLock)}>
                                Confirm reservation
                              </button>
                              <button type="button" className="secondary" disabled={bookBusy} onClick={clearOperatorBookLock}>
                                Close lock
                              </button>
                            </>
                          ) : (
                            <>
                              <p>Select a slot, lock inventory, then confirm the reservation before the hold expires.</p>
                              <button type="button" disabled={busy || bookBusy} onClick={() => void runOperatorBookSearch()}>
                                {bookBusy ? 'Searching...' : 'Search module slots'}
                              </button>
                            </>
                          )}
                          <small className="book-module-status">Status mirrors the editable Book rail.</small>
                        </aside>
                      </div>
                    </section>
                  )}
                  {activeRail !== 'Reports' && activeRail !== 'Book' && operatorMode === 'availability' && (
                    <section className="availability-board" aria-label="Availability by service time">
                      <div className="timeline-board-head">
                        <h2>Availability</h2>
                        <span>
                          {selectedServiceLabel} dinner · live search for {availabilityPartySize}-tops · {availabilityBusy ? 'checking' : availabilityStatus}
                        </span>
                      </div>
                      <div className="availability-grid">
                        {(availabilityRows.length
                          ? availabilityRows
                          : capacityBySlot.map((slot) => ({
                              slot: slot.slot,
                              time: slot.time,
                              available: false,
                              state: 'unknown' as const,
                              indoor: false,
                              outdoor: false,
                              sections: [] as SeatingSection[],
                              reason: 'checking',
                              covers: slot.covers,
                              limit: slot.limit,
                              pacingRule: slot.rule
                            }))
                        ).map((slot) => (
                          <article key={slot.slot} className={slot.state !== 'exact' ? 'full' : ''}>
                            <span>{slot.slot}</span>
                            <strong>
                              {slot.covers}/{slot.limit}
                            </strong>
                            <small>
                              {availabilityBusy
                                ? 'Checking live inventory'
                                : slot.state === 'exact'
                                  ? `${slot.sections.map((section) => (section === 'indoor' ? 'Indoor' : 'Patio')).join(' + ')} exact`
                                  : slot.reason === 'nearby_only'
                                    ? 'Nearby times only'
                                    : slot.state === 'error' || slot.state === 'unknown'
                                      ? 'Unable to verify. Retry.'
                                    : slot.pacingRule
                                      ? `Capped: ${slot.pacingRule.reason}`
                                      : 'No exact table'}
                            </small>
                            <div className="availability-section-pills" aria-label={`${slot.slot} seating availability`}>
                              <span className={slot.indoor ? 'open' : 'closed'}>Indoor</span>
                              <span className={slot.outdoor ? 'open' : 'closed'}>Patio</span>
                            </div>
                            <small className="availability-cap-note">{slot.pacingRule ? `Cap ${slot.limit}: ${slot.pacingRule.reason}` : `${Math.max(0, slot.limit - slot.covers)} cover slots open`}</small>
                            <button type="button" disabled={availabilityBusy || slot.state !== 'exact' || !slot.available} onClick={() => void startOperatorBookFromAvailability(slot)}>
                              Book this time
                            </button>
                          </article>
                        ))}
                      </div>
                    </section>
                  )}
                  {operatorMode === 'reports' && (
                    <section className="service-report-board" aria-label="Daily cover report">
                      <div className="timeline-board-head">
                        <h2>Live service report</h2>
                        <span>{selectedServiceLabel} · Dinner</span>
                      </div>
                      <div className="report-hero-grid">
                        <article>
                          <span>Total covers</span>
                          <strong>{reportCovers}</strong>
                          <small>{serviceCountedBookings.length} booked parties</small>
                        </article>
                        <article>
                          <span>Active covers</span>
                          <strong>{activeCount}</strong>
                          <small>
                            {seatedCount} seated · {checkInCount} checked in
                          </small>
                        </article>
                        <article>
                          <span>Avg party</span>
                          <strong>{averagePartySize}</strong>
                          <small>{lostCovers} cancelled/no-show covers</small>
                        </article>
                        <article>
                          <span>Utilization</span>
                          <strong>{reportUtilization}%</strong>
                          <small>
                            {reportOccupiedSeats}/{reportTotalSeats} seats assigned
                          </small>
                        </article>
                      </div>
                      <div className="report-columns">
                        <section className="report-panel" aria-label="Cover pacing report">
                          <div className="report-panel-head">
                            <h3>Cover pacing</h3>
                            <span>{pacingAlert}</span>
                          </div>
                          <div className="pacing-list">
                            {reportPacingRows.map((row) => (
                              <article key={row.slot} className={`pacing-row ${row.state}`}>
                                <div>
                                  <strong>{row.slot}</strong>
                                  <span>
                                    {row.covers}/{row.limit} covers · {row.remaining} open
                                    {row.rule ? ` · ${row.rule.reason}` : ''}
                                  </span>
                                </div>
                                <i aria-hidden="true">
                                  <b style={{ width: `${row.fill}%` }} />
                                </i>
                                <em>{row.state === 'full' ? 'Full' : row.state === 'tight' ? 'Tight' : row.state === 'paced' ? 'Paced' : 'Open'}</em>
                              </article>
                            ))}
                          </div>
                        </section>
                        <section className="report-panel" aria-label="Live floor status report">
                          <div className="report-panel-head">
                            <h3>Live floor status</h3>
                            <span>{reportOpenTables} open tables</span>
                          </div>
                          <div className="status-report-grid">
                            {statusCoverReport.map((row) => (
                              <article key={row.label}>
                                <span>{row.label}</span>
                                <strong>{row.covers}</strong>
                                <small>{row.parties} parties</small>
                              </article>
                            ))}
                          </div>
                          <div className="section-report-list" aria-label="Section cover report">
                            {sectionCoverReport.map((row) => (
                              <article key={row.section}>
                                <strong>{row.label}</strong>
                                <span>
                                  {row.covers} covers · {row.parties} parties
                                </span>
                              </article>
                            ))}
                          </div>
                          <div className="service-stage-report arrival-state-report" aria-label="Arrival timing report">
                            {arrivalStateReport
                              .filter((row) => row.parties > 0)
                              .map((row) => (
                                <article key={row.key} className={`arrival-${row.key}`}>
                                  <strong>{row.label}</strong>
                                  <span>
                                    {row.covers} covers · {row.parties} parties
                                  </span>
                                </article>
                              ))}
                          </div>
                          <div className="service-stage-report" aria-label="Service-stage report">
                            {turnRiskReport
                              .filter((row) => row.parties > 0)
                              .map((row) => (
                                <article key={row.risk} className={`risk-${row.risk}`}>
                                  <strong>{row.label}</strong>
                                  <span>
                                    {row.covers} covers · {row.parties} parties
                                  </span>
                                </article>
                              ))}
                            {serviceStageReport
                              .filter((row) => row.parties > 0)
                              .map((row) => (
                                <article key={row.value}>
                                  <strong>{row.label}</strong>
                                  <span>
                                    {row.covers} covers · {row.parties} parties
                                  </span>
                                </article>
                              ))}
                          </div>
                        </section>
                      </div>
                      <section className="report-panel table-turn-panel" aria-label="Table turns report">
                        <div className="report-panel-head">
                          <h3>Table turns</h3>
                          <span>{nextTableTurns.length} active assigned parties</span>
                        </div>
                        {nextTableTurns.length === 0 ? (
                          <p>No assigned table turns yet.</p>
                        ) : (
                          nextTableTurns.map((booking) => (
                            <article key={booking.reference} className="turn-row">
                              <div>
                                <strong>{booking.tableCode || 'Pending'}</strong>
                                <span>
                                  {booking.guestLabel || 'Demo Guest'} · {booking.reference} · {booking.partySize} guests
                                </span>
                              </div>
                              <em className={`turn-risk risk-${turnRiskForBooking(booking)}`}>{turnRiskLabel(turnRiskForBooking(booking))}</em>
                              <span>
                                {serviceStageLabel(booking.serviceStage)} · {formatLocalTime(booking.startsAt)} to {formatLocalTime(booking.endsAt)}
                              </span>
                            </article>
                          ))
                        )}
                      </section>
                    </section>
                  )}
                </div>
                <footer className="cover-ticker" aria-label="Dine-in cover pacing">
                  <strong>{activeCount} DINE-IN COVERS</strong>
                  {capacityBySlot.map((slot) => (
                    <span key={slot.slot}>
                      {slot.covers}/{slot.limit}
                      <small>{slot.slot}</small>
                    </span>
                  ))}
                </footer>
              </section>
              <aside className={`floor-panel resyos-side-panel side-${activeRail.toLowerCase()} side-mode-${operatorMode}`} tabIndex={0} aria-label="Service details">
                {activeRail === 'Reports' && (
                  <section className="report-side-card" aria-label="Report insights">
                    <h2>Report insights</h2>
                    <p>{pacingAlert}</p>
                    <div>
                      <span>{reportCovers} covers</span>
                      <span>{reportUtilization}% seats assigned</span>
                      <span>{waitlistCount} waiting</span>
                    </div>
                  </section>
                )}
                {activeRail === 'Book' && (
                  <section className="book-side-card" aria-label="Booking drawer context">
                    <div>
                      <span>Booking drawer</span>
                      <strong>{bookGuestName.trim() || 'Add guest'}</strong>
                      <p>
                        {bookPartySize} top · {bookSection === 'either' ? 'Either area' : bookSection === 'indoor' ? 'Indoor' : 'Patio'} · {serviceDateLabel(bookDate)} · {slotLabelForTime(bookTime)}
                      </p>
                    </div>
                    <dl>
                      <dt>Guestbook</dt>
                      <dd>{bookProfileMatch ? `${bookProfileMatch.visitCount} visits` : bookLookupActive ? 'New profile' : 'Lookup ready'}</dd>
                      <dt>Lock</dt>
                      <dd>{operatorBookLock ? (operatorBookLockActive ? operatorBookLockCountdown : 'Expired') : 'None'}</dd>
                      <dt>Source</dt>
                      <dd>{bookSource?.label || 'Book rail'}</dd>
                    </dl>
                    <p>{operatorBookLock ? `${operatorBookLockTableLabel} held for ${operatorBookLock.guestName}.` : 'Use the left rail or center module to search, lock, then confirm.'}</p>
                  </section>
                )}
                {activeRail === 'Texts' && textMessageTarget && (
                  <section className="text-side-card selected-party-panel" aria-label="Text thread drawer context">
                    <div>
                      <span>Text thread</span>
                      <strong>{textMessageTarget.label}</strong>
                      <p>{textMessageTarget.context}</p>
                    </div>
                    <dl>
                      <dt>Contact</dt>
                      <dd>{textMessageTarget.contact}</dd>
                      <dt>Unread</dt>
                      <dd>{selectedBooking && hasUnreadGuestReplySignal(selectedBooking) ? 'Needs review' : 'Clear'}</dd>
                      <dt>Templates</dt>
                      <dd>{textTemplates.length}</dd>
                    </dl>
                    <p>No live SMS is sent while carrier approval is pending.</p>
                    {selectedBooking && (
                      <section className="selected-party-jump-card text-thread-jump" aria-label="Selected party quick navigation">
                        <div>
                          <span>Keep context</span>
                          <strong>{selectedBooking.reference}</strong>
                          <p>Move this thread back to the host surface without searching again.</p>
                        </div>
                        <div className="selected-party-jump-actions">
                          <button type="button" onClick={() => jumpToSelectedPartySurface('floor')}>
                            Floor
                            <span>{selectedDisplayTable === 'pending' ? 'Find table' : selectedDisplayTable}</span>
                          </button>
                          <button type="button" onClick={() => jumpToSelectedPartySurface('timeline')}>
                            Timeline
                            <span>{formatLocalTime(selectedBooking.startsAt)}</span>
                          </button>
                          <button type="button" disabled={!selectedBookingProfile} onClick={() => jumpToSelectedPartySurface('profile')}>
                            Profile
                            <span>{selectedBookingProfile ? `${selectedBookingProfile.visitCount || 0} visits` : 'No profile'}</span>
                          </button>
                          <button type="button" onClick={() => jumpToSelectedPartySurface('edit')}>
                            Edit
                            <span>Details</span>
                          </button>
                        </div>
                      </section>
                    )}
                  </section>
                )}
                {activeRail === 'Guests' && activeGuestProfile && (
                  <section className="guest-side-card" aria-label="Guestbook drawer context">
                    <div>
                      <span>Guestbook</span>
                      <strong>{activeGuestProfile.guestLabel}</strong>
                      <p>{activeGuestProfile.contact || 'No mobile'} · {activeGuestProfile.visitCount} visits · {activeGuestProfile.upcomingCount} active</p>
                    </div>
                    <dl>
                      <dt>Tags</dt>
                      <dd>{(activeGuestProfile.tags.length ? activeGuestProfile.tags : ['Guest']).slice(0, 2).join(', ')}</dd>
                      <dt>Prefs</dt>
                      <dd>{(activeGuestProfile.preferences.length ? activeGuestProfile.preferences : ['None saved']).slice(0, 2).join(', ')}</dd>
                    </dl>
                  </section>
                )}
                {showOperationalFloorControls && (
                  <>
                    <section className={`table-inspector-card ${inspectedTableBooking ? 'occupied' : inspectedTableBlock ? 'blocked' : inspectedTable ? 'open' : ''}`} aria-label="Table inspector">
                      <div className="table-inspector-head">
                        <span>Table inspector</span>
                        <strong>{inspectedTable ? `Table ${inspectedTable.code}` : 'Tap a floor table'}</strong>
                        <p>{inspectedTable ? `${inspectedTable.section} · ${inspectedTable.zone.replace(/-/g, ' ')} · ${inspectedTable.seats} seats` : 'Open a table for live host context, current party, server, next turn, and combinations.'}</p>
                      </div>
                      {inspectedTable ? (
                        <>
                          <div className="table-inspector-status">
                            <span>{inspectedTableState}</span>
                            {inspectedTableServer && (
                              <strong>
                                {inspectedTableIsNextServer ? 'Next server: ' : ''}{inspectedTableServer.name} · {inspectedTableServer.station}
                              </strong>
                            )}
                          </div>
                          <div className="table-inspector-grid">
                            <article>
                              <span>Current party</span>
                              <strong>{inspectedTableBooking ? inspectedTableBooking.guestLabel || floorGuestName(inspectedTableBooking) : inspectedTableBlock ? 'Blocked' : 'Open'}</strong>
                              <p>
                                {inspectedTableBooking
                                  ? `${inspectedTableBooking.reference} · ${inspectedTableBooking.partySize} guests · ${statusLabel(inspectedTableBooking.status)}`
                                  : inspectedTableBlock
                                    ? `${blockWindowLabel(inspectedTableBlock)} · ${inspectedTableBlock.reason}`
                                    : `Ready at ${slotLabelForTime(floorFocusTime)}`}
                              </p>
                            </article>
                            <article>
                              <span>Next turn</span>
                              <strong>{inspectedNextBooking ? formatLocalTime(inspectedNextBooking.startsAt) : 'None'}</strong>
                              <p>{inspectedNextBooking ? `${inspectedNextBooking.guestLabel || floorGuestName(inspectedNextBooking)} · ${inspectedNextBooking.partySize} guests` : 'No later active booking on this table.'}</p>
                            </article>
                            <article>
                              <span>Combinations</span>
                              <strong>{inspectedTableCombos.length || 0}</strong>
                              <p>{inspectedTableCombos.length ? inspectedTableCombos.map((combo) => combo.code).join(', ') : 'No combo route configured.'}</p>
                            </article>
                            <article>
                              <span>Turn tools</span>
                              <strong>{inspectedTableBooking ? turnRiskLabel(turnRiskForBooking(inspectedTableBooking)) : 'Available'}</strong>
                              <p>{inspectedTableBooking ? `${serviceStageLabel(inspectedTableBooking.serviceStage)} · ${arrivalStateForBooking(inspectedTableBooking, operatorNowMs).detail}` : activeSeatCandidate ? `${activeSeatCandidate.partySize} guests selected` : 'Tap to book or use block mode.'}</p>
                            </article>
                          </div>
                          <div className="side-actions table-inspector-actions">
                            {inspectedTableBooking ? (
                              <button type="button" onClick={() => selectReservation(inspectedTableBooking.reference)}>
                                Open party
                              </button>
                            ) : inspectedTableBlock ? (
                              <button type="button" disabled={busy || blockBusy || !managerApproved} onClick={() => clearTableBlock(inspectedTableBlock)}>
                                Clear block
                              </button>
                            ) : activeSeatCandidate && activeSeatCandidate.partySize <= inspectedTable.seats ? (
                              <button type="button" disabled={busy || waitBusy} onClick={() => void seatSelectedAtTable(inspectedTable)}>
                                Seat here
                              </button>
                            ) : (
                              <button type="button" onClick={() => void startOperatorBookFromFloorTable(inspectedTable)}>
                                Book table
                              </button>
                            )}
                          </div>
                        </>
                      ) : (
                        <p>Tap any table on the map to inspect its live status.</p>
                      )}
                    </section>
                    <section className={`manager-approval-card ${managerApproved ? 'approved' : 'locked'}`} aria-label="Manager approval">
                      <div className="manager-approval-head">
                        <span>Manager approval</span>
                        <strong>{managerApproved ? 'Unlocked' : 'Locked'}</strong>
                        <p>{managerApprovalStatus}</p>
                        <p className="manager-approval-note">Active staff: {activeStaff.name} · {activeStaff.role}{managerApprover ? ` · Approved by ${managerApprover.name}` : ''}</p>
                      </div>
                      <form onSubmit={approveManagerAction}>
                        <label>
                          Manager passcode
                          <input type="password" value={managerApprovalPin} onChange={(event) => setManagerApprovalPin(event.target.value)} autoComplete="off" aria-label="Manager passcode" />
                        </label>
                        <div className="manager-approval-actions">
                          <button type="submit" disabled={busy}>
                            Approve manager
                          </button>
                          <button type="button" disabled={busy || !managerApproved} onClick={lockManagerApproval}>
                            Lock
                          </button>
                        </div>
                      </form>
                      <p className="manager-approval-note">Gates table blocks, pacing caps, cancellation, no-show, demo fee-review, and station setup actions.</p>
                    </section>
                    <section className={`station-readiness-card station-${stationStatusLabel.toLowerCase().replace(/\s+/g, '-')}`} aria-label="Station readiness">
                      <div className="station-readiness-head">
                        <span>Station readiness</span>
                        <strong>{stationStatusLabel}</strong>
                        <p>{stationStatusDetail}</p>
                      </div>
                      <div className="station-device-grid">
                        {stationRows.map((row) => (
                          <article key={row.key} className={`station-device-row device-${row.tone}`}>
                            <span>{row.label}</span>
                            <strong>{row.value}</strong>
                            <p>{row.detail}</p>
                          </article>
                        ))}
                      </div>
                      <div className="station-actions">
                        <button type="button" disabled={busy} onClick={runStationCheck}>
                          Run station check
                        </button>
                        <button type="button" disabled={busy} onClick={acknowledgeStationSetup}>
                          Acknowledge station setup
                        </button>
                      </div>
                      {!managerApproved && <p className="manager-lock-note">Manager approval required before acknowledging station setup.</p>}
                    </section>
                    <section className="server-rotation-card" aria-label="Server rotation">
                      <div className="server-rotation-head">
                        <span>Server rotation</span>
                        <strong>Suggested next: {nextServerRow?.name || 'Open'}</strong>
                        <p>{nextServerRow ? `${nextServerRow.station} · ${nextServerRow.openTables} open tables · ${nextServerRow.activeCovers} active covers` : 'No open server section found.'}</p>
                      </div>
                      <div className="server-rotation-list">
                        {floorServerRows.map((row) => (
                          <article key={row.id} className={`server-row server-${row.id}`}>
                            <div>
                              <strong>{row.name}</strong>
                              <span>{row.station}</span>
                            </div>
                            <dl>
                              <dt>{row.activeCovers}</dt>
                              <dd>active covers</dd>
                              <dt>{row.seatedTables}</dt>
                              <dd>seated</dd>
                              <dt>{row.openTables}</dt>
                              <dd>open</dd>
                            </dl>
                            <p>
                              {row.upcomingParties} upcoming · {row.completedCovers} completed covers
                              {row.turnAlerts ? ` · ${row.turnAlerts} turn alerts` : ''}
                            </p>
                          </article>
                        ))}
                      </div>
                      <p className="server-last-seated">
                        {lastSeatedServerBooking && lastSeatedServer
                          ? `Recent seated: ${lastSeatedServer.name} at table ${lastSeatedServerBooking.tableCode || bookingTableCodes(lastSeatedServerBooking).join('+')} · ${floorGuestName(lastSeatedServerBooking)}`
                          : 'No seated parties in server rotation yet.'}
                      </p>
                    </section>
                    <section className="floor-control-card pacing-control-card" aria-label="Pacing controls">
                      <h2>Pacing controls</h2>
                      <p>{selectedPacingRule ? `${slotLabelForTime(pacingSlotTime)} capped at ${selectedPacingRule.maxCovers}: ${selectedPacingRule.reason}` : `No cap set for ${slotLabelForTime(pacingSlotTime)}.`}</p>
                      <form onSubmit={savePacingRule}>
                        <label>
                          Slot
                          <select value={pacingSlotTime} onChange={(event) => setPacingSlotTime(event.target.value)} aria-label="Pacing slot">
                            {timeSlotKeys.map((time, index) => (
                              <option key={time} value={time}>
                                {timeSlots[index]}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Max covers
                          <input type="number" min="0" max="99" value={pacingMaxCovers} onChange={(event) => setPacingMaxCovers(Math.max(0, Math.min(99, Number(event.target.value) || 0)))} aria-label="Pacing max covers" />
                        </label>
                        <label>
                          Note
                          <input value={pacingReason} onChange={(event) => setPacingReason(event.target.value)} maxLength={120} aria-label="Pacing note" />
                        </label>
                        <div className="side-actions pacing-actions">
                          <button type="submit" disabled={pacingBusy || busy || !managerApproved}>
                            Save pacing cap
                          </button>
                          <button type="button" disabled={pacingBusy || busy || !selectedPacingRule || !managerApproved} onClick={() => selectedPacingRule && clearPacingRule(selectedPacingRule)}>
                            Clear pacing cap
                          </button>
                        </div>
                      </form>
                      {pacingRules.length > 0 && (
                        <div className="active-pacing-list" aria-label="Active pacing rules">
                          {pacingRules.map((rule) => (
                            <span key={rule.id}>
                              {slotLabelForTime(rule.slotTime)} · {rule.maxCovers} covers · {rule.reason}
                            </span>
                          ))}
                        </div>
                      )}
                    </section>
                  </>
                )}
                {showReservationDetailRail && selectedBooking && (
                  <section aria-labelledby="selected-party-title" className={`selected-party-panel ${movingReference === selectedBooking.reference ? 'move-mode' : ''}`}>
                    <div className="selected-party-head">
                      <div>
                        <h2 id="selected-party-title">Selected party</h2>
                        <strong>{selectedBooking.guestLabel || 'Demo Guest'}</strong>
                        <p>
                          {formatLocalTime(selectedBooking.startsAt)} · {selectedArrivalState.label} · {selectedBooking.partySize} guests · {selectedBooking.section} · table {selectedDisplayTable} · {statusLabel(selectedBooking.status)}
                        </p>
                      </div>
                      <div className={`selected-party-status-control status-${selectedBooking.status}`} aria-label="Selected party status controls">
                        <div className="selected-party-status-summary">
                          <i aria-hidden="true" />
                          <span>Status</span>
                          <strong>{statusLabel(selectedBooking.status)}</strong>
                        </div>
                        <div className="selected-party-status-actions">
                          <button type="button" disabled={busy || !selectedCanCheckIn} onClick={() => setBookingStatus(selectedBooking.reference, 'checked_in')}>
                            Here
                          </button>
                          <button type="button" disabled={busy || !selectedCanSeatFromFloor || !canMoveBooking(selectedBooking)} onClick={() => beginMoveMode(selectedBooking)}>
                            {movingReference === selectedBooking.reference ? 'Moving' : 'Seat'}
                          </button>
                          <button type="button" disabled={busy || !selectedCanFinish} onClick={() => requestBookingActionConfirmation(selectedBooking, 'completed')}>
                            Done
                          </button>
                          <button type="button" className="danger" disabled={busy || !selectedCanCancel} onClick={() => requestBookingActionConfirmation(selectedBooking, 'cancelled')}>
                            Cancel
                          </button>
                          <button type="button" className="danger" disabled={busy || !selectedCanNoShow} onClick={() => requestBookingActionConfirmation(selectedBooking, 'no_show')}>
                            No-show
                          </button>
                        </div>
                      </div>
                    </div>
                    <div className="profile-chip-row" aria-label="Selected guest quick tags">
                      {hasUnreadGuestReplySignal(selectedBooking) && <span className="unread-message-chip">Unread message</span>}
                      {(selectedProfileTags.length ? selectedProfileTags.slice(0, 4) : [selectedBooking.visitCount && selectedBooking.visitCount > 1 ? `${selectedBooking.visitCount} visits` : 'First visit']).map((tag) => (
                        <span key={tag}>{tag}</span>
                      ))}
                      {selectedReliability.noShowCount || selectedReliability.cancelledCount ? <span className={`reliability-chip reliability-${selectedReliability.key}`}>{selectedReliability.shortLabel}</span> : null}
                      {selectedServer && (
                        <span>
                          {selectedServer.name} · {selectedServer.station}
                        </span>
                      )}
                      <span className={`arrival-chip arrival-${selectedArrivalState.key}`}>{selectedArrivalState.label}</span>
                      {selectedBooking.operatorNote && <span>Host note</span>}
                    </div>
                    {(selectedBooking.operatorNote || selectedPrivateNote) && (
                      <p className="selected-party-note" aria-label="Selected party visit note">
                        <span className="selected-party-note-label">{selectedBooking.operatorNote ? 'Host note' : 'Private note'}</span>
                        <span className="selected-party-note-copy">{selectedBooking.operatorNote || selectedPrivateNote}</span>
                        {selectedNoteProvenance && <small>{selectedNoteProvenance}</small>}
                      </p>
                    )}
                    {hasUnreadGuestReplySignal(selectedBooking) && guestReplyForBooking(selectedBooking) && (
                      <section className="selected-unread-message" aria-label="Selected party unread message">
                        <div>
                          <span>Unread message</span>
                          <strong>{guestReplyForBooking(selectedBooking)?.label || 'Guest reply'}</strong>
                          <p>{guestReplyForBooking(selectedBooking)?.body}</p>
                          <small>{guestReplyForBooking(selectedBooking)?.triage || 'Needs host review'} · {formatSyncTime(guestReplyForBooking(selectedBooking)?.createdAt || Date.now())}</small>
                        </div>
                        <button type="button" onClick={() => jumpToSelectedPartySurface('texts')}>
                          Open Texts
                        </button>
                      </section>
                    )}
                    <nav className="selected-party-tabs" aria-label="Selected party detail tabs">
                      <button type="button" onClick={() => scrollSelectedPartyDetail('selected-party-guest-detail')}>
                        Guest
                        <span>{selectedBookingProfile ? `${selectedBookingProfile.visitCount || 0} visits` : selectedProfileTags[0] || 'New'}</span>
                      </button>
                      <button type="button" onClick={() => scrollSelectedPartyDetail('selected-party-reservation-detail')}>
                        Reservation
                        <span>{selectedBooking.reference}</span>
                      </button>
                      <button type="button" onClick={() => scrollSelectedPartyDetail('selected-party-chat-detail')}>
                        Chat
                        <span>{hasUnreadGuestReplySignal(selectedBooking) ? 'Unread' : `${textTemplates.length} templates`}</span>
                      </button>
                      <button type="button" onClick={() => scrollSelectedPartyDetail('selected-party-history-detail')}>
                        History
                        <span>{selectedActivityRows.length} events</span>
                      </button>
                      <button type="button" onClick={() => scrollSelectedPartyDetail('selected-party-check-detail')}>
                        Check
                        <span>{smsReadiness?.enabled ? 'Test SMS' : 'Demo only'}</span>
                      </button>
                    </nav>
                    <section className="selected-party-jump-card" aria-label="Selected party quick navigation">
                      <div>
                        <span>Keep context</span>
                        <strong>{selectedBooking.reference}</strong>
                        <p>Jump this selected party to the live surface a host needs next without re-searching the queue.</p>
                      </div>
                      <div className="selected-party-jump-actions">
                        <button type="button" onClick={() => jumpToSelectedPartySurface('floor')}>
                          Floor
                          <span>{selectedDisplayTable === 'pending' ? 'Find table' : selectedDisplayTable}</span>
                        </button>
                        <button type="button" onClick={() => jumpToSelectedPartySurface('timeline')}>
                          Timeline
                          <span>{formatLocalTime(selectedBooking.startsAt)}</span>
                        </button>
                        <button type="button" onClick={() => jumpToSelectedPartySurface('texts')}>
                          Texts
                          <span>{selectedBooking.contact || selectedBookingProfile?.contact ? 'Target ready' : 'No mobile'}</span>
                        </button>
                        <button type="button" disabled={!selectedBookingProfile} onClick={() => jumpToSelectedPartySurface('profile')}>
                          Profile
                          <span>{selectedBookingProfile ? `${selectedBookingProfile.visitCount || 0} visits` : 'No profile'}</span>
                        </button>
                        <button type="button" onClick={() => jumpToSelectedPartySurface('edit')}>
                          Edit
                          <span>Details</span>
                        </button>
                      </div>
                    </section>
                    {pendingBookingAction?.reference === selectedBooking.reference && (
                      <section className={`operator-confirmation-sheet ${isDestructiveBookingAction(pendingBookingAction.nextStatus) ? 'danger' : ''}`} role="dialog" aria-modal="false" aria-labelledby="operator-action-confirm-title" aria-describedby="operator-action-confirm-copy">
                        <div>
                          <span>Confirm operator action</span>
                          <strong id="operator-action-confirm-title">{bookingActionTitle(pendingBookingAction.nextStatus)}</strong>
                          <p id="operator-action-confirm-copy">
                            {pendingBookingAction.reference} · {pendingBookingAction.guestLabel} · {pendingBookingAction.partySize} guests · {formatLocalTime(pendingBookingAction.startsAt)} · {pendingBookingAction.section} · table {pendingBookingAction.tableLabel}
                          </p>
                        </div>
                        <p>{bookingActionCopy(pendingBookingAction.nextStatus)}</p>
                        {isDestructiveBookingAction(pendingBookingAction.nextStatus) && !managerApproved && (
                          <form className="inline-manager-approval" aria-label="Inline manager approval" onSubmit={approveManagerAction}>
                            <p className="manager-lock-note">Manager approval is locked. Enter the manager passcode before confirming this action.</p>
                            <label>
                              Manager passcode
                              <input type="password" value={managerApprovalPin} onChange={(event) => setManagerApprovalPin(event.target.value)} autoComplete="off" aria-label="Inline manager passcode" />
                            </label>
                            <button type="submit" disabled={busy}>
                              Approve manager
                            </button>
                          </form>
                        )}
                        <div className="operator-confirmation-actions">
                          <button type="button" onClick={() => setPendingBookingAction(null)} disabled={busy}>
                            Keep reservation
                          </button>
                          <button type="button" className={isDestructiveBookingAction(pendingBookingAction.nextStatus) ? 'danger' : ''} onClick={confirmPendingBookingAction} disabled={busy || (isDestructiveBookingAction(pendingBookingAction.nextStatus) && !managerApproved)}>
                            {bookingActionConfirmLabel(pendingBookingAction.nextStatus)}
                          </button>
                        </div>
                      </section>
                    )}
                    {selectedFailedOperatorAction && (
                      <section className="operator-retry-card" aria-label="Selected party failed action">
                        <div className="operator-retry-head">
                          <div>
                            <span>Needs retry</span>
                            <strong>{selectedFailedOperatorAction.actionLabel}</strong>
                            <p>{selectedFailedOperatorAction.detail}</p>
                          </div>
                          <dl>
                            <dt>Party</dt>
                            <dd>{selectedFailedOperatorAction.reference}</dd>
                            <dt>Table</dt>
                            <dd>{selectedFailedOperatorAction.tableLabel}</dd>
                          </dl>
                        </div>
                        <div className="operator-retry-actions">
                          <button type="button" disabled={busy} onClick={() => retryFailedOperatorAction(selectedFailedOperatorAction)}>
                            {selectedFailedOperatorAction.retryLabel}
                          </button>
                          <button type="button" disabled={busy} onClick={() => setFailedOperatorAction(null)}>
                            Dismiss
                          </button>
                        </div>
                      </section>
                    )}
                    <section id="selected-party-host-command" className="host-command-card" aria-label="Host command center">
                      <div className="host-command-head">
                        <div>
                          <span>Host command</span>
                          <strong>{selectedServiceAction?.label}</strong>
                          <p>{selectedServiceAction?.detail}</p>
                        </div>
                        {selectedCommandState && (
                          <dl>
                            <dt>{selectedCommandState.label}</dt>
                            <dd>{selectedCommandState.value}</dd>
                          </dl>
                        )}
                      </div>
                      <div className="host-command-primary">
                        {selectedBooking.status === 'confirmed' && (
                          <button type="button" disabled={busy} onClick={() => setBookingStatus(selectedBooking.reference, 'checked_in')}>
                            Check in
                          </button>
                        )}
                        {selectedBooking.status === 'checked_in' && (
                          <button type="button" disabled={busy || !canMoveBooking(selectedBooking)} onClick={() => beginMoveMode(selectedBooking)}>
                            Seat from floor
                          </button>
                        )}
                        {selectedBooking.status === 'seated' && selectedNextServiceStage && (
                          <button type="button" disabled={busy || serviceBusy} onClick={() => updateServiceStage(selectedBooking.reference, selectedNextServiceStage)}>
                            Mark {serviceStageLabel(selectedNextServiceStage)}
                          </button>
                        )}
                        {selectedBooking.status === 'seated' && !selectedNextServiceStage && (
                          <button type="button" disabled={busy} onClick={() => requestBookingActionConfirmation(selectedBooking, 'completed')}>
                            Finish table
                          </button>
                        )}
                        {selectedLifecycleClosed && (
                          <button type="button" disabled>
                            {statusLabel(selectedBooking.status)}
                          </button>
                        )}
                      </div>
                      <div className="host-command-actions">
                        <button type="button" disabled={busy || !selectedCanCheckIn} onClick={() => setBookingStatus(selectedBooking.reference, 'checked_in')}>
                          Check in
                        </button>
                        <button type="button" disabled={busy || !selectedCanSeatFromFloor || !canMoveBooking(selectedBooking)} onClick={() => beginMoveMode(selectedBooking)}>
                          Seat
                        </button>
                        <button type="button" disabled={busy || !canMoveBooking(selectedBooking)} onClick={() => beginMoveMode(selectedBooking)}>
                          {movingReference === selectedBooking.reference ? 'Moving' : 'Move'}
                        </button>
                        <button type="button" disabled={busy || !selectedCanFinish} onClick={() => requestBookingActionConfirmation(selectedBooking, 'completed')}>
                          Finish
                        </button>
                        <button type="button" className="danger" disabled={busy || !selectedCanCancel} onClick={() => requestBookingActionConfirmation(selectedBooking, 'cancelled')}>
                          Cancel
                        </button>
                        <button type="button" className="danger" disabled={busy || !selectedCanNoShow} onClick={() => requestBookingActionConfirmation(selectedBooking, 'no_show')}>
                          No-show
                        </button>
                        <button type="button" disabled={!selectedBookingProfile} onClick={() => selectedBookingProfile && selectGuestProfile(selectedBookingProfile)}>
                          Profile
                        </button>
                      </div>
                      {movingReference === selectedBooking.reference && <p className="move-hint">Drag this party or tap an open highlighted table.</p>}
                    </section>
                    <section id="selected-party-chat-detail" className="selected-chat-card" aria-label="Selected party chat preview">
                      <div className="selected-chat-head">
                        <span>Chat</span>
                        <strong>{textMessageTarget?.label || selectedBooking.guestLabel || 'Guest'}</strong>
                        <p>{textMessageTarget?.contact || 'No mobile'} · {textTemplates.length} preview templates · {textTargetStagedPreviews.length} staged replies</p>
                      </div>
                      <div className="selected-chat-preview">
                        <span>Next template</span>
                        <strong>{textTemplates[0]?.label || 'No template ready'}</strong>
                        <p>{textTemplates[0]?.body || 'Select this party in the Texts rail to stage a preview-only message.'}</p>
                        <p>No live SMS is sent while carrier approval is pending.</p>
                      </div>
                      <button type="button" onClick={() => {
                        setActiveRail('Texts');
                        setStatus(`Opened Texts rail for ${selectedBooking.reference}.`);
                      }}>
                        Open Texts rail
                      </button>
                    </section>
                    <section id="selected-party-check-detail" className="policy-payment-card" aria-label="Selected party policy and payment snapshot">
                      <div className="policy-payment-head">
                        <span>Policy and payment</span>
                        <strong>Card, fees, cancellation</strong>
                        <p>Demo-safe snapshot for host decisions before cancel, no-show, fee review, or close-out.</p>
                      </div>
                      <div className="policy-payment-grid">
                        {selectedPolicyRows.map((row) => (
                          <article key={row.label}>
                            <span>{row.label}</span>
                            <strong>{row.value}</strong>
                            <p>{row.detail}</p>
                          </article>
                        ))}
                      </div>
                      <div className="fee-review-panel" aria-label="Selected party fee review">
                        <div className="fee-review-head">
                          <span>Manager fee review</span>
                          <strong>{selectedDemoFeeReview ? `Demo ${selectedDemoFeeReview.label} review staged` : 'Ready for manager review'}</strong>
                          <p>{selectedDemoFeeReview ? `${selectedDemoFeeReview.amountLabel} · ${selectedDemoFeeReview.staffName}, ${selectedDemoFeeReview.staffRole} · approved by ${selectedDemoFeeReview.approverName} · ${formatSyncTime(selectedDemoFeeReview.createdAt)}` : 'Use this to rehearse late-cancel or no-show fee decisions. No card token, real charge, refund, or guest SMS is created.'}</p>
                        </div>
                        <div className="fee-review-grid">
                          {selectedFeeReviewRows.map((row) => (
                            <article key={row.label}>
                              <span>{row.label}</span>
                              <strong>{row.value}</strong>
                              <p>{row.detail}</p>
                            </article>
                          ))}
                        </div>
                        <div className="fee-review-actions">
                          <button type="button" disabled={busy || selectedBooking.status === 'completed'} onClick={() => stageDemoFeeReview(selectedBooking, 'late_cancel')}>
                            Review late-cancel fee
                          </button>
                          <button type="button" disabled={busy || selectedBooking.status === 'completed'} onClick={() => stageDemoFeeReview(selectedBooking, 'no_show')}>
                            Review no-show fee
                          </button>
                        </div>
                        {!managerApproved && <p className="manager-lock-note">Manager approval required before staging a demo fee review.</p>}
                        {selectedDemoFeeReview && <p className="fee-review-safe-note">No card was charged. No refund, deposit, cancellation text, or no-show text was sent.</p>}
                      </div>
                    </section>
                    <form id="selected-party-reservation-detail" className="reservation-detail-editor" aria-label="Reservation detail editor" onSubmit={saveReservationDetail}>
                      <div>
                        <span>Reservation details</span>
                        <strong>{selectedBooking.reference}</strong>
                        <p>Edit the party, time, seating, contact, and private host note from the iPad drawer.</p>
                      </div>
                      <label>
                        Guest name
                        <input value={detailGuestName} onChange={(event) => setDetailGuestName(event.target.value)} maxLength={80} aria-label="Reservation edit guest name" />
                      </label>
                      <div className="reservation-detail-grid">
                        <label>
                          Date
                          <input type="date" value={detailDate} onChange={(event) => setDetailDate(event.target.value)} aria-label="Reservation edit date" />
                        </label>
                        <label>
                          Time
                          <select value={detailTime} onChange={(event) => setDetailTime(event.target.value)} aria-label="Reservation edit time">
                            {timeSlotKeys.map((time, index) => (
                              <option key={time} value={time}>
                                {timeSlots[index]}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Guests
                          <select value={detailPartySize} onChange={(event) => setDetailPartySize(Number(event.target.value))} aria-label="Reservation edit party size">
                            {Array.from({ length: 12 }, (_, index) => index + 1).map((size) => (
                              <option key={size} value={size}>
                                {size}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Seating
                          <select value={detailSection} onChange={(event) => setDetailSection(event.target.value as SeatingSection)} aria-label="Reservation edit section">
                            <option value="indoor">Indoor</option>
                            <option value="outdoor">Outdoor</option>
                          </select>
                        </label>
                      </div>
                      <label>
                        Mobile
                        <input value={detailContact} onChange={(event) => setDetailContact(event.target.value)} maxLength={96} aria-label="Reservation edit contact" />
                      </label>
                      <label>
                        Host note
                        <textarea value={detailNote} onChange={(event) => setDetailNote(event.target.value)} maxLength={400} aria-label="Reservation edit note" />
                      </label>
                      <button type="submit" disabled={busy || detailBusy || CLOSED_BOOKING_STATUSES.includes(selectedBooking.status)}>
                        {detailBusy ? 'Saving...' : 'Save details'}
                      </button>
                      {CLOSED_BOOKING_STATUSES.includes(selectedBooking.status) && <p className="move-hint">Only active reservations can be edited from the iPad drawer.</p>}
                    </form>
                    <div id="selected-party-guest-detail" className="guest-intel-card" aria-label="Guest intelligence">
                      <div>
                        <span>{selectedBookingProfile ? `${selectedBookingProfile.visitCount} ${selectedBookingProfile.visitCount === 1 ? 'visit' : 'visits'}` : 'Guest intelligence'}</span>
                        <strong>{selectedPreferenceTags.length ? selectedPreferenceTags.join(', ') : 'No saved preferences yet'}</strong>
                      </div>
                      {selectedBookingProfile && (
                        <div className={`guest-reliability-panel reliability-${selectedReliability.key}`} aria-label="Selected guest reliability">
                          <span>Reliability</span>
                          <strong>{selectedReliability.label}</strong>
                          <p>{selectedReliability.detail}</p>
                        </div>
                      )}
                      {selectedPrivateNote ? <p>{selectedPrivateNote}</p> : <p>Add profile notes for allergies, regular preferences, VIP handling, or seating requests.</p>}
                      {selectedRecentVisits.length > 0 && (
                        <div className="mini-visit-list" aria-label="Selected guest recent visits">
                          {selectedRecentVisits.map((visit) => (
                            <span key={visit.reference}>
                              {visit.reference} · {formatLocalTime(visit.startsAt)} · {visit.tableCode || 'pending'} · {statusLabel(visit.status)}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="service-intel-grid" aria-label="Selected party service intelligence">
                      <article>
                        <span>Service plan</span>
                        <strong>{selectedServiceAction?.label}</strong>
                        <p>{selectedServiceAction?.detail}</p>
                      </article>
                      <article>
                        <span>Arrival timing</span>
                        <strong>{selectedArrivalState.label}</strong>
                        <p>{selectedArrivalState.detail}</p>
                      </article>
                      <article>
                        <span>Turn window</span>
                        <strong>
                          {formatLocalTime(selectedBooking.startsAt)} to {formatLocalTime(selectedBooking.endsAt)}
                        </strong>
                        <p>
                          {selectedTurnMinutes || 90} min · {selectedBooking.section === 'indoor' ? 'Dining room' : 'Patio'} pacing
                        </p>
                      </article>
                      <article>
                        <span>Table status</span>
                        <strong>{selectedTableBlock ? 'Blocked' : selectedTableCodes.length ? selectedDisplayTable : 'Unassigned'}</strong>
                        <p>{selectedTableBlock ? selectedTableBlock.reason : selectedTableCodes.length ? 'Assigned on the floor map.' : 'Seat from floor or timeline.'}</p>
                      </article>
                    </div>
                    <div className="service-stage-control" aria-label="Manual service stage controls">
                      <div>
                        <span>Manual service stage</span>
                        <strong>{serviceStageLabel(selectedServiceStage)}</strong>
                        <p>{turnRiskLabel(selectedTurnRisk)} · manual demo tracking, no POS sync.</p>
                      </div>
                      <div className="service-stage-buttons">
                        {SERVICE_STAGE_OPTIONS.map((option) => (
                          <button key={option.value} type="button" aria-pressed={selectedServiceStage === option.value} disabled={busy || serviceBusy || selectedBooking.status !== 'seated'} onClick={() => updateServiceStage(selectedBooking.reference, option.value)}>
                            {option.shortLabel}
                          </button>
                        ))}
                      </div>
                      {selectedBooking.status !== 'seated' && <p className="move-hint">Seat the party before updating service stage.</p>}
                    </div>
                    <div className="side-actions">
                      <button disabled={busy || !selectedCanCheckIn} onClick={() => setBookingStatus(selectedBooking.reference, 'checked_in')}>
                        Check in
                      </button>
                      <button disabled={busy || !selectedCanSeatFromFloor || !canMoveBooking(selectedBooking)} onClick={() => beginMoveMode(selectedBooking)}>
                        Seat from floor
                      </button>
                      <button disabled={busy || !canMoveBooking(selectedBooking)} onClick={() => beginMoveMode(selectedBooking)}>
                        {movingReference === selectedBooking.reference ? 'Moving' : 'Move table'}
                      </button>
                      <button disabled={busy || !selectedCanFinish} onClick={() => requestBookingActionConfirmation(selectedBooking, 'completed')}>
                        Finish
                      </button>
                      <button className="danger" disabled={busy || !selectedCanCancel} onClick={() => requestBookingActionConfirmation(selectedBooking, 'cancelled')}>
                        Cancel
                      </button>
                      <button className="danger" disabled={busy || !selectedCanNoShow} onClick={() => requestBookingActionConfirmation(selectedBooking, 'no_show')}>
                        No-show
                      </button>
                      <button disabled={!selectedBookingProfile} onClick={() => selectedBookingProfile && selectGuestProfile(selectedBookingProfile)}>
                        Open profile
                      </button>
                    </div>
                    <div id="selected-party-history-detail" className="selected-activity-card" aria-label="Selected party activity timeline">
                      <div className="selected-activity-head">
                        <span>Activity timeline</span>
                        <strong>{selectedActivityRows[0]?.title || 'No activity yet'}</strong>
                        <p>Live host log with this iPad session actions plus reservation, floor, guest, service, and sync state.</p>
                      </div>
                      <div className="selected-activity-list">
                        {selectedActivityRows.map((row) => (
                          <article key={row.key} className={`selected-activity-row activity-${row.tone}`}>
                            <i aria-hidden="true" />
                            <div>
                              <span>{row.meta}</span>
                              <strong>{row.title}</strong>
                              <p>{row.detail}</p>
                            </div>
                          </article>
                        ))}
                      </div>
                    </div>
                  </section>
                )}
                {showOperationalFloorControls && (
                  <section className="floor-snapshot-card" aria-labelledby="floor-title">
                    <h2 id="floor-title">Floor snapshot</h2>
                    <p>Spatial map mirrors the {slotLabelForTime(floorFocusTime)} service window: booked, checked in, seated, finished, cancelled, no-show, open, or blocked.</p>
                    <div className="floor-legend" aria-label="Floor status legend">
                      <span>
                        <i className="legend-confirmed"></i>Booked
                      </span>
                      <span>
                        <i className="legend-checked"></i>Checked in
                      </span>
                      <span>
                        <i className="legend-seated"></i>Seated
                      </span>
                      <span>
                        <i className="legend-blocked"></i>Blocked
                      </span>
                    </div>
                    <div className="floor-control-card" aria-label="Floor table controls">
                      <div className="side-actions floor-control-actions">
                        <button type="button" aria-pressed={floorAction === 'seat'} disabled={blockBusy} onClick={() => setFloorAction('seat')}>
                          Seat mode
                        </button>
                        <button
                          type="button"
                          aria-pressed={floorAction === 'combine'}
                          disabled={blockBusy}
                          onClick={() => {
                            setFloorAction(floorAction === 'combine' ? 'seat' : 'combine');
                            setMovingReference(null);
                          }}
                        >
                          Combine tables
                        </button>
                        <button
                          type="button"
                          aria-pressed={floorAction === 'block'}
                          disabled={blockBusy || !managerApproved}
                          onClick={() => {
                            setFloorAction(floorAction === 'block' ? 'seat' : 'block');
                            setMovingReference(null);
                            setFloorFocusTime(tableBlockStartTime);
                          }}
                        >
                          Block table
                        </button>
                      </div>
                      <label>
                        Floor time
                        <select value={floorFocusTime} onChange={(event) => setFloorFocusTime(event.target.value)} aria-label="Floor snapshot time">
                          {timeSlotKeys.map((time, index) => (
                            <option key={time} value={time}>
                              {timeSlots[index]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="operator-book-inline table-block-times">
                        <label>
                          Block from
                          <select
                            value={tableBlockStartTime}
                            onChange={(event) => {
                              const nextStart = event.target.value;
                              setTableBlockStartTime(nextStart);
                              setFloorFocusTime(nextStart);
                              if (timeKeyToMinutes(tableBlockEndTime) <= timeKeyToMinutes(nextStart)) setTableBlockEndTime(nextSlotAfter(nextStart));
                            }}
                            aria-label="Table block start time"
                          >
                            {timeSlotKeys.slice(0, -1).map((time, index) => (
                              <option key={time} value={time}>
                                {timeSlots[index]}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Until
                          <select value={tableBlockEndTime} onChange={(event) => setTableBlockEndTime(event.target.value)} aria-label="Table block end time">
                            {timeSlotKeys.slice(1).map((time, index) => (
                              <option key={time} value={time} disabled={timeKeyToMinutes(time) <= timeKeyToMinutes(tableBlockStartTime)}>
                                {timeSlots[index + 1]}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <label>
                        Block note
                        <input value={tableBlockReason} onChange={(event) => setTableBlockReason(event.target.value)} maxLength={110} aria-label="Table block reason" />
                      </label>
                      {!managerApproved && <p className="manager-lock-note">Manager approval required to block tables or change pacing caps.</p>}
                      {floorAction === 'block' && (
                        <p className="move-hint">
                          Tap an open table to block it from {slotLabelForTime(tableBlockStartTime)} to {slotLabelForTime(tableBlockEndTime)} for this dinner service.
                        </p>
                      )}
                      {floorAction === 'seat' && !activeSeatCandidate && (
                        <p className="move-hint">
                          Tap an open table to start a Book rail handoff for {slotLabelForTime(floorFocusTime)} with that table preselected.
                        </p>
                      )}
                      {floorAction === 'combine' && <p className="move-hint">Choose a combination below, or tap a highlighted member table to find its combinations.</p>}
                    </div>
                  </section>
                )}

                {showWaitlistDetailRail &&
                  selectedWaitlistEntry &&
                  (() => {
                    const quote = waitQuoteState(selectedWaitlistEntry, operatorNowMs);
                    return (
                      <section aria-labelledby="selected-waitlist-title" className={`selected-party-panel waitlist-selected move-mode wait-${quote.key}`}>
                        <h2 id="selected-waitlist-title">Selected waitlist</h2>
                        <strong>{selectedWaitlistEntry.guestLabel}</strong>
                        <p>
                          {formatLocalTime(selectedWaitlistEntry.startsAt)} · {selectedWaitlistEntry.partySize} guests · {selectedWaitlistEntry.section || 'either'} · {quote.label} · {quote.detail} · {statusLabel(selectedWaitlistEntry.status)}
                        </p>
                        <div className="side-actions">
                          <button disabled={busy || waitBusy || selectedWaitlistEntry.status === 'notified'} onClick={() => updateWaitlistStatus(selectedWaitlistEntry, 'notified')}>
                            Notify
                          </button>
                          <button disabled={busy || waitBusy} onClick={() => startWaitlistSeating(selectedWaitlistEntry)}>
                            Seat from floor
                          </button>
                          <button disabled={busy || waitBusy} onClick={() => updateWaitlistStatus(selectedWaitlistEntry, 'cancelled')}>
                            Cancel
                          </button>
                        </div>
                        <p className="move-hint">{activeRail === 'Wait' ? 'Tap Seat from floor to choose a table.' : 'Tap an open highlighted table to seat this walk-in.'}</p>
                      </section>
                    );
                  })()}
                {isWaitSideRail && !selectedWaitlistEntry && (
                  <section aria-label="Waitlist action rail" className="selected-party-panel waitlist-selected waitlist-empty-rail">
                    <h2>Waitlist</h2>
                    <strong>Select a party</strong>
                    <p>Choose a waitlist row to notify, seat from the floor, or cancel.</p>
                  </section>
                )}
                {showGuestProfileRail && activeGuestProfile && (
                  <section aria-label="Guestbook profile" className={`guest-profile-editor ${selectedBooking && activeGuestMatchesSelectedBooking ? 'selected-party-panel' : ''}`}>
                    {(() => {
                      const reliability = guestReliabilitySummary(activeGuestProfile);
                      return (
                        <>
                          <h2 id="guest-profile-title">Guest profile</h2>
                          <strong>{activeGuestProfile.guestLabel}</strong>
                          <p>
                            {activeGuestProfile.contact || 'No mobile'} · {activeGuestProfile.visitCount} {activeGuestProfile.visitCount === 1 ? 'visit' : 'visits'} · {activeGuestProfile.upcomingCount} active
                          </p>
                          <div className={`guest-reliability-panel reliability-${reliability.key}`} aria-label="Guest profile reliability">
                            <span>Reliability</span>
                            <strong>{reliability.label}</strong>
                            <p>{reliability.detail}</p>
                          </div>
                          {selectedBooking && activeGuestMatchesSelectedBooking && (
                            <>
                              <div className="service-intel-grid guest-profile-context" aria-label="Selected party service intelligence">
                                <article>
                                  <span>Service plan</span>
                                  <strong>{selectedServiceAction?.label}</strong>
                                  <p>{selectedServiceAction?.detail}</p>
                                </article>
                                <article>
                                  <span>Arrival timing</span>
                                  <strong>{selectedArrivalState.label}</strong>
                                  <p>{selectedArrivalState.detail}</p>
                                </article>
                              </div>
                              <div className="guest-intel-card guest-profile-context" aria-label="Guest intelligence">
                                <div>
                                  <span>{activeGuestProfile.visitCount} {activeGuestProfile.visitCount === 1 ? 'visit' : 'visits'}</span>
                                  <strong>{activeGuestProfile.preferences.length ? activeGuestProfile.preferences.join(', ') : 'No saved preferences yet'}</strong>
                                </div>
                                <p>{activeGuestProfile.privateNote || 'Add profile notes for allergies, regular preferences, VIP handling, or seating requests.'}</p>
                              </div>
                              <section className="selected-party-jump-card guest-profile-jump" aria-label="Selected party quick navigation">
                                <div>
                                  <span>Keep context</span>
                                  <strong>{selectedBooking.reference}</strong>
                                  <p>Move this profile back to the host surface without searching again.</p>
                                </div>
                                <div className="selected-party-jump-actions">
                                  <button type="button" onClick={() => jumpToSelectedPartySurface('floor')}>
                                    Floor
                                    <span>{selectedDisplayTable === 'pending' ? 'Find table' : selectedDisplayTable}</span>
                                  </button>
                                  <button type="button" onClick={() => jumpToSelectedPartySurface('timeline')}>
                                    Timeline
                                    <span>{formatLocalTime(selectedBooking.startsAt)}</span>
                                  </button>
                                  <button type="button" onClick={() => jumpToSelectedPartySurface('texts')}>
                                    Texts
                                    <span>{selectedBooking.contact || selectedBookingProfile?.contact ? 'Target ready' : 'No mobile'}</span>
                                  </button>
                                  <button type="button" onClick={() => jumpToSelectedPartySurface('edit')}>
                                    Edit
                                    <span>Details</span>
                                  </button>
                                </div>
                              </section>
                            </>
                          )}
                          <form onSubmit={saveGuestProfile}>
                            <label>
                              Name
                              <input value={profileNameDraft} onChange={(event) => setProfileNameDraft(event.target.value)} aria-label="Guest profile name" />
                            </label>
                            <label>
                              Mobile
                              <input value={profileContactDraft} onChange={(event) => setProfileContactDraft(event.target.value)} aria-label="Guest profile mobile" />
                            </label>
                            <label>
                              Tags
                              <input value={profileTagsDraft} onChange={(event) => setProfileTagsDraft(event.target.value)} aria-label="Guest profile tags" />
                            </label>
                            <label>
                              Preferences
                              <input value={profilePreferencesDraft} onChange={(event) => setProfilePreferencesDraft(event.target.value)} aria-label="Guest profile preferences" />
                            </label>
                            <label>
                              Private note
                              <textarea value={profileNoteDraft} onChange={(event) => setProfileNoteDraft(event.target.value)} maxLength={400} aria-label="Guest profile private note" />
                            </label>
                            <button type="submit" disabled={profileBusy}>
                              {profileBusy ? 'Saving...' : 'Save profile'}
                            </button>
                          </form>
                          <div className="guest-visit-history" aria-label="Guest visit history">
                            <strong>Recent visits</strong>
                            {activeGuestProfile.visits.length === 0 ? (
                              <p>No visits attached yet.</p>
                            ) : (
                              activeGuestProfile.visits.map((visit) => (
                                <p key={visit.reference}>
                                  {visit.reference} · {formatLocalTime(visit.startsAt)} · {visit.partySize} guests · {visit.tableCode || 'pending'} · {statusLabel(visit.status)}
                                </p>
                              ))
                            )}
                          </div>
                        </>
                      );
                    })()}
                  </section>
                )}
                {showTableUtilityRail && (
                  <>
                    <section aria-labelledby="table-combinations-title" className="table-combo-list" aria-label="Table combinations">
                      <h2 id="table-combinations-title">Table combinations</h2>
                      {tableCombinations.length === 0 ? (
                        <p>No table combinations configured.</p>
                      ) : (
                        tableCombinations.map((combo) => {
                          const state = combinationStatus(combo);
                          const fits = canSeatAtCombination(combo);
                          const disabled = busy || waitBusy || !activeSeatCandidate || !fits || !state.open;
                          const reason = state.blocked ? `Blocked by table ${state.blocked.tableCode}` : state.occupied ? `Occupied by ${state.occupied.reference}` : !activeSeatCandidate ? 'Select a party first' : !fits ? `Fits ${combo.minParty}-${combo.maxParty}` : 'Ready';
                          return (
                            <article key={combo.id} className={`combo-card ${state.open ? 'open' : 'unavailable'} ${fits ? 'fits' : ''}`}>
                              <div>
                                <strong>{combo.code}</strong>
                                <span>
                                  {combo.section} · {combo.minParty}-{combo.maxParty} guests
                                </span>
                                <p>{combo.tableCodes.join(' + ')}</p>
                              </div>
                              <button type="button" disabled={disabled} onClick={() => seatSelectedAtCombination(combo)} aria-label={`Seat selected party at combined tables ${combo.code}`}>
                                {reason === 'Ready' ? 'Seat combo' : reason}
                              </button>
                            </article>
                          );
                        })
                      )}
                    </section>
                    <section aria-labelledby="table-blocks-title" className="table-block-list">
                      <h2 id="table-blocks-title">Table blocks</h2>
                      {tableBlocks.length === 0 ? (
                        <p>No active table blocks.</p>
                      ) : (
                        tableBlocks.map((block) => (
                          <article key={block.id}>
                            <strong>Table {block.tableCode}</strong>
                            <p>
                              {formatLocalTime(block.startsAt)} to {formatLocalTime(block.endsAt)} · {block.reason}
                            </p>
                            <button type="button" disabled={busy || blockBusy} onClick={() => clearTableBlock(block)} aria-label={`Clear block on table ${block.tableCode}`}>
                              Clear block
                            </button>
                          </article>
                        ))
                      )}
                    </section>
                    <section aria-labelledby="holds-title" className="hold-list">
                      <h2 id="holds-title">Recent holds</h2>
                      {openHolds.length === 0 ? (
                        <p>No open demo holds.</p>
                      ) : (
                        openHolds.slice(0, 4).map((hold) => (
                          <p key={hold.id}>
                            {formatLocalTime(hold.startsAt)} · {hold.partySize} · {hold.section} · {statusLabel(hold.status)}
                          </p>
                        ))
                      )}
                    </section>
                  </>
                )}
                {showSmsOperationsRail && (
                  <section aria-labelledby="notifications-title">
                    <h2 id="notifications-title">SMS operations</h2>
                    <p>{smsStatusLabel}</p>
                    {notifications.length === 0 ? (
                      <p>No previews yet.</p>
                    ) : (
                      notifications.slice(0, 3).map((n, i) => (
                        <p key={`${n.createdAt}-${i}`}>
                          {n.eventType}: {n.status}
                        </p>
                      ))
                    )}
                  </section>
                )}
              </aside>
            </section>
          </div>
        </section>
      )}
    </main>
  );
}

function profileListFromText(value: string) {
  return Array.from(
    new Set(
      value
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
    )
  ).slice(0, 8);
}

function normalizeDemoMobile(value: string) {
  const digits = value.replace(/\D/g, '');
  if (digits.length >= 10) return digits;
  return '2095550100';
}

function OperatorIcon({ name }: { name: string }) {
  const shared = {
    width: 23,
    height: 23,
    viewBox: '0 0 24 24',
    fill: 'none',
    xmlns: 'http://www.w3.org/2000/svg',
    focusable: false
  };
  if (name === 'book')
    return (
      <svg {...shared}>
        <path d="M6 5.5h8.5A3.5 3.5 0 0 1 18 9v9.5H8.5A2.5 2.5 0 0 1 6 16V5.5Z" stroke="currentColor" strokeWidth="2" />
        <path d="M9 9h5M9 13h6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  if (name === 'floor')
    return (
      <svg {...shared}>
        <rect x="4" y="4" width="16" height="16" rx="3" stroke="currentColor" strokeWidth="2" />
        <path d="M8 9h8M8 15h8M12 5v14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  if (name === 'wait')
    return (
      <svg {...shared}>
        <circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="2" />
        <path d="M12 7v5l3 2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  if (name === 'guest')
    return (
      <svg {...shared}>
        <circle cx="9" cy="9" r="3" stroke="currentColor" strokeWidth="2" />
        <path d="M4.5 19a4.5 4.5 0 0 1 9 0" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        <path d="M16 8.5a2.5 2.5 0 1 1-1 4.8M15.5 16.5a4 4 0 0 1 4 2.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  if (name === 'texts')
    return (
      <svg {...shared}>
        <path d="M5 6.5h14v8.5H9l-4 3.5v-12Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
        <path d="M9 10h6M9 13h4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  if (name === 'reports')
    return (
      <svg {...shared}>
        <path d="M5 19V5h14v14H5Z" stroke="currentColor" strokeWidth="2" />
        <path d="M9 16v-4M12 16V8M15 16v-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  return (
    <svg {...shared}>
      <path d="M6.5 7.5A7.5 7.5 0 1 1 5 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M5 5v4h4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function NotFound() {
  return (
    <main className="booking-page">
      <a href="/">Return home</a>
      <h1>Page not found</h1>
    </main>
  );
}

function noAvailabilityCopy(reason?: string | null) {
  if (reason === 'closed') return 'The synthetic demo service is closed for that date.';
  if (reason === 'outside_demo_window') return 'That date is outside the 30-day demo window.';
  return 'No demo tables are available for that search. Try another time, party size, or seating area.';
}

createRoot(document.getElementById('root')!).render(<App />);
