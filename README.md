# WayOne Technologies – Finance Manager

Private finance app for WayOne Technologies, built with **React (Vite) + Node.js (Express) + SQLite3**.
It works on desktop and installs on phones as an app (PWA).

## Features

- **Dashboard**: total cash in, total cash out, net cash flow, overall balance, income, expenses,
  loans given (to receive), loans taken (to repay), overdue loans, a 6-month trend, top expenses, project profit and recent entries.
  You can filter by This Month / Last Month / Financial Year (Apr–Mar) / This Year / All Time / Custom.
- **Income & expenses** with category, project, party (who paid / who was paid / who spent), payment mode
  (Cash, Bank, UPI, Cheque, Card), reference number and notes.
  Ready-made categories include Owner Travel, Staff Travel, Staff Salary, Food & Accommodation, Fuel, Materials, Subcontractor and more.
- **Projects**: contract value, amount received, amount spent, profit/loss, pending amount and category breakdown.
- **Loans**: loans given and loans taken, optional interest, due dates, part repayments, outstanding balance, and overdue / settled status.
- **Parties**: clients, vendors, staff, owner and lenders, with the total received from and paid to each.
- **Reports**: by category, project, month, party and payment mode. **CSV export** opens in Excel.
- **Users**: Admin has full access, including deleting, users, settings and backup. Staff can add and edit entries.
- **Backup**: admins can download a full copy of the database.
- **Theme**: black, grey, white and green. You can choose light, dark or automatic mode in Settings or from the moon icon in the top bar.
  **Hide amounts** (the eye icon) masks every balance when you use the app in public.

## Services (data recovery & consultancy)

- **Company books vs separate books:** every project has the setting *"Include in WayOne Technologies company accounts"*.
  - **Ticked:** its money counts in the company balance, dashboard and trial balance.
  - **Unticked:** the project is kept as separate books.

  The Transactions and Reports pages have a **Books** filter (company, separate or all).
- **Trial balance** (Reports → Trial balance) has these accounts:
  - **Cash and bank:** one account per payment mode.
  - **Loans:** loans given (receivable) and loans taken (payable).
  - **Income and expenses:** one account per category.

  Debits always equal credits.
- **Job cards** for data recovery (memory card, SIM, HDD, SSD, pen drive, phone…):
  - Auto-numbered `JC-0001`, with customer details, device details, problem, data needed and estimate.
  - Optional advance payment.
  - Status tracking: received → diagnosing → in progress → waiting approval → ready → delivered.
  - Printable receipt (customer and office copies) with your terms.
  - One click to create the final invoice; the advance is adjusted automatically.
- **Time fee (consultation):**
  - Set the rate in Settings (default ₹100 per 10 minutes).
  - Start a **fixed-time countdown** (10 / 20 / 30 / 45 / 60 min) or an **open timer**.
  - Pause, resume, or add 10 or 30 minutes; you hear a beep when booked time runs out.
  - **Client view:** a full-screen timer link the client can watch on a second screen or their own phone. It needs no login and shows only the timer and charge.
  - Finish → create the invoice. Part of a block counts as a full block.
- **Invoices:** **Service** and **Goods** invoices (`INV-0001`):
  - Line items with HSN/SAC, quantity, rate and GST %, shown as CGST + SGST on the printed invoice.
  - Discount and amount in words.
  - Part payments.
  - Print or save as PDF on A4.
  - Payments are posted to the books automatically under Data Recovery Service, Consultation Fees, Service Charges or Product Sales.
- Fill in your company **address, phone, email and GSTIN** under Settings → Company. They print on invoices and job cards.

## Buying & stock

- **Inventory:** items you buy and sell, with code, unit, HSN, purchase price, sale price, GST %, opening stock and a low-stock level.
  Each item has a stock ledger (opening, purchases, sales, adjustments) and a live quantity, stock value and low-stock alert. Untick "track stock" for services.
