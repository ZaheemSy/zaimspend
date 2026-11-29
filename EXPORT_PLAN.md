# Export plan: PDF and Excel reports

Agreed with the user on 30/11/2026. Status: **built 30/11/2026** (code in `src/reports/`, screens `ReportScreen` / `KanksReportScreen`, tests in `__tests__/reports.test.ts`). Read `CLAUDE.md` first for how the app and code are organised.
Everything below was decided in discussion; do not re-ask settled points. Only the items under "Still to decide" are open.

General rules for every report:
- Formats: **PDF** (a report to read or send) and **Excel `.xlsx`** (data to sort and total). No CSV.
- Dates are written **dd/mm/yyyy** everywhere (30/11/2026). In Excel they are real date cells shown as dd/mm/yyyy.
- Every table starts with an **Sl no** column.
- After a report is made: share it (WhatsApp, email…) or save it to the backup folder.
- English only. No saved report setups for now.

---

## 1. Books and Perse report

### Options on the export screen

| Option | Choices |
|---|---|
| What | All books + all Perse (default) · All books · All Perse · pick specific ones |
| Period | This month · Last month · This year · Last year · All time · Custom from–to (calendar picker) |
| Type | Cash in · Cash out · Both |
| Category | Any number; sub-category choices appear once a category is picked |
| Firm | Any number |
| Person | Any number |
| Search | Text in the note |
| Group / sort (PDF) | Date (default) · Book/Perse · Category · Firm · Person |
| Summary page (PDF) | On / off |

### PDF columns

A column is hidden when **exactly one** value is picked for it; that value goes in the report header instead
(e.g. "Category: Food"). If two or more are picked, the column stays.

| Filter | Columns |
|---|---|
| No category filter | Sl · Date · Category › Sub-category · Firm / Person · Cash in · Cash out · Balance |
| One category | Sl · Date · Sub-category · Firm / Person · Cash in · Cash out · Balance |
| One sub-category | Sl · Date · Firm / Person · Cash in · Cash out · Balance |

- **Firm / Person**: one combined column. An entry can have both: shows "QS · John", or just the one that is set, or is blank.
  - One firm filtered: the header shows the firm and the column shows only the person (and the other way round).
  - One firm and one person filtered: the column is hidden.
- Entries with no sub-category show "—".
- **Book / Perse**: when the report covers more than one, rows are **grouped by book/Perse** with a heading and a subtotal for each,
  so the columns above stay the same.
- **Balance**:
  - One book/Perse, no filter: the true running balance, starting from the **opening balance** (the balance the day before the period starts),
    so it matches the app.
  - With any filter, or several books mixed: the column is labelled **Running total** and starts at 0.
- **Header**: report name, period, filters used, date it was made. **Footer**: page numbers.
- **Summary** (top of the PDF): opening balance, total in, total out, closing balance, then:
  - No category filter: totals by category, with sub-category totals under each.
  - One category: totals by sub-category (plus "no sub-category").
