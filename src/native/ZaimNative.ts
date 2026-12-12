import { NativeEventEmitter, NativeModules } from 'react-native';

export interface BackupFolder {
  /** content:// uri of the zaimspend-backup folder */
  uri: string;
  name: string;
  /** Human readable, e.g. "Internal storage/Documents/zaimspend-backup" */
  path: string;
}

export interface BackupFileInfo {
  name: string;
  uri: string;
  size: number;
  lastModified: number;
}

interface ZaimNativeSpec {
  /** Folder chosen earlier (permission still valid), or null. */
  getBackupFolder(): Promise<BackupFolder | null>;
  /** Opens Android's folder picker (starts at Documents/zaimspend-backup). Creates zaimspend-backup inside the picked folder if needed. */
  pickBackupFolder(): Promise<BackupFolder | null>;
  writeBackup(fileName: string, content: string): Promise<BackupFileInfo>;
  listBackups(): Promise<BackupFileInfo[]>;
  readTextFile(uri: string): Promise<string>;
  /** Pick any backup file (e.g. one downloaded from WhatsApp). Returns uri or null. */
  pickBackupFile(): Promise<string | null>;
  shareFile(uri: string, title: string): Promise<void>;
  /** Writes base64 bytes to the app cache; returns a shareable content:// uri. */
  writeCacheFile(fileName: string, base64: string): Promise<string>;
  /** Saves base64 bytes into zaimspend-backup/reports. Needs the backup folder to be chosen. */
  writeReportFile(fileName: string, base64: string, mimeType: string): Promise<BackupFileInfo>;
  shareUri(uri: string, mimeType: string, title: string): Promise<void>;
  /** Every page of a PDF as PNG pictures in the app cache, for an in-app preview (`scale` px per PDF point). */
  renderPdfPages(pdfBase64: string, prefix: string, scale: number): Promise<{ uri: string; width: number; height: number }[]>;
  /** false if no app on the phone can open this type. */
  openUri(uri: string, mimeType: string): Promise<boolean>;
  deleteFile(uri: string): Promise<boolean>;
  /** A .json file opened with Spendox from WhatsApp / Files, if any (consumed once). */
  consumeIncomingFile(): Promise<string | null>;
  /** Closes the current activity (used by the quick-add popup). */
  closeActivity(): void;
  /** Replaces all reminder alarms. JSON array of { at (epoch ms), nid, title, body }. */
  setReminderAlarms(json: string): Promise<number>;
  reminderPermissions(): Promise<{ notifications: boolean; exact: boolean }>;
  /** Android 12+: the "Alarms & reminders" setting for this app. */
  openExactAlarmSettings(): Promise<void>;
  /** This app's notification settings. */
  openNotificationSettings(): Promise<void>;
}

const mod = NativeModules.ZaimNative as ZaimNativeSpec | undefined;

const missing = new Proxy({} as ZaimNativeSpec, {
  get() {
    return () => Promise.reject(new Error('ZaimNative module is not linked. Did you run scripts/patch-android.js?'));
  },
});

export const ZaimNative: ZaimNativeSpec = mod ?? missing;

export const zaimEvents = mod ? new NativeEventEmitter(NativeModules.ZaimNative) : null;

export const INCOMING_FILE_EVENT = 'ZaimIncomingFile';
