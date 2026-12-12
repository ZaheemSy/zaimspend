import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/AppText';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { listParties } from '../db/parties';
import { useLiveQuery, useStore } from '../store/useStore';
import { Screen } from '../components/ui';
import { Icon } from '../components/Icon';
import { colors, radius, shadow } from '../theme';
import type { RootStackParamList } from '../navigation/types';

type Nav = NativeStackNavigationProp<RootStackParamList>;

/** Bottom tab: the lists the app remembers so they can be picked again next time. */
export function ManagersScreen() {
  const nav = useNavigation<Nav>();
  const categories = useStore(s => s.categories).filter(c => !c.isSystem);
  const subs = useStore(s => s.subcategories);
  const firms = useLiveQuery(() => listParties('firm'));
  const people = useLiveQuery(() => listParties('person'));

  return (
    <Screen>
      <Text style={s.intro}>Everything you pick when adding an entry. Add, rename or remove them here.</Text>
      <Item
        icon="tag"
        color={colors.primary}
        bg={colors.primarySoft}
        title="Categories"
        sub={`${categories.length} categories  ·  ${subs.length} sub-categories`}
        onPress={() => nav.navigate('Categories')}
      />
      <Item
        icon="store"
        color={colors.blue}
        bg={colors.blueSoft}
        title="Firms"
        sub={firms ? `${firms.length} firm${firms.length === 1 ? '' : 's'}  ·  shops and companies` : ' '}
        onPress={() => nav.navigate('Parties', { kind: 'firm' })}
      />
      <Item
        icon="users"
        color={colors.purple}
        bg={colors.purpleSoft}
        title="People"
        sub={people ? `${people.length} ${people.length === 1 ? 'person' : 'people'}  ·  also used in Dues` : ' '}
        onPress={() => nav.navigate('Parties', { kind: 'person' })}
      />
    </Screen>
  );
}

function Item({
  icon,
  color,
  bg,
  title,
  sub,
  onPress,
}: {
  icon: string;
  color: string;
  bg: string;
  title: string;
  sub: string;
  onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.card, pressed && { opacity: 0.85 }]}>
      <View style={[s.icon, { backgroundColor: bg }]}>
        <Icon name={icon} size={24} color={color} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.title}>{title}</Text>
        <Text style={s.sub}>{sub}</Text>
      </View>
      <Icon name="chevron-right" size={20} color={colors.faint} />
    </Pressable>
  );
}

const s = StyleSheet.create({
  intro: { fontSize: 14, color: colors.sub, marginBottom: 14, lineHeight: 20 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: 16,
    marginBottom: 12,
    ...shadow,
  },
  icon: { width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginRight: 14 },
  title: { fontSize: 17, fontWeight: '900', color: colors.text },
  sub: { fontSize: 13, color: colors.sub, marginTop: 3 },
});
