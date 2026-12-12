import React, { useState } from 'react';
import { Keyboard, Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Text } from './AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, matches, SearchBar, styles as ui } from './ui';
import { Icon, CATEGORY_ICON_KEYS } from './Icon';
import { SlidingTabs } from './SlidingTabs';
import { useKeyboardLift } from './useKeyboardLift';
import { addCategory, addSubcategory, categoryRecency, EntryType } from '../db/repo';
import { dataChanged, useLiveQuery, usePickableCategories, useStore } from '../store/useStore';
import { colors, radius, CATEGORY_COLORS } from '../theme';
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

type Tab = 'choose' | 'add';

/** Most recently added / used first (see categoryRecency), then the usual order. */
function byRecency<T extends { id: string }>(list: T[], recency: Record<string, string> | undefined): T[] {
  if (!recency) return list;
  return list
    .map((x, i) => ({ x, i, t: recency[x.id] ?? '' }))
    .sort((a, b) => (a.t < b.t ? 1 : a.t > b.t ? -1 : a.i - b.i))
    .map(o => o.x);
}

/** The pill shown in a form: the picked one (icon + name) or a placeholder; opens the sheet. */
function Pill({
  label,
  icon,
  color,
  empty,
  onPress,
}: {
  label: string;
  icon?: string;
  color: string;
  empty: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={[s.pill, { borderColor: empty ? colors.border : color }, !empty && { backgroundColor: color + '14' }]}>
      {icon ? <Icon name={icon} size={16} color={empty ? colors.sub : color} /> : null}
      <Text style={[s.pillText, { color: empty ? colors.sub : colors.text }]} numberOfLines={1}>
        {label}
      </Text>
      <Icon name="chevron-down" size={16} color={colors.sub} />
    </Pressable>
  );
}

/** Bottom sheet with two tabs (Choose / Add new) and Cancel / OK at the bottom. */
function Sheet({
  visible,
  title,
  tab,
  onTab,
  addLabel,
  onCancel,
  onOk,
  okLabel,
  saving,
  children,
}: {
  visible: boolean;
  title: string;
  tab: Tab;
  onTab: (t: Tab) => void;
  addLabel: string;
  onCancel: () => void;
  onOk: () => void;
  okLabel: string;
  saving?: boolean;
  children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  // No KeyboardAvoidingView (it made the sheet shake where Android already shrinks the pop-up). Where it does not
  // (newer phones), lift the sheet by the part of the keyboard that covers it.
  const lift = useKeyboardLift(visible);
  const lifted = lift.padding > 0;
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCancel}>
      <View style={{ flex: 1, paddingBottom: lift.padding }} onLayout={lift.onLayout}>
        <Pressable style={[s.overlay, lifted && { flex: 0, minHeight: 40 }]} onPress={onCancel} />
        <View style={[s.sheet, lifted && { height: undefined, flex: 1, minHeight: 300 }]}>
          <View style={s.head}>
            <Text style={s.title} numberOfLines={1}>
              {title}
            </Text>
            <Pressable onPress={onCancel} hitSlop={12} accessibilityLabel="Close">
              <Icon name="x" size={22} color={colors.sub} />
            </Pressable>
          </View>
          <SlidingTabs
            tabs={
              [
                { k: 'choose', label: 'Choose', icon: 'search' },
                { k: 'add', label: addLabel, icon: 'plus' },
              ] as const
            }
            value={tab}
            onChange={onTab}
            activeIconColor={colors.primary}
            style={{ marginBottom: 12 }}
            tabStyle={{ paddingVertical: 9 }}
            textStyle={{ fontSize: 14 }}
          />
          <View style={{ flex: 1 }}>{children}</View>
          <View style={[s.footer, { paddingBottom: 12 + insets.bottom }]}>
            <Button title="Cancel" kind="secondary" onPress={onCancel} style={{ flex: 1, marginRight: 8 }} />
            <Button title={okLabel} icon="check" onPress={onOk} loading={saving} style={{ flex: 1 }} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** One row of the Choose list. */
function Row({
  icon,
  color,
  name,
  sub,
  selected,
  onPress,
}: {
  icon?: string;
  color: string;
  name: string;
  sub?: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={[s.row, selected && { backgroundColor: color + '14', borderColor: color }]}>
      <View style={[s.rowIcon, { backgroundColor: color + '22' }]}>
        <Icon name={icon ?? 'tag'} size={18} color={color} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.rowName} numberOfLines={1}>
          {name}
        </Text>
        {sub ? <Text style={s.rowSub}>{sub}</Text> : null}
      </View>
      {selected ? <Icon name="check" size={20} color={color} /> : null}
    </Pressable>
  );
}

