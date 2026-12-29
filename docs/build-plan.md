# Budget App: Build Plan

A Windows app and an Android app, from one shared codebase, for tracking spending and keeping an every-dollar budget. This file is the spec for Claude Code. Build it in the order in "Build order", and check each step against its acceptance checks before starting the next.

## Before you start

- **Follow the existing Timecard app.** Read its newest version (1.2) before writing any code, and reuse its approach, project layout, gist sync code and build scripts.
- **What's known about Timecard:**
  - It's a single web page (`index.html`) published as a website, which devices open as an app.
  - The Android app wraps that same page with Capacitor (in `android-app/`). `npm run sync` copies `index.html` into `www/`, and it's built on a Windows PC with Gradle and installed on a phone over USB with `adb`. It's not on the Play Store.
  - The Android app sends scheduled notifications even when it's closed, and has app icon shortcuts.
  - It syncs between devices through a GitHub gist, and its backups can be locked with a password.
  - Sync was tested against a local mock GitHub server.
- Check in the repo how Timecard runs on Windows (in the browser, or installed as a web app). Do the same here, unless the user asks for something else.
- On Windows, PowerShell blocks `npm`, so write build steps with `npm.cmd`.
- Everything in "Out of scope" stays out unless the user asks.

## Goals

1. Track every purchase, from a receipt photo or a typed entry, in under a minute.
2. Give every dollar of income a category or a savings goal each month.
3. Show at a glance what's been spent, what's left, and where the money goes.
4. Never lose track of a credit card charge that needs paying off.
5. Set aside tithing of 10% from each paycheck, and see that it's been given.

## Out of scope

- Linking to banks or card accounts. All data is entered by the user.
- Any server or cloud service beyond one GitHub gist for sync and hosting the app the way Timecard is hosted. No user data is ever stored with the hosted app.
- More than one user, shared budgets, investments, analytics or telemetry.

## How the user pays

Payment options are direct ACH, debit card and credit card, plus cash. Don't assume any one is preferred: every screen that asks for a payment method treats them equally, and the last one used is pre-selected.

- **Direct ACH, debit card and cash** leave money right away. They need no payoff.
- **Credit card** charges take a day or two to post. The user pays each card off once its charges post, which is what the card rules and reminders below are for.

## Core rules

### Money and dates

- Store money as integer cents. Never use floating point for money.
- Store transaction dates as local calendar dates (`YYYY-MM-DD`), not timestamps, so a purchase never shifts month because of time zones.
- A budget month is a calendar month.

### Every-dollar budget

- **To assign** for a month = all income received up to the end of that month − all money assigned up to the end of that month − overspending carried in from earlier months.
- The user assigns money to categories and goals until To assign is $0. A negative To assign shows in red with a warning.
- **Available** in a category = carried in from last month + assigned this month − spent this month.
- **Rollover:** a positive Available carries into next month in the same category.
- **Overspending:** a negative Available shows in red. The user can cover it by moving money from another category. Anything still negative at month end resets that category to $0 next month and is taken out of next month's To assign.
- **Moving money** between categories during a month only changes the assigned amounts. It doesn't touch transactions.

### Transactions

- Types: **expense**, **income**, **refund** and **card payoff** (a transfer).
- An expense lowers its category's Available. A refund raises it, and is entered against the category of the original purchase.
- Income adds to To assign for the month of its date.
- Each income transaction has a **paycheck** flag, on by default for income and off for refunds, gifts and "Starting money".
- A card payoff has no category and doesn't change any budget numbers. It only clears what a card owes.
- **Duplicate warning:** when a new transaction matches the date, amount and payee of an existing one, show a warning before saving. This catches a purchase that was both photographed and typed in.
- **Category suggestion:** when a payee is entered, pre-fill the category last used with that payee.

### Tithing

- The app has a built-in **Tithing** category, in a **Church donations** group at the top of the budget. It can be renamed but not archived, deleted or moved to another group. The group also starts with **Fast offering**, and can hold other categories.
- Tithing and a fast offering given in one payment are one transaction split between the two. The usual fast offering is in Settings. Only the tithing part counts toward tithing owed.
- The tithing rate is 10% by default, set in Settings.
- When a paycheck is saved, the app assigns 10% of it to Tithing straight away, rounded to the cent, before the rest goes to To assign. The user can change that amount on the confirmation that follows.
- The user records each donation as an expense in the Tithing category, with any payment method.
- **Tithing owed** = all tithing assigned − all tithing given, shown on the dashboard. When it's above $0, the dashboard shows it, but sends no notification unless the user turns one on in Settings.
- The dashboard also shows tithing given this year next to 10% of this year's paychecks.

### Credit cards

- These rules apply only to credit cards. Direct ACH, debit and cash purchases have no payoff status.
- A credit card purchase counts as spending on its purchase date, in its category.
- Each card purchase has a payoff status:
  1. **Waiting to post** on the day of purchase.
  2. **Ready to pay** once the card's reminder delay has passed (default 2 days, set per card).
  3. **Paid** once a card payoff covers it.
