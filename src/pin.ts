/**
 * Pinned page: the 📌 in the header of a viewing page. When the app starts fresh (not when it comes back from the
 * background) and a page is pinned, it opens on that page (Back goes to Home); else on Home. One pin at a time,
 * saved in meta `pinned_page` on this phone only (not in the backup). A pin whose book / wallet / group… was
 * deleted is cleared and Home opens.
 */
import { getMeta, setMeta, getBook, getPettyWallet } from './db/repo';
import { getParty } from './db/parties';
import { getKankPerson } from './db/kanks';
import { getGroup } from './db/dutch';
import { getTaskGroup } from './db/tasks';
import type { RootStackParamList } from './navigation/types';

export interface Pin {
  /** Stack route; 'Tabs' with params { screen } for a tab page (Bank, Managers). */
  name: keyof RootStackParamList;
  params?: any;
}

const KEY = 'pinned_page';

/** Pages that can be pinned (viewing pages; never forms). */
export const PINNABLE = new Set<string>([
  'Books',
  'PettyList',
  'Book',
  'Petty',
  'Months',
  'MonthBooks',
  'Charts',
  'Logs',
  'Reminders',
  'Kanks',
  'KankPerson',
  'KankExtras',
  'GoDutch',
  'DutchGroup',
  'Parties',
  'Party',
  'Tasks',
  'TaskGroup',
]);
/** Tab pages that can be pinned (Home is where the app opens anyway). */
export const PINNABLE_TABS = new Set<string>(['Managers', 'Bank']);

export const samePin = (a: Pin | null | undefined, b: Pin | null | undefined) =>
  !!a && !!b && a.name === b.name && JSON.stringify(a.params ?? {}) === JSON.stringify(b.params ?? {});

export async function getPin(): Promise<Pin | null> {
  const raw = await getMeta(KEY);
  if (!raw) return null;
  try {
    const p = JSON.parse(raw);
    return p && typeof p.name === 'string' ? (p as Pin) : null;
  } catch {
    return null;
  }
}

export async function setPin(p: Pin | null): Promise<void> {
  await setMeta(KEY, p ? JSON.stringify({ name: p.name, params: p.params ?? undefined }) : '');
}

/** A name for the pinned page (Settings), or null if what it shows is gone. */
export async function pinLabel(p: Pin): Promise<string | null> {
  const id = p.params?.id as string | undefined;
  switch (p.name) {
    case 'Tabs':
      return p.params?.screen === 'Bank' ? 'Bank account' : p.params?.screen ?? 'Home';
    case 'Book':
      return (await getBook(id!))?.name ?? null;
    case 'Petty':
      return (await getPettyWallet(id!))?.name ?? null;
    case 'Party':
      return (await getParty(p.params?.kind, id!))?.name ?? null;
    case 'KankPerson':
      return (await getKankPerson(id!))?.person.name ?? null;
    case 'KankExtras':
      return (await getKankPerson(p.params?.personId))?.person.name ? 'Extra payments' : null;
    case 'DutchGroup':
      return (await getGroup(id!))?.name ?? null;
    case 'TaskGroup':
      return (await getTaskGroup(id!))?.name ?? null;
    case 'PettyList':
      return 'Wallets';
    case 'Kanks':
      return 'Dues';
    case 'GoDutch':
      return 'Go Dutch';
    case 'Parties':
      return p.params?.kind === 'firm' ? 'Firms' : 'People';
    case 'MonthBooks':
      return `Month ${p.params?.ym ?? ''}`.trim();
    case 'Logs':
      return p.params?.kanks ? 'Dues log' : p.params?.dutch ? 'Go Dutch log' : 'Logs';
    default:
      return String(p.name);
  }
}

/** The pin to open at start, checked; a pin to something deleted is cleared. */
export async function startPin(): Promise<Pin | null> {
  const p = await getPin();
  if (!p) return null;
  const ok = (p.name === 'Tabs' ? PINNABLE_TABS.has(p.params?.screen) : PINNABLE.has(p.name)) && (await pinLabel(p).catch(() => null));
  if (!ok) {
    await setPin(null);
    return null;
  }
  return p;
}
