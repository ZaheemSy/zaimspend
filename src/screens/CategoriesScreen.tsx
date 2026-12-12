import React, { useState } from 'react';
import { Alert, Pressable, StyleSheet, Switch, TextInput, View } from 'react-native';
import { Text } from '../components/AppText';
import {
  addCategory,
  addSubcategory,
  Category,
  deleteCategory,
  deleteSubcategory,
  EntryType,
  renameSubcategory,
  Subcategory,
  updateCategory,
} from '../db/repo';
import { dataChanged, useStore } from '../store/useStore';
import { Button, Card, Chip, Empty, matches, Screen, SearchBar, SectionTitle, styles as ui } from '../components/ui';
import { Icon } from '../components/Icon';
import { IconPicker } from '../components/CategoryPicker';
import { CATEGORY_COLORS, colors } from '../theme';

export function CategoriesScreen() {
  const categories = useStore(s => s.categories).filter(c => !c.isSystem);
  const allSubs = useStore(s => s.subcategories);
  const [q, setQ] = useState('');
  const searching = !!q.trim();
  /** A category matches by its own name or by one of its sub-categories. */
  const hit = (c: Category) => matches(c.name, q) || allSubs.some(x => x.categoryId === c.id && matches(x.name, q));
  const [kind, setKind] = useState<EntryType>('out');
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('tag');
  const [color, setColor] = useState(CATEGORY_COLORS[0]);
  const [error, setError] = useState<string | null>(null);

  const add = async () => {
    try {
      await addCategory({ name, icon, color, kind });
      await dataChanged();
      setName('');
      setIcon('tag');
      setError(null);
    } catch (e: any) {
      setError(e?.message ?? 'Could not add');
    }
  };

  const shown = categories.filter(c => c.kind === kind);
  const found = (k: EntryType) => categories.filter(c => c.kind === k && hit(c));

  return (
    <Screen>
      <View style={{ flexDirection: 'row', marginBottom: 6 }}>
        <Chip label="Cash out" icon="arrow-up-right" color={colors.cashOut} selected={kind === 'out'} onPress={() => setKind('out')} />
        <Chip label="Cash in" icon="arrow-down-left" color={colors.cashIn} selected={kind === 'in'} onPress={() => setKind('in')} />
      </View>

      <Card>
        <Text style={ui.label}>New {kind === 'in' ? 'cash in' : 'cash out'} category</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={[s.swatch, { backgroundColor: color + '22' }]}>
            <Icon name={icon} size={20} color={color} />
          </View>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder={kind === 'in' ? 'e.g. Commission, Rent received' : 'e.g. Coffee, Laundry'}
            placeholderTextColor={colors.faint}
            style={[ui.input, { flex: 1 }]}
          />
        </View>
        <IconPicker value={icon} onChange={setIcon} color={color} />
        <ColorRow value={color} onChange={setColor} />
        {error ? <Text style={{ color: colors.danger, marginBottom: 8 }}>{error}</Text> : null}
        <Button title="Add category" icon="plus" onPress={add} disabled={!name.trim()} />
      </Card>

      <SearchBar value={q} onChange={setQ} placeholder="Search categories and sub-categories" style={{ marginTop: 16, marginBottom: 0 }} />
      {searching ? (
        <>
          {(['out', 'in'] as EntryType[]).map(k =>
            found(k).length ? (
              <View key={k}>
                <SectionTitle>{k === 'in' ? 'Cash in' : 'Cash out'}</SectionTitle>
                <View style={{ borderRadius: 14, overflow: 'hidden' }}>
                  {found(k).map(c => (
                    <CategoryItem key={c.id} c={c} />
                  ))}
                </View>
              </View>
            ) : null,
          )}
          {!found('out').length && !found('in').length ? (
            <Card style={{ marginTop: 12 }}>
              <Empty icon="search" title="No category found" text={`Nothing matches "${q.trim()}".`} />
            </Card>
          ) : null}
        </>
      ) : (
        <>
          <SectionTitle>{kind === 'in' ? 'Cash in categories' : 'Cash out categories'}</SectionTitle>
          <View style={{ borderRadius: 14, overflow: 'hidden' }}>
            {shown.map(c => (
              <CategoryItem key={c.id} c={c} />
            ))}
          </View>
        </>
      )}
      <Text style={{ color: colors.faint, marginTop: 10, fontSize: 12 }}>
        Tap a category to edit it or add sub-categories (e.g. Food › Restaurant). Hidden categories keep their history
        but do not show when adding entries. Deleting a custom category makes its entries uncategorized.
      </Text>
    </Screen>
  );
}

function ColorRow({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 12 }}>
      {CATEGORY_COLORS.map(c => (
        <Pressable
          key={c}
          onPress={() => onChange(c)}
          style={[s.dot, { backgroundColor: c }, value === c && { borderColor: colors.text, borderWidth: 3 }]}
        />
      ))}
    </View>
  );
}

