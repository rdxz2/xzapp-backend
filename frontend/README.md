# xzapp Frontend Client

One web client for both xzapp apps: **Finance** (personal financial ledger tracking monthly income and expenses across customizable boards) under `/finance` and **Todo** (projects, tasks, tags) under `/todo`, with a shared sidebar where each app is a collapsible menu section.

## Features
- **React 19 + TypeScript + Vite**: Ultra-fast build and reactive state updates.
- **Ant Design (antd v6)**: Consistent component library, responsive grid, and built-in dark mode toggle (`darkAlgorithm`).
- **Sidebar**: collapsible Finance and Todo sections (Todo > Projects lists each project), count badges for Needs attention and Today, collapsible to an icon rail on desktop, a drawer on mobile.
- **Monthly Transactions (`/finance/transactions/<boardId>/<YYYY-MM>`)**, a table of one month:
  - Desktop: spreadsheet-style grid where every cell is editable (keyboard navigation, sort, filters, totals).
  - Mobile: compact list with a category filter and an edit drawer.
  - Category Pane (side pane on desktop, collapsible section on mobile): every category with remaining funds, spent, carry-over breakdown, and the income pool's unallocated amount.
  - Category colors: pick one when creating or editing a category (CSV-imported categories get a random one); shown as a dot next to the category name.
  - Add transaction and Add category from the table (mobile: Add category at the bottom of the category filter).
  - Quick add bar (`coffee 25k food`, Enter) and name autocomplete that fills in a known name's category and amount.
  - Month-end review of a past month (banner above the table): plan vs. actual, settle unpaid rows, mark reviewed.
- **Needs attention (`/finance/attention`)**: inbox across boards with a sidebar badge (overdue and upcoming planned rows, over budget, negative pool, months to review).
  - Paid/unpaid settlement toggles with visual status feedback.
  - MOB period switcher with auto-generation and prompt confirmations.
  - Income category (the month's income pool) and spending categories: rollover categories funded by allocation rows (with carry-over), budgeted categories (a monthly budget that resets every month) or flow categories spending straight from the pool; rows can be marked recurring to copy them into next month.
  - Totals row under the table: the month's starting balance, income (with allocations) and expenses of the rows on screen, and the month's remaining with a percentage bar, paid vs expected.
  - Control Panel (top card) for board and MOB selection.
  - Control Panel switch between compact (`1.5 Mio`) and full amounts, remembered per device; hover/click any amount to copy the full value.
- **Insights Dashboard (`/finance/dashboard`)**:
  - Multi-board filtering and time scope options (single MOB vs range).
  - Visualization charts powered by `@ant-design/plots` (spending trends, category distribution, cumulative cycle pace).
  - Category table comparing expenses with allocations.
- **CSV Import & Export**: One-click import and export directly from the Control Panel.
- **Settings (`/settings`)**: Settings button in the sidebar profile section; configure separate min/max ranges for expense (red) and income (green) amount shading (auto-saved to the backend).
- **Todo (`/todo/...`)**: Today, Upcoming (drag to reschedule), project cards, task pages with breadcrumbs and subtasks, quick add (`Buy paint tomorrow 5pm @errand p2`), markdown descriptions, tags.

## Directory Structure
```
src/
├── App.tsx                 # Shell: theme, providers, layout, top-level routes
├── shell/                  # Sidebar (collapsible app menu) and 404 page
├── finance/
│   ├── FinanceApp.tsx      # Finance routes and board/month state
│   ├── pages/              # MonthlyTransactions, Attention, Dashboard, Settings; `transactions/` holds the toolbar, modals and the table
│   ├── api.ts, types.ts    # API client (/api/finance) and types
│   └── components/, hooks/, utils/
└── todo/
    ├── TodoApp.tsx         # Todo routes
    ├── pages/              # Projects, task list, Today, Upcoming, Tags
    ├── api.ts, types.ts    # API client (/api/todo) and types
    └── components/, hooks/, utils/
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
