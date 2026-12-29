# Senine Saver

A budget app for the web and Android, for one person or a household sharing one budget. Every dollar you have gets a
job, every purchase comes out of a category, and the Android app reminds you to pay off credit cards after purchases
post.

One set of files runs in both places. `index.html`, `css/`, `js/` and `fonts/` are the whole app, with nothing to
build. The project in `android-app/` packages those files for the phone and adds receipt photos, reminders and the
app icon shortcuts. The plan it was built from is in [docs/build-plan.md](docs/build-plan.md).

## Opening it

- **Windows, iPhone or any browser:** open the web page. For this repository it's `https://spockledorf.github.io/SenineSaver/` once GitHub Pages is on.
- **Android:** build and install it with the steps in [android-app/README.md](android-app/README.md).

You can also double-click `index.html` on a computer, without hosting it anywhere.

In a browser, your data belongs to that browser and the address the page was opened from. Another browser, or a
different address, starts empty. Sync or a backup brings your data over.

**On an iPhone**, add the page to the Home Screen first (**Share > Add to Home Screen**), then open it from the icon
and set it up there. The icon keeps its data separately from the browser tab, and browsers can clear a site's data if
it isn't opened for a while.

### Hosting it on GitHub Pages

1. In the repository on GitHub, open **Settings > Pages**.
2. Under **Source**, choose **Deploy from a branch**.
3. Pick the branch and **/ (root)**, then **Save**. The page is ready in a minute or two, and updates after each push.

On a free GitHub account the repository has to be public. The page and code can then be seen by anyone, but no budget
data is ever in either.

## Using it

- **Fill in a month:** **Budget > Fill in** lists every category, starting from last month's amounts or what you usually spend, to change and assign all at once.
- **Dashboard:** money left this month, progress in each category, tithing, card totals, month-to-month spending, top payees and goals.
- **Budget:** give this month's money to categories until **Left to assign** is $0. What's left in a category rolls into next month. **Move money** and **Goals** are on the same screen.
- **Categories:** **Budget > Edit categories** adds, renames, moves and removes them, on the web page and Android. **Remove the ones I added** goes back to the categories the app came with.
- **Income:** mark income as a paycheck and 10% is set aside for tithing. Change the amount on that paycheck, or the percent in Settings.
- **Credit cards:** a purchase comes out of its category the day you buy. It shows as *waiting to post* for 2 days, then *ready to pay*. Recording a payoff doesn't count as spending again.
- **Refunds:** money goes back to the category. On a card, a refund also lowers what you owe.
- **Splits:** a purchase can cover several categories by typing amounts, by items, or from a receipt. Tax, fees and discounts are shared across the items in proportion.
- **Receipts (Android app):** tap **Snap**, photograph the receipt, check what was read, then save. The phone reads the photo itself. If reading fails, type the total and keep the photo.
- **Import statements:** choose bank or credit card statements saved as PDFs, check what was read, and add it all at once. See below.
- **Payees:** **Transactions > Payees** lists everyone you've paid. Pick one to always use the same category for it, or to move its past purchases to another category.
- **Repeating charges:** **Transactions > Repeating charges** finds what charges you about the same amount every month, 3 months or year, with the next expected date and the total per month.
- **Goals:** a target amount and date tied to a category, with the amount needed each month.
- **Colors:** in Settings, pick light or dark, a color theme and an accent color. On Android 12 or newer, the app starts with the phone's own colors and follows them when they change. Each device keeps its own choice; it isn't synced or in backups.
- **App lock (Android):** in Settings, turn on **Unlock with your fingerprint**. Your face or the phone's PIN works too. You choose how soon it asks again, and the list of recent apps hides your budget once you leave the app. It needs a screen lock on the phone, and reminders still show amounts.

## Importing statements

Open **Import statements** on the web page, or **Transactions > Import** on a phone. PDFs are read on the device and
never uploaded. Nothing is added until you tap **Add to budget**, and you can undo it right after.

