import React, { useEffect, useLayoutEffect, useState } from 'react';
import { Alert } from 'react-native';
import { Text } from '../components/AppText';
import { createPrivatePetty, deletePrivatePetty, getPettyWallet, renamePrivatePetty } from '../db/repo';
import { dataChanged } from '../store/useStore';
import { Button, Card, Field, Screen } from '../components/ui';
import { colors } from '../theme';
import type { RootScreenProps } from '../navigation/types';

/** Create, rename or delete an independent Perse. */
export function PettyFormScreen({ route, navigation }: RootScreenProps<'PettyForm'>) {
  const id = route.params?.id;
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useLayoutEffect(() => {
    navigation.setOptions({ title: id ? 'Edit wallet' : 'New wallet' });
  }, [navigation, id]);

  useEffect(() => {
    if (id) getPettyWallet(id).then(w => w && setName(w.name));
  }, [id]);

  const save = async () => {
    setSaving(true);
    try {
      if (id) {
        await renamePrivatePetty(id, name);
        await dataChanged();
        navigation.goBack();
      } else {
        const newId = await createPrivatePetty(name);
        await dataChanged();
        navigation.replace('Petty', { id: newId });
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
      'All its entries are deleted. Any amount it took from the main account is put back in the bank history. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await deletePrivatePetty(id);
            await dataChanged();
            navigation.popToTop();
          },
        },
      ],
    );
  };

  return (
    <Screen>
      <Card>
        <Field
          label="Wallet name"
          value={name}
          onChangeText={t => {
            setName(t);
            setError(null);
          }}
          placeholder="e.g. Driver, Office, Travel"
          autoFocus={!id}
          returnKeyType="done"
          onSubmitEditing={save}
        />
        {!id ? (
          <Text style={{ color: colors.sub, marginBottom: 12, lineHeight: 19 }}>
            Not attached to any book. When you add cash in, you choose whether it is taken from the main account.
          </Text>
        ) : null}
        {error ? <Text style={{ color: colors.danger, marginBottom: 8 }}>{error}</Text> : null}
        <Button
          title={id ? 'Save' : 'Create wallet'}
          icon="check"
          color={colors.warn}
          onPress={save}
          loading={saving}
          disabled={!name.trim()}
        />
      </Card>
      {id ? <Button title="Delete wallet" icon="trash" kind="danger" onPress={remove} /> : null}
    </Screen>
  );
}
