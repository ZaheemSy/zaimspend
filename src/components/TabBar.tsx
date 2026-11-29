import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from './Icon';
import { colors, radius, shadow } from '../theme';

const META: Record<string, { label: string; icon: string }> = {
  Home: { label: 'Home', icon: 'house' },
  Managers: { label: 'Managers', icon: 'layers' },
  Bank: { label: 'Bank', icon: 'landmark' },
  Settings: { label: 'Settings', icon: 'settings' },
};

/** Floating rounded tab bar with a raised orange "Add" button in the middle. */
export function TabBar({ state, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const routes = state.routes;
  const half = Math.ceil(routes.length / 2);

  const item = (route: (typeof routes)[number], index: number) => {
    const focused = state.index === index;
    const m = META[route.name] ?? { label: route.name, icon: 'layers' };
    return (
      <Pressable
        key={route.key}
        accessibilityRole="button"
        accessibilityState={focused ? { selected: true } : {}}
        onPress={() => {
          const ev = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !ev.defaultPrevented) navigation.navigate(route.name);
        }}
        style={[s.item, focused && s.itemOn]}>
        <Icon name={m.icon} size={22} color={focused ? colors.primary : colors.sub} strokeWidth={focused ? 2.4 : 2} />
        <Text style={[s.label, focused && { color: colors.primary }]} numberOfLines={1}>
          {m.label}
        </Text>
      </Pressable>
    );
  };

  return (
    <View style={[s.wrap, { paddingBottom: Math.max(insets.bottom, 8) }]}>
      <View style={s.bar}>
        {routes.slice(0, half).map((r, i) => item(r, i))}
        <View style={s.fabSlot}>
          <Pressable
            onPress={() => navigation.getParent()?.navigate('QuickEntry')}
            accessibilityLabel="Add entry"
            style={({ pressed }) => [s.fab, pressed && { transform: [{ scale: 0.95 }] }]}>
            <Icon name="plus" size={28} color="#FFFFFF" strokeWidth={2.8} />
          </Pressable>
          <Text style={s.label}>Add</Text>
        </View>
        {routes.slice(half).map((r, i) => item(r, i + half))}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { backgroundColor: colors.bg, paddingHorizontal: 12, paddingTop: 4 },
  bar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    backgroundColor: colors.card,
    borderRadius: 30,
    paddingHorizontal: 6,
    paddingVertical: 6,
    ...shadow,
    elevation: 8,
  },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 8, borderRadius: radius.lg },
  itemOn: { backgroundColor: colors.primarySoft },
  label: { fontSize: 11, fontWeight: '700', color: colors.sub, marginTop: 3 },
  fabSlot: { flex: 1, alignItems: 'center', paddingBottom: 6 },
  fab: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -30,
    borderWidth: 4,
    borderColor: colors.card,
    shadowColor: colors.primary,
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 10,
  },
});