/** "Nothing found" + a shortcut to add what was typed. */
function NotFound({ query, what, onAdd }: { query: string; what: string; onAdd: () => void }) {
  return (
    <View style={{ alignItems: 'center', paddingVertical: 24 }}>
      <Text style={s.rowSub}>
        No {what} named "{query.trim()}"
      </Text>
      <Pressable onPress={onAdd} style={s.addLink}>
        <Icon name="plus" size={16} color={colors.primary} />
        <Text style={s.addLinkText}>Add "{query.trim()}"</Text>
      </Pressable>
    </View>
  );
}

/**
 * Category for a cash in or cash out: a pill that opens a sheet. Choose tab: search, "None" (and "Wallet" for a book
 * cash out), categories with the most recently added / used first. Add new tab: name, icon, colour and an optional
 * first sub-category; OK there saves it and goes back to Choose with it picked. OK at Choose applies the pick.
 * value === null means "None". onChange gets the new sub-category too when one was added with the category.
 */
export function CategoryPicker({
  type,
  value,
  onChange,
  walletOption,
  noneLabel = 'None',
}: {
  type: EntryType;
  value: string | null;
  onChange: (id: string | null, subcategoryId?: string | null) => void;
  /** Book cash out: also offer "Wallet" (money moved into the book's own wallet). */
  walletOption?: boolean;
  /** What "no category" is called, e.g. "All categories" in a filter. */
  noneLabel?: string;
}) {
  const categories = usePickableCategories(type);
  const all = useStore(st => st.categories);
  const subs = useStore(st => st.subcategories);
  const [open, setOpen] = useState(false);
  const recency = useLiveQuery(() => (open ? categoryRecency() : Promise.resolve(undefined)), [open]);
  const [tab, setTab] = useState<Tab>('choose');
  const [draft, setDraft] = useState<string | null>(value);
  const [draftSub, setDraftSub] = useState<string | null | undefined>(undefined);
  const [q, setQ] = useState('');
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('tag');
  const [color, setColor] = useState(CATEGORY_COLORS[0]);
  const [subName, setSubName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const picked = value === PETTY_CATEGORY_ID ? null : all.find(c => c.id === value);
  const pillLabel = value === PETTY_CATEGORY_ID ? 'Wallet' : picked ? picked.name : noneLabel;

  const show = () => {
    setDraft(value);
    setDraftSub(undefined);
    setTab('choose');
    setQ('');
    resetForm();
    Keyboard.dismiss();
    setOpen(true);
  };
  const resetForm = (prefill = '') => {
    setName(prefill);
    setIcon('tag');
    setColor(CATEGORY_COLORS[Math.floor(Math.random() * CATEGORY_COLORS.length)]);
    setSubName('');
    setError(null);
    setSaving(false);
  };
  const close = () => setOpen(false);

  const create = async () => {
    if (!name.trim()) return setError('Type a name');
    setSaving(true);
    try {
      const cat = await addCategory({ name, icon, color, kind: type });
      const sub = subName.trim() ? await addSubcategory(cat.id, subName) : null;
      await dataChanged();
      setDraft(cat.id);
      setDraftSub(sub ? sub.id : null);
      setQ('');
      resetForm();
      setTab('choose');
    } catch (e: any) {
      setError(e?.message ?? 'Could not add category');
      setSaving(false);
    }
  };

  const ok = () => {
    if (tab === 'add') return create();
    // draftSub is set only when a sub-category was added together with the category.
    if (draft !== value || draftSub !== undefined) onChange(draft, draftSub ?? null);
    close();
  };

  const list = byRecency(
    categories.filter(c => matches(c.name, q) || subs.some(x => x.categoryId === c.id && matches(x.name, q))),
    recency,
  );
  const subCount = (id: string) => subs.filter(x => x.categoryId === id).length;

  return (
    <View>
      <Pill
        label={pillLabel}
        icon={value === PETTY_CATEGORY_ID ? 'wallet' : picked?.icon ?? 'circle-help'}
        color={value === PETTY_CATEGORY_ID ? colors.warn : picked?.color ?? colors.sub}
        empty={value === null}
        onPress={show}
      />
      <Sheet
        visible={open}
        title={type === 'in' ? 'Cash in category' : 'Cash out category'}
        tab={tab}
        onTab={t => {
          setTab(t);
          setError(null);
        }}
        addLabel="Add new"
        onCancel={close}
        onOk={ok}
        okLabel={tab === 'add' ? 'Save' : 'OK'}
        saving={saving}>
        {tab === 'choose' ? (
          <>
            <SearchBar value={q} onChange={setQ} placeholder="Search categories" style={{ marginBottom: 8 }} />
            <ScrollView keyboardShouldPersistTaps="handled">
              {!q ? (
                <>
                  <Row icon="circle-help" color={colors.sub} name={noneLabel} selected={draft === null} onPress={() => setDraft(null)} />
                  {walletOption ? (
                    <Row
                      icon="wallet"
                      color={colors.warn}
                      name="Wallet"
                      sub="Money into this book's wallet"
                      selected={draft === PETTY_CATEGORY_ID}
                      onPress={() => setDraft(PETTY_CATEGORY_ID)}
                    />
                  ) : null}
                </>
              ) : null}
              {list.map(c => {
                const n = subCount(c.id);
                return (
                  <Row
                    key={c.id}
                    icon={c.icon}
                    color={c.color}
                    name={c.name}
                    sub={n ? `${n} sub-categor${n === 1 ? 'y' : 'ies'}` : undefined}
                    selected={draft === c.id}
                    onPress={() => {
                      setDraft(c.id);
                      setDraftSub(undefined);
                    }}
                  />
                );
              })}
              {q && list.length === 0 ? (
                <NotFound
                  query={q}
                  what="category"
                  onAdd={() => {
                    resetForm(q.trim());
                    setTab('add');
                  }}
                />
              ) : null}
            </ScrollView>
          </>
        ) : (
          <ScrollView keyboardShouldPersistTaps="handled">
            <Text style={ui.label}>Name</Text>
            <TextInput
              value={name}
              onChangeText={t => {
                setName(t);
                setError(null);
              }}
              placeholder={type === 'in' ? 'e.g. Commission' : 'e.g. Gym'}
              placeholderTextColor={colors.faint}
              autoFocus
              style={ui.input}
            />
            <Text style={[ui.label, { marginTop: 12 }]}>Icon</Text>
            <IconPicker value={icon} onChange={setIcon} color={color} />
            <Text style={ui.label}>Colour</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 }}>
              {CATEGORY_COLORS.map(c => (
                <Pressable
                  key={c}
                  onPress={() => setColor(c)}
                  accessibilityLabel={`Colour ${c}`}
                  style={[s.dot, { backgroundColor: c }, color === c && s.dotOn]}>
                  {color === c ? <Icon name="check" size={16} color="#FFFFFF" /> : null}
                </Pressable>
              ))}
            </View>
            <Text style={ui.label}>Sub-category (optional)</Text>
            <TextInput
              value={subName}
              onChangeText={setSubName}
              placeholder="e.g. Monthly fee"
              placeholderTextColor={colors.faint}
              style={ui.input}
            />
            {error ? <Text style={s.error}>{error}</Text> : null}
          </ScrollView>
        )}
      </Sheet>
    </View>
  );
}

