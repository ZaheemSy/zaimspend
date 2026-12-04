import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { Category, EntryType, getCurrency, getMeta, listCategories, listSubcategories, setMeta, Subcategory } from '../db/repo';
import { updateWidget } from '../widget/updateWidget';
import { syncReminderAlarms } from '../reminders/alarms';

interface AppState {
  /** Bumped after every data change; screens re-query when it changes. */
  rev: number;
  currency: string;
  categories: Category[];
  subcategories: Subcategory[];
  /** true = bank balance always visible (lock open). false = hidden until "show once". */
  bankAlwaysVisible: boolean;
  reload: () => Promise<void>;
  setBankAlwaysVisible: (v: boolean) => Promise<void>;
}

export const useStore = create<AppState>(set => ({
  rev: 0,
  currency: 'AED',
  categories: [],
  subcategories: [],
  bankAlwaysVisible: false,
  reload: async () => {
    const [currency, categories, subcategories, vis] = await Promise.all([
      getCurrency(),
      listCategories(),
      listSubcategories(),
      getMeta('bank_always_visible'),
    ]);
    set(s => ({ currency, categories, subcategories, bankAlwaysVisible: vis === '1', rev: s.rev + 1 }));
  },
  setBankAlwaysVisible: async v => {
    set({ bankAlwaysVisible: v });
    await setMeta('bank_always_visible', v ? '1' : '0');
  },
}));

/** Call after any write. Refreshes app state everywhere (app + quick-add popup) and the home-screen widget. */
export async function dataChanged(): Promise<void> {
  await useStore.getState().reload();
  updateWidget().catch(e => console.warn('widget update failed', e));
  syncReminderAlarms().catch(e => console.warn('reminder alarms failed', e));
}

/** Runs an async query and re-runs it whenever data changes (or deps change). */
export function useLiveQuery<T>(fn: () => Promise<T>, deps: any[] = []): T | undefined {
  const rev = useStore(s => s.rev);
  const [value, setValue] = useState<T>();
  useEffect(() => {
    let alive = true;
    fn()
      .then(v => alive && setValue(v))
      .catch(e => console.warn('query failed', e));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rev, ...deps]);
  return value;
}

/** Categories a user can pick for a cash in / cash out (system ones like "Perse" are excluded). */
export function usePickableCategories(type: EntryType): Category[] {
  const all = useStore(s => s.categories);
  return all.filter(c => !c.hidden && !c.isSystem && c.kind === type);
}
