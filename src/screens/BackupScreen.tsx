import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';
import { Text } from '../components/AppText';
import { useFocusEffect } from '@react-navigation/native';
import { BackupFileInfo, BackupFolder, ZaimNative } from '../native/ZaimNative';
import { backupNow, BackupPayload, formatBytes, readBackupFile, restoreBackup, BACKUP_FOLDER_NAME } from '../backup/backup';
import { getMeta, hasAnyData, setMeta } from '../db/repo';
import { dataChanged, useLiveQuery } from '../store/useStore';
import { Button, Card, Screen, SectionTitle } from '../components/ui';
import { Icon } from '../components/Icon';
import { colors, radius } from '../theme';
import { formatDateTime, nowISO } from '../utils/date';
import type { RootScreenProps } from '../navigation/types';
import { activationState } from '../activation';

export function BackupScreen({ route, navigation }: RootScreenProps<'Backup'>) {
  const hasData = useLiveQuery(() => hasAnyData()) ?? false;
  const [folder, setFolder] = useState<BackupFolder | null | undefined>(undefined);
  const [files, setFiles] = useState<BackupFileInfo[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [lastBackup, setLastBackup] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const f = await ZaimNative.getBackupFolder();
      setFolder(f);
      setFiles(f ? await ZaimNative.listBackups() : []);
    } catch (e: any) {
      setFolder(null);
      console.warn(e);
    }
    setLastBackup(await getMeta('last_backup_at'));
  }, []);

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  // Opened with a .json file from WhatsApp / Files
  const incomingUri = route.params?.incomingUri;
  useEffect(() => {
    if (incomingUri) {
      navigation.setParams({ incomingUri: undefined });
      confirmRestoreFromUri(incomingUri);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingUri]);

  const chooseFolder = async (): Promise<BackupFolder | null> => {
    try {
      const f = await ZaimNative.pickBackupFolder();
      if (f) {
        setFolder(f);
        setFiles(await ZaimNative.listBackups());
      }
      return f;
    } catch (e: any) {
      Alert.alert('Could not use this folder', e?.message ?? String(e));
      return null;
    }
  };

  const doBackup = async () => {
    let f = folder;
    if (!f) {
      f = await chooseFolder();
      if (!f) return;
    }
    setBusy('backup');
    try {
      const file = await backupNow();
      await setMeta('last_backup_at', nowISO());
      await refresh();
      Alert.alert('Backup saved', `${file.name}\n\nSaved in ${f.path}`, [
        { text: 'OK' },
        { text: 'Share (WhatsApp…)', onPress: () => share(file) },
      ]);
    } catch (e: any) {
      Alert.alert('Backup failed', e?.message ?? String(e));
    } finally {
      setBusy(null);
    }
  };

  const share = (file: BackupFileInfo) => {
    ZaimNative.shareFile(file.uri, 'Share Spendox backup').catch(e =>
      Alert.alert('Could not share', e?.message ?? String(e)),
    );
  };

  const remove = (file: BackupFileInfo) => {
    Alert.alert('Delete backup file?', file.name, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await ZaimNative.deleteFile(file.uri).catch(() => false);
          refresh();
        },
      },
    ]);
  };

  const confirmRestore = (b: BackupPayload) => {
    const d: any = b.data;
    const counts = Array.isArray(d.entries)
      ? `${(d.books ?? []).length} books · ${d.entries.length} entries · ${d.categories.length} categories`
      : `${(d.expenses ?? []).length} expenses · ${(d.topups ?? []).length} wallet entries (older backup)`;
    Alert.alert(
      'Restore this backup?',
      `Backup from ${formatDateTime(b.exportedAt)}\n` +
        `${counts}\n\n` +
        'All data on this phone will be replaced with this backup.' +
        (hasData ? ' A copy of your current data will be saved first (if a backup folder is set).' : ''),
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Restore',
          style: 'destructive',
          onPress: async () => {
            setBusy('restore');
            try {
              await restoreBackup(b, { safetyBackup: hasData });
              await dataChanged();
              await refresh();
              Alert.alert('Restored', 'Your data is back. New entries from now on are saved on this phone.', [
                {
                  text: 'OK',
                  onPress: async () => {
                    // Opened from the Activation page (code ended): go back there, not into the app.
                    const state = await activationState().catch(() => 'active' as const);
                    navigation.reset({
                      index: 0,
                      routes: [state === 'active' ? { name: 'Tabs' } : { name: 'Activation', params: { ended: state === 'ended' } }],
                    });
                  },
                },
              ]);
            } catch (e: any) {
              Alert.alert('Restore failed', e?.message ?? String(e));
            } finally {
              setBusy(null);
            }
          },
        },
      ],
    );
  };

  const confirmRestoreFromUri = async (uri: string) => {
    try {
      setBusy('read');
      const b = await readBackupFile(uri);
      setBusy(null);
      confirmRestore(b);
    } catch (e: any) {
      setBusy(null);
      Alert.alert('Cannot restore', e?.message ?? String(e));
    }
  };

  const restoreOtherFile = async () => {
    try {
      const uri = await ZaimNative.pickBackupFile();
      if (uri) confirmRestoreFromUri(uri);
    } catch (e: any) {
      Alert.alert('Could not open file', e?.message ?? String(e));
    }
  };

  return (
    <Screen>
      <Card>
        <Text style={s.h}>Backup folder</Text>
        {folder === undefined ? (
          <ActivityIndicator color={colors.primary} />
        ) : folder ? (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Icon name="folder-open" size={18} color={colors.primary} />
              <Text style={[s.path, { marginLeft: 8, flex: 1 }]}>{folder.path}</Text>
            </View>
            <Text style={s.p}>
              This folder is outside the app, so it stays on your phone even if you uninstall Spendox.
            </Text>
            <Button title="Change folder" kind="ghost" onPress={chooseFolder} />
          </>
        ) : (
          <>
            <Text style={s.p}>
              Backups are saved in a folder called <Text style={s.b}>{BACKUP_FOLDER_NAME}</Text>. It stays on your
              phone even if you uninstall the app.
            </Text>
            <Text style={s.p}>
              Tap below and choose <Text style={s.b}>Documents</Text> (we create {BACKUP_FOLDER_NAME} inside), then
              tap “Use this folder” → “Allow”.{'\n'}Reinstalled the app? The picker opens right at your old{' '}
              {BACKUP_FOLDER_NAME} folder — just allow it again.
            </Text>
            <Button title="Choose / find backup folder" kind="secondary" onPress={chooseFolder} />
          </>
        )}
      </Card>

      <Card>
        <Text style={s.h}>Back up now</Text>
        <Text style={s.p}>
          Saves everything (books, wallets, dues, reminders, categories) as one .json file. Send it on WhatsApp and open it on
          another phone with Spendox to get an exact copy.
        </Text>
        {lastBackup ? <Text style={s.small}>Last backup: {formatDateTime(lastBackup)}</Text> : null}
        <Button title="Back up now" onPress={doBackup} loading={busy === 'backup'} />
      </Card>

      {folder ? (
        <>
          <SectionTitle>Backups in {BACKUP_FOLDER_NAME}</SectionTitle>
          {files.length === 0 ? <Text style={s.p}>No backup files yet.</Text> : null}
          {files.map(f => (
            <View key={f.uri} style={s.file}>
              <Text style={s.fileName} numberOfLines={1}>
                {f.name}
              </Text>
              <Text style={s.small}>
                {formatDateTime(new Date(f.lastModified).toISOString())} · {formatBytes(f.size)}
              </Text>
              <View style={s.actions}>
                <Text style={s.action} onPress={() => confirmRestoreFromUri(f.uri)}>
                  Restore
                </Text>
                <Text style={s.action} onPress={() => share(f)}>
                  Share
                </Text>
                <Text style={[s.action, { color: colors.danger }]} onPress={() => remove(f)}>
                  Delete
                </Text>
              </View>
            </View>
          ))}
        </>
      ) : null}

      <SectionTitle>Got a backup from WhatsApp?</SectionTitle>
      <Card>
        <Text style={s.p}>
          Tap the .json file in WhatsApp and choose “Open with Spendox”, or save it to your phone and pick it here.
        </Text>
        <Button
          title="Restore from a file…"
          kind="secondary"
          onPress={restoreOtherFile}
          loading={busy === 'read' || busy === 'restore'}
        />
      </Card>
    </Screen>
  );
}

const s = StyleSheet.create({
  h: { fontSize: 17, fontWeight: '800', color: colors.text, marginBottom: 6 },
  p: { fontSize: 14, color: colors.sub, lineHeight: 20, marginBottom: 10 },
  b: { fontWeight: '800', color: colors.text },
  small: { fontSize: 12, color: colors.faint, marginBottom: 8 },
  path: { fontSize: 14, color: colors.text, fontWeight: '600', marginBottom: 6 },
  file: {
    backgroundColor: colors.card,
    borderRadius: radius.md,
    padding: 14,
    marginBottom: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  fileName: { fontSize: 14, fontWeight: '700', color: colors.text, marginBottom: 2 },
  actions: { flexDirection: 'row' },
  action: { color: colors.primary, fontWeight: '700', marginRight: 22, paddingVertical: 4 },
});
