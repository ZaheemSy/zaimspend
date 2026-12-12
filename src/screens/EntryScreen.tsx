import React, { useLayoutEffect, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { Text } from '../components/AppText';
import { deleteEntry, Entry, getEntry, getQuickLedger, listReturns } from '../db/repo';
import { dataChanged, useLiveQuery, useStore } from '../store/useStore';
import { Button, Card, Loading, Screen } from '../components/ui';
import { EntryForm } from '../components/EntryForm';
import { EntryRow } from '../components/EntryRow';
import { ReturnModal } from './PurseScreen';
import { colors } from '../theme';
import { formatMoney } from '../utils/money';
import type { RootScreenProps } from '../navigation/types';

/** Add a cash in / cash out to a book or Perse, or edit an existing entry. */
export function EntryScreen({ route, navigation }: RootScreenProps<'Entry'>) {
  const p = route.params;
  const editId = 'id' in p ? p.id : undefined;

  useLayoutEffect(() => {
    navigation.setOptions({
      title: editId
        ? 'Edit entry'
        : 'type' in p && p.kind === 'petty'
        ? p.type === 'in'
          ? 'Add cash'
          : 'Spend'
        : 'type' in p && p.type === 'in'
        ? 'Cash in'
        : 'Cash out',
    });
  }, [navigation, editId, p]);

  const remove = () => {
    if (!editId) return;
    Alert.alert(
      'Delete entry?',
      'If it is linked to a wallet or the bank, the linked entry is deleted too. Deleting a spend also deletes its returns.',
      [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteEntry(editId);
          await dataChanged();
          navigation.goBack();
        },
      },
      ],
    );
  };

  return (
    <Screen>
      <Card>
        {editId ? (
          <EntryForm editId={editId} onDone={() => navigation.goBack()} />
        ) : 'kind' in p ? (
          <EntryForm
            ledger={{ kind: p.kind, id: p.ledgerId }}
            type={p.type}
            onDone={() => navigation.goBack()}
          />
        ) : null}
      </Card>
      {editId ? <SpendReturns id={editId} onOpen={e => navigation.push('Entry', { id: e.id })} /> : null}
      {editId ? <Button title="Delete entry" icon="trash" kind="danger" onPress={remove} /> : null}
    </Screen>
  );
}

/** On a Perse spend: what was returned (money back into the Perse) and the Returned button. */
function SpendReturns({ id, onOpen }: { id: string; onOpen: (e: Entry) => void }) {
  const currency = useStore(st => st.currency);
  const [open, setOpen] = useState(false);
  const spend = useLiveQuery(() => getEntry(id), [id]);
  const returns = useLiveQuery(() => listReturns(id), [id]);
  if (!spend || !returns || spend.ledgerKind !== 'petty' || spend.type !== 'out' || spend.source) return null;
  const back = returns.reduce((a, r) => a + r.amount, 0);
  const left = spend.amount - back;
  return (
    <Card>
      <View style={st.head}>
        <Text style={st.title}>Returned</Text>
        <Text style={st.total}>
          {formatMoney(back, currency)} of {formatMoney(spend.amount, currency)}
        </Text>
      </View>
      {returns.length === 0 ? (
        <Text style={st.hint}>Gave this back? Record the money you got back; it goes into the wallet and this spend stays.</Text>
      ) : (
        <View style={st.list}>
          {returns.map(r => (
            <EntryRow key={r.id} e={r} currency={currency} onPress={() => onOpen(r)} />
          ))}
        </View>
      )}
      {left > 0 ? (
        <Button title="Returned" icon="rotate-ccw" kind="secondary" onPress={() => setOpen(true)} style={{ marginTop: 10 }} />
      ) : (
        <Text style={[st.hint, { color: colors.cashIn, fontWeight: '700' }]}>Fully returned</Text>
      )}
      <ReturnModal spend={open ? spend : null} left={left} onClose={() => setOpen(false)} />
    </Card>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  title: { flex: 1, fontSize: 16, fontWeight: '800', color: colors.text },
  total: { fontSize: 13, fontWeight: '700', color: colors.cashIn },
  hint: { fontSize: 13, color: colors.sub, lineHeight: 18, marginTop: 4 },
  list: { borderRadius: 14, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
});

/** Opened from zaimspend://app/add : pick the book / Perse, defaults to the last one used. */
export function QuickEntryScreen({ route, navigation }: RootScreenProps<'QuickEntry'>) {
  const t = route.params?.type;
  useLayoutEffect(() => {
    navigation.setOptions({ title: t === 'in' ? 'Cash in' : t === 'out' ? 'Cash out' : 'Add entry' });
  }, [navigation, t]);
  const quick = useLiveQuery(() => getQuickLedger());
  if (quick === undefined) return <Loading />;
  return (
    <Screen>
      <Card>
        <EntryForm
          ledger={quick ? { kind: quick.kind, id: quick.id } : undefined}
          type={route.params?.type}
          initialAmount={route.params?.amount}
          allowLedgerPick
          onDone={() => navigation.goBack()}
        />
      </Card>
    </Screen>
  );
}
