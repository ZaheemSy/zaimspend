import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../components/AppText';
import { initDb } from '../db/database';
import { useStore } from '../store/useStore';
import { ZaimNative } from '../native/ZaimNative';
import { EntryForm } from '../components/EntryForm';
import { Icon } from '../components/Icon';
import { getQuickLedger, LedgerInfo } from '../db/repo';
import { activationState } from '../activation';
import { colors, radius } from '../theme';

/**
 * Root component of QuickAddActivity — the small popup that opens over the home screen
 * when you tap the widget. Registered as "QuickAdd" in index.js.
 * Launch props come from the deep link zaimspend://quick-add?amount=50
 */
export default function QuickAddApp(props: { amount?: string }) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [ledger, setLedger] = useState<LedgerInfo | null>(null);
  const [active, setActive] = useState(true);

  useEffect(() => {
    initDb()
      .then(() => useStore.getState().reload())
      .then(async () => {
        setActive((await activationState()) === 'active');
        return getQuickLedger();
      })
      .then(l => {
        setLedger(l);
        setReady(true);
      })
      .catch(e => setError(String(e?.message ?? e)));
  }, []);

  const close = () => ZaimNative.closeActivity();

  const onSaved = () => {
    setSaved(true);
    setTimeout(close, 650);
  };

  return (
    <Pressable style={s.overlay} onPress={close}>
      {/* Inner Pressable swallows taps so tapping the card doesn't close it */}
      <Pressable style={s.card} onPress={() => {}}>
        <ScrollView keyboardShouldPersistTaps="handled" bounces={false}>
          <View style={s.header}>
            <Text style={s.title}>Quick entry</Text>
          </View>
          {error ? (
            <Text style={{ color: colors.danger }}>{error}</Text>
          ) : !ready ? (
            <ActivityIndicator color={colors.primary} style={{ marginVertical: 32 }} />
          ) : !active ? (
            <View style={s.saved}>
              <Icon name="lock" size={40} color={colors.primary} />
              <Text style={s.savedText}>Open Spendox and enter your activation code first.</Text>
            </View>
          ) : saved ? (
            <View style={s.saved}>
              <Icon name="circle-check" size={44} color={colors.primary} />
              <Text style={s.savedText}>Saved</Text>
            </View>
          ) : (
            <EntryForm
              ledger={ledger ? { kind: ledger.kind, id: ledger.id } : undefined}
              initialAmount={props.amount}
              allowLedgerPick
              onDone={onSaved}
              onCancel={close}
            />
          )}
        </ScrollView>
      </Pressable>
    </Pressable>
  );
}

const s = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    // Card sits in the upper part of the screen so the keyboard never covers it
    justifyContent: 'flex-start',
    paddingTop: '14%',
    paddingHorizontal: 14,
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: 18,
    maxHeight: '80%',
    elevation: 12,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  title: { fontSize: 18, fontWeight: '800', color: colors.text },
  saved: { alignItems: 'center', paddingVertical: 28 },
  savedText: { fontSize: 18, fontWeight: '700', color: colors.primary, marginTop: 8, textAlign: 'center' },
});
