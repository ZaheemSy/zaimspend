import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { setupBank } from '../db/repo';
import { dataChanged, useStore } from '../store/useStore';
import { Button, Card, Field, Screen } from '../components/ui';
import { Icon } from '../components/Icon';
import { colors } from '../theme';
import { parseAmount } from '../utils/money';
import type { RootScreenProps } from '../navigation/types';

/** First run: record what is already in the bank. */
export function BankSetupScreen({ navigation }: RootScreenProps<'BankSetup'>) {
  const currency = useStore(s => s.currency);
  const [name, setName] = useState('Main account');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const parsed = amount.trim() === '' || amount.trim() === '0' ? 0 : parseAmount(amount);
    if (parsed === null) {
      setError('Enter a valid amount');
      return;
    }
    setSaving(true);
    await setupBank({ name, amount: parsed });
    await dataChanged();
    navigation.replace('Tabs');
  };

  return (
    <Screen>
      <View style={s.hero}>
        <View style={s.badge}>
          <Icon name="landmark" size={30} color="#FFFFFF" />
        </View>
        <Text style={s.title}>Set up your bank account</Text>
        <Text style={s.text}>
          Every book adds its cash in to this account and takes its cash out from it. The balance stays hidden on screen
          unless you choose to show it.
        </Text>
      </View>
      <Card>
        <Field label="Account name" value={name} onChangeText={setName} placeholder="e.g. Emirates NBD current" />
        <Field
          label={`Amount in the bank now (${currency})`}
          value={amount}
          onChangeText={t => {
            setAmount(t.replace(/[^0-9.,]/g, ''));
            setError(null);
          }}
          keyboardType="decimal-pad"
          placeholder="1,000,000"
          style={{ fontSize: 24, fontWeight: '700' }}
        />
        {error ? <Text style={{ color: colors.danger, marginBottom: 8 }}>{error}</Text> : null}
        <Button title="Continue" icon="check" onPress={save} loading={saving} />
      </Card>
      <Button title="Restore from a backup instead" kind="ghost" icon="folder-open" onPress={() => navigation.navigate('Backup')} />
    </Screen>
  );
}

const s = StyleSheet.create({
  hero: { alignItems: 'center', paddingVertical: 24, paddingHorizontal: 8 },
  badge: {
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: colors.bank,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  title: { fontSize: 22, fontWeight: '800', color: colors.text },
  text: { fontSize: 14, color: colors.sub, textAlign: 'center', marginTop: 8, lineHeight: 20 },
});
