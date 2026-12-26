import type { CylinderStockSpec } from '@/data/schemas/stock.schema';
import type { TurretSlot } from '@/data/schemas/tooling.schema';

const DB_NAME = 'cnc-learning-sim';
const STORE_NAME = 'workspace';
const KEY_STATE = 'latest-lathe-state';

export interface PersistedWorkspaceState {
  readonly gcode: string;
  readonly stock: CylinderStockSpec;
  readonly turretSlots: readonly TurretSlot[];
  readonly turretSide: 'rear' | 'front';
  readonly xProgrammingMode: 'diameter' | 'radius';
  readonly updatedAt: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveWorkspaceState(state: PersistedWorkspaceState): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(state, KEY_STATE);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Gracefully ignore storage quota / private browsing errors
  }
}

export async function loadWorkspaceState(): Promise<PersistedWorkspaceState | null> {
  try {
    const db = await openDb();
    const res = await new Promise<PersistedWorkspaceState | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(KEY_STATE);
      req.onsuccess = () => resolve((req.result as PersistedWorkspaceState | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return res;
  } catch {
    return null;
  }
}
