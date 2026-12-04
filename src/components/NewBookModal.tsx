import React, { useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { createBook } from '../db/repo';
import { dataChanged } from '../store/useStore';
import { Button, Field } from './ui';
import { Icon } from './Icon';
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

  const lift = useKeyboardLift();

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

/**
 * How much to lift a centred box so the keyboard does not cover it. Works whether or not Android already
 * shrinks the window for the keyboard: only the part of the keyboard the window did not make room for is added.
 * Padding does not change the overlay's own size, so there is no layout loop.
 */
function useKeyboardLift() {
  const full = useRef(0); // overlay height with no keyboard
  const now = useRef(0); // overlay height now
  const kb = useRef(0);
  const [padding, setPadding] = useState(0);
  const update = () =>
    setPadding(
      kb.current
        ? Math.max(0, kb.current - Math.max(0, full.current - now.current))
        : 0,
    );
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', e => {
      kb.current = e.endCoordinates.height;
      update();
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => {
      kb.current = 0;
      update();
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  const onLayout = (e: { nativeEvent: { layout: { height: number } } }) => {
    const h = e.nativeEvent.layout.height;
    now.current = h;
    if (!kb.current || h > full.current) full.current = h;
    update();
  };
  return { padding, onLayout };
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
