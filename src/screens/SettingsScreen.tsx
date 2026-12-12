import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Text } from '../components/AppText';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { getBank, renameBank } from '../db/repo';
import { dataChanged, useLiveQuery, useStore } from '../store/useStore';
import { getPin, pinLabel, setPin } from '../pin';
import { Button, Card, Field, ListRow, Screen, SectionTitle } from '../components/ui';
import { colors } from '../theme';
import { currencySign } from '../utils/money';
import { currencyName } from '../utils/currencies';
import type { RootStackParamList } from '../navigation/types';

export function SettingsScreen() {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const currency = useStore(s => s.currency);
  const pinName = useLiveQuery(async () => {
    const p = await getPin();
    return p ? await pinLabel(p) : null;
  }, []);
  const [bankName, setBankName] = useState('');
  const [savedBankName, setSavedBankName] = useState('');

  useEffect(() => {
    getBank().then(b => {
      setBankName(b.name);
      setSavedBankName(b.name);
    });
  }, []);

  const saveBank = async () => {
    await renameBank(bankName);
    setSavedBankName(bankName.trim());
    await dataChanged();
  };

  return (
    <Screen>
      <SectionTitle>Data</SectionTitle>
      <View style={{ borderRadius: 14, overflow: 'hidden' }}>
        <ListRow icon="file-down" title="Books & wallets report" subtitle="PDF or Excel, with filters" onPress={() => nav.navigate('Report')} />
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

      <SectionTitle>Currency settings</SectionTitle>
      <View style={{ borderRadius: 14, overflow: 'hidden' }}>
        <ListRow
          icon="coins"
          title={`Currency  ·  ${currencySign(currency)}`}
          subtitle={`${currencyName(currency)} (${currency}). Change the sign, by country or currency`}
          onPress={() => nav.navigate('Currency')}
        />
      </View>

      <SectionTitle>Start page</SectionTitle>
      <View style={{ borderRadius: 14, overflow: 'hidden' }}>
        <ListRow
          icon="pin"
          title={pinName ? `Opens on: ${pinName}` : 'Opens on: Home'}
          subtitle={pinName ? 'Tap to unpin and open on Home again' : 'Tap the pin at the top of a page to open the app there'}
          onPress={
            pinName
              ? async () => {
                  await setPin(null);
                  await dataChanged();
                }
              : undefined
          }
        />
      </View>

      <SectionTitle>Widget</SectionTitle>
      <Card>
        <Text style={{ color: colors.sub, lineHeight: 20 }}>
          Long-press your home screen, open Widgets, choose Spendox and drop it on any page. It shows the book or wallet
          you used last for a quick entry.
        </Text>
      </Card>

      <Text style={{ color: colors.faint, textAlign: 'center', marginTop: 16 }}>Spendox v2.0  ·  data stays on this phone</Text>
    </Screen>
  );
}
