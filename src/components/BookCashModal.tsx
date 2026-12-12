import React from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from './AppText';
import { EntryType, listBooks } from '../db/repo';
import { useLiveQuery } from '../store/useStore';
import { EntryForm } from './EntryForm';
import { Button } from './ui';
import { Icon } from './Icon';
import { colors, radius } from '../theme';

/**
 * Home "Cash in" / "Cash out": a pop-up that adds to a book. With no books yet it asks to create one.
 * Order: book (recent pills / search), amount, category, sub-category, person, firm, notes.
 */
export function BookCashModal({
  type,
  onClose,
  onCreateBook,
}: {
  /** null = closed */
  type: EntryType | null;
  onClose: () => void;
  onCreateBook: () => void;
}) {
  const books = useLiveQuery(() => listBooks());
  const visible = !!type && !!books;
  const noBooks = !!books && books.length === 0;
  const isIn = type === 'in';

  return (
    <Modal visible={visible} transparent animationType={noBooks ? 'fade' : 'slide'} onRequestClose={onClose}>
      {noBooks ? (
        <Pressable style={s.center} onPress={onClose}>
          <Pressable style={s.box} onPress={() => {}}>
            <View style={s.iconBox}>
              <Icon name="book-open" size={26} color={colors.purple} />
            </View>
            <Text style={s.boxTitle}>No books yet</Text>
            <Text style={s.boxText}>Create at least one book to add cash in or cash out.</Text>
            <View style={{ flexDirection: 'row', marginTop: 18 }}>
              <Button title="Cancel" kind="ghost" onPress={onClose} style={{ flex: 1, marginRight: 8 }} />
              <Button
                title="Create book"
                icon="plus"
                onPress={() => {
                  onClose();
                  onCreateBook();
                }}
                style={{ flex: 1 }}
              />
            </View>
          </Pressable>
        </Pressable>
      ) : (
        <KeyboardAvoidingView behavior="height" style={{ flex: 1 }}>
          <Pressable style={s.overlay} onPress={onClose}>
            <Pressable style={s.sheet} onPress={() => {}}>
              <View style={s.head}>
                <Icon name={isIn ? 'arrow-down-left' : 'arrow-up-right'} size={20} color={isIn ? colors.cashIn : colors.cashOut} />
                <Text style={s.title}>{isIn ? 'Cash in' : 'Cash out'}</Text>
                <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="Close">
                  <Icon name="x" size={22} color={colors.sub} />
                </Pressable>
              </View>
              <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 8 }}>
                {type ? <EntryForm key={type} type={type} pickBook onDone={onClose} onCancel={onClose} /> : null}
              </ScrollView>
            </Pressable>
          </Pressable>
        </KeyboardAvoidingView>
      )}
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 18,
    maxHeight: '94%',
  },
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  title: { flex: 1, fontSize: 19, fontWeight: '900', color: colors.text, marginLeft: 8 },
  center: { flex: 1, backgroundColor: colors.overlay, alignItems: 'center', justifyContent: 'center', padding: 24 },
  box: { width: '100%', backgroundColor: colors.card, borderRadius: radius.lg, padding: 22, alignItems: 'center' },
  iconBox: {
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: colors.purpleSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  boxTitle: { fontSize: 19, fontWeight: '900', color: colors.text },
  boxText: { fontSize: 14, color: colors.sub, textAlign: 'center', marginTop: 6, lineHeight: 20 },
});
