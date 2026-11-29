import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { getBank, renameBank, setMeta } from '../db/repo';
import { dataChanged, useStore } from '../store/useStore';
import { Button, Card, Field, ListRow, Screen, SectionTitle } from '../components/ui';
import { colors } from '../theme';
import type { RootStackParamList } from '../navigation/types';

export function SettingsScreen() {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const currency = useStore(s => s.currency);
  const [cur, setCur] = useState(currency);
  const [bankName, setBankName] = useState('');
  const [savedBankName, setSavedBankName] = useState('');

  useEffect(() => {
    getBank().then(b => {
      setBankName(b.name);
      setSavedBankName(b.name);
    });
  }, []);

  const saveCurrency = async () => {
    const v = cur.trim().toUpperCase().slice(0, 5);
    if (!v) return;
    await setMeta('currency', v);
    await dataChanged();
  };

  const saveBank = async () => {
    await renameBank(bankName);
    setSavedBankName(bankName.trim());
    await dataChanged();
  };

  return (
    <Screen>
      <SectionTitle>Data</SectionTitle>
      <View style={{ borderRadius: 14, overflow: 'hidden' }}>
        <ListRow icon="landmark" title="Bank account" subtitle="Deposit, withdraw, see activity" onPress={() => nav.navigate('Tabs', { screen: 'Bank' })} />
        <ListRow icon="tag" title="Categories" subtitle="Cash in and cash out categories" onPress={() => nav.navigate('Categories')} />
        <ListRow icon="file-down" title="Books & Perse report" subtitle="PDF or Excel, with filters" onPress={() => nav.navigate('Report')} />
        <ListRow icon="hand-coins" title="Kanks report" subtitle="What you lent and borrowed, as PDF or Excel" onPress={() => nav.navigate('KanksReport')} />
        <ListRow
          icon="hard-drive"
          title="Backup & restore"
          subtitle="Saved in zaimspend-backup folder, share via WhatsApp"
          onPress={() => nav.navigate('Backup')}
        />
      </View>

      <SectionTitle>Bank account name</SectionTitle>
      <Card>
        <Field value={bankName} onChangeText={setBankName} placeholder="Main account" />
        <Button title="Save name" kind="secondary" onPress={saveBank} disabled={!bankName.trim() || bankName.trim() === savedBankName} />
      </Card>

      <SectionTitle>Currency</SectionTitle>
      <Card>
        <Field value={cur} onChangeText={setCur} autoCapitalize="characters" maxLength={5} placeholder="AED" />
        <Button title="Save currency" kind="secondary" onPress={saveCurrency} disabled={cur.trim().toUpperCase() === currency} />
      </Card>

      <SectionTitle>Widget</SectionTitle>
      <Card>
        <Text style={{ color: colors.sub, lineHeight: 20 }}>
          Long-press your home screen, open Widgets, choose ZaimSpend and drop it on any page. It shows the book or petty
          cash you used last for a quick entry.
        </Text>
      </Card>

      <Text style={{ color: colors.faint, textAlign: 'center', marginTop: 16 }}>ZaimSpend v2.0  ·  data stays on this phone</Text>
    </Screen>
  );
}
