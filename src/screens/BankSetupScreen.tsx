import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { setupBank } from '../db/repo';
import { dataChanged, useStore } from '../store/useStore';
import { Button, Card, Field, Screen } from '../components/ui';
import { Icon } from '../components/Icon';
import { colors } from '../theme';
import { parseAmount } from '../utils/money';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/types';

/** Shown on the Bank tab until the bank is set up: record what is already in the bank. */
export function BankSetupView() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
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
    setSaving(false);
  };

  /** Skip: the account starts at 0; the real balance can be added later as a Deposit on the Bank tab. */
  const skip = async () => {
    setSaving(true);
    await setupBank({ name, amount: 0 });
    await dataChanged();
    setSaving(false);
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
        <Button title="Continue" icon="check" color={colors.bank} onPress={save} loading={saving} />
      </Card>
      <Button title="Skip for now" kind="ghost" icon="chevron-right" onPress={skip} disabled={saving} />
      <Text style={s.skipNote}>Starts at 0. Add your balance later with Deposit on the Bank tab.</Text>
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
  skipNote: { fontSize: 12, color: colors.sub, textAlign: 'center', marginTop: -4, marginBottom: 12 },
  text: { fontSize: 14, color: colors.sub, textAlign: 'center', marginTop: 8, lineHeight: 20 },
});
