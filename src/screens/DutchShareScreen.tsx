import React, { useEffect, useLayoutEffect, useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Text } from '../components/AppText';
import { getGroup } from '../db/dutch';
import { dutchTicketPdf } from '../reports/dutchTicket';
import { openReport, ReportFile, shareReport, writeReport } from '../reports/exporter';
import { ZaimNative } from '../native/ZaimNative';
import { useStore } from '../store/useStore';
import { Button, Screen } from '../components/ui';
import { colors, radius } from '../theme';
import type { RootScreenProps } from '../navigation/types';

type PagePic = { uri: string; width: number; height: number };

/** Go Dutch report as a ticket-style PDF (phone-sized pages "1 / 3"…): preview every page here, then share or open it. */
export function DutchShareScreen({ navigation, route }: RootScreenProps<'DutchShare'>) {
  const { groupId } = route.params;
  const currency = useStore(s => s.currency);
  const { width } = useWindowDimensions();
  const [pdf, setPdf] = useState<ReportFile | null>(null);
  const [pages, setPages] = useState<PagePic[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useLayoutEffect(() => {
    navigation.setOptions({ title: 'Share report' });
  }, [navigation]);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const g = await getGroup(groupId);
        if (!g) throw new Error('Group not found');
        const base = `${g.name.replace(/[^\w\- ]+/g, '').trim() || 'Group'} - Go Dutch`;
        const b64 = await dutchTicketPdf(g, currency);
        const file = await writeReport(`${base}.pdf`, 'pdf', b64);
        const pics = await ZaimNative.renderPdfPages(b64, 'dutch', 2.5);
        if (!live) return;
        setPdf(file);
        setPages(pics);
      } catch (e: any) {
        if (live) setError(e?.message ?? 'Could not make the report');
      }
    })();
    return () => {
      live = false;
    };
  }, [groupId, currency]);

  if (error) {
    return (
      <Screen>
        <Text style={s.error}>{error}</Text>
      </Screen>
    );
  }
  if (!pdf || !pages) {
    return (
      <View style={s.loading}>
        <ActivityIndicator color={colors.pink} size="large" />
        <Text style={s.loadingText}>Making the report…</Text>
      </View>
    );
  }

  const w = width - 32;
  const n = pages.length;
  return (
    <Screen>
      <View style={s.buttons}>
        <Button title="Share PDF" icon="share" color={colors.pink} onPress={() => shareReport(pdf)} style={{ flex: 1 }} />
        <Button
          title="Open PDF"
          icon="external-link"
          kind="secondary"
          onPress={async () => {
            if (!(await openReport(pdf))) setError('No app on this phone opens PDF files.');
          }}
          style={{ flex: 1 }}
        />
      </View>
      <Text style={s.hint}>
        Preview · {n} page{n === 1 ? '' : 's'}. Send it on WhatsApp or any app with Share PDF.
      </Text>
      {pages.map((p, i) => (
        <View key={p.uri} style={{ marginBottom: 14 }}>
          {n > 1 ? (
            <Text style={s.pageLabel}>
              Page {i + 1} of {n}
            </Text>
          ) : null}
          <View style={s.preview}>
            <Image source={{ uri: p.uri }} style={{ width: w, height: (w * p.height) / p.width }} resizeMode="contain" />
          </View>
        </View>
      ))}
    </Screen>
  );
}

const s = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
  loadingText: { marginTop: 12, fontSize: 14, fontWeight: '700', color: colors.sub },
  buttons: { flexDirection: 'row', gap: 10 },
  hint: { fontSize: 12, color: colors.sub, marginTop: 8, marginBottom: 12 },
  pageLabel: { fontSize: 12, fontWeight: '800', color: colors.sub, marginBottom: 6 },
  preview: { borderRadius: radius.lg, overflow: 'hidden' },
  error: { color: colors.danger, fontWeight: '700', marginTop: 10 },
});
