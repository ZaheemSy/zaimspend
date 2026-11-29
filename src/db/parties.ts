/**
 * Firms and People managers.
 *   firm   -> firms table
 *   person -> kank_people table: one people list shared with Kanks, so a name typed in either
 *             place shows up in both.
 * Entries point to them with entries.firm_id / entries.person_id (both optional).
 */
import { Executor, query, transaction } from './database';
import { uuid } from '../utils/id';
import { nowISO } from '../utils/date';

export type PartyKind = 'firm' | 'person';

const TABLE: Record<PartyKind, string> = { firm: 'firms', person: 'kank_people' };
const COLUMN: Record<PartyKind, string> = { firm: 'firm_id', person: 'person_id' };
export const PARTY_LABEL: Record<PartyKind, { one: string; many: string; icon: string }> = {
  firm: { one: 'Firm', many: 'Firms', icon: 'store' },
  person: { one: 'Person', many: 'People', icon: 'users' },
};

export interface Party {
  id: string;
  kind: PartyKind;
  name: string;
  phone: string | null;
  note: string | null;
  createdAt: string;
}

export interface PartySummary extends Party {
  count: number;
  totalIn: number;
  totalOut: number;
  lastAt: string | null;
  /** People only: loans and payments in Kanks. */
  kankCount: number;
}

function toParty(kind: PartyKind, r: any): Party {
  return { id: r.id, kind, name: r.name, phone: r.phone ?? null, note: r.note ?? null, createdAt: r.created_at };
}

function cleanName(name: string): string {
  const n = name.trim().replace(/\s+/g, ' ');
  if (!n) throw new Error('Give it a name');
  return n;
}

async function byName(ex: Executor | null, kind: PartyKind, name: string): Promise<string | null> {
  const sql = `SELECT id FROM ${TABLE[kind]} WHERE name = ? COLLATE NOCASE LIMIT 1`;
  const rows = ex ? (await ex.execute(sql, [name])).rows ?? [] : await query(sql, [name]);
  return (rows[0] as any)?.id ?? null;
}

export async function listParties(kind: PartyKind): Promise<PartySummary[]> {
  const col = COLUMN[kind];
  const rows = await query(
    `SELECT t.*,
       (SELECT COUNT(*) FROM entries WHERE ${col} = t.id) AS cnt,
       (SELECT COALESCE(SUM(amount), 0) FROM entries WHERE ${col} = t.id AND type = 'in') AS t_in,
       (SELECT COALESCE(SUM(amount), 0) FROM entries WHERE ${col} = t.id AND type = 'out') AS t_out,
       (SELECT MAX(at) FROM entries WHERE ${col} = t.id) AS last_at,
       ${kind === 'person' ? '(SELECT COUNT(*) FROM kank_txns WHERE person_id = t.id)' : '0'} AS k_cnt
     FROM ${TABLE[kind]} t
     ORDER BY t.name COLLATE NOCASE`,
  );
  return rows.map(r => ({
    ...toParty(kind, r),
    count: Number(r.cnt),
    totalIn: Number(r.t_in),
    totalOut: Number(r.t_out),
    lastAt: r.last_at ?? null,
    kankCount: Number(r.k_cnt),
  }));
}

export async function getParty(kind: PartyKind, id: string): Promise<PartySummary | null> {
  return (await listParties(kind)).find(p => p.id === id) ?? null;
}

export async function createParty(kind: PartyKind, input: { name: string; phone?: string; note?: string }): Promise<string> {
  const name = cleanName(input.name);
  if (await byName(null, kind, name)) throw new Error(`"${name}" is already in ${PARTY_LABEL[kind].many}`);
  const id = uuid();
  await query(`INSERT INTO ${TABLE[kind]} (id, name, phone, note, created_at) VALUES (?, ?, ?, ?, ?)`, [
    id,
    name,
    input.phone?.trim() || null,
    input.note?.trim() || null,
    nowISO(),
  ]);
  return id;
}

/** The existing one with this name (any case), or a new one. Used when a name is typed while adding an entry. */
export async function ensureParty(kind: PartyKind, name: string): Promise<string> {
  const n = cleanName(name);
  let id = '';
  await transaction(async tx => {
    id = (await byName(tx, kind, n)) ?? '';
    if (id) return;
    id = uuid();
    await tx.execute(`INSERT INTO ${TABLE[kind]} (id, name, phone, note, created_at) VALUES (?, ?, NULL, NULL, ?)`, [
      id,
      n,
      nowISO(),
    ]);
  });
  return id;
}

export async function updateParty(
  kind: PartyKind,
  id: string,
  input: { name: string; phone?: string; note?: string },
): Promise<void> {
  const name = cleanName(input.name);
  const other = await byName(null, kind, name);
  if (other && other !== id) throw new Error(`"${name}" is already in ${PARTY_LABEL[kind].many}`);
  await query(`UPDATE ${TABLE[kind]} SET name = ?, phone = ?, note = ? WHERE id = ?`, [
    name,
    input.phone?.trim() || null,
    input.note?.trim() || null,
    id,
  ]);
}

/**
 * Entries keep their amounts but lose the firm / person.
 * A person's Kanks loans and payments are deleted with them.
 */
export async function deleteParty(kind: PartyKind, id: string): Promise<void> {
  await transaction(async tx => {
    await tx.execute(`UPDATE entries SET ${COLUMN[kind]} = NULL, updated_at = ? WHERE ${COLUMN[kind]} = ?`, [nowISO(), id]);
    if (kind === 'person') {
      await tx.execute(
        'DELETE FROM kank_allocs WHERE payment_id IN (SELECT id FROM kank_txns WHERE person_id = ?) OR loan_id IN (SELECT id FROM kank_txns WHERE person_id = ?)',
        [id, id],
      );
      await tx.execute('DELETE FROM kank_txns WHERE person_id = ?', [id]);
    }
    await tx.execute(`DELETE FROM ${TABLE[kind]} WHERE id = ?`, [id]);
  });
}