/**
 * Sub-category of one category: a pill that opens a sheet. Choose tab: search, "None", sub-categories with the most
 * recently added / used first. Add new tab: name; Save goes back to Choose with it picked. OK applies the pick.
 */
export function SubcategoryPicker({
  categoryId,
  value,
  onChange,
  noneLabel = 'None',
}: {
  categoryId: string;
  value: string | null;
  onChange: (id: string | null) => void;
  /** What "no sub-category" is called, e.g. "All sub-categories" in a filter. */
  noneLabel?: string;
}) {
  const all = useStore(st => st.subcategories);
  const category = useStore(st => st.categories.find(c => c.id === categoryId));
  const subs = all.filter(x => x.categoryId === categoryId);
  const color = category?.color ?? colors.primary;
  const [open, setOpen] = useState(false);
  const recency = useLiveQuery(() => (open ? categoryRecency() : Promise.resolve(undefined)), [open]);
  const [tab, setTab] = useState<Tab>('choose');
  const [draft, setDraft] = useState<string | null>(value);
  const [q, setQ] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const picked = subs.find(x => x.id === value);
  const show = () => {
    setDraft(value);
    setTab('choose');
    setQ('');
    setName('');
    setError(null);
    setSaving(false);
    Keyboard.dismiss();
    setOpen(true);
  };
  const close = () => setOpen(false);

  const create = async () => {
    if (!name.trim()) return setError('Type a name');
    setSaving(true);
    try {
      const sub = await addSubcategory(categoryId, name);
      await dataChanged();
      setDraft(sub.id);
      setQ('');
      setName('');
      setError(null);
      setSaving(false);
      setTab('choose');
    } catch (e: any) {
      setError(e?.message ?? 'Could not add');
      setSaving(false);
    }
  };

  const ok = () => {
    if (tab === 'add') return create();
    if (draft !== value) onChange(draft);
    close();
  };

  const list = byRecency(
    subs.filter(x => matches(x.name, q)),
    recency,
  );

  return (
    <View>
      <Pill label={picked ? picked.name : noneLabel} color={color} empty={!picked} onPress={show} />
      <Sheet
        visible={open}
        title={`${category?.name ?? ''} sub-category`}
        tab={tab}
        onTab={t => {
          setTab(t);
          setError(null);
        }}
        addLabel="Add new"
        onCancel={close}
        onOk={ok}
        okLabel={tab === 'add' ? 'Save' : 'OK'}
        saving={saving}>
        {tab === 'choose' ? (
          <>
            <SearchBar value={q} onChange={setQ} placeholder="Search sub-categories" style={{ marginBottom: 8 }} />
            <ScrollView keyboardShouldPersistTaps="handled">
              {!q ? <Row icon="circle-help" color={colors.sub} name={noneLabel} selected={draft === null} onPress={() => setDraft(null)} /> : null}
              {list.map(x => (
                <Row key={x.id} icon={category?.icon} color={color} name={x.name} selected={draft === x.id} onPress={() => setDraft(x.id)} />
              ))}
              {!q && subs.length === 0 ? (
                <Text style={[s.rowSub, { textAlign: 'center', paddingVertical: 16 }]}>
                  No sub-categories yet. Use "Add new" to make one.
                </Text>
              ) : null}
              {q && list.length === 0 ? (
                <NotFound
                  query={q}
                  what="sub-category"
                  onAdd={() => {
                    setName(q.trim());
                    setError(null);
                    setTab('add');
                  }}
                />
              ) : null}
            </ScrollView>
          </>
        ) : (
          <View>
            <Text style={ui.label}>Name</Text>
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
              style={ui.input}
            />
            <Text style={[s.rowSub, { marginTop: 8 }]}>Added under {category?.name ?? 'this category'}.</Text>
            {error ? <Text style={s.error}>{error}</Text> : null}
          </View>
        )}
      </Sheet>
    </View>
  );
}

