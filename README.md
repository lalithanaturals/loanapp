# Loan Return Book

Works out what to pay back on money borrowed for Lalitha Naturals, and keeps a book of loans and payments. One page, no build step, NeoPOP Light and NeoPOP Dark themes.

## Use

Open `index.html`, or turn on GitHub Pages for the `main` branch (Settings, Pages).

## How interest is worked out

- `2/-` means ₹2 a month on every ₹100 (24% a year). One fixed rupee amount is also supported.
- Repay daily, monthly, or all at the end. Daily payments count 30 days as one month.
- A loan can have no end date: interest keeps running until the principal is returned, and each payment is marked as interest or part of the principal.
- With principal: each payment is an equal share of the principal plus interest, charged on the principal still left or on the full amount.
- Without principal: interest each time, principal on the last day.
- All at the end: principal and interest together on the last day.
- Closing a fixed-term loan early: payments clear interest first, then principal. Unpaid interest earns no interest.

## Where loans are saved

In the browser (`localStorage`, key `loan-book`). Loans do not sync between devices, and clearing browser data removes them. No loan data is stored in this repository.

## Releasing a new version

Raise `VERSION` in `index.html` and push. Pages that are already open check the site every 5 minutes, and whenever someone returns to them, then offer to reload.
