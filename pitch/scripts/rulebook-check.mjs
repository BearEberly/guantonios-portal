#!/usr/bin/env node

import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DEFAULT_HOST = 'res.beareberly.com';
const OWNER_KEYS = ['restaurantRuleOwner', 'cutoverOwner', 'supportOwner', 'smsOwner', 'ipadOwner', 'staffTrainingOwner'];
const DISTRIBUTIONS = new Set(['testflight', 'apple_business_manager', 'managed_device', 'enterprise']);

export function validateRulebook(rulebook, options = {}) {
  const expectedHost = String(options.expectedHost || DEFAULT_HOST).trim();
  const strict = Boolean(options.strict);
  const checks = [];
  const add = (id, category, status, message, path) => checks.push({ id, category, status, message, ...(path ? { path } : {}) });
  const pass = (id, category, message, path) => add(id, category, 'pass', message, path);
  const warn = (id, category, message, path) => add(id, category, 'warn', message, path);
  const fail = (id, category, message, path) => add(id, category, 'fail', message, path);

  if (!isObject(rulebook)) {
    fail('root.object', 'Rulebook', 'Rulebook must be a JSON object.');
    return finalize(checks, strict);
  }

  requiredString(rulebook, 'version', 'Rulebook version', 'Rulebook', { pass, fail });
  requiredString(rulebook, 'verifiedAt', 'Verification date', 'Rulebook', { pass, fail });
  requiredString(rulebook, 'restaurant.name', 'Restaurant name', 'Restaurant', { pass, fail });
  const timezone = requiredString(rulebook, 'restaurant.timezone', 'IANA timezone', 'Restaurant', { pass, fail });
  if (timezone && !/^[A-Za-z_]+\/[A-Za-z_]+(?:\/[A-Za-z_]+)?$/.test(timezone)) {
    warn('restaurant.timezone_format', 'Restaurant', 'Timezone should use an IANA value such as America/Los_Angeles.', 'restaurant.timezone');
  }

  for (const key of OWNER_KEYS) requiredString(rulebook, `owners.${key}`, humanize(key), 'Owners', { pass, fail });

  const host = requiredString(rulebook, 'route.host', 'Reservation host', 'Route', { pass, fail });
  const bookingUrl = requiredString(rulebook, 'route.bookingUrl', 'Guest booking URL', 'Route', { pass, fail });
  const staffUrl = requiredString(rulebook, 'route.staffUrl', 'Staff operator URL', 'Route', { pass, fail });
  if (host && host !== expectedHost) fail('route.host_expected', 'Route', `Reservation host must be ${expectedHost}.`, 'route.host');
  if (host && bookingUrl && !validHttpsUrl(bookingUrl, host, '/reservations')) fail('route.booking_url', 'Route', 'Guest booking URL must use the reservation host and /reservations path.', 'route.bookingUrl');
  if (host && staffUrl && !validHttpsUrl(staffUrl, host, '/operator')) fail('route.staff_url', 'Route', 'Staff URL must use the reservation host and /operator path.', 'route.staffUrl');

  validateSeating(rulebook, { pass, warn, fail });
  validateServices(rulebook, { pass, warn, fail });
  validatePolicies(rulebook, { pass, warn, fail });
  validateLaunchAcceptance(rulebook, { pass, fail });
  validatePrivacy(rulebook, { pass, fail });
  validatePlaceholders(rulebook, { fail });

  return finalize(checks, strict);
}

