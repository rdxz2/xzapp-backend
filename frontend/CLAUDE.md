# Frontend Component & Architecture Guide (`CLAUDE.md`)

This guide outlines the frontend architecture, file structure, component hierarchy, UI element mappings, and common tasks for the Jajan web client. When requested to modify UI components (styles, buttons, forms, cards, etc.), use the file and component mappings below.

---

## 1. Tech Stack & Styling Philosophy
- **Framework**: React 19 + TypeScript + Vite
- **UI Component Library**: Ant Design (`antd` v6) with `@ant-design/icons` and `@ant-design/plots` for analytics
- **Styling Paradigm**: Pure Ant Design standard components and Design Tokens via `theme.useToken()`. No raw CSS hacking; global styles in `src/index.css` configure base resets. Supports dark mode toggle via `antdTheme.darkAlgorithm`.
- **Date Management**: Day.js (`dayjs`)
- **HTTP Client**: Axios (`axios`)
- **Navigation**: Monthly Transactions at `/transactions/<view>/<boardId>/<YYYY-MM>` with `<view>` = `kanban` or `table` (`/`, `/transactions`, any shorter form or a malformed month are replaced in history by the last viewed view, board and month, else Kanban, the first board and the current month; an unknown board falls back to the first board; legacy `/kanban/<boardId>/<mob>` links are replaced by the Kanban view), Insights Dashboard at `/dashboard`, Settings at `/settings` (Settings button in the sidebar profile section). Route and URL helpers live in `src/utils/transactionsLocation.ts`.

---

