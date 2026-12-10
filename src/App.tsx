import React, { useEffect, useState } from 'react';
import { AppState, Image, Pressable, StatusBar, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  createNavigationContainerRef,
  DefaultTheme,
  LinkingOptions,
  NavigationContainer,
  useNavigation,
} from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { initDb } from './db/database';
import { syncAllKankExtras } from './db/kanks';
import { useStore } from './store/useStore';
import { updateWidget } from './widget/updateWidget';
import { INCOMING_FILE_EVENT, ZaimNative, zaimEvents } from './native/ZaimNative';
import { colors } from './theme';
import type { RootStackParamList, TabParamList } from './navigation/types';
import { TabBar } from './components/TabBar';
import { HomeScreen } from './screens/HomeScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { CategoriesScreen } from './screens/CategoriesScreen';
import { BackupScreen } from './screens/BackupScreen';
import { ActivationScreen } from './screens/ActivationScreen';
import { activationState } from './activation';
import { BankScreen } from './screens/BankScreen';
import { BookScreen, PettyScreen } from './screens/LedgerScreen';
import { PettyListScreen } from './screens/PettyListScreen';
import { PettyFormScreen } from './screens/PettyFormScreen';
import { BookFormScreen } from './screens/BookFormScreen';
import { EntryScreen, QuickEntryScreen } from './screens/EntryScreen';
import { KanksScreen } from './screens/KanksScreen';
import { BooksScreen } from './screens/BooksScreen';
import { ReportScreen } from './screens/ReportScreen';
import { KanksReportScreen } from './screens/KanksReportScreen';
import { ManagersScreen } from './screens/ManagersScreen';
import { PartiesScreen, PartyFormScreen, PartyScreen } from './screens/PartiesScreen';
import { KankPersonScreen } from './screens/KankPersonScreen';
import { KankPersonFormScreen } from './screens/KankPersonFormScreen';
import { KankTxnScreen } from './screens/KankTxnScreen';
import { KankExtrasScreen } from './screens/KankExtrasScreen';
import { MonthBooksScreen, MonthsScreen } from './screens/MonthsScreen';
import { LogsScreen } from './screens/LogsScreen';
import { ChartsScreen } from './screens/ChartsScreen';
import { RemindersScreen } from './screens/RemindersScreen';
import { ReminderFormScreen } from './screens/ReminderFormScreen';
import { syncReminderAlarms } from './reminders/alarms';
import { dayStr, listReminders } from './db/reminders';
import { useLiveQuery } from './store/useStore';
import { Icon } from './components/Icon';
import { AnimatedSplash } from './components/AnimatedSplash';

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<TabParamList>();
export const navigationRef = createNavigationContainerRef<RootStackParamList>();

/** zaimspend://app/home, /petty, /bank, /add ... */
const linking: LinkingOptions<RootStackParamList> = {
  prefixes: ['zaimspend://app'],
  config: {
    screens: {
      Tabs: { screens: { Home: 'home', Managers: 'managers', Bank: 'bank', Settings: 'settings' } },
      PettyList: 'petty',
      QuickEntry: 'add',
      Kanks: 'kanks',
      Reminders: 'reminders',
      Backup: 'backup',
    },
  },
};

const theme = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, primary: colors.primary, background: colors.bg, card: colors.card, text: colors.text },
};

function HeaderLogo() {
  return <Image source={require('./assets/spendox-logo.png')} style={{ height: 30, aspectRatio: 900 / 176 }} resizeMode="contain" />;
}

