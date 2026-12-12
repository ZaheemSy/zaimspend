import React, { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { Text } from './AppText';
import { openReport, ReportFile, ReportFormat, saveReport, shareReport, writeReport } from '../reports/exporter';
import { Button } from './ui';
import { Icon } from './Icon';
import { colors, radius, shadow } from '../theme';

/**
 * "PDF" / "Excel" buttons. `make` builds the file content (base64) and its name;
 * once made, the file can be opened, shared or saved to the backup folder.
 */
export function ExportPanel({
  make,
  disabled,
}: {
  make: (format: ReportFormat) => Promise<{ name: string; base64: string }>;
  disabled?: boolean;
}) {
  const [busy, setBusy] = useState<ReportFormat | null>(null);
  const [file, setFile] = useState<ReportFile | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const run = async (format: ReportFormat) => {
    setBusy(format);
    setSaved(null);
    try {
      const { name, base64 } = await make(format);
      const f = await writeReport(name, format, base64);
      setFile(f);
    } catch (e: any) {
      Alert.alert('Could not make the report', e?.message ?? String(e));
    } finally {
      setBusy(null);
    }
  };

  const act = async (fn: () => Promise<any>) => {
    try {
      await fn();
    } catch (e: any) {
      Alert.alert('Something went wrong', e?.message ?? String(e));
    }
  };

  return (
    <View>
      {file ? (
        <View style={s.result}>
          <View style={s.fileRow}>
            <View style={[s.fileIcon, { backgroundColor: file.format === 'pdf' ? colors.primarySoft : colors.cashInSoft }]}>
              <Icon name={file.format === 'pdf' ? 'file-text' : 'file-spreadsheet'} size={20} color={file.format === 'pdf' ? colors.primary : colors.cashIn} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.fileName} numberOfLines={2}>
                {file.name}
              </Text>
              <Text style={s.fileSub}>Ready</Text>
            </View>
            <Pressable onPress={() => setFile(null)} hitSlop={10} accessibilityLabel="Close">
              <Icon name="x" size={18} color={colors.sub} />
            </Pressable>
          </View>
          <View style={s.actions}>
            <Action
              icon="eye"
              label="Open"
              onPress={() =>
                act(async () => {
                  const ok = await openReport(file);
                  if (!ok) Alert.alert('No app to open it', file.format === 'pdf' ? 'Install a PDF viewer, or share it instead.' : 'Install Google Sheets or Excel, or share it instead.');
                })
              }
            />
            <Action icon="share" label="Share" onPress={() => act(() => shareReport(file))} />
            <Action icon="folder-open" label="Save" onPress={() => act(async () => setSaved(await saveReport(file)))} />
          </View>
          {saved ? <Text style={s.saved}>Saved in {saved}</Text> : null}
        </View>
      ) : null}
      <View style={s.row}>
        <Button
          title="PDF"
          icon="file-text"
          onPress={() => run('pdf')}
          loading={busy === 'pdf'}
          disabled={disabled || !!busy}
          style={{ flex: 1, marginRight: 8 }}
        />
        <Button
          title="Excel"
          icon="file-spreadsheet"
          color={colors.cashIn}
          onPress={() => run('xlsx')}
          loading={busy === 'xlsx'}
          disabled={disabled || !!busy}
          style={{ flex: 1 }}
        />
      </View>

    </View>
  );
}

function Action({ icon, label, onPress }: { icon: string; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.action, pressed && { opacity: 0.7 }]}>
      <Icon name={icon} size={20} color={colors.primary} />
      <Text style={s.actionText}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row' },
  result: { backgroundColor: colors.card, borderRadius: radius.lg, padding: 14, marginBottom: 12, ...shadow },
  fileRow: { flexDirection: 'row', alignItems: 'center' },
  fileIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  fileName: { fontSize: 14, fontWeight: '700', color: colors.text },
  fileSub: { fontSize: 12, color: colors.cashIn, marginTop: 2, fontWeight: '700' },
  actions: { flexDirection: 'row', marginTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: 10 },
  action: { flex: 1, alignItems: 'center', paddingVertical: 6 },
  actionText: { fontSize: 13, fontWeight: '700', color: colors.primary, marginTop: 4 },
  saved: { fontSize: 12, color: colors.sub, marginTop: 8, textAlign: 'center' },
});
