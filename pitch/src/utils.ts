export function makeIdempotencyKey(prefix: string) {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const value = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${Date.now().toString(36)}_${value}`;
}

export function formatLocalDate(value: string | Date) {
  const date = typeof value === 'string' ? new Date(value) : value;
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'America/Los_Angeles'
  }).format(date);
}

export function formatLocalTime(value: string | Date) {
  const date = typeof value === 'string' ? new Date(value) : value;
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'America/Los_Angeles'
  }).format(date);
}

export function localDateKey(value: string | Date, timeZone = 'America/Los_Angeles') {
  const date = typeof value === 'string' ? new Date(value) : value;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function localTimeKey(value: string | Date, timeZone = 'America/Los_Angeles') {
  const date = typeof value === 'string' ? new Date(value) : value;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return `${values.hour}:${values.minute}`;
}

export function venueInstantIso(dateKey: string, timeKey: string, timeZone = 'America/Los_Angeles') {
  const [year, month, day] = dateKey.split('-').map(Number);
  const [hour, minute] = timeKey.split(':').map(Number);
  const localAsUtc = Date.UTC(year, month - 1, day, hour, minute, 0);
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortOffset' }).formatToParts(new Date(localAsUtc));
  const zone = parts.find((part) => part.type === 'timeZoneName')?.value || 'GMT';
  const match = zone.match(/^GMT([+-])(\d{1,2})(?::(\d{2}))?$/);
  const offsetMinutes = match ? (Number(match[2]) * 60 + Number(match[3] || 0)) * (match[1] === '-' ? -1 : 1) : 0;
  return new Date(localAsUtc - offsetMinutes * 60_000).toISOString();
}

export function isoDateInLosAngeles(offsetDays = 0) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  const now = new Date();
  now.setUTCDate(now.getUTCDate() + offsetDays);
  return formatter.format(now);
}

export function nextBookableDate() {
  for (let i = 0; i < 14; i += 1) {
    const iso = isoDateInLosAngeles(i);
    const dow = new Date(`${iso}T12:00:00-07:00`).getUTCDay();
    if (dow >= 2 && dow <= 6) return iso;
  }
  return isoDateInLosAngeles(1);
}

export function statusLabel(status: string) {
  if (status === 'no_show') return 'No-show';
  return status.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
}
