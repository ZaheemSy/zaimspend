import type { NavigatorScreenParams } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { EntryType, LedgerKind, LedgerRef } from '../db/repo';
import type { KankDir, KankKind } from '../db/kanks';
import type { PartyKind } from '../db/parties';

export type TabParamList = {
  Home: undefined;
  Managers: undefined;
  Bank: undefined;
  Settings: undefined;
};

export type RootStackParamList = {
  Tabs: NavigatorScreenParams<TabParamList> | undefined;
  /** Activation code page. ended: the saved code has run out. */
  Activation: { ended?: boolean } | undefined;
  Books: undefined;
  PettyList: undefined;
  Parties: { kind: PartyKind };
  Party: { kind: PartyKind; id: string };
  PartyForm: { kind: PartyKind; id?: string };
  /** month = 'YYYY-MM': show only that month's entries (from the Months page). */
  Book: { id: string; month?: string };
  /** Month by month, all books together. */
  Months: undefined;
  /** One month's books. ym = 'YYYY-MM'. */
  MonthBooks: { ym: string };
  /** Everything that happened: added / edited / deleted / returned. kanks: Kanks logs only (else everything but Kanks). */
  Logs: { kanks?: boolean; dutch?: boolean } | undefined;
  /** Charts: categories → one category → one sub-category → one firm / person (entries). 'none' = entries without it. */
  Charts:
    | {
        type?: 'in' | 'out';
        period?: import('../utils/period').Period;
        categoryId?: string;
        subcategoryId?: string;
        firmId?: string;
        personId?: string;
      }
    | undefined;
  /** Payment reminders (loan, bill, rent…) with alarms. */
  Reminders: undefined;
  ReminderForm: { id?: string } | undefined;
  Petty: { id: string };
  BookForm: { id?: string } | undefined;
  PettyForm: { id?: string } | undefined;
  Entry: { kind: LedgerKind; ledgerId: string; type: EntryType } | { id: string };
  QuickEntry: { amount?: string; type?: EntryType } | undefined;
  Categories: undefined;
  Backup: { incomingUri?: string } | undefined;
  Currency: undefined;
  /** Tasks: task groups (db/tasks.ts). */
  Tasks: undefined;
  /** One task group: tasks nested to any depth. */
  TaskGroup: { id: string };
  Kanks: undefined;
  /** Go Dutch: groups sharing costs (db/dutch.ts). */
  GoDutch: undefined;
  DutchGroup: { id: string };
  DutchGroupForm: { id?: string } | undefined;
  DutchExpense: { groupId: string; id?: string };
  DutchSplit: { groupId: string };
  DutchShare: { groupId: string };
  /** Books & Perse report, optionally starting with one book / Perse / firm / person picked. */
  Report: { ledger?: LedgerRef; firmId?: string; personId?: string } | undefined;
  KanksReport: { personId?: string } | undefined;
  KankPerson: { id: string };
  KankExtras: { personId: string };
  KankPersonForm: { id?: string } | undefined;
  /** New loan / payment (person optional for a loan; loanId pre-links a payment), or edit by id. */
  KankTxn: { kind: KankKind; dir: KankDir; personId?: string; loanId?: string } | { id: string };
};

export type RootScreenProps<T extends keyof RootStackParamList> = NativeStackScreenProps<RootStackParamList, T>;
