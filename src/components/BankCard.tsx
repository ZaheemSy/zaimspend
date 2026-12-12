import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Pressable, StyleSheet, View } from 'react-native';
import { Text } from './AppText';
import { useFocusEffect } from '@react-navigation/native';
import { Bank } from '../db/repo';
import { useStore } from '../store/useStore';
import { colors, radius, shadow } from '../theme';
import { formatMoney, currencySign } from '../utils/money';
import { Icon } from './Icon';

/**
 * Bank balance is hidden by default.
 *  - eye  = show once: visible until you leave the screen, the app goes to background, or you tap again
 *  - lock = when opened, the balance stays visible everywhere (saved)
 */
export function useBankVisibility() {
  const always = useStore(s => s.bankAlwaysVisible);
  const setAlways = useStore(s => s.setBankAlwaysVisible);
  const [once, setOnce] = useState(false);

  useFocusEffect(
    useCallback(() => {
      return () => setOnce(false);
    }, []),
  );
  useEffect(() => {
    const sub = AppState.addEventListener('change', st => {
      if (st !== 'active') setOnce(false);
    });
    return () => sub.remove();
  }, []);

  return {
    visible: always || once,
    always,
    once,
    toggleOnce: () => setOnce(v => !v),
    toggleLock: () => {
      setOnce(false);
      setAlways(!always);
    },
  };
}

export function maskedMoney(currency: string) {
  return `${currencySign(currency)} ••••••`;
}

export function BankCard({
  bank,
  currency,
  onPress,
  footer,
}: {
  bank: Bank;
  currency: string;
  onPress?: () => void;
  footer?: React.ReactNode;
}) {
  const v = useBankVisibility();
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={s.card}>
      <View style={s.ring} />
      <View style={s.top}>
        <View style={s.badge}>
          <Icon name="landmark" size={18} color={colors.yellow} />
        </View>
        <Text style={s.name} numberOfLines={1}>
          {bank.name}
        </Text>
        {!v.always ? (
          <Pressable onPress={v.toggleOnce} hitSlop={10} style={s.iconBtn} accessibilityLabel="Show balance once">
            <Icon name={v.once ? 'eye-off' : 'eye'} size={20} color="#FFFFFF" />
          </Pressable>
        ) : null}
        <Pressable
          onPress={v.toggleLock}
          hitSlop={10}
          style={[s.iconBtn, v.always && s.iconBtnOn]}
          accessibilityLabel={v.always ? 'Hide balance by default' : 'Always show balance'}>
          <Icon name={v.always ? 'lock-open' : 'lock'} size={18} color="#FFFFFF" />
        </Pressable>
      </View>
      <Text style={s.label}>Total of all books</Text>
      <Text style={[s.amount, v.visible && bank.balance < 0 && { color: '#FFD6D1' }]}>
        {v.visible ? formatMoney(bank.balance, currency) : maskedMoney(currency)}
      </Text>
      {footer}
    </Pressable>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: colors.bank, borderRadius: radius.lg, padding: 20, marginBottom: 12, overflow: 'hidden', ...shadow },
  ring: {
    position: 'absolute',
    width: 180,
    height: 180,
    borderRadius: 90,
    borderWidth: 26,
    borderColor: 'rgba(255,255,255,0.07)',
    right: -50,
    top: -60,
  },
  top: { flexDirection: 'row', alignItems: 'center' },
  badge: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  name: { flex: 1, color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 6,
  },
  iconBtnOn: { backgroundColor: 'rgba(255,255,255,0.18)' },
  label: { color: '#AFC2D6', fontSize: 13, fontWeight: '600', marginTop: 16 },
  amount: { color: '#FFFFFF', fontSize: 32, fontWeight: '800', marginTop: 2, letterSpacing: 0.3 },
});