- A card payoff covers that card's unpaid purchases oldest first, up to the payoff amount. The user can instead pick which purchases it covers. A purchase that's only partly covered stays Ready to pay for the remaining amount.
- Each card shows what it owes, split into Waiting to post and Ready to pay.

### Card payoff reminders

- The Android app sends a notification when any card has a purchase that's Ready to pay, at a set time each day. The default time is 9:00 AM, and the user can change it. Schedule these as local notifications so they arrive with the app closed, the same way Timecard 1.2 does.
- The notification repeats every day until every Ready to pay purchase on that card is Paid.
- Tapping the notification opens a pre-filled card payoff for the Ready to pay amount.
- The Windows dashboard shows the same reminders as a banner.
- On Android, ask for the notification permission the first time a credit card is added, and make sure scheduled reminders survive a phone restart.
- Add app icon shortcuts, as Timecard has: **Snap a receipt** and **Add purchase**.

### Splits

- A transaction has one category by default. The **Split** control is hidden until the user chooses Split for that transaction.
- With Split on, the line items appear, each with its price. Each item starts in the transaction's category and can be moved to any other category.
- Tax, fees and discounts are spread across the split categories in proportion to their item totals. Use the largest-remainder method on cents, so the categories always add up exactly to the transaction total.
- If the items don't add up to the total, show the difference. The user assigns it to a category or fixes the items before saving.
- Typed entries offer the same Split, with items typed in by hand.

## Receipt capture (Android)

Receipts are read on the phone with on-device text recognition (Google ML Kit Text Recognition, Latin script, through a Capacitor plugin). In the Windows app, receipt capture is hidden, and typed entry is the way in. Photos are never sent to any outside service.

1. Take a photo, or pick one from the gallery.
2. Run text recognition and parse:
   - **Store:** the first one or two lines of text.
   - **Date:** the first date pattern found.
   - **Total:** the amount on the line containing TOTAL, ignoring SUBTOTAL. If none is found, use the largest amount.
   - **Subtotal and tax:** lines containing SUBTOTAL and TAX.
   - **Line items:** lines that end in a price and sit above the subtotal.
3. Show a review screen with the photo beside the parsed fields. Every field can be edited. Highlight fields the parser wasn't sure of.
4. The user picks a category, suggested from the payee, and optionally turns on Split.
5. Nothing is saved until the user taps Save.
6. Keep the raw recognized text with the receipt so parsing can be improved later.

Receipt parsing will be imperfect, and the review screen is the safety net. Keep the parser in its own module, with tests built from sample receipt text.

## Screens

| Screen | App | What it does |
| --- | --- | --- |
| Dashboard | Windows, Android | The month's spent vs budgeted per category, what's left overall and per category, To assign, month-over-month spending by category, top payees, goal progress, tithing owed and given this year, and card payoff reminders |
| Budget | Windows, Android | Each category's assigned, spent and available amounts; To assign; move money between categories |
| Transactions | Both | List with search and filters by month, category, payee, payment method and payoff status; edit, split and delete |
| Add transaction | Both | Typed entry for expense, income (with the paycheck flag), refund or card payoff, with the optional Split |
| Receipt capture and review | Android | Camera or gallery, parsed fields beside the photo, category and Split |
| Payment methods | Windows, Android | Add direct ACH, debit card, credit card and cash methods; set each credit card's reminder delay; see what each card owes |
| Goals | Windows, Android | Create goals, fund them, see progress |
| Categories | Windows, Android | Add, rename, group, reorder and archive categories; remove all the added ones at once |
| Payees | Both | Everyone paid, with a category to always use and a way to move past purchases |
| Repeating charges | Both | Subscriptions and bills found from past purchases, with the next expected date and the total per month |
| Settings | Both | Sync setup, encryption passphrase, reminder time, tithing rate and optional tithing reminder, backup and restore |

### First run

1. Create the Tithing category, and offer a starter set of other category groups and categories (Housing, Food, Transportation, Personal, Savings), which the user can edit.
2. Ask for the money the user has right now, and record it as income called "Starting money" so the first month has something to assign.
3. Ask which payment methods they use (direct ACH, debit card, credit card, cash), and add each one. Credit cards get the 2-day reminder delay.

## Data model

Every record has `id` (UUID), `updatedAt` (UTC timestamp), `deviceId` and `deleted` (soft delete), so the two apps can merge changes.

| Record | Fields |
| --- | --- |
| CategoryGroup | name, sortOrder, archived |
| Category | groupId, name, sortOrder, isGoal, isTithing, archived, payees (the ones that always go in it) |
| Goal | categoryId, targetCents, targetDate (optional) |
| MonthAssignment | month (`YYYY-MM`), categoryId, assignedCents |
| PaymentMethod | name, kind (ach, debit, credit or cash), reminderDelayDays (credit cards only, default 2) |
| Transaction | date, payee, amountCents, type (expense, income, refund or cardPayoff), isPaycheck (income only), paymentMethodId, categoryId (null when split or a payoff), note, receiptId (optional) |
| Split | transactionId, categoryId, amountCents |
| Receipt | store, date, subtotalCents, taxCents, totalCents, rawText, photoPath (on the phone only) |
| ReceiptItem | receiptId, description, amountCents, categoryId |
| CardPurchaseStatus | transactionId, status (waitingToPost, readyToPay or paid), paidCents, payoffTransactionIds |
| Settings | reminderTime, tithingRatePercent (default 10), tithingReminderOn (default off), fastOfferingCents (default 500), passphrase hint (never the passphrase itself) |