function validateSeating(rulebook, helpers) {
  const { pass, warn, fail } = helpers;
  const areas = Array.isArray(rulebook.seatingAreas) ? rulebook.seatingAreas : [];
  const tables = Array.isArray(rulebook.tables) ? rulebook.tables : [];
  const combinations = Array.isArray(rulebook.combinations) ? rulebook.combinations : [];
  const names = new Set();
  const onlineNames = new Set();
  const tableKeys = new Set();
  let activeOnlineTables = 0;
  let capacity = 0;

  if (!areas.length) fail('seating.areas', 'Seating', 'At least one seating area is required.', 'seatingAreas');
  else pass('seating.areas', 'Seating', `${areas.length} seating area${areas.length === 1 ? '' : 's'} recorded.`, 'seatingAreas');
  areas.forEach((area, index) => {
    const path = `seatingAreas[${index}]`;
    const name = text(area?.name);
    const key = name.toLowerCase();
    if (!name) fail(`seating.area_${index}_name`, 'Seating', 'Every seating area needs a name.', `${path}.name`);
    else if (names.has(key)) fail(`seating.area_${index}_duplicate`, 'Seating', `Duplicate seating area name: ${name}.`, `${path}.name`);
    else names.add(key);
    if (area?.isOnline === true) {
      onlineNames.add(key);
      if (area.smsEnabled !== true) warn(`seating.area_${index}_sms`, 'Seating', `${name || 'Online area'} is not marked SMS-enabled.`, `${path}.smsEnabled`);
    }
  });
  if (!onlineNames.size) fail('seating.online_area', 'Seating', 'At least one seating area must be online and SMS-enabled.', 'seatingAreas');
  else pass('seating.online_area', 'Seating', `${onlineNames.size} online seating area${onlineNames.size === 1 ? '' : 's'} recorded.`, 'seatingAreas');

  if (!tables.length) fail('seating.tables', 'Seating', 'At least one physical table is required.', 'tables');
  else pass('seating.tables', 'Seating', `${tables.length} physical table${tables.length === 1 ? '' : 's'} recorded.`, 'tables');
  tables.forEach((table, index) => {
    const path = `tables[${index}]`;
    const code = text(table?.code);
    const area = text(table?.area);
    const min = integer(table?.minCover);
    const max = integer(table?.maxCover);
    const key = `${area.toLowerCase()}:${code.toLowerCase()}`;
    if (!code) fail(`seating.table_${index}_code`, 'Seating', 'Every table needs a code.', `${path}.code`);
    if (!area || !names.has(area.toLowerCase())) fail(`seating.table_${index}_area`, 'Seating', 'Every table must reference a known seating area.', `${path}.area`);
    if (code && area && tableKeys.has(key)) fail(`seating.table_${index}_duplicate`, 'Seating', `Duplicate table code ${code} in ${area}.`, `${path}.code`);
    if (code && area) tableKeys.add(key);
    if (min === null || min < 1) fail(`seating.table_${index}_min`, 'Seating', 'minCover must be an integer of at least 1.', `${path}.minCover`);
    if (max === null || min === null || max < min) fail(`seating.table_${index}_max`, 'Seating', 'maxCover must be an integer at least minCover.', `${path}.maxCover`);
    if (table.isActive !== true) warn(`seating.table_${index}_active`, 'Seating', `${code || 'Table'} is not active.`, `${path}.isActive`);
    if (table.onlineEnabled !== true) warn(`seating.table_${index}_online`, 'Seating', `${code || 'Table'} is not online-enabled.`, `${path}.onlineEnabled`);
    if (table.isActive === true && table.onlineEnabled === true && max !== null) {
      activeOnlineTables += 1;
      capacity = Math.max(capacity, max);
    }
  });
  if (!activeOnlineTables) fail('seating.online_tables', 'Seating', 'At least one active online table is required.', 'tables');
  else pass('seating.online_tables', 'Seating', `${activeOnlineTables} active online table${activeOnlineTables === 1 ? '' : 's'} recorded.`, 'tables');

  let comboCapacity = 0;
  combinations.forEach((combo, index) => {
    const path = `combinations[${index}]`;
    const name = text(combo?.name);
    const area = text(combo?.area);
    const min = integer(combo?.minPartySize);
    const max = integer(combo?.maxPartySize);
    const members = Array.isArray(combo?.tableCodes) ? combo.tableCodes.map(text).filter(Boolean) : [];
    if (!name) fail(`seating.combo_${index}_name`, 'Seating', 'Every table combination needs a name.', `${path}.name`);
    if (!area || !names.has(area.toLowerCase())) fail(`seating.combo_${index}_area`, 'Seating', 'Every combination must reference a known seating area.', `${path}.area`);
    if (min === null || min < 1) fail(`seating.combo_${index}_min`, 'Seating', 'minPartySize must be an integer of at least 1.', `${path}.minPartySize`);
    if (max === null || min === null || max < min) fail(`seating.combo_${index}_max`, 'Seating', 'maxPartySize must be an integer at least minPartySize.', `${path}.maxPartySize`);
    if (members.length < 2 || new Set(members.map((member) => member.toLowerCase())).size !== members.length) fail(`seating.combo_${index}_members`, 'Seating', 'Every combination must contain at least two distinct table codes.', `${path}.tableCodes`);
    for (const member of members) {
      if (!tableKeys.has(`${area.toLowerCase()}:${member.toLowerCase()}`)) fail(`seating.combo_${index}_member_${safeId(member)}`, 'Seating', 'Combination references a table that is not in the rulebook.', `${path}.tableCodes`);
    }
    if (combo.isActive === true && max !== null) comboCapacity = Math.max(comboCapacity, max);
  });
  if (combinations.length) pass('seating.combinations', 'Seating', `${combinations.length} table combination${combinations.length === 1 ? '' : 's'} recorded.`, 'combinations');
  else warn('seating.combinations', 'Seating', 'No table combinations are recorded. Confirm that this is intentional.', 'combinations');
  const maxParty = integer(rulebook.bookingPolicy?.maxPartySize);
  const covered = Math.max(capacity, comboCapacity);
  if (maxParty !== null && maxParty > covered) fail('seating.capacity', 'Seating', `Maximum party size ${maxParty} exceeds active table coverage ${covered}.`, 'bookingPolicy.maxPartySize');
  else if (maxParty !== null) pass('seating.capacity', 'Seating', `Active inventory covers the maximum party size of ${maxParty}.`, 'bookingPolicy.maxPartySize');
}

