import { getMeta, setMeta } from './db/repo';

/**
 * App activation. The code typed on the Activation page is kept in `meta.activation_code`
 * (device only: not in the backup, a restore keeps it). What a code allows is read from CODES
 * every time, so a trial ends by itself.
 */
export interface CodeInfo {
  /** Last moment the app can be used (local time), null = no end. */
  until: Date | null;
  label: string;
}

/**
 * Codes are kept only as a hash (see `codeHash`), so they cannot be read from the app files.
 * To add a code: run `codeHash('NEWCD')` once (e.g. in a test) and add its value here.
 */
const CODES: Record<string, CodeInfo> = {
  // Full version.
  '161c0b685984ea': { until: null, label: 'Full version' },
  // Trial: ends 31 Dec 2026, 11:59 pm (phone's local time).
  '110ae8383a598c': { until: new Date(2026, 11, 31, 23, 59, 59), label: 'Trial' },
};

/** 53-bit string hash (cyrb53) of the salted code, as 14 hex characters. */
export function codeHash(code: string): string {
  const str = 'zaimspend:' + code;
  let h1 = 0xdeadbeef ^ 7;
  let h2 = 0x41c6ce57 ^ 7;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

export const CODE_LENGTH = 5;

/** Uppercase, letters and numbers only, at most 5 characters. */
export function cleanCode(text: string): string {
  return text
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, CODE_LENGTH);
}

export type CodeCheck = { ok: true; code: string; info: CodeInfo } | { ok: false; reason: 'wrong' | 'ended'; info?: CodeInfo };

export function checkCode(text: string, now = new Date()): CodeCheck {
  const code = cleanCode(text);
  const info = CODES[codeHash(code)];
  if (!info) return { ok: false, reason: 'wrong' };
  if (info.until && now.getTime() > info.until.getTime()) return { ok: false, reason: 'ended', info };
  return { ok: true, code, info };
}

/** 'active': app can be used; 'none': never activated; 'ended': the saved code has run out. */
export async function activationState(now = new Date()): Promise<'active' | 'none' | 'ended'> {
  const saved = await getMeta('activation_code');
  if (!saved) return 'none';
  const r = checkCode(saved, await seenNow(now));
  return r.ok ? 'active' : 'ended';
}

export async function activate(text: string, now = new Date()): Promise<CodeCheck> {
  const r = checkCode(text, await seenNow(now));
  if (r.ok) await setMeta('activation_code', r.code);
  return r;
}

/**
 * The latest time this phone has shown (kept in `meta.activation_seen`, device only, not in the backup).
 * Setting the phone's clock back does not bring an ended trial back.
 */
async function seenNow(now: Date): Promise<Date> {
  const seen = Number((await getMeta('activation_seen')) || 0);
  if (now.getTime() > seen) {
    await setMeta('activation_seen', String(now.getTime()));
    return now;
  }
  return new Date(seen);
}

export function formatUntil(d: Date): string {
  const day = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  const h = d.getHours() % 12 || 12;
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${day}, ${h}:${m} ${d.getHours() < 12 ? 'am' : 'pm'}`;
}