const s = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    maxWidth: '100%',
    borderWidth: 1.5,
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    paddingVertical: 9,
    backgroundColor: colors.card,
  },
  pillText: { fontSize: 15, fontWeight: '700', marginHorizontal: 8, flexShrink: 1 },
  overlay: { flex: 1, backgroundColor: colors.overlay },
  sheet: {
    height: '82%',
    backgroundColor: colors.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 16,
  },
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  title: { flex: 1, fontSize: 19, fontWeight: '900', color: colors.text },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'transparent',
    marginBottom: 2,
  },
  rowIcon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  rowName: { fontSize: 16, fontWeight: '600', color: colors.text },
  rowSub: { fontSize: 12, color: colors.sub, marginTop: 1 },
  addLink: { flexDirection: 'row', alignItems: 'center', marginTop: 10, padding: 8 },
  addLinkText: { color: colors.primary, fontWeight: '700', fontSize: 15, marginLeft: 6 },
  dot: { width: 34, height: 34, borderRadius: 17, marginRight: 10, marginBottom: 8, alignItems: 'center', justifyContent: 'center' },
  dotOn: { borderWidth: 3, borderColor: '#FFFFFF', elevation: 3 },
  footer: { flexDirection: 'row', paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  error: { color: colors.danger, marginTop: 8, fontWeight: '600' },
});