function validateServices(rulebook, helpers) {
  const { pass, warn, fail } = helpers;
  const services = Array.isArray(rulebook.serviceTemplates) ? rulebook.serviceTemplates : [];
  if (!services.length) {
    fail('services.templates', 'Services', 'At least one service template is required.', 'serviceTemplates');
    return;
  }
  pass('services.templates', 'Services', `${services.length} service template${services.length === 1 ? '' : 's'} recorded.`, 'serviceTemplates');
  let activeOnline = 0;
  for (const [index, service] of services.entries()) {
    const path = `serviceTemplates[${index}]`;
    const name = text(service?.name) || 'Service';
    const days = Array.isArray(service?.days) ? service.days : [];
    const start = text(service?.startTime);
    const end = text(service?.endTime);
    const min = integer(service?.partyMin);
    const max = integer(service?.partyMax);
    const dining = integer(service?.diningMinutes);
    const cleanup = integer(service?.cleanupMinutes);
    const window = integer(service?.bookingWindowDays ?? rulebook.bookingPolicy?.bookingWindowDays);
    const lead = integer(service?.bookingLeadMinutes ?? rulebook.bookingPolicy?.bookingLeadMinutes);
    if (!text(service?.name)) fail(`services.${index}.name`, 'Services', 'Every service template needs a name.', `${path}.name`);
    if (!days.length) fail(`services.${index}.days`, 'Services', `${name} needs at least one service day.`, `${path}.days`);
    if (!isClock(start) || !isClock(end) || clockMinutes(end) <= clockMinutes(start)) fail(`services.${index}.times`, 'Services', `${name} must have a valid start and end time.`, path);
    if (min === null || min < 1) fail(`services.${index}.party_min`, 'Services', `${name} partyMin must be at least 1.`, `${path}.partyMin`);
    if (max === null || min === null || max < min) fail(`services.${index}.party_max`, 'Services', `${name} partyMax must be at least partyMin.`, `${path}.partyMax`);
    if (dining === null || dining < 15) fail(`services.${index}.dining`, 'Services', `${name} diningMinutes must be at least 15.`, `${path}.diningMinutes`);
    if (cleanup === null || cleanup < 0) fail(`services.${index}.cleanup`, 'Services', `${name} cleanupMinutes must be zero or greater.`, `${path}.cleanupMinutes`);
    if (window === null || window < 1) fail(`services.${index}.window`, 'Services', `${name} bookingWindowDays must be at least 1.`, `${path}.bookingWindowDays`);
    if (lead === null || lead < 0) fail(`services.${index}.lead`, 'Services', `${name} bookingLeadMinutes must be zero or greater.`, `${path}.bookingLeadMinutes`);
    if (service.isActive === true && service.onlineBookingEnabled === true) activeOnline += 1;
    if (service.isActive !== true) warn(`services.${index}.active`, 'Services', `${name} is not active.`, `${path}.isActive`);
    if (service.onlineBookingEnabled !== true) warn(`services.${index}.online`, 'Services', `${name} is not published online.`, `${path}.onlineBookingEnabled`);
  }
  if (!activeOnline) fail('services.active_online', 'Services', 'At least one service must be active and online.', 'serviceTemplates');
  else pass('services.active_online', 'Services', `${activeOnline} active online service${activeOnline === 1 ? '' : 's'} recorded.`, 'serviceTemplates');
}

