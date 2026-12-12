import React, { useEffect, useLayoutEffect, useState } from 'react';
import { Alert } from 'react-native';
import { Text } from '../components/AppText';
import { createKankPerson, deleteKankPerson, getKankPerson, updateKankPerson } from '../db/kanks';
import { dataChanged } from '../store/useStore';
import { Button, Card, Field, Screen } from '../components/ui';
import { colors } from '../theme';
import type { RootScreenProps } from '../navigation/types';

/** Add, edit or delete a person in Kanks. */
export function KankPersonFormScreen({ route, navigation }: RootScreenProps<'KankPersonForm'>) {
  const id = route.params?.id;
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [count, setCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useLayoutEffect(() => {
    navigation.setOptions({ title: id ? 'Edit person' : 'New person' });
  }, [navigation, id]);

  useEffect(() => {
    if (!id) return;
    getKankPerson(id).then(d => {
      if (!d) return;
      setName(d.person.name);
      setPhone(d.person.phone ?? '');
      setNote(d.person.note ?? '');
      setCount(d.history.length);
    });
  }, [id]);

  const save = async () => {
    setSaving(true);
    try {
      if (id) {
        await updateKankPerson(id, { name, phone, note });
        await dataChanged();
        navigation.goBack();
      } else {
        const newId = await createKankPerson({ name, phone, note });
        await dataChanged();
        navigation.replace('KankPerson', { id: newId });
      }
    } catch (e: any) {
      setError(e?.message ?? 'Could not save');
      setSaving(false);
    }
  };

  const remove = () => {
    if (!id) return;
    Alert.alert(
      `Delete "${name}"?`,
      count
        ? `Their ${count} loan and payment entr${count === 1 ? 'y is' : 'ies are'} deleted too. This cannot be undone.`
        : 'This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await deleteKankPerson(id);
            await dataChanged();
            navigation.popTo('Kanks');
          },
        },
      ],
    );
  };

  return (
    <Screen>
      <Card>
        <Field
          label="Name"
          value={name}
          onChangeText={t => {
            setName(t);
            setError(null);
          }}
          placeholder="e.g. Ahmed"
          autoFocus={!id}
        />
        <Field label="Phone (optional)" value={phone} onChangeText={setPhone} placeholder="+971…" keyboardType="phone-pad" />
        <Field label="Note (optional)" value={note} onChangeText={setNote} placeholder="e.g. neighbour, colleague" multiline textAlignVertical="top" style={{ minHeight: 88 }} />
        {error ? <Text style={{ color: colors.danger, marginBottom: 8 }}>{error}</Text> : null}
        <Button title="Save" icon="check" color={colors.purple} onPress={save} loading={saving} disabled={!name.trim()} />
      </Card>
      {id ? <Button title="Delete person" icon="trash" kind="danger" onPress={remove} /> : null}
    </Screen>
  );
}