- **Purchases:** supplier bills (`PUR-0001`) with line items.
  - Link a line to a stock item and the quantity is **added to stock** automatically; it also updates the item's last purchase price.
  - Pay now, or **leave the amount blank to buy on credit** — the balance becomes a payable (creditor).
  - Record part payments later; payments post as expenses only when paid (so the cash dashboard stays correct).
- **Goods invoices** can link each line to a stock item, so a sale **reduces stock** automatically (and restores it if the invoice is cancelled or deleted).
- **Debtors & creditors** (Debtors / Creditors page):
  - **Debtors** = customers who owe you (unpaid sales invoices), grouped per customer, with the oldest bill and any overdue amount.
  - **Creditors** = suppliers you owe (unpaid purchase bills), grouped per supplier.
  - Shows the net position and lets you open each bill to collect or pay.

## Importing transactions from Excel

Transactions → **Import Excel** (or the page at `/transactions/import`).
1. Choose an **.xlsx, .xls or .csv** file (up to 5000 rows). The first sheet is used.
2. The columns are **matched automatically** from the header names (Date, Narration / Description, Withdrawal / Debit, Deposit / Credit, Category, Party, Mode, Reference…). Change any that are wrong.
3. Dates are read **day-first** (06/12/2026 = 6 December) and Excel date cells work too. Amounts can include ₹, commas or brackets.
4. Either one **Amount** column (negatives = expense) or separate **Money in / Money out** columns.
5. Optional: a default payment mode and project, skip rows already in the books, and create missing categories/parties.
6. **Check rows first** shows what will be skipped and why. Then **Import** — the whole import is saved in one step, so a failure saves nothing.

A **Template** button downloads a sample CSV with the expected headings.

## Reminders & document expiry

Main → **Reminders** (also shown on the dashboard when something is due).
- Add anything that comes back every month or year: electricity, salary day, loan EMI, loan interest, profit-sharing payout, rent, GST/tax, licence or insurance renewal.
- Set the next due date, how often it repeats, and how many days before to be reminded. Reminders due within that window, or overdue, appear on the dashboard.
- **Paid / done** on a monthly or yearly reminder moves it to the next occurrence on the same day of the month. One-time reminders move to the Done tab (Reopen brings them back).
- When you attach a document (see below), you can set an **Expires** date. Documents that have expired, or expire within 60 days, appear on the dashboard. Staff documents show the person's name.
- Reminders need the Transactions (entries) permission. Expiry alerts only list documents from modules the user can open.

Long lists (transactions, purchases, staff, reminders and so on) are split into pages of 25, with first/previous/next/last buttons and page numbers.

## Bills & attachments

Attach photos, PDFs and documents to the records they belong to:
- **Expenses / income entries** — Bill / receipt card on the entry's edit page (save the entry first).
- **Purchases** — Supplier bill card on the purchase page.
- **Staff** — Documents card on the staff page (ID proof, offer letter, certificates).

Accepted: JPG, PNG, WEBP, HEIC, GIF, PDF, Word, Excel, CSV, text. Up to 10 MB per file.
On a phone, **Attach** opens the camera or the gallery. Files are stored in `DATA_DIR/uploads`
(the same folder as the database), so include that folder in your backups.
Anyone who can open the record can view its files; only an admin or the person who uploaded a file can remove it.

## Document maker (standalone invoices & estimates)

Services → **Document maker** (or New → Quick invoice / estimate).
- Type in the company, customer and items yourself. Nothing is pulled from your transactions, stock or accounts, and **no entries are posted** — so these are separate from your books.
- Numbered **SI-0001** (invoices) and **ES-0001** (estimates), separate from your real invoices (INV-…).
- **Four layouts:** Classic, Modern (colour band), Minimal, Bold (dark header with accent totals).
- **Page sizes:** A3, A4, A5, Letter, Legal. **Margins** in mm (default 0.75 inch = 19.05 mm). **Accent colour**, text size, logo on/off, and a custom currency label.
- The preview updates as you type. **Print / PDF** applies the chosen page size and margins to the print.