- **Perse funding lines** (the book's "Perse" cash out when it funds its Perse) are **left out by default** when books and Perse are in the
  same report, so money is not counted twice. A switch turns them back on.

### Excel (.xlsx)

- **Sheet 1, Entries**: one row per entry, all columns:
  Sl · Date · Time · Book/Perse · Kind (Book/Perse) · Type · Category · Sub-category · Firm · Person · Note · Cash in · Cash out · Linked
  (From main account / To Perse).
  - Cash in and Cash out are separate number columns, so SUM and pivot tables work.
  - Firm and Person are **separate** columns in Excel (combined only in the PDF).
- **Sheet 2, Totals**: totals by category / sub-category, by firm and by person.
- **Sheet 3, Filters**: the options used for the report.

### Shortcuts

- **Export** button on a book's page, a Perse page, a firm's page and a person's page: opens the export screen with that filter already set.

---

## 2. Kanks report

### Report types

1. **Summary: everyone at a glance**. One row per person:
   Sl · Person · Firm · Given · Received back · **To get** · Taken · Paid back · **To give**
   - Total row at the bottom, plus a net line (to get − to give).
   - Overdue people are marked "Overdue".
2. **Person statement: one person in detail**, the one to send to the person.
   - Header: name · firm · phone · "Statement as of dd/mm/yyyy".
   - **Part A, account**: Sl · Date · Details · Given · Received · Balance (running).
     Details shows "Loan · note · due dd/mm/yyyy" or "Payment for dd/mm loan(s)".
   - **Part B, loans still open**: Sl · Loan date · Amount · Paid · Left · Due date · Status (Open / Part paid / Overdue).
   - If you both lent to and borrowed from the person: two sections, "Owes you" and "You owe", and a net line at the end.
   - Wording is from my side ("Given / Received").
3. **Full detail: everyone**. The summary on the first page, then a person statement for each person.

### Options

| Option | Choices |
|---|---|
| People | All · one · pick several |
| Side | To get · To give · Both |
| Include settled | On / off (off hides people and loans that are fully paid) |
| Period | All time (default) or a date range. With a range the statement starts with a **"Brought forward"** row (balance before the start date) |
| Overdue only | On / off |

### Excel (.xlsx)

- **Sheet 1, Summary**: one row per person (as report 1).
- **Sheet 2, Loans**: Sl · Person · Firm · Date · Side (given/taken) · Amount · Paid · Left · Due date · Status · Note.
- **Sheet 3, Payments**: Sl · Person · Date · Side (received/paid) · Amount · Paid towards (loan dates) · Note.

### Buttons

- **Export** on the Kanks page: reports 1 and 3.
- **Export** on a person's Kanks page: report 2, next to the existing **Share reminder**.

---

## Order of work

1. Books and Perse report (PDF + Excel) with the filters above.
2. Kanks reports.
3. Export shortcut buttons on the book, Perse, firm and person pages.

## Technical notes (checked 30/11/2026)

- Data to read: entries via `repo.ts` (`ENTRY_SELECT` already joins category, sub-category, person and firm names; add a filtered
  query for the export rather than loading everything). Book/Perse names: join `books` / `petty_wallets` as `listRecentEntries` does.
  Kanks: `getKankPerson` / `listKankPeople` in `kanks.ts` already compute paid / left / overdue per loan and `applied` (which payment
  paid which loan); reuse them, do not re-implement the "oldest first" rule.
- Opening balance for a period = sum of signed amounts before the start date (same idea as `signed()` in `repo.ts`).
- Perse funding lines to leave out: book entries with `category_id = 'cat_petty'` (`PETTY_CATEGORY_ID`) and a `link_id`;
  the bank side is `bank_txns.kind = 'petty'`.
- Saving / sharing files: the native module (`src/native/ZaimNative.ts`, Kotlin `ZaimNativeModule.kt`) has
  `writeBackup(name, content)`, which writes **text only** with type `application/json` into the backup folder, and `shareFile(uri, title)`.
  Reports need a way to write **binary** files (`.pdf`, `.xlsx`) with the right type, e.g. a new native method
  `writeFile(name, base64, mimeType)` (to the backup folder or the app cache for sharing). That is a **Kotlin change, so the app must be rebuilt**.
- PDF: options are Android's print system (render an HTML page in a WebView and save it as PDF via native code), or a JS PDF library.
  Check compatibility with React Native 0.88 before choosing.
- Excel: SheetJS (`xlsx`) can build `.xlsx` in pure JS (output base64, then write it with the native method). Check it bundles with Metro.
- Put the report-building logic in plain functions (e.g. `src/reports/`) with Jest tests for the column rules and totals, separate
  from the screens.

## Decisions made while building

- **Note in the PDF**: shown as a small grey second line inside the Firm / Person cell (the user's columns stay as designed).
  When one firm and one person are both picked, that column becomes **Note**.
- Rows that are not grouped by book (several books, grouping by category / firm / person / date only) get the book name in that grey line.
- Kanks: the statement period only applies to statements; the summary is always as of today.
- Files are made in the app cache and can be **Open**ed, **Share**d, or **Save**d to `zaimspend-backup/reports`.

## Still to decide
- **"Works at" on people**: an optional firm on each person (John → QS) that fills in the Firm on a new entry automatically
  (still editable; each entry keeps its own firm so history stays right). Build it with the export or not?
- Firm column in the Kanks summary: only possible once people have a "Works at" firm.
