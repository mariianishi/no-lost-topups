# UI design reference

The buyer UI follows this design.
It is a reference mockup, not production code.
Replicate its values (colors, sizes, spacing, layout) in Vue components, and do not copy the exported markup.

## Files
- laptop-dark.png: screenshot of the laptop layout in the dark theme.
- laptop-dark/Main.dc.html: the design.
  Exact values are in its inline styles and in the :root and .theme-dark CSS variables.
- laptop-dark/Dark.dc.html: the artboard that opens Main in the dark theme.
- laptop-dark/support.js and laptop-dark/vendor/: only needed to open the mockup in a browser, not part of the design.
- laptop-dark/README.md: the export note from the design tool.

To view it, run `python3 -I -m http.server --bind localhost` inside laptop-dark/, then open Dark.dc.html.

## Layout
One page, content width up to 1400px, three columns on a laptop.
- Header across the top: title "Demo store", the steps "1. Add money, 2. Buy an item, 3. Check the history", and the available balance in large type.
  The design also has a theme toggle, which is not built, see "Differences from product.md".
- Left column (360px): Add money, then Shop.
- Middle column (flexible): History.
- Right column (340px, the design has 300px): Reconciliation, then Mock operator.

Narrower widths:
- Below 1100px: two columns, with the right column below.
- Below 760px: one column.
- Below 500px: each history row puts its status badge on a second line.

## Sections and screen names
| Product term | Label in the UI | Section color |
|---|---|---|
| Top-up | Add money | blue |
| Shop | Shop | orange |
| History | History | purple |
| Reconciliation | Reconciliation | teal |
| Mock operator panel | Mock operator, marked DEV TOOL | dark navy |

Each section has a tinted header with an icon and a short subtitle.

## Behavior shown in the design
- Add money: amount field in USD, an Add money button (it reads "Adding..." and is disabled while its request is in flight), and under it the latest top-up with its status badge and a message such as "Waiting for the payment operator".
  Before any top-up it says "No top-ups yet".
  An amount of zero or less shows "Enter an amount greater than $0.00".
- Shop: three item cards (Headphones $80.00, Keyboard $80.00, Phone case $30.00).
  One is selected, then Pay.
  The result appears next to Pay as a status badge and message.
  While paying, the button reads "Paying..." and Pay and the cards are disabled.
  Add money stays enabled.
- History: rows with a type icon, time, name, optional Recovered badge, note, status badge, and the balance effect (+$50.00, -$80.00, or none).
  Notes show insufficient funds and amount_mismatch.
  A Load more button at the bottom, and "No older operations" when everything is loaded.
  Empty state: "No operations yet. Top up to get started."
- Reconciliation: a Run reconciliation button, a switch "Run every 30 seconds" with an On or Off label, and a list of runs such as "Run at 12:03, 1 recovered: Top-up $50.00".
- Mock operator: collapsible, with the choice "What happens to new top-ups?" (Webhook delivered, Webhook delayed, Webhook dropped, Payment failed) and a "Delay, seconds (delayed only)" field, default 5.

## Status badges
Every badge has an icon and a label, so color is never the only signal.
- pending: gold, dashed outline, clock icon.
- confirmed: green, check icon.
- failed: red, cross icon.
- paid: blue, card icon.
- rejected: purple, forbidden icon.

## Visual system
- Font: IBM Plex Sans, weights 400 to 700, tabular numbers for money.
  It loads from Google Fonts when online, and falls back to the system font offline.
- Dark theme: page #232741, surface #2e3354, text #f5f6fd.
  Only the dark theme is built.
- Light theme in the design, not built: page #eef0fa, surface #ffffff, text #1b1f3b.
- Header: gradient from #312e81 to #6d28d9.
- Cards: 14px radius, 3px colored bottom border on the section header.
- Controls are at least 44px high, with a visible focus outline.
- Balance and results use aria-live so screen readers announce changes.

## Fixed boxes
The design lets both lists grow, and the built page does not.
- The History rows, Load more and the empty state are in a box 480px high.
- The list of runs is in a box 210px high, about five runs, with one row for each run.
  A line too long for its row ends in "…", and shows in full on hover.
- Each box scrolls up and down with a visible scrollbar, and never sideways.

## Differences from product.md (decided)
There are five differences, and each is decided.
1. The design has a light and dark theme toggle. product.md does not ask for themes.
   The toggle is not built, and the UI has only the dark theme.
2. The header shows a three-step hint. product.md does not mention it.
   The hint is kept.
3. The screenshot shows the amount as 50,00 with a comma, while all other money uses a dot.
   The UI must show USD with a dot and two decimals everywhere.
4. The design shows only the latest reconciliation run as a text line. product.md asks for the list of recovered operations, so each run line must name what was recovered.
5. The sample row "Top-up $40.00, amount_mismatch" shows a failed badge.
   An amount mismatch is now pending with the reason shown, so that row must show a pending badge.
