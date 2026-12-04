import React, { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Chip, styles as ui } from './ui';
import { Icon, CATEGORY_ICON_KEYS } from './Icon';
import { addCategory, addSubcategory, EntryType } from '../db/repo';
import { dataChanged, usePickableCategories, useStore } from '../store/useStore';
import { colors, CATEGORY_COLORS } from '../theme';
import { PETTY_CATEGORY_ID } from '../db/database';

/** Horizontal strip of icons to choose from. */
export function IconPicker({ value, onChange, color }: { value: string; onChange: (k: string) => void; color: string }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginVertical: 8 }}>
      {CATEGORY_ICON_KEYS.map(k => {
        const on = k === value;
        return (
          <Pressable
            key={k}
            onPress={() => onChange(k)}
            style={{
              width: 40,
              height: 40,
              borderRadius: 12,
              marginRight: 8,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: on ? color : colors.bg,
            }}>
            <Icon name={k} size={19} color={on ? '#FFFFFF' : colors.sub} />
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/**
 * Category chips for a cash in or cash out + "None" + "New" (creates a custom category inline).
 * value === null means "None".
 */
const PINNED_OUT = ['cat_food', 'cat_transport', 'cat_fuel'];

export function CategoryPicker({
  type,
  value,
  onChange,
  walletOption,
}: {
  type: EntryType;
  value: string | null;
  onChange: (id: string | null) => void;
  /** Book cash out: also offer "Wallet" (money moved into the book's own wallet). */
  walletOption?: boolean;
}) {
  const categories = usePickableCategories(type);
  const [more, setMore] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('tag');
  const [color] = useState(() => CATEGORY_COLORS[Math.floor(Math.random() * CATEGORY_COLORS.length)]);
  const [error, setError] = useState<string | null>(null);

  // Always shown: Food, Transport, Fuel for cash out (the first three for cash in), plus the picked one.
  // Everything else is under "More".
  const pinnedIds = type === 'out' ? PINNED_OUT : categories.slice(0, 3).map(c => c.id);
  const main = categories.filter(c => pinnedIds.includes(c.id) || c.id === value);
  const rest = categories.filter(c => !main.includes(c));
  const chip = (c: (typeof categories)[number]) => (
    <Chip key={c.id} label={c.name} icon={c.icon} color={c.color} selected={value === c.id} onPress={() => onChange(c.id)} />
  );

  const create = async () => {
    if (!name.trim()) {
      setError('Type a name');
      return;
    }
    try {
      const cat = await addCategory({ name, icon, color, kind: type });
      await dataChanged();
      onChange(cat.id);
      setAdding(false);
      setName('');
      setIcon('tag');
      setError(null);
    } catch (e: any) {
      setError(e?.message ?? 'Could not add category');
    }
  };

  return (
    <View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        <Chip label="None" icon="circle-help" selected={value === null} onPress={() => onChange(null)} color={colors.sub} />
        {walletOption ? (
          <Chip
            label="Wallet"
            icon="wallet"
            color={colors.warn}
            selected={value === PETTY_CATEGORY_ID}
            onPress={() => onChange(PETTY_CATEGORY_ID)}
          />
        ) : null}
        {main.map(chip)}
        {rest.length ? (
          <Chip
            label={more ? 'Less' : `More (${rest.length})`}
            icon={more ? 'chevron-up' : 'chevron-down'}
            selected={false}
            onPress={() => setMore(m => !m)}
            color={colors.sub}
          />
        ) : (
          <Chip label="New" icon="plus" dashed onPress={() => setAdding(a => !a)} />
        )}
      </View>
      {more && rest.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', backgroundColor: colors.bg, borderRadius: 14, padding: 8, marginTop: 2 }}>
          {rest.map(chip)}
          <Chip label="New" icon="plus" dashed onPress={() => setAdding(a => !a)} />
        </View>
      ) : null}

      {adding ? (
        <View style={{ marginTop: 4 }}>
          <IconPicker value={icon} onChange={setIcon} color={color} />
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder={type === 'in' ? 'New cash in category' : 'New cash out category'}
              placeholderTextColor={colors.faint}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={create}
              style={[ui.input, { flex: 1, marginRight: 8 }]}
            />
            <Text onPress={create} style={{ color: colors.primary, fontWeight: '700', fontSize: 16, padding: 8 }}>
              Add
            </Text>
          </View>
        </View>
      ) : null}
      {error ? <Text style={{ color: colors.danger, marginTop: 4 }}>{error}</Text> : null}
    </View>
  );
}

/** Optional sub-category chips for the chosen category, with "New" to add one inline. */
export function SubcategoryPicker({
  categoryId,
  value,
  onChange,
}: {
  categoryId: string;
  value: string | null;
  onChange: (id: string | null) => void;
}) {
  const all = useStore(s => s.subcategories);
  const category = useStore(s => s.categories.find(c => c.id === categoryId));
  const subs = all.filter(x => x.categoryId === categoryId);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const color = category?.color ?? colors.primary;

  const create = async () => {
    try {
      const sub = await addSubcategory(categoryId, name);
      await dataChanged();
      onChange(sub.id);
      setAdding(false);
      setName('');
      setError(null);
    } catch (e: any) {
      setError(e?.message ?? 'Could not add');
    }
  };

  return (
    <View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {subs.length ? <Chip label="None" selected={value === null} onPress={() => onChange(null)} color={colors.sub} /> : null}
        {subs.map(x => (
          <Chip key={x.id} label={x.name} color={color} selected={value === x.id} onPress={() => onChange(x.id)} />
        ))}
        <Chip label={subs.length ? 'New' : `Add a ${category?.name ?? ''} sub-category`} icon="plus" dashed onPress={() => setAdding(a => !a)} />
      </View>
      {adding ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 2 }}>
          <TextInput
            value={name}
            onChangeText={t => {
              setName(t);
              setError(null);
            }}
            placeholder="e.g. Restaurant"
            placeholderTextColor={colors.faint}
            autoFocus
            returnKeyType="done"
            onSubmitEditing={create}
            style={[ui.input, { flex: 1, marginRight: 8 }]}
          />
          <Text onPress={create} style={{ color: colors.primary, fontWeight: '700', fontSize: 16, padding: 8 }}>
            Add
          </Text>
        </View>
      ) : null}
      {error ? <Text style={{ color: colors.danger, marginTop: 4 }}>{error}</Text> : null}
    </View>
  );
}
