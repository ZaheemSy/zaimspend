# ZaimSpend: project guide

Read this first. Next planned work is in **`EXPORT_PLAN.md`** (PDF / Excel reports). Read it fully before starting on reports.

## What the app is

An Android money tracker (React Native 0.88, TypeScript, offline, SQLite). Currency defaults to AED.
Amounts are stored as **integers in minor units** (fils: 1 AED = 100). Use `parseAmount` / `formatMoney` / `toInputString`
from `src/utils/money.ts`; never use floats for money.

Main ideas:
- **Bank account**: one main account (`bank_main`). Set up on first launch (`BankSetupScreen`).
- **Books**: separate groups of cash in / cash out (shop, household…). Every book entry posts to the bank balance.
- **Perse**: cash wallets (formerly "Petty cash"; the user renamed it, so UI text says **Perse**, while code/table names still say `petty`).
  - Independent Perse wallets (not tied to a book), plus each book has its own Perse.
  - Cash in to a Perse can be "taken from the main account": that writes a linked row on the other side (`link_id`):
    a book's Perse → a "Perse" cash-out line in the book (system category `cat_petty`); independent Perse → a bank withdrawal.
    Edits to the amount and deletes are mirrored to the linked row.
- **Categories** (cash in / cash out, default + custom, can be hidden) with optional **sub-categories**.
- **Managers** (bottom tab): Categories, **Firms**, **People**. Entries can optionally have a sub-category, a person and a firm.
  Typing a new person/firm name while adding an entry saves it into the manager straight away.
- **Kanks**: money lent to / borrowed from people (opened from the **Kanks** button top-right of Home).
  Loans (`dir` = `lent`: they owe me, `borrowed`: I owe them) and payments. A payment can be linked to particular loans
  (`kank_allocs`); any unlinked part pays the **oldest open loans first** (computed at read time in `computeSide`).
  "Mark paid" records a payment for exactly what is left on one loan. Optional due date → "Overdue".
  Kanks never changes bank / book / Perse balances.
- **People are one shared list**: the People manager and Kanks both use the `kank_people` table. The Kanks list only shows people
  who have Kanks loans/payments.
- **Backup / restore**: JSON file in a user-chosen folder (`src/backup/backup.ts`); restore makes the phone an exact copy.
  Every table must be in `COLUMNS` / `TABLES` in `repo.ts` (insert order = parents first) or it will be lost on restore.
- Android home-screen **widget** and a **quick-add** popup activity (`src/widget`, `src/quickadd`, native code in
  `android/app/src/main/java/com/zaimspend`).

## Screens (navigation in `src/App.tsx`, params in `src/navigation/types.ts`)

- Bottom tabs (custom `src/components/TabBar.tsx`, raised **+ Add** in the middle): **Home · Managers · (Add) · Bank · Settings**.
- Home (`HomeScreen.tsx`): banner, tiles **Cash in · Cash out · Books · Perse**, This month card, the **one most recently used book**
  and the **one Perse money was last added to** (`byRecent` in repo), recent transactions. Header right: **Kanks** button.
  (No "Spending categories" strip, no "New book +" / "See all" links: removed on purpose.)
- `BooksScreen` (all books, floating **+** → `BookForm`), `PettyListScreen` (all independent Perse, stack screen `PettyList`),
  `LedgerScreen` (`Book` / `Petty`: one book or Perse with entries + by-category view), `EntryScreen` / `QuickEntryScreen`
  (both use `components/EntryForm.tsx`).
- `ManagersScreen` → `CategoriesScreen` (tap a category to edit it and its sub-categories), `PartiesScreen` (`Parties` list,
  `Party` detail with totals + entries, `PartyForm` add/edit/delete) for kind `firm` | `person`.
- Kanks: `KanksScreen` (totals, I gave / I took, search, filters), `KankPersonScreen` (open loans with Mark paid / Part paid,
  settled, history, Share reminder), `KankTxnScreen` (loan or payment form; "Oldest first" or "Choose loans"),
  `KankPersonFormScreen`.
- Shared UI: `components/ui.tsx` (Screen, Card, Button, Chip, Field, Empty…), `DateField.tsx` (calendar pop-up + Today/Yesterday;
  `dayToISO`), `PartyPicker.tsx` (searchable person/firm sheet), `CategoryPicker.tsx` (+ `SubcategoryPicker`, `IconPicker`),
  `EntryRow.tsx`, `Icon.tsx` (lucide icons by string key: add new keys to the map, never rename existing ones because keys are stored in the DB).
