# Jajan Frontend Client

Web client for Jajan, a personal financial ledger tracking monthly income and expenses across customizable boards.

## Features
- **React 19 + TypeScript + Vite**: Ultra-fast build and reactive state updates.
- **Ant Design (antd v6)**: Consistent component library, responsive grid, and built-in dark mode toggle (`darkAlgorithm`).
- **Monthly Transactions (`/transactions/<view>/<boardId>/<YYYY-MM>`)**, a Kanban or table view of one month, switched from the Control Panel:
  - Table: spreadsheet-style grid where every cell is editable (keyboard navigation, sort, filters, totals); on mobile a compact list with an edit drawer.
  - Kanban: dynamic category columns with category reordering via drag-and-drop.
  - In-place transaction creation and editing with draft retention.
  - Mobile layout: single-column category switcher with swipe navigation.
  - Paid/unpaid settlement toggles with visual status feedback.
  - MOB period switcher with auto-generation and prompt confirmations.
  - Income column (the month's income pool) and spending columns funded by allocation rows, each with carry-over.
  - Stats banner displaying starting balance, expenses and remaining, paid vs expected; income and unallocated are shown in the income column.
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
│   ├── MonthlyTransactions.tsx # Monthly Transactions page (Kanban or table view of a month)
│   ├── Dashboard.tsx       # Analytics & insights view
│   ├── Settings.tsx        # User settings (expense and income shading ranges)
│   └── transactions/       # Toolbar, stats, modals and data hooks; `kanban/` holds the Kanban view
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