function CategoryItem({ c }: { c: Category }) {
  const subs = useStore(st => st.subcategories).filter(x => x.categoryId === c.id);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(c.name);
  const [icon, setIcon] = useState(c.icon);
  const [color, setColor] = useState(c.color);

  const save = async () => {
    if (!name.trim()) return;
    await updateCategory(c.id, { name, icon, color });
    await dataChanged();
    setEditing(false);
  };

  const toggleHidden = async (visible: boolean) => {
    await updateCategory(c.id, { hidden: !visible });
    await dataChanged();
  };

  const remove = () => {
    Alert.alert(`Delete "${c.name}"?`, 'Its entries will become uncategorized.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteCategory(c.id);
          await dataChanged();
        },
      },
    ]);
  };

  if (editing) {
    return (
      <View style={[ui.row, { flexDirection: 'column', alignItems: 'stretch' }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={[s.swatch, { backgroundColor: color + '22' }]}>
            <Icon name={icon} size={20} color={color} />
          </View>
          <TextInput value={name} onChangeText={setName} style={[ui.input, { flex: 1 }]} />
        </View>
        <IconPicker value={icon} onChange={setIcon} color={color} />
        <ColorRow value={color} onChange={setColor} />
        <SubcategoryEditor category={c} subs={subs} color={color} />
        <View style={{ flexDirection: 'row' }}>
          {!c.isDefault ? <Button title="Delete" kind="danger" onPress={remove} style={{ flex: 1, marginRight: 8 }} /> : null}
          <Button title="Cancel" kind="ghost" onPress={() => setEditing(false)} style={{ flex: 1, marginRight: 8 }} />
          <Button title="Save" onPress={save} style={{ flex: 1 }} />
        </View>
      </View>
    );
  }

  return (
    <Pressable onPress={() => setEditing(true)} style={ui.row}>
      <View style={[s.swatch, { backgroundColor: c.color + '22' }]}>
        <Icon name={c.icon} size={20} color={c.color} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[ui.rowTitle, c.hidden && { color: colors.faint }]}>{c.name}</Text>
        <Text style={ui.rowSub} numberOfLines={1}>
          {subs.length ? subs.map(x => x.name).join(', ') : `${c.isDefault ? 'Default' : 'Custom'}  ·  tap to edit`}
        </Text>
      </View>
      <Switch
        value={!c.hidden}
        onValueChange={toggleHidden}
        trackColor={{ true: colors.primary, false: colors.border }}
        thumbColor="#FFFFFF"
      />
    </Pressable>
  );
}

/** Add, rename and delete the sub-categories of one category. */
function SubcategoryEditor({ category, subs, color }: { category: Category; subs: Subcategory[]; color: string }) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const add = async () => {
    try {
      await addSubcategory(category.id, name);
      await dataChanged();
      setName('');
      setError(null);
    } catch (e: any) {
      setError(e?.message ?? 'Could not add');
    }
  };

  return (
    <View style={s.subBox}>
      <Text style={ui.label}>Sub-categories (optional)</Text>
      {subs.map(x => (
        <SubRow key={x.id} sub={x} color={color} />
      ))}
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <TextInput
          value={name}
          onChangeText={t => {
            setName(t);
            setError(null);
          }}
          placeholder={`New ${category.name} sub-category`}
          placeholderTextColor={colors.faint}
          returnKeyType="done"
          onSubmitEditing={add}
          style={[ui.input, { flex: 1, marginRight: 8, paddingVertical: 9 }]}
        />
        <Pressable onPress={add} disabled={!name.trim()} style={[s.subAdd, { backgroundColor: color }, !name.trim() && { opacity: 0.4 }]}>
          <Icon name="plus" size={20} color="#FFFFFF" strokeWidth={2.6} />
        </Pressable>
      </View>
      {error ? <Text style={{ color: colors.danger, marginTop: 4 }}>{error}</Text> : null}
    </View>
  );
}

function SubRow({ sub, color }: { sub: Subcategory; color: string }) {
  const [name, setName] = useState(sub.name);
  const commit = async () => {
    if (!name.trim() || name.trim() === sub.name) return setName(sub.name);
    await renameSubcategory(sub.id, name);
    await dataChanged();
  };
  const remove = () =>
    Alert.alert(`Delete "${sub.name}"?`, 'Its entries keep the main category.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteSubcategory(sub.id);
          await dataChanged();
        },
      },
    ]);
  return (
    <View style={s.subRow}>
      <View style={[s.subDot, { backgroundColor: color }]} />
      <TextInput value={name} onChangeText={setName} onEndEditing={commit} returnKeyType="done" style={s.subInput} />
      <Pressable onPress={remove} hitSlop={10} accessibilityLabel={`Delete ${sub.name}`}>
        <Icon name="trash" size={18} color={colors.danger} />
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  subBox: { backgroundColor: colors.bg, borderRadius: 14, padding: 12, marginBottom: 12 },
  subRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  subDot: { width: 8, height: 8, borderRadius: 4, marginRight: 10 },
  subInput: {
    flex: 1,
    fontSize: 15,
    color: colors.text,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    marginRight: 10,
  },
  subAdd: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 30, height: 30, borderRadius: 15, marginRight: 10, marginBottom: 6, borderWidth: 2, borderColor: '#FFF' },
  swatch: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
});