- **Reports** (PDF / Excel, plan in `EXPORT_PLAN.md`): `src/reports/` (`books.ts`, `kanks.ts` build the content; `pdf.ts` draws it with
  pdf-lib; `xlsx.ts` writes .xlsx with fflate; `exporter.ts` writes / opens / shares / saves through the native module).
  Screens `ReportScreen` (Settings, book/Perse header icon, firm/person page) and `KanksReportScreen` (Kanks header icon, person page).
  The PDF uses standard Helvetica, so only Latin text prints (other characters become "?").
- **App icon and splash** come from `design/` (source images + `make_icons.py` / `make_splash.py`, which write the Android
  `mipmap-*` / `drawable-*` files and `src/assets/splash.png`). Splash: `res/drawable/splash_background.xml`, themes in
  `res/values/styles.xml` and `res/values-v31/styles.xml` (Android 12+ system splash), and `SplashView` in `App.tsx` (same image,
  145 points, shown while the database opens). Resource changes need a rebuild.
- Shared `SearchBar` + `matches()` in `components/ui.tsx` (Books, Perse, Categories, Kanks, Firms/People lists).
- Colours/spacing in `src/theme.ts` (orange brand, green = cash in, red = cash out, purple = Kanks).

## Data layer (`src/db`)

- `database.ts`: opens op-sqlite, **migrations by `PRAGMA user_version`**, now **`SCHEMA_VERSION = 4`**.
  v2 books/Perse/bank, v3 Kanks tables, v4 `subcategories`, `firms`, and `entries.subcategory_id / person_id / firm_id`.
  To change the schema: bump the version and add an `if (current < N)` step (use `CREATE … IF NOT EXISTS` / `addColumnIfMissing`).
- `repo.ts`: books, Perse, bank, categories, sub-categories, entries (`ENTRY_SELECT` joins category/sub/person/firm names),
  dashboard queries, backup export/replace. `listEntriesFor('firm_id' | 'person_id', id)`.
- `kanks.ts`: Kanks logic (`computeSide`, `listKankPeople`, `getKankPerson`, `addKankTxn`, `markKankLoanPaid`…).
- `parties.ts`: Firms / People managers (`listParties`, `ensureParty`, `createParty`, `updateParty`, `deleteParty`).
- After any write call `dataChanged()` (`src/store/useStore.ts`); screens read with `useLiveQuery(fn, deps)`, which re-runs on change.
  The zustand store also holds `currency`, `categories`, `subcategories`.
- Dates are stored as ISO strings (`at`). Display helpers in `src/utils/date.ts`.

## Checking work

- Type check: `npx tsc --noEmit -p .`
- Lint: `npx eslint src`. Inline-style **warnings** are normal in this codebase; only errors matter.
- Tests: `npx jest`. Data tests run against real in-memory SQLite (`node:sqlite` mock at the top of each test file):
  `__tests__/ledger.test.ts`, `migration.test.ts`, `kanks.test.ts`, `managers.test.ts`. Add tests for new data logic.
  `__tests__/App.test.tsx` **fails to run because of an old Jest setup problem** (not caused by recent work); ignore it unless asked.
- Native module (`ZaimNativeModule.kt`) also has `writeCacheFile`, `writeReportFile`, `shareUri`, `openUri` (FileProvider
  `${applicationId}.files`, `res/xml/zaim_file_paths.xml`).
- Real app: an Android emulator is usually running (`adb devices`) with Metro on port 8081. JS-only changes:
  `adb shell am force-stop com.zaimspend && adb shell monkey -p com.zaimspend -c android.intent.category.LAUNCHER 1`, then
  screenshot with `adb exec-out screencap -p > <scratchpad>/x.png` and look at it. **Native (Kotlin) changes need a rebuild**
  (`npx react-native run-android`).
- Git: branch `main`, remote `origin` = https://github.com/ZaheemSy/zaimspend.git. Commit / push only when the user asks.

## Working with the user

- Plain, short UI wording. The user writes quickly; confirm the meaning when a word is ambiguous (e.g. "firm in root" meant "file in root").
- When the user says **"discuss only"**, answer with a proposal and do not change code.
- Show and verify changes in the emulator where possible; report what was and was not checked.
