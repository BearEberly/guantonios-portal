#!/usr/bin/env node

import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const VALID_ROLES = new Set(['employee', 'manager', 'admin']);

export function validateStaffRoster(roster, options = {}) {
  const strict = Boolean(options.strict);
  const checks = [];
  const add = (id, status, message, path) => checks.push({ id, category: 'Staff roster', status, message, ...(path ? { path } : {}) });
  const pass = (id, message, path) => add(id, 'pass', message, path);
  const warn = (id, message, path) => add(id, 'warn', message, path);
  const fail = (id, message, path) => add(id, 'fail', message, path);

  if (!isObject(roster)) {
    fail('roster.object', 'Staff roster must be a JSON object.');
    return finalize(checks, strict);
  }
  const source = text(roster.source);
  if (!source) fail('roster.source', 'Staff roster source is required.', 'source');
  else if (/test|demo|fixture|example|placeholder/i.test(source)) fail('roster.source_placeholder', 'Staff roster source cannot identify test, demo, fixture, or placeholder data.', 'source');
  else pass('roster.source', 'Staff roster source is recorded.', 'source');

  const rows = Array.isArray(roster.staff) ? roster.staff : [];
  if (!rows.length) {
    fail('roster.rows', 'Staff roster must contain a non-empty staff array.', 'staff');
    return finalize(checks, strict);
  }
  pass('roster.rows', `${rows.length} staff roster row${rows.length === 1 ? '' : 's'} recorded.`, 'staff');

  const seen = new Set();
  let activeEmployees = 0;
  let activeManagers = 0;
  let inactiveRows = 0;
  for (const [index, row] of rows.entries()) {
    const path = `staff[${index}]`;
    const email = text(row?.email).toLowerCase();
    const role = text(row?.role).toLowerCase();
    const active = row?.active === true;
    if (!isEmail(email) || isPlaceholder(email)) fail(`roster.row_${index + 1}_email`, 'Each roster row must contain a real staff email shape. The value is never printed.', `${path}.email`);
    if (email && seen.has(email)) fail(`roster.row_${index + 1}_duplicate`, 'Staff email identifiers must be unique.', `${path}.email`);
    if (email) seen.add(email);
    if (!VALID_ROLES.has(role)) fail(`roster.row_${index + 1}_role`, 'Each roster role must be employee, manager, or admin.', `${path}.role`);
    if (active && row?.requireConfirmedEmail !== true) fail(`roster.row_${index + 1}_confirmation`, 'Active staff must require confirmed sign-in.', `${path}.requireConfirmedEmail`);
    if (active && role === 'employee') activeEmployees += 1;
    if (active && (role === 'manager' || role === 'admin')) activeManagers += 1;
    if (!active) inactiveRows += 1;
  }
  if (activeEmployees) pass('roster.active_employee', `${activeEmployees} active employee row${activeEmployees === 1 ? '' : 's'} recorded for iPad service.`, 'staff');
  else fail('roster.active_employee', 'At least one active employee is required for iPad service.', 'staff');
  if (activeManagers) pass('roster.active_manager', `${activeManagers} active manager or admin row${activeManagers === 1 ? '' : 's'} recorded for setup and approvals.`, 'staff');
  else fail('roster.active_manager', 'At least one active manager or admin is required for setup and approvals.', 'staff');
  if (inactiveRows) pass('roster.inactive_control', `${inactiveRows} inactive row${inactiveRows === 1 ? '' : 's'} recorded for revocation testing.`, 'staff');
  else warn('roster.inactive_control', 'Add an inactive account to prove staff revocation before cutover.', 'staff');
  return finalize(checks, strict);
}

export function loadStaffRoster(file) {
  if (!file || !existsSync(file)) throw new Error('Staff roster file not found.');
  return JSON.parse(readFileSync(file, 'utf8'));
}

function finalize(checks, strict) {
  const summary = { pass: 0, warn: 0, fail: 0 };
  for (const check of checks) summary[check.status] += 1;
  return { ok: summary.fail === 0 && (!strict || summary.warn === 0), strict, checkedAt: new Date().toISOString(), summary, checks };
}
function isObject(value) { return Boolean(value && typeof value === 'object' && !Array.isArray(value)); }
function text(value) { return String(value ?? '').trim(); }
function isEmail(value) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value); }
function isPlaceholder(value) { return /example\.|\.invalid$|\.test$|\.local$|placeholder|dummy|teststaff/i.test(value); }

function parseArgs(argv) {
  const parsed = { file: '', strict: false, json: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--strict') parsed.strict = true;
    else if (arg === '--json') parsed.json = true;
    else if (arg === '--file' || arg === '--roster') parsed.file = argv[++index] || '';
    else if (arg === '--help' || arg === '-h') parsed.help = true;
    else if (!parsed.file) parsed.file = arg;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return parsed;
}
function usage() { console.log('Usage: node scripts/staff-roster-check.mjs --file /private/path/staff-roster.json [--strict] [--json]'); }
function printHuman(result) {
  console.log(`Staff roster: ${result.ok ? 'READY' : 'NOT READY'}`);
  console.log(`Summary: ${result.summary.pass} pass, ${result.summary.warn} warn, ${result.summary.fail} fail`);
  for (const check of result.checks) console.log(`${check.status.toUpperCase()} ${check.message}${check.path ? ` (${check.path})` : ''}`);
}

export function runCli(argv = process.argv.slice(2)) {
  let args;
  try { args = parseArgs(argv); } catch (error) { console.error(error.message); usage(); return 1; }
  if (args.help) { usage(); return 0; }
  if (!args.file) { console.error('Pass --file with a private staff roster JSON path.'); usage(); return 1; }
  let result;
  try { result = validateStaffRoster(loadStaffRoster(args.file), { strict: args.strict }); }
  catch (error) { result = finalize([{ id: 'roster.parse', category: 'Staff roster', status: 'fail', message: error.message || String(error) }], args.strict); }
  result.file = args.file;
  if (args.json) console.log(JSON.stringify(result, null, 2)); else printHuman(result);
  return result.ok ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(runCli());
