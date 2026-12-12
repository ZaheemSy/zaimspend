import React, { useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { Text } from './AppText';
import { Icon } from './Icon';
import { Button } from './ui';
import { colors, radius } from '../theme';
import type { Task } from '../tasks/tree';

/** Colours a task group can take. */
export const GROUP_COLORS = [colors.primary, colors.pink, colors.purple, colors.blue, colors.cashIn, colors.warn, colors.bank];

/** Bottom sheet frame (same look as the other pop-ups). */
export function Sheet({
  title,
  sub,
  icon,
  tint = colors.primary,
  onClose,
  children,
}: {
  title: string;
  sub?: string;
  icon: string;
  tint?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="height" style={{ flex: 1 }}>
        <Pressable style={s.overlay} onPress={onClose} />
        <View style={s.sheet}>
          <View style={s.grab} />
          <View style={s.head}>
            <View style={[s.headIcon, { backgroundColor: `${tint}1F` }]}>
              <Icon name={icon} size={20} color={tint} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.title}>{title}</Text>
              {sub ? (
                <Text style={s.sub} numberOfLines={1}>
                  {sub}
                </Text>
              ) : null}
            </View>
            <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="Close">
              <Icon name="x" size={22} color={colors.sub} />
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled">{children}</ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/**
 * Name (+ note, + colour) pop-up: new / edit task group, add task / subtask, edit task.
 * onSave throws to show an error.
 */
export function TextSheet({
  title,
  sub,
  icon,
  label,
  initial = '',
  initialNote,
  withNote,
  initialColor,
  withColor,
  saveLabel = 'Save',
  onSave,
  onClose,
}: {
  title: string;
  sub?: string;
  icon: string;
  label: string;
  initial?: string;
  initialNote?: string | null;
  withNote?: boolean;
  initialColor?: string | null;
  withColor?: boolean;
  saveLabel?: string;
  onSave: (text: string, note: string, color: string | null) => Promise<void>;
  onClose: () => void;
}) {
  const [text, setText] = useState(initial);
  const [note, setNote] = useState(initialNote ?? '');
  const [color, setColor] = useState<string | null>(initialColor ?? (withColor ? GROUP_COLORS[0] : null));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await onSave(text, note, color);
    } catch (e: any) {
      setError(e?.message ?? 'Could not save');
      setSaving(false);
    }
  };

  return (
    <Sheet title={title} sub={sub} icon={icon} tint={color ?? colors.primary} onClose={onClose}>
      <Text style={s.label}>{label}</Text>
      <TextInput
        value={text}
        onChangeText={t => {
          setText(t);
          setError(null);
        }}
        autoFocus
        placeholder={label}
        placeholderTextColor={colors.faint}
        style={s.input}
        returnKeyType="done"
        onSubmitEditing={save}
        submitBehavior="submit"
      />
      {withNote ? (
        <>
          <Text style={[s.label, { marginTop: 12 }]}>Note (optional)</Text>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="Details"
            placeholderTextColor={colors.faint}
            style={[s.input, { minHeight: 70, textAlignVertical: 'top' }]}
            multiline
          />
        </>
      ) : null}
      {withColor ? (
        <>
          <Text style={[s.label, { marginTop: 12 }]}>Colour</Text>
          <View style={s.colors}>
            {GROUP_COLORS.map(c => (
              <Pressable key={c} onPress={() => setColor(c)} style={[s.dot, { backgroundColor: c }, color === c && s.dotOn]}>
                {color === c ? <Icon name="check" size={16} color="#FFFFFF" strokeWidth={3} /> : null}
              </Pressable>
            ))}
          </View>
        </>
      ) : null}
      {error ? <Text style={s.error}>{error}</Text> : null}
      <View style={s.buttons}>
        <Button title="Cancel" kind="secondary" onPress={onClose} style={{ flex: 1 }} />
        <Button title={saveLabel} onPress={save} disabled={!text.trim() || saving} color={color ?? undefined} style={{ flex: 1 }} />
      </View>
    </Sheet>
  );
}

export type TaskAction = 'check' | 'cross' | 'strike' | 'highlight' | 'subtask' | 'edit' | 'delete';

/** What can be done to one task. */
export function TaskMenu({ task, onPick, onClose }: { task: Task; onPick: (a: TaskAction) => void; onClose: () => void }) {
  const done = task.status === 'done';
  const cancelled = task.status === 'cancelled';
  const items: { a: TaskAction; icon: string; label: string; color?: string }[] = [
    { a: 'check', icon: 'circle-check', label: done ? 'Uncheck (not done)' : 'Check (done)', color: colors.cashIn },
    { a: 'cross', icon: 'circle-x', label: cancelled ? 'Remove cross' : 'Cross (cancelled)', color: colors.danger },
    { a: 'strike', icon: 'strikethrough', label: task.struck ? 'Remove strike' : 'Strike through' },
    { a: 'highlight', icon: 'highlighter', label: task.highlight ? 'Remove highlight' : 'Highlight', color: colors.warn },
    { a: 'subtask', icon: 'corner-down-right', label: 'Add subtask', color: colors.primary },
    { a: 'edit', icon: 'pencil', label: 'Edit' },
    { a: 'delete', icon: 'trash', label: 'Delete', color: colors.danger },
  ];
  return (
    <Sheet title="Task" sub={task.title} icon="list-checks" onClose={onClose}>
      <View style={s.menu}>
        {items.map((it, i) => (
          <Pressable
            key={it.a}
            onPress={() => onPick(it.a)}
            style={({ pressed }) => [s.item, i > 0 && s.itemLine, pressed && { backgroundColor: colors.bg }]}>
            <Icon name={it.icon} size={20} color={it.color ?? colors.text} />
            <Text style={[s.itemText, it.a === 'delete' && { color: colors.danger }]}>{it.label}</Text>
          </Pressable>
        ))}
      </View>
    </Sheet>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: colors.overlay },
  sheet: {
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingHorizontal: 16,
    paddingBottom: 20,
    maxHeight: '88%',
  },
  grab: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: colors.border, marginTop: 8, marginBottom: 10 },
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  headIcon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  title: { fontSize: 18, fontWeight: '900', color: colors.text },
  sub: { fontSize: 13, color: colors.sub, marginTop: 1 },
  label: { fontSize: 13, color: colors.sub, marginBottom: 6, fontWeight: '600' },
  input: {
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: colors.text,
  },
  colors: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  dot: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  dotOn: { borderWidth: 3, borderColor: '#FFFFFF', elevation: 3 },
  error: { color: colors.danger, fontWeight: '700', marginTop: 10 },
  buttons: { flexDirection: 'row', gap: 10, marginTop: 16 },
  menu: { backgroundColor: colors.card, borderRadius: radius.md, overflow: 'hidden', marginBottom: 6 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingHorizontal: 16 },
  itemLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  itemText: { fontSize: 15.5, fontWeight: '600', color: colors.text },
});
