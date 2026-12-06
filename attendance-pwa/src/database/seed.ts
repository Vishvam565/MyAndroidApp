import { db } from './db';

/**
 * Ensures the IndexedDB connection opens cleanly on startup.
 * Placeholder for optional first-run seed logic in later milestones.
 */
export async function ensureDatabaseInitialized(): Promise<void> {
  if (!db.isOpen()) {
    await db.open();
  }
}
