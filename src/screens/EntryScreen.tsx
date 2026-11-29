import React, { useLayoutEffect } from 'react';
import { Alert } from 'react-native';
import { deleteEntry, getQuickLedger } from '../db/repo';
import { dataChanged, useLiveQuery } from '../store/useStore';
import { Button, Card, Loading, Screen } from '../components/ui';
import { EntryForm } from '../components/EntryForm';
import type { RootScreenProps } from '../navigation/types';

/** Add a cash in / cash out to a book or Perse, or edit an existing entry. */
export function EntryScreen({ route, navigation }: RootScreenProps<'Entry'>) {
  const p = route.params;
  const editId = 'id' in p ? p.id : undefined;

  useLayoutEffect(() => {
    navigation.setOptions({
      title: editId ? 'Edit entry' : 'type' in p && p.type === 'in' ? 'Cash in' : 'Cash out',
    });
  }, [navigation, editId, p]);

  const remove = () => {
    if (!editId) return;
    Alert.alert('Delete entry?', 'If it is linked to Perse or the bank, the linked entry is deleted too.', [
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
    ]);
  };

  return (
    <Screen>
      <Card>
        {editId ? (
          <EntryForm editId={editId} onDone={() => navigation.goBack()} />
        ) : 'kind' in p ? (
          <EntryForm ledger={{ kind: p.kind, id: p.ledgerId }} type={p.type} onDone={() => navigation.goBack()} />
        ) : null}
      </Card>
      {editId ? <Button title="Delete entry" icon="trash" kind="danger" onPress={remove} /> : null}
    </Screen>
  );
}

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
