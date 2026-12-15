# Loan Return Book

Works out what to pay back on money borrowed for Lalitha Naturals, keeps a book of loans and payments by vendor, and emails payment reminders. NeoPOP Light and NeoPOP Dark themes.

Live: https://lalithanaturals.github.io/loanapp/

## Email reminders

Reminders need one Google Apps Script in your own account. The steps are at the top of [`LoanBook-AppsScript.gs`](LoanBook-AppsScript.gs) and on the app's Reminders page. Once connected:

- Loans are kept in your Google Sheet and show on every connected device.
- Saving a loan emails its summary and starts its reminders.
- An email goes out the day before a payment and on the day, between 7 and 8 am. Daily loans get one each morning.
- Paid and Will pay tomorrow in the email update the app.

Until then, loans are saved only in the browser. The email address, PIN and loans are never stored in this repository.

## Keeping your own book

Anyone else can use the app with their own Google account: open https://lalithanaturals.github.io/loanapp/?own and follow the Reminders page. Their loans go to their own Google Sheet.

## How interest is worked out

- `2/-` means ₹2 a month on every ₹100 (24% a year). One fixed rupee amount is also supported.
- Repay daily, weekly on chosen weekdays, monthly, every few days, on picked dates, or all at the end. Daily and every-few-days payments count 30 days as one month.
- With principal: each payment is an equal share of the principal plus interest, charged on the principal still left or on the full amount.
- Without principal: interest each time, principal on the last day.
- A loan can have no end date: interest runs until the principal is returned.
- Closing a fixed-term loan early: payments clear interest first, then principal. Unpaid interest earns no interest.

## Files and releases

`index.html` and `LoanBook-AppsScript.gs` are built from `src/`. Edit `src/`, raise `VERSION` in `src/page.html`, run `node src/build.js`, then push. Open pages notice the new version and offer to reload. `src/core.js` holds the loan maths that both files share.