function validatePolicies(rulebook, helpers) {
  const { pass, warn, fail } = helpers;
  const policy = rulebook.bookingPolicy || {};
  const min = requiredInteger(policy.minPartySize, 1, 'Policies', 'Minimum party size', 'bookingPolicy.minPartySize', helpers);
  const max = requiredInteger(policy.maxPartySize, 1, 'Policies', 'Maximum party size', 'bookingPolicy.maxPartySize', helpers);
  if (min !== null && max !== null && max >= min) pass('policies.party_range', 'Policies', 'Party-size policy has a valid range.', 'bookingPolicy');
  else fail('policies.party_range', 'Policies', 'Maximum party size must be at least the minimum.', 'bookingPolicy');
  requiredInteger(policy.holdMinutes, 2, 'Policies', 'Hold duration', 'bookingPolicy.holdMinutes', helpers);
  requiredInteger(policy.defaultDiningMinutes, 15, 'Policies', 'Default dining duration', 'bookingPolicy.defaultDiningMinutes', helpers);
  requiredInteger(policy.bookingWindowDays, 1, 'Policies', 'Booking window', 'bookingPolicy.bookingWindowDays', helpers);
  requiredInteger(policy.bookingLeadMinutes, 0, 'Policies', 'Booking lead time', 'bookingPolicy.bookingLeadMinutes', helpers);

  requireBoolean(rulebook, 'cancellationPolicy.guestSelfCancelEnabled', true, 'Guest self-cancellation', helpers);
  requireBoolean(rulebook, 'cancellationPolicy.smsCancelEnabled', true, 'SMS cancellation', helpers);
  requireBoolean(rulebook, 'walkInPolicy.enabled', true, 'Walk-ins', helpers);
  const inventory = requiredString(rulebook, 'walkInPolicy.inventorySource', 'Walk-in inventory source', 'Policies', helpers);
  if (inventory && inventory !== 'shared_reservation_inventory') fail('policies.walk_in_inventory', 'Policies', 'Walk-ins must use shared reservation inventory.', 'walkInPolicy.inventorySource');
  const offline = requiredString(rulebook, 'walkInPolicy.offlineWritePolicy', 'Offline write policy', 'Policies', helpers);
  if (offline && offline !== 'read_only_when_stale') fail('policies.offline', 'Policies', 'Stale iPad data must remain read-only.', 'walkInPolicy.offlineWritePolicy');
  requireBoolean(rulebook, 'waitlistPolicy.enabled', true, 'Waitlist', helpers);
  requireBoolean(rulebook, 'waitlistPolicy.tableReadySmsEnabled', true, 'Waitlist table-ready SMS', helpers);
  requiredInteger(rulebook.waitlistPolicy?.defaultQuoteMinutes, 0, 'Policies', 'Default wait quote', 'waitlistPolicy.defaultQuoteMinutes', helpers);
  const ambiguous = requiredString(rulebook, 'cancellationPolicy.ambiguousSmsCancellation', 'Ambiguous SMS cancellation behavior', 'Policies', helpers);
  if (ambiguous && ambiguous !== 'ask_follow_up') fail('policies.ambiguous_cancel', 'Policies', 'Ambiguous SMS cancellation must ask a follow-up question.', 'cancellationPolicy.ambiguousSmsCancellation');

  const sms = rulebook.smsPolicy || {};
  const provider = requiredString(rulebook, 'smsPolicy.provider', 'SMS provider', 'SMS', helpers);
  if (provider && provider !== 'twilio') fail('sms.provider', 'SMS', 'The configured provider must be twilio.', 'smsPolicy.provider');
  for (const key of ['confirmationsEnabled', 'remindersEnabled', 'cancellationRepliesEnabled', 'availabilityLookupEnabled', 'guidedBookingEnabled', 'stopStartHandlingEnabled', 'cancelKeywordForwardedToApp', 'twilioCancelRemovedFromOptOutKeywords']) {
    requireBoolean(rulebook, `smsPolicy.${key}`, true, humanize(key), helpers);
  }
  requireBoolean(rulebook, 'smsPolicy.dryRunAllowedInProduction', false, 'Production SMS dry-run', helpers);

  for (const [key, expected, label] of [
    ['employeeServiceActionsEnabled', true, 'Employee service actions'],
    ['managerConfigurationRequired', true, 'Manager-only configuration'],
    ['managerImportExportRequired', true, 'Manager-only import/export'],
    ['managerSmsOperationsRequired', true, 'Manager-only SMS operations'],
    ['inactiveStaffBlocked', true, 'Inactive staff blocking']
  ]) requireBoolean(rulebook, `staffPermissionPolicy.${key}`, expected, label, helpers);

  requireBoolean(rulebook, 'ipadPolicy.staffSignInRequired', true, 'iPad staff sign-in', helpers);
  requireBoolean(rulebook, 'ipadPolicy.physicalDeviceRehearsalRequired', true, 'Physical iPad rehearsal', helpers);
  const distribution = requiredString(rulebook, 'ipadPolicy.distributionMethod', 'iPad distribution method', 'iPad', helpers);
  if (distribution && !DISTRIBUTIONS.has(distribution)) fail('ipad.distribution', 'iPad', 'Distribution must be testflight, apple_business_manager, managed_device, or enterprise.', 'ipadPolicy.distributionMethod');
  requiredString(rulebook, 'ipadPolicy.oldestSupportedDevice', 'Oldest supported iPad', 'iPad', helpers);
}

