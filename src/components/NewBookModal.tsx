import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { Text } from './AppText';
import { createBook } from '../db/repo';
import { dataChanged } from '../store/useStore';
import { Button, Field } from './ui';
import { Icon } from './Icon';
import { useKeyboardLift } from './useKeyboardLift';
import { colors, radius } from '../theme';

/** "New book" as a pop-up (same content as the New book page). Calls onCreated with the new book's id. */
export function NewBookModal({
  visible,
  onClose,
  onCreated,
}: {
  visible: boolean;
  onClose: () => void;
  onCreated?: (id: string) => void;
}) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [shown, setShown] = useState(false);
  if (visible !== shown) {
    setShown(visible);
    if (visible) {
      setName('');
      setError(null);
      setSaving(false);
    }
  }

  const lift = useKeyboardLift(visible);

  const save = async () => {
    if (!name.trim()) return setError('Give the book a name');
    setSaving(true);
    try {
      const id = await createBook(name);
      await dataChanged();
      onClose();
      onCreated?.(id);
    } catch (e: any) {
      setError(e?.message ?? 'Could not save');
      setSaving(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      {/* Centred box, lifted above the keyboard by hand (a KeyboardAvoidingView here made it shake). */}
      <Pressable
        style={[s.overlay, { paddingBottom: 20 + lift.padding }]}
        onPress={onClose}
        onLayout={lift.onLayout}
      >
        <Pressable style={s.box} onPress={() => {}}>
          <View style={s.head}>
            <Text style={s.title}>New book</Text>
            <Pressable
              onPress={onClose}
              hitSlop={12}
              accessibilityLabel="Close"
            >
              <Icon name="x" size={22} color={colors.sub} />
            </Pressable>
          </View>
          <Field
            label="Book name"
            value={name}
            onChangeText={t => {
              setName(t);
              setError(null);
            }}
            placeholder="e.g. Shop, Site A, Household"
            autoFocus
            returnKeyType="done"
            onSubmitEditing={save}
          />
          <Text style={s.hint}>
            The book gets its own wallet. Cash in and cash out in the book are
            added to or taken from your bank account.
          </Text>
          {error ? <Text style={s.error}>{error}</Text> : null}
          <Button
            title="Create book"
            icon="check"
            color={colors.cashIn}
            onPress={save}
            loading={saving}
            disabled={!name.trim()}
          />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'flex-start',
    padding: 20,
    paddingTop: '22%',
  },
  box: {
    width: '100%',
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: 20,
  },
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  title: { flex: 1, fontSize: 19, fontWeight: '900', color: colors.text },
  hint: { color: colors.sub, marginBottom: 14, lineHeight: 19 },
  error: { color: colors.danger, marginBottom: 8 },
});
