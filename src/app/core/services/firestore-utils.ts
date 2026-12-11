import { DocumentReference, DocumentSnapshot, getDoc, getDocFromCache, Timestamp } from '@angular/fire/firestore';

/** Converts a Firestore Timestamp (or an already converted number) to millis. */
export function toMillis(value: unknown): number | undefined {
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === 'number') return value;
  return undefined;
}

/**
 * Reads one document. Online it asks the server (falling back to the cache on error);
 * offline it goes straight to the local cache instead of waiting for the network timeout.
 */
export async function readDoc<T>(ref: DocumentReference<T>): Promise<DocumentSnapshot<T> | null> {
  if (!navigator.onLine) {
    try {
      return await getDocFromCache(ref);
    } catch {
      return null;
    }
  }
  try {
    return await getDoc(ref);
  } catch (error) {
    try {
      return await getDocFromCache(ref);
    } catch {
      throw error;
    }
  }
}

/**
 * Firestore write promises only resolve once the server acknowledges them, which never
 * happens while offline. The local cache (and every query on it) is updated immediately,
 * so callers update their state right away and only hear back if the server rejects it.
 */
export function commitInBackground(write: Promise<unknown>, onError: (error: unknown) => void): void {
  write.catch(onError);
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