- Archive a category instead of deleting it when it has transactions.
- A split transaction's splits must add up to its amount. Enforce this in the data layer, not only in the UI.
- Most budget numbers are computed from transactions and assignments, not stored, so they can't drift.

## Sync and storage

- **Local storage:** keep data on the device in the same kind of storage Timecard uses, moving to IndexedDB if Timecard's storage can't hold several years of transactions comfortably. Both apps work fully offline.
- **Sync** goes through one secret GitHub gist, as in Timecard. A secret gist is unlisted, not private: anyone with its link can read it. So:
  - Encrypt the whole data file before upload with AES-256-GCM through the browser's Web Crypto API, using a key derived from the user's passphrase with PBKDF2-SHA256 and at least 600,000 iterations. Store a random salt and a new random 12-byte nonce in a small plain header with each upload. Reuse Timecard's password-locked backup code if it already does this, and upgrade it if it's weaker.
  - Never upload the passphrase, the GitHub token or receipt photos.
  - Ask the user for a GitHub token that can only reach gists. On Android, keep it in secure storage through a Capacitor plugin. In the Windows app, store it the way Timecard does, or encrypted with the passphrase if Timecard keeps it in plain text.
  - If the passphrase is lost, the gist can't be read. Say so clearly during setup. The local data on each device is unaffected.
- **Sync cycle:** download, decrypt, merge, encrypt, upload. Before uploading, check that the gist hasn't changed since the download (compare its `updated_at` or history version). If it has, download and merge again.
- **Merging:** for each record, the higher `updatedAt` wins, with `deviceId` as the tie-breaker. Deletions sync as `deleted = true`.
- **Large files:** the gist API truncates file content over 1 MB, so fetch the file from its `raw_url` when the response is marked truncated.
- **When to sync:** on app start, after each save (debounced by a few seconds), and from a Sync now button. Show the last sync time.
- **Backup:** export everything to a single JSON file from Settings, and import that file to restore.
- Receipt photos stay in the Android app's private storage. The user can delete a photo and keep the transaction.

## Build order

Each step ends with a working app.

1. **Project setup and Windows core:** a new repo laid out like Timecard, then categories, the Tithing category and paycheck rule, monthly assignments, To assign, typed expenses and income, rollover and overspending rules, and the budget screen.
2. **Payment methods and card payoffs:** all four payment method kinds, credit card purchase status, card payoffs (oldest first), and what each card owes.
3. **Dashboard** on Windows, including the payoff reminder banner.
4. **Savings goals.**
5. **Android app:** wrap the app with Capacitor as Timecard does, with typed entry, transactions, dashboard, read-only budget, and encrypted gist sync with Windows. Include step-by-step build and install commands for a Windows PC, using `npm.cmd`.
6. **Card payoff reminders and app icon shortcuts** on Android.
7. **Receipt capture** with on-device reading and the review screen.
8. **Splits** by line item, on both apps.
9. **Backup and restore.**

## Acceptance checks

Write automated tests for these, and run them at each step that touches them.

- Assigning all income brings To assign to exactly $0.00.
- Positive Available carries into the next month. Negative Available at month end resets to $0 and lowers next month's To assign by that amount.
- A $50 card purchase in Groceries lowers Groceries by $50. Paying it off changes no category or To assign, and marks the purchase Paid.
- A payoff smaller than what's Ready to pay covers the oldest purchases first and leaves the rest Ready to pay.
- A purchase moves from Waiting to post to Ready to pay after the card's delay, and a reminder fires once a day until it's Paid.
- A refund raises its category's Available.
- Saving a $1,234.56 paycheck assigns $123.46 to Tithing and adds $1,111.10 to To assign.
- Income that isn't flagged as a paycheck assigns nothing to Tithing.
- Recording a $123.46 donation in Tithing brings tithing owed back to $0.00.
- Debit, ACH and cash purchases never get a payoff status or a reminder.
- Splitting a $23.47 receipt with tax across three categories gives category amounts that add up to exactly $23.47.
- A split can't be saved when the items don't add up to the total.
- A duplicate date, amount and payee shows a warning.
- Sync tests run against a local mock GitHub server, as Timecard's do.
- An encrypt then decrypt round trip returns identical data, and a wrong passphrase fails cleanly with a clear message.
- Two devices editing different records both keep their changes after sync. Two devices editing the same record keep the newer edit.
- The receipt parser finds the store, date, subtotal, tax, total and items in at least five sample receipt texts kept in the test fixtures.
- Export then import on a clean install restores every record.

## Later ideas

- CSV import, if the user's card offers it
- Receipt photos synced to the Windows app
- Debt payoff planner
- What-if forecasts and longer-range planning
- Giving to causes other than tithing
- Report export to PDF
- Reminders for recurring bills
