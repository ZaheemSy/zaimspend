import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from './AppText';
import { Book, byRecent, listBooks } from '../db/repo';
import { useLiveQuery } from '../store/useStore';
import { Chip, matches, SearchBar } from './ui';
import { Icon } from './Icon';
import { colors, radius } from '../theme';

/**
 * Pick a book: the 10 most recently used as pills (most recent first), plus "All books" with a search.
 * Nothing is picked until the user picks.
 */
export function BookPicker({ value, onChange }: { value: string | null; onChange: (id: string) => void }) {
  const books = useLiveQuery(() => listBooks());
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  if (!books) return null;

  const recent = byRecent(books).slice(0, 10);
  const picked = books.find(b => b.id === value) ?? null;
  const pickedHidden = picked && !recent.some(b => b.id === picked.id);
  const shown = books.filter(b => matches(b.name, q)).sort((a, b) => a.name.localeCompare(b.name));
  const pick = (b: Book) => {
    onChange(b.id);
    setOpen(false);
    setQ('');
  };

  return (
    <View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {pickedHidden ? <Chip label={picked.name} icon="book-open" selected onPress={() => {}} /> : null}
        {recent.map(b => (
          <Chip key={b.id} label={b.name} icon="book-open" selected={value === b.id} onPress={() => pick(b)} />
        ))}
      </ScrollView>

      <Pressable onPress={() => setOpen(o => !o)} style={[s.dropdown, open && s.dropdownOpen]}>
        <Icon name="book-open" size={17} color={picked ? colors.primary : colors.sub} />
        <Text style={[s.dropdownText, picked && { color: colors.text }]} numberOfLines={1}>
          {picked ? picked.name : `All books (${books.length})`}
        </Text>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.sub} />
      </Pressable>

      {open ? (
        <View style={s.list}>
          <SearchBar value={q} onChange={setQ} placeholder="Search books" style={{ marginBottom: 6 }} />
          <ScrollView style={{ maxHeight: 240 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
            {shown.length === 0 ? <Text style={s.none}>No book matches "{q.trim()}"</Text> : null}
            {shown.map(b => {
              const on = b.id === value;
              return (
                <Pressable key={b.id} onPress={() => pick(b)} style={({ pressed }) => [s.row, pressed && { opacity: 0.7 }]}>
                  <Icon name="book-open" size={17} color={on ? colors.primary : colors.sub} />
                  <Text style={[s.rowText, on && { color: colors.primary }]} numberOfLines={1}>
                    {b.name}
                  </Text>
                  {on ? <Icon name="check" size={18} color={colors.primary} /> : null}
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  dropdown: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 4,
  },
  dropdownOpen: { borderColor: colors.primary },
  dropdownText: { flex: 1, marginLeft: 8, fontSize: 14, fontWeight: '600', color: colors.sub },
  list: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: 8, marginTop: 6 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 11, paddingHorizontal: 6 },
  rowText: { flex: 1, marginLeft: 10, fontSize: 15, fontWeight: '600', color: colors.text },
  none: { color: colors.sub, padding: 8 },
});
