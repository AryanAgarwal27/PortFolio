import Database from 'better-sqlite3';
import { join } from 'node:path';

// Pinned "today" for the demo. The seed data is generated relative to this date,
// so all relative-time queries (date('now', '-7 days') etc.) must use it instead
// of the real wall clock — otherwise the 30-day demand window drifts off the
// seeded data and diagnose_stockout silently returns zeros. Keep in sync with
// `today` in scripts/seed.ts.
export const DEMO_DATE = '2026-05-23';

let _db: Database.Database | null = null;

export function getDb(): Database.Database {
  if (_db) return _db;
  const dbPath = join(process.cwd(), 'data', 'maya.db');
  // On Vercel, the function filesystem is read-only, so we can't open the
  // DB read-write. `readonly` is enough — the seeded file is fully
  // self-contained (journal mode collapsed to DELETE in scripts/seed.ts).
  _db = new Database(dbPath, { readonly: true, fileMustExist: true });
  return _db;
}

export function ilsAgorotToShekels(agorot: number): string {
  const shekels = agorot / 100;
  if (shekels >= 1_000_000) return `₪${(shekels / 1_000_000).toFixed(1)}M`;
  if (shekels >= 1_000) return `₪${Math.round(shekels / 1_000)}K`;
  return `₪${shekels.toFixed(0)}`;
}

export function formatILS(agorot: number): string {
  return `₪${(agorot / 100).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}
