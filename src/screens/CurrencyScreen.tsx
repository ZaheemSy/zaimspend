import React, { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/AppText';
import { getMeta, setMeta } from '../db/repo';
import { dataChanged, useLiveQuery, useStore } from '../store/useStore';
import { SearchBar } from '../components/ui';
import { SlidingTabs } from '../components/SlidingTabs';
import { Icon } from '../components/Icon';
import { COUNTRIES, CURRENCIES, currencyHome, currencyName, flag, QUICK_CURRENCIES } from '../utils/currencies';
import { currencySign, formatMoney } from '../utils/money';
import { colors, radius } from '../theme';

type Tab = 'countries' | 'currencies';
type Row = { key: string; flag: string; title: string; sub: string; code: string; country: string };

/** Lower case without accents, so "curacao" finds "Curaçao". */
const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

const COUNTRY_ROWS: Row[] = COUNTRIES.map(([iso, name, code]) => ({
  key: `c-${iso}`,
  flag: flag(iso),
  title: name,
  sub: `${currencyName(code)} · ${code}`,
  code,
  country: iso,
}));

const CURRENCY_ROWS: Row[] = Object.keys(CURRENCIES)
  .sort((a, b) => currencyName(a).localeCompare(currencyName(b)))
  .map(code => {
    const used = COUNTRIES.filter(c => c[2] === code);
    return {
      key: `m-${code}`,
      flag: flag(currencyHome(code)),
      title: currencyName(code),
      sub: used.length > 1 ? `${code} · ${used.length} countries` : `${code}${used[0] ? ` · ${used[0][1]}` : ''}`,
      code,
      country: '',
    };
  });

/** Text searched for each row: names, code, sign, and for a currency every country that uses it. */
const HAY = new Map<string, string>([
  ...COUNTRY_ROWS.map(r => [r.key, norm(`${r.title} ${r.sub} ${currencySign(r.code)}`)] as [string, string]),
  ...CURRENCY_ROWS.map(
    r =>
      [
        r.key,
        norm(`${r.title} ${r.code} ${currencySign(r.code)} ${COUNTRIES.filter(c => c[2] === r.code).map(c => c[1]).join(' ')}`),
      ] as [string, string],
  ),
]);

/**
 * Settings > Currency: pick the sign the app shows, by quick pick, country or currency. Saved in meta `currency`
 * (code) and `currency_country` (ISO country picked from the Countries list, else ''). Amounts are never converted.
 */
export function CurrencyScreen() {
  const currency = useStore(s => s.currency);
  const country = useLiveQuery(() => getMeta('currency_country'), []) ?? '';
  const [tab, setTab] = useState<Tab>('countries');
  const [q, setQ] = useState('');

  const pick = async (code: string, iso = '') => {
    await setMeta('currency', code);
    await setMeta('currency_country', iso);
    await dataChanged();
  };

  const rows = useMemo(() => {
    const all = tab === 'countries' ? COUNTRY_ROWS : CURRENCY_ROWS;
    const nq = norm(q.trim());
    return nq ? all.filter(r => HAY.get(r.key)!.includes(nq)) : all;
  }, [tab, q]);

  // Countries tab: the country picked, or (after a quick / currency pick) the currency's home country.
  const chosen = (r: Row) =>
    r.code === currency && (tab === 'currencies' || r.country === (country || currencyHome(currency)));
  const countryName = COUNTRIES.find(c => c[0] === country)?.[1];
  const homeFlag = flag(country || currencyHome(currency));

  const header = (
    <View>
      <View style={s.current}>
        <View style={s.bigSign}>
          <Text style={s.bigSignText} numberOfLines={1} adjustsFontSizeToFit>
            {currencySign(currency)}
          </Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.curLabel}>CURRENT CURRENCY</Text>
          <Text style={s.curName}>
            {homeFlag ? `${homeFlag}  ` : ''}
            {currencyName(currency)}
          </Text>
          <Text style={s.curSub}>
            {currency}
            {countryName ? ` · ${countryName}` : ''} · e.g. {formatMoney(125075, currency)}
          </Text>
        </View>
      </View>
      <View style={s.note}>
        <Icon name="info" size={16} color={colors.sub} />
        <Text style={s.noteText}>Only the sign changes. Your amounts stay the same: nothing is converted.</Text>
      </View>

      <Text style={s.section}>Quick pick</Text>
      <View style={s.quick}>
        {QUICK_CURRENCIES.map(code => {
          const on = code === currency;
          return (
            <Pressable key={code} onPress={() => pick(code)} style={[s.chip, on && s.chipOn]}>
              <Text style={[s.chipSign, on && { color: '#fff' }]} numberOfLines={1}>
                {currencySign(code)}
              </Text>
              <Text style={[s.chipCode, on && { color: '#fff' }]}>{code}</Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={s.section}>All currencies</Text>
      <SearchBar value={q} onChange={setQ} placeholder="Search country, currency or sign" />
      <SlidingTabs
        tabs={[
          { k: 'countries', label: `Countries (${COUNTRY_ROWS.length})`, icon: 'globe' },
          { k: 'currencies', label: `Currencies (${CURRENCY_ROWS.length})`, icon: 'banknote' },
        ]}
        value={tab}
        onChange={setTab}
        style={{ marginTop: 10, marginBottom: 6 }}
      />
      {!rows.length ? <Text style={s.none}>Nothing found for "{q.trim()}"</Text> : null}
    </View>
  );

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
      data={rows}
      keyExtractor={r => r.key}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={header}
      initialNumToRender={20}
      renderItem={({ item: r }) => {
        const on = chosen(r);
        return (
          <Pressable onPress={() => pick(r.code, r.country)} style={[s.row, on && s.rowOn]}>
            <Text style={s.flag}>{r.flag || '🏳️'}</Text>
            <View style={{ flex: 1 }}>
              <Text style={s.rowTitle} numberOfLines={1}>
                {r.title}
              </Text>
              <Text style={s.rowSub} numberOfLines={1}>
                {r.sub}
              </Text>
            </View>
            <View style={[s.sign, on && s.signOn]}>
              <Text style={[s.signText, on && { color: '#fff' }]} numberOfLines={1}>
                {currencySign(r.code)}
              </Text>
            </View>
            {on ? <Icon name="check" size={20} color={colors.cashIn} /> : <View style={{ width: 20 }} />}
          </Pressable>
        );
      }}
    />
  );
}

const s = StyleSheet.create({
  current: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  bigSign: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  bigSignText: { fontSize: 28, fontWeight: '800', color: colors.primary },
  curLabel: { fontSize: 11, fontWeight: '800', color: colors.faint, letterSpacing: 1 },
  curName: { fontSize: 18, fontWeight: '800', color: colors.text, marginTop: 2 },
  curSub: { fontSize: 13, color: colors.sub, marginTop: 2 },
  note: { flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 10, paddingHorizontal: 4 },
  noteText: { flex: 1, fontSize: 12.5, color: colors.sub },
  section: { fontSize: 16, fontWeight: '800', color: colors.text, marginTop: 20, marginBottom: 10 },
  quick: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    width: '23%',
    flexGrow: 1,
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipSign: { fontSize: 20, fontWeight: '800', color: colors.text },
  chipCode: { fontSize: 11.5, fontWeight: '700', color: colors.sub, marginTop: 2 },
  none: { textAlign: 'center', color: colors.sub, marginTop: 20 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.card,
    borderRadius: radius.md,
    paddingVertical: 11,
    paddingHorizontal: 12,
    marginTop: 8,
    borderWidth: 1,
    borderColor: colors.card,
  },
  rowOn: { borderColor: colors.cashIn, backgroundColor: colors.cashInSoft },
  flag: { fontSize: 26 },
  rowTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  rowSub: { fontSize: 12.5, color: colors.sub, marginTop: 1 },
  sign: { minWidth: 44, paddingHorizontal: 8, height: 32, borderRadius: 16, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
  signOn: { backgroundColor: colors.cashIn },
  signText: { fontSize: 15, fontWeight: '800', color: colors.text },
});