## Quotations

Services → **Quotations** (or New → Quotation). Three types: **Data recovery**, **Software development** and **General**.
- Quick-add ready-made line items for each type (e.g. HDD mechanical recovery, web app development, annual maintenance), then edit the price per quote.
- Numbered `QT-0001`, with validity date, GST %, discount, notes and terms (default terms are in Settings → Services).
- Print / save as **A4 PDF** with 1-inch margins and a customer acceptance line.
- Update status: draft → sent → accepted / rejected. An **accepted** quote can be converted to an **invoice** in one click; the quote is then locked and linked to its invoice.

## Accounts & balance sheet

For bank-ready financial statements:
- **Assets** (Accounts → Assets): record **company** and **project** fixed assets separately — cost, purchase date, depreciation % (straight-line), funding and status. Book value (after depreciation) is computed and feeds the balance sheet.
- **Owner's capital** (Accounts → Owner's capital): record capital **introduced** and **drawings**, so equity is real.
- **Direct vs indirect expenses**: set per expense category (Categories). Direct = cost of sales/projects; indirect = overheads.
- **Reports** now include:
  - **Profit & Loss** — revenue → direct expenses → **gross profit** → indirect expenses → **net profit**.
  - **Balance Sheet** — Assets = Liabilities + Equity, as of any date, with a **Print / PDF** button to hand to the bank. "Opening balance equity" is the balancing figure for net worth that existed before you started these books; enter opening capital/balances to reduce it.
  - **Trial Balance** (already present).
- Still single-entry under the hood (cash-based profit), but the statements balance and are presentable. An accountant can refine opening balances.

- **Bank reconciliation** (Accounts → Bank reconciliation): pick an account and date, tick the entries that appear on your bank statement, enter the statement closing balance, and the difference shows live — zero means reconciled. Loan and owner's-capital movements through the account are treated as already cleared.
- **Salary / payroll** (Team → Salary / payroll): pick a month; it shows each staff member's present days and suggested pay (monthly salary, or daily wage × present days). Record the pay with bonus/deductions and it posts a Staff Salary expense automatically. One payment per staff per month; "Undo" removes it and its expense.

## Staff & attendance

- **Staff** (Team → Staff): company staff and project staff, with phone, designation, project, salary/daily wage and join date. Each gets a **phone + PIN** login for the staff app (PIN shown once on creation; admins can reset it).
- **Attendance** (Team → Attendance): a day sheet of every active staff member. Staff can check in/out themselves from the app ("Self"), or you can mark/override Present / Absent / Half / Leave here. Move between days with the arrows.
- **Leave** (Team → Leave): approve or reject staff leave requests; approving marks those days as Leave on the attendance sheet.
- **Tasks:** assign tasks to a staff member (from their profile); they see and update them in the app.
- **Live locations** (Team → Live locations): a map of staff who are **on duty and sharing**, with last-seen time; tap a name to centre, or open the point in OpenStreetMap.

### Staff app (separate, QR install)

