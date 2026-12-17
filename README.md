# Loan Return Book

Works out what to pay back on money borrowed for Lalitha Naturals, keeps a book of loans and payments by vendor, and emails payment reminders. Ten themes (src/theme.js), fonts, sizes, shapes and a colour picker for every part, all in the Design tab.

Live: https://lalithanaturals.github.io/loanapp/

## Email reminders

Reminders need one Google Apps Script in your own account. The steps are at the top of [`LoanBook-AppsScript.gs`](LoanBook-AppsScript.gs) and on the app's Reminders page. Once connected:

- Loans are kept in your Google Sheet and show on every connected device.
- Saving a loan emails its summary and starts its reminders.
- The Reminders page sets when emails go out: any number of days before each payment, plus a regular list every day, on weekdays, on days of the month or on picked dates, at a chosen hour. It can also repeat for late payments, and it can be turned off.
- Updating the script from version 1.0 or 1.1 to 1.2 turns reminders off, forgets the old email address and cancels the buttons in old emails, until new settings are saved.
- Paid and Will pay tomorrow in the email update the app.

The email address, PIN and loans are never stored in this repository.

## Sign in with Google

Everyone logs in with Google before using the app. Their loans are kept in one file, `Loan Return Book data.json`, in their own Google Drive. The app asks only for the `drive.file` permission, so it can open that file and nothing else in their Drive. Nothing is sent to the app's owner.

- The Client ID is in `src/page.html`. It is not a secret. It works only on the origins listed for it in Google Cloud.
- Sign-in lasts about an hour. After that the app shows the last copy and asks for one tap to continue.
- Google Calendar reminders: the Reminders page can create a Loan payments calendar in their account, with a phone alert and an email the day before each payment and on the day. It asks for `calendar.app.created`, which reaches only that calendar, and needs the Google Calendar API enabled in the Cloud project. It is not shown for the Lalitha Naturals book.
- Emails with a Paid button still need each person's own Apps Script. Connecting one moves the loans from Drive to their Google Sheet.
- One link for everyone. A book kept in a Google Sheet is linked to a Google account once, with its PIN. The sheet's link and PIN are then kept in that account's own Drive file, so the Google login alone opens it on any device.
- `?pin` on the link is a fallback that opens the PIN form directly, for when Google login is not available.
- Settings has an optional app PIN for each device. It hides the app. It does not encrypt anything.

## How interest is worked out

- `2/-` means ₹2 a month on every ₹100 (24% a year). One fixed rupee amount is also supported.
- Repay daily, weekly on chosen weekdays, monthly, every few days, on picked dates, or all at the end. Daily and every-few-days payments count 30 days as one month.
- With principal: each payment is an equal share of the principal plus interest, charged on the principal still left or on the full amount.
- Without principal: interest each time, principal on the last day.
- A loan can have no end date: interest runs until the principal is returned.
- Closing a fixed-term loan early: payments clear interest first, then principal. Unpaid interest earns no interest.

## Files and releases

`index.html` and `LoanBook-AppsScript.gs` are built from `src/`. Edit `src/`, raise `VERSION` in `src/page.html`, run `node src/build.js`, then push. Open pages notice the new version and offer to reload. `src/core.js` holds the loan maths that both files share.
