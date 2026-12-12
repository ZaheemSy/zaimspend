# Spendox (was ZaimSpend): project guide

Read this first, and **`SHORTCUTS.md`** (the user's message shortcuts: `>>>>`, `>>`, `-??`, `[[]]`). Next planned work is in **`EXPORT_PLAN.md`** (PDF / Excel reports). Read it fully before starting on reports.

**Name:** the app is called **Spendox** in everything the user sees (launcher label `strings.xml` `app_name`, `app.json`
`displayName`, widget, Settings, Backup text, PDF). Internal names stay `zaimspend` / `ZaimSpend` on purpose and must not
be renamed: package `com.zaimspend` (else no update over old installs), `app.json` `name` / `getMainComponentName`, deep
link scheme `zaimspend://`, DB file, backup folder `zaimspend-backup`, backup marker `app: 'zaimspend'`, activation hash prefix.
Logo: `src/assets/spendox-logo.png` (transparent copy made from `Spendox Logo with Yellow Crown.png`, which has a black
background). Splash animation: `src/assets/lottie/spendox_logo_reveal.json`.

## What the app is

An Android money tracker (React Native 0.88, TypeScript, offline, SQLite). Currency defaults to AED.
Amounts are stored as **integers in minor units** (fils: 1 AED = 100). Use `parseAmount` / `formatMoney` / `toInputString`
from `src/utils/money.ts`; never use floats for money.
**Currency** (Settings > **Currency settings** → `CurrencyScreen`): quick picks (AED, USD, INR, EUR, GBP, SAR, PKR, CNY,
JPY, CAD, AUD, CHF), search, tabs Countries (every country / territory) · Currencies (every ISO 4217 currency); data in
`utils/currencies.ts`. Saved as meta `currency` (code) + `currency_country` (ISO country if picked from Countries, in the
backup). **Only the sign changes, amounts are never converted.** `formatMoney` / `currencySign` show the sign ("₹", "CA$",
the Dirham sign U+20C3 for AED; an unknown old code shows as itself). Phone fonts don't have the Dirham sign yet, so screens
draw it with the app font `Dirham` / `Dirham_bold` (`android/app/src/main/assets/fonts`, made by
`design/dirham/make_dirham_font.py`) through **`components/AppText.tsx`: always import `Text` from there, never from
'react-native'**. PDFs (Helvetica: only $ € £ ¥) draw other signs as shapes: `reports/pdfText.ts` `drawRichText` /
`textWidth` / `isGlyph`, outlines in `reports/currencyGlyphs.ts` (made by `design/currency/make_currency_glyphs.py` from the
phone's fonts; add a character there if a new sign is not in WinAnsi). The widget draws the Dirham with the font too. Text
leaving the app's fonts says "AED" for the Dirham: `formatMoneyText` / `plainCurrency` for notifications, Share text,
`Alert`s, and Excel (`xlsx.ts` `esc`).

Main ideas:
- **Bank account**: one main account (`bank_main`). It has **no money of its own**: its balance = all books' cash in − cash out
  (`getBank`). No opening balance, no Deposit / Withdraw, no setup screen (old `bank_txns` rows are kept but not counted).
  Bank tab (`BankScreen`): tabs **Books** (total, effect of each book, activity = book entries) · **Wallets** (independent
  wallets: total added / spent / left, each wallet). Name can be changed in Settings.
- **Books**: separate groups of cash in / cash out (shop, household…). Every book entry posts to the bank balance.
- **Wallet**: cash wallets. Was "Petty cash", then "Perse"; **all UI text now says Wallet** (Home tile, screens, reports, widget,
  logs, errors). Code, file names, table names and stored keys still say `petty` / `perse` (e.g. `guardPerse`, `PurseScreen`,
  log `what: 'perse'`): never rename those. v11 `renamePerseToWallet` renames saved names (system category `cat_petty`,
  default wallet, "<book> Perse" wallets, log copies) and also runs after every restore. Below, "Perse" = Wallet.
  - Independent Perse wallets (not tied to a book), plus each book has its own Perse.
  - A **book's** wallet always gets its cash from its book (`addEntry` with `fromMain: true`, `source` 'bank'): that writes a
    linked "Wallet" cash-out line in the book (`link_id`, system category `cat_petty`); Remove cash writes a "Wallet" cash in there.
    An **independent** wallet is not tied to the bank: no "from where" choice, `fromMain` is ignored, `source` 'other'.
    Edits to the amount and deletes are mirrored to the linked row.
    The same move can start from the book: a new book **Cash out** with category **Wallet** (chip after None; no
    sub-category / person / firm) is turned by `addEntry` into that book's wallet cash-in taken from the main account.
  - **A Perse never goes below 0** (`guardPerse` in repo.ts): a spend can't be more than what is left; less money added
    (edit / delete, also through a book's "Perse" line) is refused if it would take the Perse below 0.
    UI: Perse list (`PettyListScreen`: each card has **Add cash**, top button **New Perse**); Perse page = `PurseView`
    (`PurseScreen.tsx`): Left / Added / Spent (/ Removed), tabs **Spend** (button Spend) · **Money added** (buttons Add cash +
    Remove cash) · Categories. **Add cash / Remove cash** is a pop-up (`CashModal`: amount, date, note; no choice). **Remove cash** = a Perse cash-out with `source` set ('bank' = back to
    its book, a book cash-in "Wallet" line); a **spend** is a Perse cash-out with `source` NULL. Spent totals and categories count spends only.
  - **Returned** (v8, `entries.return_of`): money back for a returned Perse spend = a Perse cash-in with `source` 'return',
    `return_of` = the spend, same category. The spend stays; Perse "Spent" and category totals are spends minus returns,
    "Added" leaves returns out. Total returned ≤ the spend; deleting a spend deletes its returns; a spend's category change
    is copied to its returns. UI: "Returned" card + button on the spend's Entry page (`ReturnModal`), tag "Returned X" in lists.
    (`entries.purse_money_id` from v7 is a leftover of a dropped design: unused, not backed up.)
- **Logs** (v9, `src/db/logs.ts`, table `logs`): one row per added / edited / deleted book entry, Perse entry (cash added /
  removed, spend, returned), bank deposit / withdrawal, Kanks loan / payment, book and independent Perse. Written in the same
  transaction as the change by `repo.ts` / `kanks.ts` (`writeLog`, `logEntry`, `logEntryEdit`), with names and amount copied,
  so deleted things still read well. Any new write function should log too. `LogsScreen` (Home banner **Logs** button):
  From / To day, search, chips All · Cash in · Cash out · Edited · Deleted · Returned; it leaves Kanks out (`listLogs({ scope: 'main' })`).
  Kanks header **Log** pill → same screen with `{ kanks: true }` ("Kanks log", Kanks lines only, chips All · Loans · Payments ·
  Edited · Deleted). Logs are in the backup.
- **Reminders** (v10 table `reminders`, `src/db/reminders.ts`, alarms `src/reminders/alarms.ts`, native `ReminderAlarms.kt`):
  payments to remember (type Loan / Bill / Rent / Card / Other, optional amount, due day 'YYYY-MM-DD', alarm 'HH:MM',
  N days before with mode 'before' | 'both' | 'daily', repeat none / weekly / monthly / yearly; monthly on the 31st falls on
  the last day of short months, `start_day` keeps the anchor). JS builds every alarm (`buildAlarms`) and hands the full list
  to native AlarmManager (`setReminderAlarms`); it is re-sent from `dataChanged()`, app start and app resume, and restored
  after reboot (`ReminderBootReceiver`). Permissions: POST_NOTIFICATIONS, SCHEDULE_EXACT_ALARM (banner with **Allow** if off).
  UI: Home tile **Reminders** (red badge = late / due today) → `RemindersScreen` (hero image
  `assets/reminder-hero.png`, 7-day strip, chips All · Late · This week · Later · Paid, cards with countdown badge) and
  `ReminderFormScreen` (`TimeField`, preview of next alarms). **Paid** opens `PayModal`: amount, date, record in Book (cash out)
  / Wallet (spend) / Kanks (payment back, `dir` borrowed) / Don't record; `payReminder` records then marks
  paid (repeating → next due day) and remembers the choice (v12 `pay_kind`, `pay_target`, `pay_category`). Undo bar (5 s)
  calls `undoPayReminder` (deletes the record too). Reminders are in the backup, not in Logs, and change no balance themselves.
- **Categories** (cash in / cash out, default + custom, can be hidden) with optional **sub-categories**.
- **Managers** (bottom tab): Categories, **Firms**, **People**. Entries can optionally have a sub-category, a person and a firm.
  Typing a new person/firm name while adding an entry saves it into the manager straight away.
- **Kanks**: money lent to / borrowed from people. **The UI calls it "Dues"** (titles, Home tile, logs, reports, errors);
  code, files, tables, route names (`Kanks`, `KankPerson`…) still say `kank` / `Kanks`: never rename those. Below, "Kanks" = Dues.
  Loans (`dir` = `lent`: they owe me, `borrowed`: I owe them) and payments. A payment can be linked to particular loans
  (`kank_allocs`); any unlinked part pays the **oldest open loans first** (computed at read time in `computeSide`).
  "Mark paid" records a payment for exactly what is left on one loan.
  **Extra**: a payment bigger than what is open on its side moves the extra to the other side as an "Extra" loan
  (`kank_txns.extra_of` = the payment, same date). `syncExtras` in `kanks.ts` keeps them in step after every add / edit / delete;
  `syncAllKankExtras` runs at app start and after a restore. Extra loans cannot be edited or deleted directly (`EXTRA_LOCKED`).
  A side's `balance` = what is still open on its loans (the extra part of a payment is not taken off its own side); `side.extra` =
  amount moved out. An earlier payment never pays a later Extra. UI: Extra loans are **not shown** on the person page (no cards /
  history lines); the payment line and its form say "X extra added to …"; header **history** icon → `KankExtrasScreen`
  (`extraHistory()`: before / after / then / now per overpaid payment). Reports keep an "Extra added from …" row so running balances tally. Optional due date → "Overdue".
  Kanks never changes bank / book / Perse balances.
- **People are one shared list**: the People manager and Kanks both use the `kank_people` table. The Kanks list only shows people
  who have Kanks loans/payments, plus people added from Kanks (`kank_people.in_kanks = 1`, shown as "No loans yet");
  a Kanks search looks through all people.
- **Backup / restore**: JSON file in a user-chosen folder (`src/backup/backup.ts`); restore makes the phone an exact copy.
  Every table must be in `COLUMNS` / `TABLES` in `repo.ts` (insert order = parents first) or it will be lost on restore.
- Android home-screen **widget** and a **quick-add** popup activity (`src/widget`, `src/quickadd`, native code in
  `android/app/src/main/java/com/zaimspend`).

- **Go Dutch** (v14, `src/db/dutch.ts`, math in `src/dutch/calc.ts`, spec was "Go Dutch Feature Spec"): **groups** (UI word "Group",
  any name: trip, dinner, flat) of people sharing costs. Members = "Me" (`is_me`) + people from the shared People list
  (`kank_people`; new names are added to People; a deleted person stays as a member under the copied `name`).
  **Group split** (v15, `setGroupSplit`, `DutchSplitScreen`, "Split: … Change" card on the group page): Equal / Percentage / Shares
  for the whole group (`dutch_groups.split_mode`, per member `pct` / `pct_seq` / `covered_by`; v15 also left an unused `shares` column on older test installs). Expense = amount, title, date, paid by;
  by default it follows the group split (`dutch_expenses.use_group = 1`, no `dutch_splits` rows, parts worked out when read, so
  changing the group split recalculates). **"Not everyone"** switch = its own split between ticked members (`dutch_splits`;
  all set-1 / pre-v15 expenses are own-split). Percent kept as hundredths (50% = 5000).
  **Percent boxes balance themselves** (`resolvePercents` / `setPercent` in calc.ts, UI `components/DutchSplitEditor.tsx`):
  a typed box keeps its value (bold), untyped boxes share what is left (16.67 / 16.67 / 16.66), total capped at 100,
  typing the last automatic box makes the first-typed box automatic, clearing a box = automatic, "Even split" resets.
  Percent with nothing typed counts as Equal for money (`moneyMode`).
  **Shares = "whose share are you paying?"** (v16 `covered_by` on `dutch_members` and `dutch_splits`): everyone has 1 share,
  each person shows the number + **Change**, which opens the `WhoseShare` sheet (tick any number of people; the shares count
  1 + ticked shows top right; OK sets it); picked people are struck
  out, show "paid by X" (tap × to undo) and pay 0. Shares come from covers (`sharesFromCovers` / `cleanCovers` in calc.ts):
  someone paid for cannot pay for others, only group members (no outsiders). Old own-split shares expenses keep their stored numbers.
  Branches: `set-1` = old per-expense-only split, `set-2` = group split. Balances are **never stored**: `getGroup` works out paid / share / balance and the fewest
  payments (`settleUp`). **Mark as paid** saves a `dutch_payments` row (Undo deletes it) that moves balances to 0.
  A member in an expense / payment cannot be removed (with any group-split expense, nobody can). Changes nothing in bank / books / wallets / Dues.
  Logs: `place_kind 'dutch'` (what `dutch_group` / `dutch_expense` / `dutch_payment`), left out of Home Logs; the Go Dutch page
  **Log** pill opens `Logs { dutch: true }`. Screens: `GoDutchScreen` (groups, Open / Settled), `DutchGroupFormScreen`,
  `DutchGroupScreen` (Expenses · Summary · Settle up), `DutchExpenseScreen`, `DutchSplitScreen`.
  **Share report** (group header share icon + button on Settle up → `DutchShareScreen`): ticket-style **PDF only** (no PNG
  sharing), `reports/dutchTicket.ts` (pdf-lib): phone-sized pages 380 × 760 pt with "1 / 3" pills (last page only as tall as
  needed), pink header stub, tear lines with notches, who pays whom, already paid, each person, expenses, barcode on the last
  page (compact ending without barcode if it would need a page of its own). Rows are never cut; a section that runs on repeats
  "TITLE (continued)" (+ the Each person column header). The page previews every page in the app via native `renderPdfPages`
  (PdfRenderer → PNGs in cache/preview, `ZaimNativeModule.kt`; native changes need a rebuild); Share PDF / Open PDF.
  **Fair rounding**: `splitAmounts` / `allocate` give leftover fils to the largest remainders (tie: payer, then list order);
  group-split expenses are allocated on the running total oldest-first (`groupPartsAll`), so each person's total share is
  within 1 fil of exact (one expense's "your part" may differ by a fil). Accent colour pink. Tests: `__tests__/dutch.test.ts`.
- **Tasks** (v17, `src/db/tasks.ts`, pure tree helpers `src/tasks/tree.ts`): to-do lists. `task_groups` (name, colour) →
  `tasks` (`parent_id` = parent task, any depth; no FK on it on purpose, deletes are recursive in code). Status `open` / `done`
  (check: green tick + strike) / `cancelled` (cross: red ✗, struck, grey); `struck` (strike only) and `highlight` (yellow) are
  separate marks. Checking / crossing a parent also closes its open subtasks; reopening changes only that task. Closed tasks
  sort below open ones (`byOrder`), no drag-reorder, no due dates. Deleting a task with subtasks / a group with tasks warns
  first. Not in Logs; in the backup. Screens: `TasksScreen` (group cards with progress, ⋮ Rename / colour · Delete, FAB **+**),
  `TaskGroupScreen` (Add task, rows indented 22 per level up to 6 then "›", tap row / ⋮ → `TaskMenu` in
  `components/TaskSheets.tsx`, collapse pill "closed/kids"). The title box saves on Enter. Android does not draw a
  `line-through` added after the first render, so the row's `Text` gets `key={strike ? 'struck' : 'plain'}`.
  Tests: `__tests__/tasks.test.ts`.
- **Pin** (`src/pin.ts`, `components/PinButton.tsx`): pin icon at the top of viewing pages (`PINNABLE` stack routes get it via
  `screenOptions` in App.tsx; custom headers add `<PinButton>`; tabs Managers / Bank via `TabPin`). One pin, saved in meta
  `pinned_page` (`{name, params}`, device only, not in backup). On a **fresh start** only (not resume, not when opened by a
  link) `startPin()` sets `NavigationContainer initialState` = Tabs + the page, so Back goes Home; a pin whose book / group /
  person… no longer exists is cleared. Settings > **Start page** shows "Opens on: …" (tap to unpin).
- **Activation** (`src/activation.ts`, `ActivationScreen`): 5-character code on first launch. Codes are kept only as
  `codeHash()` values in `CODES` (never write a code in plain text). `meta.activation_seen` (device only) keeps the latest
  time seen, so setting the clock back does not revive an ended trial. When a code has ended, the Activation page offers
  **Back up my data** (Backup screen stays usable; after a restore it goes back to Activation, not into the app).
- Settings has no Bank / Categories rows on purpose (Bank is a tab, Categories is in Managers).

## Screens (navigation in `src/App.tsx`, params in `src/navigation/types.ts`)

- Bottom tabs (custom `src/components/TabBar.tsx`, raised **+ Add** in the middle): **Home · Managers · (Add) · Bank · Settings**.
- Home (`HomeScreen.tsx`): banner (bank balance → Bank tab, total of all wallets → Wallet list, **Logs** button, picture), tiles row 1 **Cash in · Cash out · Books · Wallet**,
  row 2 **Reminders** (red badge = late / due today) **· Dues · Go Dutch** (`GoDutchScreen`) **· Tasks** (`TasksScreen`, was the Dummy tile).
  Home header: logo, and on the right `HeaderClock` (pills: time · day · date, updates each minute). The Reminders / Kanks header pills were moved into the tiles. Row 1 (Cash in / Cash out open `BookCashModal`:
  no books → "Create at least one book"; else `EntryForm pickBook`: book first from `BookPicker` (10 most recent as pills +
  "All books" search list, nothing picked by default), then amount, category, sub-category, person, firm, notes),
  This month card = `MonthCard` (all books, this month); its month pill opens `MonthsScreen` (last 5 months, From / To month
  picker) → `MonthBooks` (that month's books, `booksInPeriod`) → `Book` with `month` param (entries / totals of that month only,
  "Nov 2026 ✕" pill clears it). Month helpers in `utils/month.ts` ('YYYY-MM', local time). This month card, the **one most recently used book**
  and the **one Perse money was last added to** (`byRecent` in repo), recent transactions.
  (No "Spending categories" strip, no "New book +" / "See all" links: removed on purpose.)
- `BooksScreen` (all books, floating **+** → `BookForm`), `PettyListScreen` (all independent Perse, stack screen `PettyList`),
  `LedgerScreen` (`Book` / `Petty`: one book or Perse with entries + by-category view), `EntryScreen` / `QuickEntryScreen`
  (both use `components/EntryForm.tsx`).
- `ManagersScreen` → `CategoriesScreen` (tap a category to edit it and its sub-categories), `PartiesScreen` (`Parties` list with period pills, sort pills (Most spent / A–Z / Recent), a category + sub-category filter
  and a total line: `listParties(kind, filter)`;
  `Party` detail with totals + entries, `PartyForm` add/edit/delete) for kind `firm` | `person`.
- Kanks: `KanksScreen` (totals, I gave / I took, search, filters), `KankPersonScreen` (open loans with Mark paid / Part paid,
  settled, history, Share reminder), `KankTxnScreen` (loan or payment form; "Oldest first" or "Choose loans"),
  `KankPersonFormScreen`.
- Shared UI: `components/ui.tsx` (Screen, Card, Button, Chip, Field, Empty…), `DateField.tsx` (calendar pop-up + Today/Yesterday;
  `dayToISO`), `PartyPicker.tsx` (searchable person/firm sheet), `CategoryPicker.tsx` (`CategoryPicker` / `SubcategoryPicker` = a pill that opens a sheet: tabs **Choose** (search, None, most recently
  added / used first via `categoryRecency()`) · **Add new** (category: name, icon, colour, optional first sub-category); Save goes back to
  Choose with it picked, Cancel / OK at the bottom; + `IconPicker`),
  `EntryRow.tsx`, `Icon.tsx` (lucide icons by string key: add new keys to the map, never rename existing ones because keys are stored in the DB).
- **Reports** (PDF / Excel, plan in `EXPORT_PLAN.md`): `src/reports/` (`books.ts`, `kanks.ts` build the content; `pdf.ts` draws it with
  pdf-lib; `xlsx.ts` writes .xlsx with fflate; `exporter.ts` writes / opens / shares / saves through the native module).
  Screens `ReportScreen` (Settings, book/Perse header icon, firm/person page) and `KanksReportScreen` (Kanks header icon, person page).
  The PDF uses standard Helvetica, so only Latin text prints (other characters become "?").
- **App icon and splash** come from `design/`: `make_icons.py` turns `app-icon-source.png` (full picture: golden crown on purple glow; the picture is the
  adaptive background layer, purple mirrored out to the edges, foreground empty) into the Android `mipmap-*` icons; `make_splash.py` turns `src/assets/logo.png` (the "Zaimspend" wordmark) into `drawable-*/splash_icon.png`
  and the website line `splash_url.png` (www.zaheem.is-a.dev). Native splash = background + website at the bottom only (no logo, Android 12+ uses the empty icon `drawable/splash_empty.xml`; `splash_icon` is no longer used):
  `res/drawable/splash_background.xml`, themes in `res/values/styles.xml` and `res/values-v31/styles.xml` (Android 12+ system
  splash, website as `windowSplashScreenBrandingImage`), then the JS **animated splash** `components/AnimatedSplash.tsx` (Lottie, `lottie-react-native`, file `src/assets/lottie/spendox_logo_reveal.json`, same background + website line) plays once over the app and fades out when it has finished and the database is open. Resource changes need a rebuild.
- **Charts** (`ChartsScreen`, Home banner **Charts** button next to Logs): Cash out / Cash in + period pills, donut
  (`components/Donut.tsx`, react-native-svg) + list. Levels (one screen each, breadcrumb jumps back): categories →
  one category (sub-categories, then firms and people of its entries with no sub-category) → one sub-category (firms,
  people) → one firm / person (entries). Firms and people are separate lists (an entry can have both); "No …" rows keep
  totals adding up. Data: `listChartEntries` (repo, money counted once: book "Wallet" lines skipped, wallet spends minus
  returns) + `src/charts/group.ts`. Period pills shared in `utils/period.ts`.
- `Screen` (ui.tsx) adds bottom room for the keyboard and scrolls the focused field above it: the app is edge-to-edge
  (SDK 36), so Android does not resize the window. `PartyPicker` lists the firms / people already used with the entry's
  category / sub-category first (`partiesUsedWith`): restaurant names go in **Firm**, not a third category level.
- Every tab bar / switch uses `components/SlidingTabs.tsx` (highlight slides to the tapped tab; light look = white on beige,
  filled look = give each tab a `color`). The bottom `TabBar` pill slides too. New tab bars should use it.
- Shared `SearchBar` + `matches()` in `components/ui.tsx` (Books, Perse, Categories, Kanks, Firms/People lists).
- Colours/spacing in `src/theme.ts` (orange brand, green = cash in, red = cash out, purple = Kanks).

## Data layer (`src/db`)

- `database.ts`: opens op-sqlite, **migrations by `PRAGMA user_version`**, now **`SCHEMA_VERSION = 17`**.
  v2 books/Perse/bank, v3 Kanks tables, v4 `subcategories`, `firms`, and `entries.subcategory_id / person_id / firm_id`. v5 `kank_people.in_kanks`, v6 `kank_txns.extra_of`, v7 `entries.purse_money_id` (unused), v8 `entries.return_of`, v9 `logs` (+ `backfillLogs` for older data / backups without logs), v10 `reminders`, v11 Perse → Wallet names, v12 reminder pay columns, v13 `unlinkWalletsFromBank` (independent wallets' bank links undone; also runs after a restore), v14 Go Dutch tables (`dutch_groups`, `dutch_members`, `dutch_expenses`, `dutch_splits`, `dutch_payments`), v15 Go Dutch group split columns, v16 Go Dutch `covered_by`, v17 Tasks tables (`task_groups`, `tasks`).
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
  `__tests__/ledger.test.ts`, `migration.test.ts`, `kanks.test.ts`, `managers.test.ts`, `dutch.test.ts`, `tasks.test.ts`. Add tests for new data logic.
  `__tests__/App.test.tsx` **fails to run because of an old Jest setup problem** (not caused by recent work); ignore it unless asked.
- Native module (`ZaimNativeModule.kt`) also has `writeCacheFile`, `writeReportFile`, `shareUri`, `openUri`, `renderPdfPages` (FileProvider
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