## 2. Directory Structure
```
frontend/
├── index.html                  # HTML entry point (title: "Jajan - Financial Ledger")
├── package.json                # Scripts & dependencies (antd, @ant-design/plots, @dnd-kit, dayjs, axios)
├── tsconfig.json / tsconfig.app.json / tsconfig.node.json
├── vite.config.ts              # Vite configuration (binds 0.0.0.0, proxies /api to VITE_BACKEND_URL, default http://backend:8000)
└── src/
    ├── main.tsx                # React root mount (`<App />`)
    ├── index.css               # Global baseline styles & resets (html, body, #root height 100%)
    ├── types.ts                # TypeScript interfaces (Board, MOB, Category, Transaction, Insights, etc.)
    ├── api.ts                  # Axios API service functions (boards, mobs, categories, transactions, insights, csv)
    ├── App.tsx                 # Main layout, view routing, dark mode toggle, sidebar, board list, SettingsProvider, AmountModeProvider
    ├── hooks/
    │   ├── useFeedback.ts      # Closeable toast wrapper around antd App message (success/error/warning/info/loading)
    │   ├── useAmountMode.ts    # Amount display mode context/hook (`compact` | `full`)
    │   └── useSettings.ts      # Global user settings context/hook (AppSettings, defaults, API mapping)
    ├── components/
    │   ├── index.ts            # Shared component exports
    │   ├── AmountModeProvider.tsx # Holds the amount display mode, persisted per device in localStorage (`amountMode`)
    │   ├── HumanAmount.tsx     # Amount display honoring the amount mode, tooltip popup, copy-on-click & a11y
    │   └── SettingsProvider.tsx# Loads settings from `/api/settings/`, optimistic PATCH with revert on error
    ├── utils/
    │   ├── formatters.ts       # Amount formatting & InputNumber helpers (formatCurrency, formatWholeAmount, formatHumanAmount, amountFormatter/Parser, handleAmountKeyDown)
    │   ├── apiError.ts         # firstFieldError(): first DRF validation message for given fields
    │   ├── transactionsLocation.ts # Monthly Transactions URL parse/build (`/transactions/<view>/<boardId>/<mob>`, legacy `/kanban/...`) and per-device memory of last view, board, month and mobile category (localStorage)
    │   ├── statusColor.ts      # Red/yellow/green threshold color utility, hook & shading options
    │   └── expenseShade.ts     # getExpenseShadeColor() (red4->red8) / getIncomeShadeColor() (green4->green8): grey below min, ramp from min to max
    └── pages/
        ├── MonthlyTransactions.tsx # Monthly Transactions page: toolbar, stats, Kanban or table view of the month, board/category modals and handlers
        ├── Dashboard.tsx       # Analytics & insights dashboard (time scope, budget utilization, trends, breakdowns)
        ├── Settings.tsx        # Settings page: separate expense and income shading min/max, each with a live preview
        └── transactions/
            ├── TransactionsToolbar.tsx # Control Panel: board selector, create/edit board, MOB navigator, Kanban/Table view switch, amount mode switch, CSV import/export
            ├── TransactionTypeToggle.tsx # `Segmented` used by the add/edit forms: Expense/Allocate in spending categories, Deduction/Income in the income category; selected option filled with the error (negative) or success (positive) token
            ├── CreateCategoryModal.tsx # Create category (name only) with Enter submit
            ├── EditCategoryModal.tsx   # Rename category, or delete it from the current MOB onward (no delete for the income category)
            ├── CreateBoardModal.tsx    # Create board (name)
            ├── EditBoardModal.tsx      # Edit board name or delete board
            ├── MissingMobModal.tsx     # Prompt to initialize a non-current MOB
            ├── StatsBanner.tsx         # Summary banner (Starting carry-over, Expenses, Remaining; paid / expected); income lives in the income column
            ├── types.ts                # ActiveFormState, EditingTxState, FormBuffer
            ├── useMobData.ts           # Fetch MOB payload, derived loading, reload(), missing-MOB prompt
            ├── useColumnHeight.ts      # Dynamic viewport height for Kanban columns and the table body
            ├── table/
            │   ├── TableView.tsx           # Table view: TransactionTable (desktop) or MobileTransactionList (mobile), shared useTransactionMutations
            │   ├── TransactionTable.tsx    # Desktop spreadsheet grid: cell selection, keyboard navigation, draft row, sort/filter, right-click menu, pinned totals
            │   ├── CellEditor.tsx          # In-cell editors (text, signed amount, date, category) with Enter/Tab/Esc/blur handling
            │   ├── MobileTransactionList.tsx # Mobile compact list with category filter, long-press menu, totals and the edit drawer
            │   ├── TransactionDrawer.tsx   # Mobile bottom drawer editing all fields of one transaction (Save button, back button closes it)
            │   ├── TotalsBar.tsx           # Income / Allocated / Expenses / Net of the rows on screen, paid (expected)
            │   ├── PaidBadge.tsx           # Paid badge of the table and mobile list
            │   ├── useTransactionMutations.ts # Optimistic update/create/delete, one reload once no write is pending
            │   └── rows.ts                 # Row model (RowValues), type labels, ordering, filters, totals
            └── kanban/
                ├── KanbanBoard.tsx         # Kanban view: desktop column row with drag reorder and Add Category, or MobileCategoryView
                ├── MobileCategoryView.tsx  # Mobile: one column at a time, pill switcher, swipe navigation
                ├── CategoryColumn.tsx      # Kanban column: header (title, Add button, Remaining/Unallocated progress, drag handle), scrollable list with one card per date (date on top, transaction rows inside), pinned Spent/Total income footer
                ├── TransactionCard.tsx     # Transaction row inside a date-group card (no card of its own): name, note, amount, paid badge, context menu
                ├── TransactionAddCard.tsx  # In-place inline transaction creation card (with auto-opened DatePicker)
                ├── TransactionEditCard.tsx # In-place inline transaction editor card
                ├── useTransactionForms.ts  # Inline add/edit card state, closing on Esc / click outside / back button, transaction CRUD; returns `columnProps`
                ├── useCardDraft.ts         # Local field state of the add/edit cards, mirrored to useTransactionForms without re-rendering the board
                ├── useCategoryDrag.ts      # Category column reorder (desktop): dnd-kit sensors and drag start/end handlers for the DndContext in KanbanBoard.tsx
                └── useSwipe.ts             # Horizontal touch swipe detection
```

---

## 3. UI Element to Code Location Mapping

When user asks to change or style specific parts of the UI, use this lookup:

| User Description / UI Element | File | Component / Section | Exact Details & Behavior |
| :--- | :--- | :--- | :--- |
| **Transaction Add Button ("Add")** | `src/pages/transactions/kanban/CategoryColumn.tsx` | Column header, next to the edit pencil | Small dashed button calling `onOpenAddForm(category.id, category.is_income)` (income column defaults to Income, others to Expense); the row is created in the MOB on screen (`useTransactionForms` `mobId`), disabled while the add card is open; the add card renders at the top of the list and is scrolled into view |
| **Category Footer** | `src/pages/transactions/kanban/CategoryColumn.tsx` | Bottom of the column body, outside the scroll area (always visible) | Spending column: `Spent: <Paid> (<All>)` of expenses; income column: `Total income: <Paid> (<All>)`; the bracketed part is hidden when equal |
| **Transaction Add In-place Form / Input Card** | `src/pages/transactions/kanban/TransactionAddCard.tsx` | Inline card | Inline card with inputs for date (auto-opened DatePicker), name, type toggle (`TransactionTypeToggle`: Expense/Allocate, or Deduction/Income in the income column; card border turns success-colored for positive rows), amount (with comma formatting), note, Paid toggle, Confirm/Cancel buttons |
| **Transaction Edit In-place Card** | `src/pages/transactions/kanban/TransactionEditCard.tsx` | Inline card replacing clicked tx | Inline card with inputs to edit date, name, type toggle (prefilled from the amount sign), amount, and note directly |
| **Transaction Item Row** | `src/pages/transactions/kanban/TransactionCard.tsx` | Row inside a date-group card | Plain row (no card) with name, note, amount, paid badge, hover highlight, no separator lines; no date of its own. A just-created row (`highlighted`) scrolls into view and blinks its background twice in 1 s (Web Animations API, one blink with reduced motion) |
| **Transaction Date Group Card** | `src/pages/transactions/kanban/CategoryColumn.tsx` | `transactionGroups` in the scrollable list | Sorted transactions grouped by `date`; one small card per date with the `YYYY-MM-DD` date on top and that date's transaction rows below; an edited transaction is replaced in place by `TransactionEditCard` |
| **Transaction Context Menu (Right Click / Long Press)** | `src/pages/transactions/kanban/TransactionCard.tsx` | `Dropdown` with `trigger={['contextMenu']}` wrapping the row (no "..." button) | Opened by right-click on desktop or the browser's long-press `contextmenu` event on touch. Actions: "Mark as Paid" / "Mark as Unpaid", "Copy", "Delete" |
| **Transaction Amount Display** | `src/pages/transactions/kanban/TransactionCard.tsx` | Card right side | `<HumanAmount alwaysFull>` with `formatTransactionAmount()` as `fullText`: always the full amount regardless of the amount mode, click-to-copy (on mobile no tooltip, a tap copies); expenses colored by `getExpenseShadeColor()` using the expense min/max, income colored by `getIncomeShadeColor()` using the income min/max, with a `+` prefix |
| **Settings Page / Button** | `src/pages/Settings.tsx`, Settings button in the `src/App.tsx` sidebar profile section | `/settings` | Two cards, expense shading and income shading, each with its own min/max (max must exceed min) and live preview; auto-saves to the backend on blur/Enter when valid and changed (no Save button) |
| **Category Column Header** | `src/pages/transactions/kanban/CategoryColumn.tsx` | Column card header | Category name (income column: green top edge + `Default` lock `Tag` with tooltip); spending column: `Remaining: <Paid> (<All>) / <Funds>` with funds = carry-over + this month's allocations; income column: `Unallocated: <Paid> (<All>) / <Pool>` with pool = carry-over + income and allocations from `stats.allocated` (`allocatedTotal` prop); both show `<Paid%> (<All%>)` of funds/pool, the bracketed part only when unpaid rows make them differ; spending column: amount, percentage and progress bar share one red/yellow/green color at the `category` 20/50% thresholds of funds; income column: unallocated amount and percentage in secondary text, red when over-allocated, and a bar splitting the pool into allocated (success color) and unallocated (grey); hover Popover breakdown (Carry-over, Allocated, and Income for the pool); shown whenever there are funds or a balance; edit pencil button, drag handle |
| **Create Category Modal** | `src/pages/transactions/CreateCategoryModal.tsx` | `<Modal title="Create Category">` | Name only (board-level category, unique per board); Enter-to-submit, confirmLoading; backend errors shown via `firstFieldError(['name'])` |
| **Edit Category Modal** | `src/pages/transactions/EditCategoryModal.tsx` | `<Modal title="Edit Category">` | Rename, or delete from the selected MOB onward (Popconfirm explains rows from that MOB on are deleted); the income category has no delete button, only a lock note that it is the default column |
| **Create Board Modal** | `src/pages/transactions/CreateBoardModal.tsx` | `<Modal title="Create New Board">` | Board name, Enter-to-submit, confirmLoading (the backend adds only the Income column) |
| **Edit Board Modal** | `src/pages/transactions/EditBoardModal.tsx` | `<Modal title="Edit Board">` | Allows updating the board name or deleting the board with confirmation |
| **Add Category Button** | `src/pages/transactions/kanban/KanbanBoard.tsx` (desktop), `src/pages/transactions/kanban/MobileCategoryView.tsx` (mobile pill) | Right end of columns / end of pill bar | Dashed button opening Create Category modal for the board |
| **Stats / Insights Banner** | `src/pages/transactions/StatsBanner.tsx` | `<StatsBanner stats>` | 3 cards, each `<Paid> / <Expected>` when they differ: Starting (carry-over; expected = sum of category carry-overs), Expenses, Remaining with percentage bar. There is no income card: income, unallocated and the allocation split are shown by the income column header and footer |
| **Truncated / Human Amount Display** | `src/components/HumanAmount.tsx` | `<HumanAmount>` | All amounts (transaction cards pass `alwaysFull`). Compact mode: abbreviated (`formatHumanAmount`, e.g. `1.5 Mio`) with full amount tooltip (`formatCurrency`); full mode: `formatCurrency` with a "Click to copy" tooltip. Dashed underline affordance and click-to-copy of the full amount in both modes. On mobile the copy hint is dropped (so full mode has no tooltip) and a tap copies directly |
| **Control Panel** | `src/pages/transactions/TransactionsToolbar.tsx` | `<TransactionsToolbar>` (top card of the Monthly Transactions page) | The card holding board selection (`boardSelector`: `Space.Compact` group of board `Select`, edit button, create button) and MOB selection (`mobNavigator`), plus the amount mode switch and CSV import/export |
| **Kanban / Table View Switch** | `src/pages/transactions/TransactionsToolbar.tsx` | `viewToggle` (desktop: left of the amount switch; mobile: icon-only, right of the MOB navigator) | `Segmented` switching the `<view>` URL segment (pushes a history entry); the last view is remembered per device (`transactions.lastView`) for URLs that name none |
| **Transactions Table (desktop)** | `src/pages/transactions/table/TransactionTable.tsx` | Table view on desktop | One flat grid of the month (Date, Category, Name, Amount, Note), ledger order by default. There is no Type column: the amount's sign and color carry it, and the Amount cell shows the paid badge to the right of the amount. Header sort and filters (category; Amount has a tree filter of type = Income/Deduction/Allocation/Expense and status = Paid/Unpaid). Rows keep their place while editing and are re-ordered only when a sort or filter changes (or the month is reloaded); rows created since show on top. Click a cell or press Enter/F2 to edit (`CellEditor`); each cell saves on its own (Enter saves and moves down, Tab/Shift+Tab save and keep editing along the row, blur saves, Esc cancels); the amount editor is signed (a negative amount saves as an expense/deduction, a positive one as an allocation/income); an empty name or a zero amount is not saved. Arrow keys / Tab move the selection; Space on any cell (or a click on the badge) toggles paid; Delete clears a note, or deletes the row after a confirmation; Esc clears the selection. Changing Category moves the row. Right-click: Mark as Paid/Unpaid, Copy (prefilled draft), Delete. Clicking an amount copies it. Cell saves show no success toast |
| **Add Transaction (table)** | `src/pages/transactions/table/TransactionTable.tsx` | "Add transaction" button above the grid | Inserts a draft row at the top (date: today if in the MOB, else its first day; type follows the category until set) and opens its Category cell; created once Category, Name and Amount are set and the selection leaves the row, then highlighted like a new Kanban row; Esc or Delete discards it; a failed create keeps the draft |
| **Table Totals Row** | `src/pages/transactions/table/TotalsBar.tsx` | Pinned summary row of the grid / card below the mobile list | Row count, Income, Allocated, Expenses and Net (income - expenses) of the rows on screen, each `<Paid> (<All>)` |
| **Transactions List (mobile table view)** | `src/pages/transactions/table/MobileTransactionList.tsx`, `TransactionDrawer.tsx` | Table view on mobile | Category filter + Add button, rows in ledger order (date · category, name, note, amount, paid badge that toggles), long-press menu like the Kanban rows; tapping a row opens a bottom drawer with every field (Save sends only changed fields, Delete with confirmation); the phone back button closes the drawer |
| **Compact / Full Amount Switch** | `src/pages/transactions/TransactionsToolbar.tsx` | `amountModeToggle` (desktop: left of Import; mobile: row 1 before "...") | `1.2K` / `1,234` switch calling `setAmountMode` from `useAmountMode()`; applies app-wide to `HumanAmount` |
| **Expected vs Paid Stats Display** | `src/pages/transactions/StatsBanner.tsx` | Banner metrics | Expected figures include unpaid (planned) rows |
| **MOB Period Navigator (Prev / Next Month)** | `src/pages/transactions/TransactionsToolbar.tsx` | `mobNavigator` (Control Panel) | `Space.Compact` group: Prev button, month DatePicker, "Current" button, Next button, updating `selectedMob` |
| **Missing MOB Creation Prompt** | `src/pages/transactions/MissingMobModal.tsx` | `<MissingMobModal>` | Prompt asking user to initialize a new period; the previous month's income and allocation rows are copied in as unpaid. Shown for any month that does not exist, including one typed into the URL. Cancel replaces the URL with the board's default month (last viewed month on this device, else the current month); if that is the missing month too, the board area shows "This month hasn't been created yet." |
| **Sidebar (Sider)** | `src/App.tsx` | `<Sider>` | Navigation menu (Monthly Transactions vs Dashboard), Board list, Add Board button, Dark mode toggle |
| **Sidebar Profile Section** | `src/App.tsx` | Bottom of `SidebarContent` | Avatar, user name and plan on top; below them one row of two equal-width (50:50) borderless (`variant="text"`) icon-only buttons with tooltips: Settings gear (left, primary color when on `/settings`) and Sign out (right, disabled, tooltip "Sign out (coming soon)") |
| **Dashboard Page** | `src/pages/Dashboard.tsx` | `<Dashboard>` | Multi-board selector, single MOB / range scope picker, summary cards, trend charts (Column, Pie, Line), category table with Allocated (allocation rows) vs expenses |
| **CSV Import & Export Buttons** | `src/pages/transactions/TransactionsToolbar.tsx` | Control Panel right side (desktop) / "..." menu (mobile) | Import, sample CSV download (`SAMPLE_CSV`, with `is_paid` and an Income row), export via `importBoardCsv` / `exportBoardCsv` |