- **Checking the reading:** what was read has to add up from the statement's opening balance to its closing balance. If it doesn't, the app says how far off it is.
- **Correcting it:** tap **View PDF** to see the statement with every line that was read highlighted, and tap a line to fix its date, payee, amount or kind, or remove it. **Add a missing one** and **Balances** fill in what wasn't read. The PDF is kept in memory only until you add or remove that statement.
- **Which statements work:** the app looks for a date, a description and an amount on each line instead of knowing particular banks, so many layouts work. Scanned statements and PDFs with a password don't.
- **Categories:** the app suggests one from the payee, and remembers what you pick. If none fits, pick **Add category…** at the end of the list. If you rename a payee afterwards, later statements use your name for it.
- **Debit card and checking:** they spend the same money, but can be separate payment methods. Pick the account's debit card above its list, and purchases the statement marks as debit card go under it. Check or uncheck **Paid with** on any that are wrong. For an account without a card, pick **No card**.
- **Counted once:** card payments that show up on both the card and checking statements are recorded once, as a payoff. Transfers between your accounts, purchases you already typed in and statements you already imported start as **Don't add**.
- **What a card owed before:** the first statement for a card adds its opening balance as one purchase, in a category called **Card balance**. Don't leave it out, or the app will show too little owed on the card. If you import the statement before it later, the real purchases replace it.
- **Church payments:** tithing and a fast offering given in one payment are split between the two categories. The fast offering is the usual amount in Settings ($5.00 to begin with, 0 to stop splitting), the rest is tithing, and you can change it on each payment before adding it. One that's exactly the tithing on something you received around then isn't split. **Settings > Split past church payments** does the same for ones already added.
- **Starting over:** **Settings > Clear transactions** deletes them all and keeps your categories, payee rules and payment methods. Then import your oldest statements first, or all of them at once.
- **Starting money:** if you haven't entered any, each account's first statement adds its opening balance as starting money. Include your savings statements so that money counts too.
- **Before your budget started:** starting money already reflects anything older. The app can move the starting money back so nothing counts twice, or leave those transactions out.

## Where your data lives

- On the web page it's saved in the browser. Clearing that browser's site data deletes it.
- On Android it's saved inside the app. Uninstalling the app deletes it.
- Receipt photos stay on the phone. They aren't synced and aren't in backups.
- There's no analytics. The only place the app connects to is GitHub, and only with sync on.

**Settings > Save a backup** saves one file with everything except photos. That file isn't encrypted, so keep it
somewhere private. When you restore, choose between adding what's missing and going back to the backup.

## Sync between devices

Turn it on in **Settings > Sync between devices**. You need a GitHub token with only the **gist** box checked;
the app links to the page that makes one and refuses a token that can do more.

- **There's no way to recover the passphrase.** If you lose it, the synced copy can't be read. What's on each device isn't affected, and you can replace the synced copy with a new passphrase.
- The whole file is encrypted before it leaves the device (AES-256-GCM, with a key made by PBKDF2-SHA-256, 600,000 rounds). It's saved to a secret gist as `senine-saver-sync.json`.
- The passphrase, token and photos are never uploaded. On Android, the token and key are kept by the phone's Keystore. In a browser, the token is encrypted with your passphrase.
- In a browser you type the passphrase each time you open the page, unless you check **Remember on this device**.
- It syncs when the app opens, a few seconds after each change, and when you come back to it. While it's open, it checks for changes from other devices every 30 seconds.
- **Sharing with someone else:** on their device, choose **Connect to my other device**, then enter a token from the same GitHub account and the same passphrase. Make a separate token for each device, so you can cancel one without the others. A token can open every gist in that account. The app doesn't show who made a change.
- When both devices change the same record before syncing, the newer change is kept. Changes to different records are all kept.

## How reminders work

- The Android app reminds you every day, at the time you choose, while a card has purchases ready to pay. Reminders stop when the payoff is recorded.
- The web page doesn't send reminders. Its dashboard shows what's ready to pay.
- With the tithing reminder on, it reminds you on Sundays while tithing is owed.
- Reminders are set up to 60 days ahead, so they arrive with the app closed. Opening the app extends them.
- They follow what the phone knows. If you record a payoff on another device, the phone keeps reminding you until you open the app there and it syncs.

## Design notes

These differ from the data model in the plan:

| Plan | What the app does | Why |
| --- | --- | --- |
| Tithing goes into the month's assignment | It's stored on the paycheck and added to Tithing when the budget is worked out | Paychecks entered on two offline devices both count, and deleting one removes its tithing |
| `CardPurchaseStatus` is a record | It's worked out from purchases and payoffs | A stored status could disagree with the payoffs after a sync |
| `kind` names the record type | `rec` does | Payment methods already have a `kind` |
| The receipt holds `photoPath` | The path is kept on the phone only | Another device couldn't open it |

`js/core/` has the rules and never touches the screen. `js/ui/` has the screens. Amounts are whole cents everywhere.

## Tests

Needs Node.js. From this folder:

```powershell
npm.cmd test
```

`tests/import-ui.mjs` imports made-up statements in Chromium. `tests/ui.mjs` runs the screens in Chromium against a stand-in for GitHub and for the phone's plugins. It needs
[Playwright](https://playwright.dev) installed. `npm.cmd run serve` serves the app at `http://localhost:8080`.

`js/vendor/pdf.js` is Mozilla's [pdf.js](https://mozilla.github.io/pdf.js/) 6.5.438 (Apache 2.0), packed into one plain
script so it also works when the page is opened from disk. It's only loaded when you import. To update it, bundle
`legacy/build/pdf.mjs` and `legacy/build/pdf.worker.mjs` from `pdfjs-dist` with esbuild (`--format=iife --minify`),
setting `globalThis.pdfjsLib` and `globalThis.pdfjsWorker` to them.
