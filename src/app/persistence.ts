import type { BlockStockSpec, CylinderStockSpec } from '@/data/schemas/stock.schema';
import type { TurretSlot } from '@/data/schemas/tooling.schema';

const DB_NAME = 'cnc-learning-sim';
const STORE_NAME = 'workspace';
const KEY_LATHE = 'latest-lathe-state';
const KEY_MILL3X = 'latest-mill3x-state';
const KEY_MILL5X = 'latest-mill5x-state';

export interface PersistedWorkspaceState {
  readonly gcode: string;
  readonly stock: CylinderStockSpec;
  readonly turretSlots: readonly TurretSlot[];
  readonly turretSide: 'rear' | 'front';
  readonly xProgrammingMode: 'diameter' | 'radius';
  readonly exerciseId?: string;
  readonly updatedAt: number;
}

export interface PersistedMillWorkspaceState {
  readonly gcode: string;
  readonly stock: BlockStockSpec;
  readonly exerciseId?: string;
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

async function putKey<T>(key: string, value: T): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Gracefully ignore storage quota / private browsing errors
  }
}

async function getKey<T>(key: string): Promise<T | null> {
  try {
    const db = await openDb();
    const res = await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return res;
  } catch {
    return null;
  }
}

export async function saveWorkspaceState(state: PersistedWorkspaceState): Promise<void> {
  await putKey(KEY_LATHE, state);
}

export async function loadWorkspaceState(): Promise<PersistedWorkspaceState | null> {
  const raw = await getKey<PersistedWorkspaceState>(KEY_LATHE);
  if (!raw || typeof raw.gcode !== 'string' || raw.gcode.length === 0) return null;
  if (!raw.stock || raw.stock.kind !== 'cylinder') return null;
  return { ...raw, turretSide: 'rear' };
}

export async function saveMillWorkspaceState(
  kind: 'mill-3-axis' | 'mill-5-axis',
  state: PersistedMillWorkspaceState,
): Promise<void> {
  const key = kind === 'mill-5-axis' ? KEY_MILL5X : KEY_MILL3X;
  await putKey(key, state);
}

export async function loadMillWorkspaceState(
  kind: 'mill-3-axis' | 'mill-5-axis',
): Promise<PersistedMillWorkspaceState | null> {
  const key = kind === 'mill-5-axis' ? KEY_MILL5X : KEY_MILL3X;
  const raw = await getKey<PersistedMillWorkspaceState>(key);
  if (!raw || typeof raw.gcode !== 'string' || raw.gcode.length === 0) return null;
  if (!raw.stock || raw.stock.kind !== 'block') return null;
  return raw;
}