/** A pill in the Home header (Reminders, Kanks). */
function HeaderPill({
  label,
  icon,
  color,
  bg,
  badge,
  onPress,
}: {
  label: string;
  icon: string;
  color: string;
  bg: string;
  badge?: number;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={label}
      hitSlop={6}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: bg,
        borderRadius: 999,
        paddingHorizontal: 11,
        paddingVertical: 7,
        marginLeft: 8,
        opacity: pressed ? 0.75 : 1,
      })}>
      <Icon name={icon} size={16} color={color} strokeWidth={2.4} />
      <Text style={{ color, fontWeight: '800', fontSize: 14, marginLeft: 5 }}>{label}</Text>
      {badge ? (
        <View
          style={{
            position: 'absolute',
            top: -5,
            right: -4,
            minWidth: 18,
            height: 18,
            borderRadius: 9,
            paddingHorizontal: 4,
            backgroundColor: colors.danger,
            alignItems: 'center',
            justifyContent: 'center',
          }}>
          <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '900' }}>{badge > 9 ? '9+' : badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

/** Top right of Home: Reminders (badge = late or due today) and Kanks (money lent and borrowed). */
function HomeHeaderButtons() {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const reminders = useLiveQuery(() => listReminders());
  const todayStr = dayStr(new Date());
  const due = (reminders ?? []).filter(r => !r.doneAt && r.dueDay <= todayStr).length;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginRight: 14 }}>
      <HeaderPill
        label="Reminders"
        icon="bell"
        color={colors.primary}
        bg={colors.primarySoft}
        badge={due}
        onPress={() => nav.navigate('Reminders')}
      />
      <HeaderPill label="Kanks" icon="hand-coins" color={colors.purple} bg={colors.purpleSoft} onPress={() => nav.navigate('Kanks')} />
    </View>
  );
}

function Tabs() {
  return (
    <Tab.Navigator
      tabBar={props => <TabBar {...props} />}
      screenOptions={{
        headerTitleStyle: { fontWeight: '900', fontSize: 22 },
        headerStyle: { backgroundColor: colors.bg },
        headerShadowVisible: false,
        headerTitleAlign: 'left',
      }}>
      <Tab.Screen
        name="Home"
        component={HomeScreen}
        options={{ headerTitle: () => <HeaderLogo />, headerRight: () => <HomeHeaderButtons /> }}
      />
      <Tab.Screen name="Managers" component={ManagersScreen} />
      <Tab.Screen name="Bank" component={BankScreen} options={{ title: 'Bank account' }} />
      <Tab.Screen name="Settings" component={SettingsScreen} />
    </Tab.Navigator>
  );
}

/** A trial code can run out while the app is open: back to the Activation page when it has. */
async function checkActivation() {
  const state = await activationState().catch(() => 'active' as const);
  if (state === 'active' || !navigationRef.isReady()) return;
  // Backup stays open: an ended code must never stop people saving their data.
  const current = navigationRef.getCurrentRoute()?.name;
  if (current === 'Activation' || current === 'Backup') return;
  navigationRef.reset({ index: 0, routes: [{ name: 'Activation', params: { ended: state === 'ended' } }] });
}

/** Handles "Open with Spendox" on a backup .json (from WhatsApp, Files…). */
function useIncomingBackupFiles(ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    const check = async () => {
      const uri = await ZaimNative.consumeIncomingFile().catch(() => null);
      if (!uri) return;
      const go = (tries = 0) => {
        if (!navigationRef.isReady()) {
          if (tries < 20) setTimeout(() => go(tries + 1), 150);
          return;
        }
        // Not before the app is activated.
        if (navigationRef.getCurrentRoute()?.name === 'Activation') return;
        navigationRef.navigate('Backup', { incomingUri: uri });
      };
      go();
    };
    check();
    const sub = zaimEvents?.addListener(INCOMING_FILE_EVENT, () => check());
    const app = AppState.addEventListener('change', s => {
      if (s === 'active') {
        checkActivation();
        check();
        updateWidget().catch(() => {});
        // Alarm text says "due in N days" and times passed while away: set them again.
        syncReminderAlarms().catch(() => {});
      }
    });
    return () => {
      sub?.remove();
      app.remove();
    };
  }, [ready]);
}