- Staff open **`/app`** (there's a QR code on each staff member's profile) and log in with their phone + PIN. They only ever see attendance, their tasks, leave and their profile — never the finance portal.
- **Check in / check out** with one big button; a GPS pin is saved at each.
- **Location — on duty only, disclosed.** When a staff member checks in, the app tracks their location **continuously** and draws their full route on the admin map (Live locations → **Route**). It **stops at check-out** — off-duty, home and night-time are never tracked (enforced on the server). A small note "Location is on while you are on duty" is always visible in the app; there is no per-use pop-up. A hidden/covert or off-duty tracking mode was **not** built: that is unlawful (e.g. India's DPDP Act 2023) and banned by the app stores. **PWA limit:** location flows while the app is open/foreground; when the phone is locked or the app is closed it pauses until reopened (only a native store app can track in the background).
- Install on a phone via the browser's **Add to Home Screen**; on a staff phone the installed app opens straight into the staff app.

## Layout

- **Desktop / laptop (1024px and wider):**
  - A black sidebar you can collapse.
  - A top bar with global search, a green **New** menu, a dark-mode toggle and a user menu.
  - Summary cards at the top of each page.
  - Full data tables with inline filters (transactions, loans, projects, parties, users, reports).
  - Two-column forms with a live summary panel.
- **Phone:**
  - Bottom tabs: Home · Entries · **＋** · Services · More.
  - Card lists instead of tables.
  - Filters open in a bottom sheet.

## Requirements

- Node.js 18 or newer (tested on Node 22)

## First-time setup

```bash
npm run install:all
```

## Development (live reload)

```bash
npm run dev
```

- App: http://localhost:5173  (from a phone on the same Wi-Fi: http://<your-PC-IP>:5173)
- API: http://localhost:4000

## Users & roles

Each portal user (Settings → Users, or the Users page) has a **role** that controls which sections they can see and use — in the menus **and** on the server:

- **Administrator** — everything, including users & company settings
- **Manager** — all operations except managing users
- **Accountant** — entries, purchases, invoices, reports, balance sheet, assets, capital, bank reconciliation, payroll
- **Billing staff** — Job cards, Time fee, Invoices (and Parties) only
- **Data entry** — income/expense entries, parties, job cards, purchases
- **Store keeper** — Inventory & Purchases
- **HR / staff manager** — Staff, attendance, leave & payroll
- **Viewer** — read reports only
- **Custom…** — tick exactly which sections that person can use

Create a user, pick a role (or Custom and tick sections), and share their username + password. They sign in at the main URL and only see their allowed areas. The financial Dashboard is shown only to users who can see reports or entries; others land on their own first section. This is separate from the **staff attendance app** (phone + PIN), which is for field staff.

## Updating the app (important)

The server runs plain Node — it does **not** reload when you rebuild. After any change, you must **stop the old server and start it again**, or you'll keep seeing old behaviour and "Not found" when saving new things.

1. Stop the running server: press **Ctrl+C** in its terminal (or close that window). If a stray copy is stuck, free the port: `npx kill-port 4000`.
2. Start the current version in one step:
   ```bash
   npm run serve      # builds the app, then starts the server
   ```
   (or `npm run build` then `npm start`).
3. In the browser, hard-refresh once: **Ctrl+Shift+R**.

If port 4000 is already in use, the server now prints a clear message telling you to stop the old copy.

## Production (single server)

```bash
npm run build      # builds the React app into client/dist
npm start          # serves app + API on http://localhost:4000
```

## Default login

| Username | Password  |
|----------|-----------|
| `admin`  | `admin123` |

**Change this password immediately** (More → Change Password), then create staff users under More → Users.

## Install on a mobile phone

1. Host the app on a server with **HTTPS** (needed for "install as app").
2. Open the site on the phone.
   - **Android (Chrome):** menu ⋮ → *Add to Home screen* / *Install app*
   - **iPhone (Safari):** Share → *Add to Home Screen*
3. It opens full-screen with its own icon, like a native app.

## Data

- The database file is `server/data/finance.db`. Back up this file, or use More → Download Backup.
- Environment variables (optional):
  - `PORT`: server port (default 4000)
  - `DATA_DIR`: folder for the database (default `server/data`)
  - `JWT_SECRET`: login token secret (by default a random one is generated and stored in the DB)

## How the dashboard totals are calculated

| Total Cash In  | Total Cash Out  |
|----------------|-----------------|
| Income received | Expenses paid |
| Loans taken (money borrowed) | Loans given (money lent) |
| Loan recoveries (money lent coming back) | Loan repayments made |

**Net cash flow** = Cash In − Cash Out for the selected period.
**Loan Given / Loan Taken** cards show the amount still outstanding today (principal + interest − repayments).
