import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

const migrationPath = new URL('../supabase/migrations/20261215000000_reservation_production_baseline.sql', import.meta.url);

describe('production reservation migration contract', () => {
  it('is configuration-free and does not seed live data', async () => {
    const sql = await readFile(migrationPath, 'utf8');
    expect(sql).toContain('create schema if not exists reservation');
    expect(sql).toContain('create table if not exists reservation.venues');
    expect(sql).toContain('create table if not exists reservation.service_instances');
    expect(sql).toContain('create table if not exists reservation.reservations');
    expect(sql).toContain('create table if not exists reservation.allocations');
    expect(sql).toContain('create table if not exists reservation.notification_outbox');
    expect(sql).toContain('exclude using gist');
    expect(sql).toContain('reservation_allocations_no_active_overlap');
    expect(sql).toContain('alter table reservation.reservations enable row level security');
    expect(sql).toContain('revoke all on all tables in schema reservation from public, anon, authenticated');
    const executableSql = sql.replace(/--[^\n]*/g, '');
    expect(executableSql).not.toMatch(/\binsert\s+into\b/i);
  });

  it('requires replay-safe and notification boundaries', async () => {
    const sql = await readFile(migrationPath, 'utf8');
    expect(sql).toContain('reservation.idempotency_commands');
    expect(sql).toContain('unique (venue_id, idempotency_key)');
    expect(sql).toContain("status in ('PENDING', 'PROCESSING', 'SENT', 'DELIVERED', 'FAILED', 'CANCELLED')");
    expect(sql).toContain('grant select, insert, update, delete on all tables in schema reservation to service_role');
  });
});
