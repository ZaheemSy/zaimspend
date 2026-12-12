import React, { useLayoutEffect, useState } from 'react';
import { View } from 'react-native';
import { Text } from '../components/AppText';
import { listKankPeople } from '../db/kanks';
import { useLiveQuery, useStore } from '../store/useStore';
import { Chip, Screen, styles as ui } from '../components/ui';
import { MultiChips, OneChips, PeriodPicker, PeriodValue, periodRange, Section, SwitchRow } from '../components/ReportControls';
import { ExportPanel } from '../components/ExportPanel';
import {
  buildKanksDoc,
  buildKanksSheets,
  defaultKanksOptions,
  kanksTitle,
  KanksReportKind,
  KanksReportOptions,
  loadKanksReport,
} from '../reports/kanks';
import { pdfBase64 } from '../reports/pdf';
import { xlsxBase64 } from '../reports/xlsx';
import { fileName } from '../reports/doc';
import { colors } from '../theme';
import type { RootScreenProps } from '../navigation/types';

/** Kanks report: summary, one person's statement, or everything. */
export function KanksReportScreen({ route, navigation }: RootScreenProps<'KanksReport'>) {
  const presetPerson = route.params?.personId;
  const currency = useStore(s => s.currency);
  const all = useLiveQuery(() => listKankPeople());
  const people = (all ?? []).filter(p => p.count > 0);

  const [kind, setKind] = useState<KanksReportKind>(presetPerson ? 'person' : 'summary');
  const [personIds, setPersonIds] = useState<string[]>([]);
  const [onePerson, setOnePerson] = useState<string | null>(presetPerson ?? null);
  const [side, setSide] = useState<KanksReportOptions['side']>('both');
  const [includeSettled, setIncludeSettled] = useState(false);
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [period, setPeriod] = useState<PeriodValue>({ preset: 'all', from: null, to: null });

  useLayoutEffect(() => {
    navigation.setOptions({ title: 'Dues report' });
  }, [navigation]);

  const opts = (): KanksReportOptions =>
    defaultKanksOptions({
      kind,
      personIds: kind === 'person' ? (onePerson ? [onePerson] : []) : personIds,
      side,
      includeSettled,
      overdueOnly: kind === 'person' ? false : overdueOnly,
      ...(kind === 'summary' ? { from: null, to: null } : periodRange(period)),
    });

  const make = async (format: 'pdf' | 'xlsx') => {
    const data = await loadKanksReport(opts(), currency);
    const name = fileName(kanksTitle(data).replace(':', ''), format);
    return { name, base64: format === 'pdf' ? await pdfBase64(buildKanksDoc(data)) : xlsxBase64(buildKanksSheets(data)) };
  };

  const missingPerson = kind === 'person' && !onePerson;

  return (
    <Screen>
      <Section title="Report">
        <OneChips
          items={[
            { k: 'summary', label: 'Summary' },
            { k: 'person', label: 'Person statement' },
            { k: 'full', label: 'Full detail' },
          ]}
          value={kind}
          onChange={setKind}
        />
        <Text style={ui.rowSub}>
          {kind === 'summary'
            ? 'One line per person: given, received back, to get, taken, paid back, to give.'
            : kind === 'person'
            ? 'One person: every loan and payment with a running balance, then the loans still open. Good to send to them.'
            : 'The summary, then a statement for every person.'}
        </Text>
      </Section>

      <Section title={kind === 'person' ? 'Person' : 'People'}>
        {people.length === 0 ? (
          <Text style={ui.rowSub}>No dues yet.</Text>
        ) : kind === 'person' ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {people.map(p => (
              <Chip key={p.id} label={p.name} selected={onePerson === p.id} onPress={() => setOnePerson(p.id)} color={colors.purple} />
            ))}
          </View>
        ) : (
          <MultiChips items={people.map(p => ({ id: p.id, label: p.name }))} value={personIds} onChange={setPersonIds} allLabel="Everyone" />
        )}
      </Section>

      <Section title="Side">
        <OneChips
          items={[
            { k: 'both', label: 'Both' },
            { k: 'lent', label: 'To get (I gave)', color: colors.cashIn },
            { k: 'borrowed', label: 'To give (I took)', color: colors.cashOut },
          ]}
          value={side}
          onChange={setSide}
        />
        <SwitchRow
          label="Include settled"
          sub="Off: people and loans that are fully paid are left out"
          value={includeSettled}
          onChange={setIncludeSettled}
        />
        {kind !== 'person' ? (
          <SwitchRow label="Overdue only" sub="Only people with a loan past its pay-back date" value={overdueOnly} onChange={setOverdueOnly} />
        ) : null}
      </Section>

      {kind !== 'summary' ? (
        <Section title="Statement period" hint="Earlier lines are added up into one 'Brought forward' line.">
          <PeriodPicker value={period} onChange={setPeriod} />
        </Section>
      ) : null}

      {missingPerson ? <Text style={{ color: colors.danger, marginBottom: 8 }}>Choose a person.</Text> : null}
      <ExportPanel make={make} disabled={missingPerson || people.length === 0} />
    </Screen>
  );
}
