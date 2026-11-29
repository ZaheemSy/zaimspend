/** Writes a finished report to a file, then open / share / save it (native module). */
import { ZaimNative } from '../native/ZaimNative';

export type ReportFormat = 'pdf' | 'xlsx';

export const MIME: Record<ReportFormat, string> = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

export interface ReportFile {
  name: string;
  format: ReportFormat;
  /** content:// uri in the app cache (shareable). */
  uri: string;
  base64: string;
}

export async function writeReport(name: string, format: ReportFormat, base64: string): Promise<ReportFile> {
  const uri = await ZaimNative.writeCacheFile(name, base64);
  return { name, format, uri, base64 };
}

export const shareReport = (f: ReportFile) => ZaimNative.shareUri(f.uri, MIME[f.format], f.name);

/** false when no app on the phone opens this type. */
export const openReport = (f: ReportFile) => ZaimNative.openUri(f.uri, MIME[f.format]);

/** Copies it into zaimspend-backup/reports. Returns where it went. */
export async function saveReport(f: ReportFile): Promise<string> {
  const folder = await ZaimNative.getBackupFolder();
  if (!folder) throw new Error('Choose a backup folder first (Settings → Backup & restore).');
  await ZaimNative.writeReportFile(f.name, f.base64, MIME[f.format]);
  return `${folder.path}/reports`;
}