function validateLaunchAcceptance(rulebook, helpers) {
  const { fail } = helpers;
  for (const key of ['websiteBookingReachesIpad', 'smsCancellationReopensCapacity', 'textBookingRehearsed', 'importReconciled', 'physicalIpadRehearsed', 'rollbackProcedureAccepted', 'first72HourOwnerAssigned']) {
    requireBoolean(rulebook, `launchAcceptance.${key}`, true, humanize(key), helpers);
  }
}

function validatePrivacy(rulebook, helpers) {
  const { pass, fail } = helpers;
  const contactPaths = collectStrings(rulebook).filter(({ value }) => looksLikeEmail(value) || looksLikePhone(value)).map(({ path }) => path);
  if (contactPaths.length) fail('privacy.contact_data', 'Privacy', 'Rulebook contains email or phone-shaped data. Keep staff and guest contact data in approved private systems.', contactPaths.join(', '));
  else pass('privacy.contact_data', 'Privacy', 'No email or phone-shaped values found in the rulebook.', 'rulebook');
}

function validatePlaceholders(rulebook, helpers) {
  const { fail } = helpers;
  const placeholders = collectStrings(rulebook).filter(({ value }) => /example\.invalid|replace with|todo|synthetic|demo data|placeholder/i.test(value));
  for (const item of placeholders) fail(`placeholder.${safeId(item.path)}`, 'Readiness', 'Placeholder or demo wording is not allowed in a production rulebook.', item.path);
}

function requireBoolean(root, path, expected, label, helpers) {
  const value = getPath(root, path);
  if (value === expected) helpers.pass(`boolean.${safeId(path)}`, 'Policies', `${label} is ${expected ? 'enabled' : 'disabled'}.`, path);
  else helpers.fail(`boolean.${safeId(path)}`, 'Policies', `${label} must be ${expected ? 'enabled' : 'disabled'}.`, path);
}

function requiredString(root, path, label, category, helpers) {
  const value = text(getPath(root, path));
  if (value) helpers.pass(`string.${safeId(path)}`, category, `${label} is recorded.`, path);
  else helpers.fail(`string.${safeId(path)}`, category, `${label} is required.`, path);
  return value;
}