---

## 4. Responsive / Mobile Behavior
- `isMobile = Grid.useBreakpoint().md === false` (in `App.tsx`, `MonthlyTransactions.tsx`; passed to `TransactionsToolbar`, `KanbanBoard` and `CategoryColumn`).
- `App.tsx`: sidebar becomes an off-canvas `Drawer` opened from a header button; page padding shrinks. The root `ConfigProvider` caps every `Tooltip`, `Popover` and `Popconfirm` at `calc(100vw - 32px)` so they wrap instead of overflowing the screen.
- Control Panel (`TransactionsToolbar`): controls collapse to a 2-row card; `StatsBanner` shows Starting and Expenses side by side with Remaining below, and starts collapsed to one line (Expenses and Remaining) with a button to expand it.
- `MobileCategoryView`: one category at a time (the selected one is remembered per board in localStorage `kanban.lastCategoryByBoard`, falling back to the first category when it is not shown in the MOB), sticky pill switcher (income pill shows a lock icon) with a dashed "Add" pill, swipe left/right (`useSwipe`; only clearly horizontal gestures count, so a vertical scroll that drifts sideways does not switch category). The mobile column is sized by `useColumnHeight` to the page scroll area minus the pill switcher, so scrolling the page past the Control Panel and stats lets the switcher and column fill the screen. The app layout uses `100dvh` so the mobile browser toolbars do not hide the bottom of the page. Desktop shows all columns side by side (`CATEGORY_COLUMN_WIDTH` in `src/pages/transactions/kanban/CategoryColumn.tsx`, shared with the Add Category button) with drag reorder.

