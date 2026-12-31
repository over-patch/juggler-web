import { machines } from '../data/machines.ts';

// One slot shared by the home page and all machine pages. Never store results or undo history.
const key = 'overslot-juggler-input-v1';
export type Draft = {
  machine: string;
  current: string[];
  startGames: string;
  grape: string;
  withGrape: boolean;
};

function isCount(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9,]{0,16}$/.test(value);
}
function isRow(value: unknown): value is string[] {
  return Array.isArray(value) && value.length === 3 && value.every(isCount);
}
function parse(raw: string): Draft | null {
  try {
    const value = JSON.parse(raw);
    // 旧形式の「0Gから」は、非表示の開始値を持っていても0を優先する。
    if (
      value &&
      value.startGames === undefined &&
      isRow(value.start) &&
      typeof value.fromZero === 'boolean'
    ) {
      value.startGames = value.fromZero ? '' : value.start[0];
    }
    if (
      !value ||
      !machines.some((m) => m.slug === value.machine) ||
      !isRow(value.current) ||
      !isCount(value.startGames) ||
      !isCount(value.grape) ||
      typeof value.withGrape !== 'boolean'
    )
      return null;
    return value as Draft;
  } catch {
    return null;
  }
}

let lastSnapshot: string | null = null;
export function loadDraft(machine?: string) {
  const raw = localStorage.getItem(key);
  if (!raw) return null;
  const draft = parse(raw);
  if (!draft || (machine && draft.machine !== machine)) return null;
  lastSnapshot = raw;
  return draft;
}

export function saveDraft(draft: Draft) {
  // Don't persist arbitrary text pasted into a numeric field.
  const numeric = (v: string) => (isCount(v.trim()) ? v.trim() : '');
  const current = draft.current.map(numeric);
  const startGames = numeric(draft.startGames);
  const grape = numeric(draft.grape);
  if (![...current, startGames, grape].some((value) => /[1-9]/.test(value))) {
    removeDraft();
    return;
  }
  const raw = JSON.stringify({ ...draft, current, startGames, grape });
  localStorage.setItem(key, raw);
  lastSnapshot = raw;
}
export function removeDraft() {
  // A reset in an older tab must not delete a more recent entry from a different tab.
  if (lastSnapshot && localStorage.getItem(key) === lastSnapshot) localStorage.removeItem(key);
  lastSnapshot = null;
}
