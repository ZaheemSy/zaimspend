import React from 'react';
import { Pressable, ToastAndroid } from 'react-native';
import { getPin, Pin, samePin, setPin } from '../pin';
import { dataChanged, useLiveQuery } from '../store/useStore';
import { Icon } from './Icon';
import { colors } from '../theme';

/** 📌 in a page header: pin this page so the app opens on it (see pin.ts); tap again to unpin. */
export function PinButton({ name, params }: Pin) {
  const pinned = useLiveQuery(() => getPin(), []);
  const on = samePin(pinned, { name, params });
  const toggle = async () => {
    await setPin(on ? null : { name, params });
    ToastAndroid.show(on ? 'Unpinned. Spendox opens on Home' : 'Pinned. Spendox will open here', ToastAndroid.SHORT);
    await dataChanged();
  };
  return (
    <Pressable onPress={toggle} hitSlop={10} accessibilityLabel={on ? 'Unpin this page' : 'Pin this page'} style={{ padding: 4 }}>
      <Icon name="pin" size={21} color={on ? colors.primary : colors.faint} fill={on ? colors.primary : 'none'} />
    </Pressable>
  );
}