export default function App() {
  const [ready, setReady] = useState(false);
  const [activation, setActivation] = useState<'active' | 'none' | 'ended'>('none');
  const [error, setError] = useState<string | null>(null);
  const [animDone, setAnimDone] = useState(false);
  const [splashGone, setSplashGone] = useState(false);

  useEffect(() => {
    initDb()
      .then(() => syncAllKankExtras())
      .then(() => useStore.getState().reload())
      .then(() => activationState())
      .then(state => {
        setActivation(state);
        setReady(true);
        updateWidget().catch(() => {});
        syncReminderAlarms().catch(() => {});
      })
      .catch(e => setError(String(e?.message ?? e)));
  }, []);

  useIncomingBackupFiles(ready);

  // The animated splash plays once, then fades out when the database is open too.
  const splash = splashGone ? null : (
    <AnimatedSplash
      onAnimationDone={() => setAnimDone(true)}
      hide={animDone && (ready || !!error)}
      onHidden={() => setSplashGone(true)}
    />
  );

  let content: React.ReactNode = null;
  if (error) {
    content = (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <Text style={{ color: colors.danger, fontWeight: '700' }}>Could not open the database</Text>
        <Text style={{ color: colors.sub, marginTop: 8 }}>{error}</Text>
      </View>
    );
  } else if (ready) {
    content = (
      <SafeAreaProvider>
        <StatusBar barStyle="dark-content" />
        <NavigationContainer
          ref={navigationRef}
          linking={activation === 'active' ? linking : undefined}
          theme={theme}>
          <Stack.Navigator
            initialRouteName={activation === 'active' ? 'Tabs' : 'Activation'}
            screenOptions={{
              headerTitleStyle: { fontWeight: '800' },
              headerStyle: { backgroundColor: colors.bg },
              headerShadowVisible: false,
              headerTintColor: colors.text,
              contentStyle: { backgroundColor: colors.bg },
            }}>
            <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
            <Stack.Screen
              name="Activation"
              component={ActivationScreen}
              options={{ headerShown: false }}
              initialParams={{ ended: activation === 'ended' }}
            />
            <Stack.Screen name="Books" component={BooksScreen} options={{ title: 'Books' }} />
            <Stack.Screen name="PettyList" component={PettyListScreen} options={{ title: 'Wallet' }} />
            <Stack.Screen name="Parties" component={PartiesScreen} />
            <Stack.Screen name="Party" component={PartyScreen} />
            <Stack.Screen name="PartyForm" component={PartyFormScreen} />
            <Stack.Screen name="Book" component={BookScreen} options={{ title: 'Book' }} />
            <Stack.Screen name="Charts" component={ChartsScreen} options={{ title: 'Charts' }} />
            <Stack.Screen name="Months" component={MonthsScreen} options={{ title: 'Months' }} />
            <Stack.Screen name="MonthBooks" component={MonthBooksScreen} options={{ title: 'Month' }} />
            <Stack.Screen
              name="Logs"
              component={LogsScreen}
              options={({ route }) => ({ title: route.params?.kanks ? 'Kanks log' : 'Logs' })}
            />
            <Stack.Screen name="Reminders" component={RemindersScreen} options={{ title: 'Reminders' }} />
            <Stack.Screen name="ReminderForm" component={ReminderFormScreen} options={{ title: 'Reminder' }} />
            <Stack.Screen name="Petty" component={PettyScreen} options={{ title: 'Wallet' }} />
            <Stack.Screen name="BookForm" component={BookFormScreen} options={{ title: 'Book' }} />
            <Stack.Screen name="PettyForm" component={PettyFormScreen} options={{ title: 'Wallet' }} />
            <Stack.Screen name="Entry" component={EntryScreen} options={{ title: 'Entry' }} />
            <Stack.Screen name="QuickEntry" component={QuickEntryScreen} options={{ title: 'Quick entry' }} />
            <Stack.Screen name="Categories" component={CategoriesScreen} options={{ title: 'Categories' }} />
            <Stack.Screen name="Backup" component={BackupScreen} options={{ title: 'Backup & restore' }} />
            <Stack.Screen name="Kanks" component={KanksScreen} options={{ title: 'Kanks' }} />
            <Stack.Screen name="Report" component={ReportScreen} options={{ title: 'Report' }} />
            <Stack.Screen name="KanksReport" component={KanksReportScreen} options={{ title: 'Kanks report' }} />
            <Stack.Screen name="KankPerson" component={KankPersonScreen} options={{ title: 'Kanks' }} />
            <Stack.Screen name="KankExtras" component={KankExtrasScreen} options={{ title: 'Extra payments' }} />
            <Stack.Screen name="KankPersonForm" component={KankPersonFormScreen} options={{ title: 'Person' }} />
            <Stack.Screen name="KankTxn" component={KankTxnScreen} options={{ title: 'Kanks' }} />
          </Stack.Navigator>
        </NavigationContainer>
      </SafeAreaProvider>
    );
  }

  // The splash keeps the same place in the tree, so it keeps playing while the database opens.
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {content}
      {splash}
    </View>
  );
}