---

## 5. State & Data Flow Summary

1. **Root State (`src/App.tsx`)**:
   - `currentRoute`: Active page (`'transactions'`, `'dashboard'` or `'settings'`), synchronized with browser history (`pushState` / `popstate`).
   - `selectedView` (`'kanban'` | `'table'`), `boards`, `selectedBoardId`, `selectedMob` (`'YYYY-MM'`), `isDarkMode` (antd `darkAlgorithm`). `activeBoardId` (the selected board if it exists, else the first) is what Monthly Transactions and Dashboard receive. On the transactions route an effect keeps the URL at `/transactions/<selectedView>/<activeBoardId>/<selectedMob>`: user navigation pushes a history entry, while incomplete/invalid URLs and `replaceSelectedMob` (missing-month redirect) replace it; back/forward restores view, board and month from the URL.
   - Last viewed board and month (`kanban.lastBoardId`, `kanban.lastMobByBoard`; key names predate the rename) are saved by `useMobData` only when a month loads and exists, and the last view (`transactions.lastView`) whenever the transactions page shows; they seed the initial selection when the URL names none.
   - `SettingsProvider` wraps the layout; read settings anywhere with `useSettings()` (backed by `/api/settings/`; defaults 0 / 1,000,000 for both expense and income shading are used until it loads).
   - `AmountModeProvider` wraps the layout; `useAmountMode()` returns `amountMode` (`'compact'` default, or `'full'`) and `setAmountMode`. Stored in localStorage, so it is per device, not synced.

