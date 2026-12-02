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
import { getBank } from './db/repo';
import { TabBar } from './components/TabBar';
import { HomeScreen } from './screens/HomeScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { CategoriesScreen } from './screens/CategoriesScreen';
import { BackupScreen } from './screens/BackupScreen';
import { BankSetupScreen } from './screens/BankSetupScreen';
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
      Backup: 'backup',
    },
  },
};

const theme = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, primary: colors.primary, background: colors.bg, card: colors.card, text: colors.text },
};

function HeaderLogo() {
  return <Image source={require('./assets/logo.png')} style={{ width: 150, height: 50 }} resizeMode="contain" />;
}

/** Top right of Home: opens Kanks (money lent and borrowed). */
function KanksHeaderButton() {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  return (
    <Pressable
      onPress={() => nav.navigate('Kanks')}
      accessibilityLabel="Kanks"
      hitSlop={8}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: colors.purpleSoft,
        borderRadius: 999,
        paddingHorizontal: 12,
        paddingVertical: 7,
        marginRight: 14,
        opacity: pressed ? 0.75 : 1,
      })}>
      <Icon name="hand-coins" size={17} color={colors.purple} strokeWidth={2.4} />
      <Text style={{ color: colors.purple, fontWeight: '800', fontSize: 14, marginLeft: 6 }}>Kanks</Text>
    </Pressable>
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
        options={{ headerTitle: () => <HeaderLogo />, headerRight: () => <KanksHeaderButton /> }}
      />
      <Tab.Screen name="Managers" component={ManagersScreen} />
      <Tab.Screen name="Bank" component={BankScreen} options={{ title: 'Bank account' }} />
      <Tab.Screen name="Settings" component={SettingsScreen} />
    </Tab.Navigator>
  );
}

/** Handles "Open with ZaimSpend" on a backup .json (from WhatsApp, Files…). */
function useIncomingBackupFiles(ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    const check = async () => {
      const uri = await ZaimNative.consumeIncomingFile().catch(() => null);
      if (!uri) return;
      const go = (tries = 0) => {
        if (navigationRef.isReady()) navigationRef.navigate('Backup', { incomingUri: uri });
        else if (tries < 20) setTimeout(() => go(tries + 1), 150);
      };
      go();
    };
    check();
    const sub = zaimEvents?.addListener(INCOMING_FILE_EVENT, () => check());
    const app = AppState.addEventListener('change', s => {
      if (s === 'active') {
        check();
        updateWidget().catch(() => {});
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
  const [needsBank, setNeedsBank] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [animDone, setAnimDone] = useState(false);
  const [splashGone, setSplashGone] = useState(false);

  useEffect(() => {
    initDb()
      .then(() => syncAllKankExtras())
      .then(() => useStore.getState().reload())
      .then(() => getBank())
      .then(bank => {
        setNeedsBank(!bank.isSetup);
        setReady(true);
        updateWidget().catch(() => {});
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
        <NavigationContainer ref={navigationRef} linking={linking} theme={theme}>
          <Stack.Navigator
            initialRouteName={needsBank ? 'BankSetup' : 'Tabs'}
            screenOptions={{
              headerTitleStyle: { fontWeight: '800' },
              headerStyle: { backgroundColor: colors.bg },
              headerShadowVisible: false,
              headerTintColor: colors.text,
              contentStyle: { backgroundColor: colors.bg },
            }}>
            <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
            <Stack.Screen name="BankSetup" component={BankSetupScreen} options={{ title: 'Welcome' }} />
            <Stack.Screen name="Books" component={BooksScreen} options={{ title: 'Books' }} />
            <Stack.Screen name="PettyList" component={PettyListScreen} options={{ title: 'Perse' }} />
            <Stack.Screen name="Parties" component={PartiesScreen} />
            <Stack.Screen name="Party" component={PartyScreen} />
            <Stack.Screen name="PartyForm" component={PartyFormScreen} />
            <Stack.Screen name="Book" component={BookScreen} options={{ title: 'Book' }} />
            <Stack.Screen name="Months" component={MonthsScreen} options={{ title: 'Months' }} />
            <Stack.Screen name="MonthBooks" component={MonthBooksScreen} options={{ title: 'Month' }} />
            <Stack.Screen name="Logs" component={LogsScreen} options={{ title: 'Logs' }} />
            <Stack.Screen name="Petty" component={PettyScreen} options={{ title: 'Perse' }} />
            <Stack.Screen name="BookForm" component={BookFormScreen} options={{ title: 'Book' }} />
            <Stack.Screen name="PettyForm" component={PettyFormScreen} options={{ title: 'Perse' }} />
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