function requiredInteger(value, minimum, category, label, path, helpers) {
  const number = integer(value);
  if (number !== null && number >= minimum) helpers.pass(`integer.${safeId(path)}`, category, `${label} is recorded.`, path);
  else helpers.fail(`integer.${safeId(path)}`, category, `${label} must be an integer of at least ${minimum}.`, path);
  return number;
}

function finalize(checks, strict) {
  const summary = { pass: 0, warn: 0, fail: 0 };
  for (const check of checks) summary[check.status] += 1;
  return { ok: summary.fail === 0 && (!strict || summary.warn === 0), strict, checkedAt: new Date().toISOString(), summary, checks };
}

export function loadRulebook(file) {
  if (!existsSync(file)) throw new Error(`Rulebook file not found: ${file}`);
  return JSON.parse(readFileSync(file, 'utf8'));
}

function collectStrings(value, path = 'rulebook', result = []) {
  if (typeof value === 'string') return result.concat({ path, value });
  if (Array.isArray(value)) return value.reduce((all, item, index) => collectStrings(item, `${path}[${index}]`, all), result);
  if (value && typeof value === 'object') return Object.entries(value).reduce((all, [key, item]) => collectStrings(item, `${path}.${key}`, all), result);
  return result;
}

function getPath(root, path) {
  return String(path).split('.').reduce((value, key) => value && typeof value === 'object' ? value[key] : undefined, root);
}

function isObject(value) { return Boolean(value && typeof value === 'object' && !Array.isArray(value)); }
function text(value) { return String(value ?? '').trim(); }
function integer(value) { return Number.isInteger(value) ? value : null; }
function isClock(value) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(value); }
function clockMinutes(value) { return Number(value.slice(0, 2)) * 60 + Number(value.slice(3)); }
function validHttpsUrl(value, host, pathPrefix) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === host && url.pathname.startsWith(pathPrefix);
  } catch { return false; }
}
function looksLikeEmail(value) { return /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(value); }
function looksLikePhone(value) { const digits = value.replace(/\D/g, ''); return digits.length >= 10 && /(?:\+?1[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}/.test(value); }
function safeId(value) { return String(value).replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '').toLowerCase() || 'value'; }
function humanize(value) { return String(value).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').replace(/^./, (character) => character.toUpperCase()); }

function parseArgs(argv) {
  const parsed = { file: '', strict: false, json: false, expectedHost: DEFAULT_HOST };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--strict') parsed.strict = true;
    else if (arg === '--json') parsed.json = true;
    else if (arg === '--file') parsed.file = argv[++index] || '';
    else if (arg === '--expect-host') parsed.expectedHost = argv[++index] || DEFAULT_HOST;
    else if (arg === '--help' || arg === '-h') parsed.help = true;
    else if (!parsed.file) parsed.file = arg;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return parsed;
}

function usage() { console.log('Usage: node scripts/rulebook-check.mjs --file path/to/private-rulebook.json [--strict] [--json] [--expect-host res.beareberly.com]'); }
function printHuman(result) {
  console.log(`Reservation rulebook: ${result.ok ? 'READY' : 'NOT READY'}`);
  console.log(`Summary: ${result.summary.pass} pass, ${result.summary.warn} warn, ${result.summary.fail} fail`);
  for (const check of result.checks) console.log(`${check.status.toUpperCase()} [${check.category}] ${check.message}${check.path ? ` (${check.path})` : ''}`);
}

export function runCli(argv = process.argv.slice(2)) {
  let args;
  try { args = parseArgs(argv); } catch (error) { console.error(error.message); usage(); return 1; }
  if (args.help) { usage(); return 0; }
  if (!args.file) { console.error('Pass --file with a private rulebook JSON path.'); usage(); return 1; }
  let result;
  try { result = validateRulebook(loadRulebook(args.file), { strict: args.strict, expectedHost: args.expectedHost }); }
  catch (error) { result = finalize([{ id: 'rulebook.parse', category: 'Rulebook', status: 'fail', message: String(error.message || error) }], args.strict); }
  result.file = args.file;
  result.expectedHost = args.expectedHost;
  if (args.json) console.log(JSON.stringify(result, null, 2)); else printHuman(result);
  return result.ok ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(runCli());