2. **Monthly Transactions (`src/pages/MonthlyTransactions.tsx` + `pages/transactions/` hooks)**:
   - `useMobData`: `boardMobData` (board, period, visible categories with `carryover` and transactions, stats), derived `loading`, `reload()` after every mutation, missing-MOB prompt.
   - `useTransactionForms(reload, message, mobId)`: `activeForm` / `editingTx` hold the values a card opens with; while typing, the card keeps its own draft (`useCardDraft`) and reports each change into refs (`activeFormRef`, `editingTxRef`, `formBufferRef` = draft prefilled into the next add form) that submit and Esc read, so keystrokes re-render only the card, not the whole board. Returns `columnProps` spread into every `CategoryColumn`. A failed add/edit still closes the card. Esc, a click outside the card (ignoring antd popups, the click that only closes an open date picker, and scroll/swipe gestures) and the browser or phone back button close the open card like Cancel, keeping the add-form draft; Esc and click outside do nothing while a modal or popconfirm is open. For the back button, opening a card pushes a same-URL history entry (`transactionCard` state), which closing the card any other way removes again with `history.back()`. After a successful add, `highlightedTxId` is set to the new row for 1 s, which `TransactionCard` uses to scroll to and highlight it.
   - `useCategoryDrag`: desktop column reorder with `@dnd-kit` (`DndContext` + horizontal `SortableContext` in `KanbanBoard.tsx`, `useSortable` in `CategoryColumn` with the drag handle as activator). Neighbouring columns slide aside while dragging, movement is locked to the horizontal axis, the row auto-scrolls at its edges, and the handle also supports keyboard reorder. On drop: optimistic update then `reorderCategories` (reloads on failure). Transactions are not draggable.
   - Board/category modal state and handlers live in `MonthlyTransactions.tsx`; Kanban-only state (`useTransactionForms`, `useCategoryDrag`, column height) lives in `KanbanBoard.tsx`.
   - Table view (`table/TableView.tsx`, mounted with a `board:mob` key so sort, filters and drafts reset per month): `useTransactionMutations` applies each write to `boardMobData` at once (`setBoardMobData`), then calls `reload()` when no other write is pending, which also reverts a refused change. `TransactionTable` keeps the selected cell and edit mode in a small external store, not React state: moving the selection paints the outline directly on the cell (`data-cell` attribute) and only the cell entering or leaving edit mode re-renders (`GridCell` via `useSyncExternalStore`), so the table itself re-renders only on data, draft, sort or filter changes. The draft row and frozen row order are local state; editors hold their own value, so typing re-renders only the editor. The grid is denser than antd's small size (`cellPaddingBlockSM: 4` through a `ConfigProvider` token).

3. **Dashboard State (`src/pages/Dashboard.tsx`)**:
   - `selectedBoardIds`: Filter for all boards or specific board subsets.
   - `timeScope`: Toggle between single MOB analysis or multi-MOB historical trends.
   - Fetches `getInsights(insightsParams)` inside an effect; `loading` is derived from a request key, and Refresh bumps a counter.

4. **API Communications (`src/api.ts`)**: one Axios function per backend endpoint (see `backend/CLAUDE.md` section 4 for the endpoint list); response/payload types live in `src/types.ts`.

---

## 6. Conventions
- Data fetching in effects: fetch inside the effect with `.then` and an `ignore` flag (oxlint `set-state-in-effect` flags effects that call local functions containing setState). Derive loading from a request key instead of `setLoading(true)` in the effect.
- Shared formatting lives in `src/utils/formatters.ts`; do not define local formatters in pages.
- Use theme tokens (`theme.useToken()`) for colors, never hex values.

---

## 7. Development & Build Commands
- `npm run dev`: Launch Vite local dev server (port 5173).
- `npm run build`: Run `tsc -b` type check and Vite production bundle.
- `npm run lint`: `oxlint --deny-warnings` (must stay clean; part of `make test`).
- `npm run preview`: Preview Vite build artifact.
