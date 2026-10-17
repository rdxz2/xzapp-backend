# Jajan Frontend Client

Web client for Jajan, a personal financial ledger tracking monthly income and expenses across customizable boards.

## Features
- **React 19 + TypeScript + Vite**: Ultra-fast build and reactive state updates.
- **Ant Design (antd v6)**: Consistent component library, responsive grid, and built-in dark mode toggle (`darkAlgorithm`).
- **Monthly Transactions (`/transactions/<boardId>/<YYYY-MM>`)**, a table of one month:
  - Desktop: spreadsheet-style grid where every cell is editable (keyboard navigation, sort, filters, totals).
  - Mobile: compact list with a category filter and an edit drawer.
  - Category Pane (side pane on desktop, collapsible section on mobile): every category with remaining funds, spent, carry-over breakdown, and the income pool's unallocated amount.
  - Category colors: pick one when creating or editing a category (CSV-imported categories get a random one); shown as a dot next to the category name.
  - Add transaction and Add category from the table (mobile: Add category at the bottom of the category filter).
  - Quick add bar (`coffee 25k food`, Enter) and name autocomplete that fills in a known name's category and amount.
  - Month-end review of a past month (banner above the table): plan vs. actual, settle unpaid rows, mark reviewed.
- **Needs attention (`/attention`)**: inbox across boards with a sidebar badge (overdue and upcoming planned rows, over budget, negative pool, months to review).
  - Paid/unpaid settlement toggles with visual status feedback.
  - MOB period switcher with auto-generation and prompt confirmations.
  - Income category (the month's income pool) and spending categories: rollover categories funded by allocation rows (with carry-over), budgeted categories (a monthly budget that resets every month) or flow categories spending straight from the pool; rows can be marked recurring to copy them into next month.
  - Totals row under the table: the month's starting balance, income (with allocations) and expenses of the rows on screen, and the month's remaining with a percentage bar, paid vs expected.
  - Control Panel (top card) for board and MOB selection.
  - Control Panel switch between compact (`1.5 Mio`) and full amounts, remembered per device; hover/click any amount to copy the full value.
- **Insights Dashboard (`/dashboard`)**:
  - Multi-board filtering and time scope options (single MOB vs range).
  - Visualization charts powered by `@ant-design/plots` (spending trends, category distribution, cumulative cycle pace).
  - Category table comparing expenses with allocations.
- **CSV Import & Export**: One-click import and export directly from the Control Panel.
- **Settings (`/settings`)**: Settings button in the sidebar profile section; configure separate min/max ranges for expense (red) and income (green) amount shading (auto-saved to the backend).

## Directory Structure
```
src/
├── pages/
│   ├── MonthlyTransactions.tsx # Monthly Transactions page (table of a month)
│   ├── Dashboard.tsx       # Analytics & insights view
│   ├── Settings.tsx        # User settings (expense and income shading ranges)
│   └── transactions/       # Toolbar, stats, modals and data hooks; `table/` holds the table and mobile list
├── App.tsx                 # Main layout, router, sidebar, and theme provider
├── api.ts                  # Axios API service
└── types.ts                # TypeScript interfaces
```

## Development Commands
```bash
# Start local dev server
npm run dev

# Type check & production build
npm run build

# Code linting
npm run lint
```

For complete architectural details and component mappings, see [CLAUDE.md](CLAUDE.md).
