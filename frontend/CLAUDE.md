# Frontend Component & Architecture Guide (`CLAUDE.md`)

This guide outlines the frontend architecture, file structure, component hierarchy, UI element mappings, and common tasks for the xzapp web client (Finance and Todo apps in one React app). When requested to modify UI components (styles, buttons, forms, cards, etc.), use the file and component mappings below.

---

## 1. Tech Stack & Styling Philosophy
- **Framework**: React 19 + TypeScript + Vite
- **UI Component Library**: Ant Design (`antd` v6) with `@ant-design/icons` and `@ant-design/plots` for finance analytics
- **Routing**: `react-router` (`BrowserRouter` in `src/main.tsx`)
- **Styling Paradigm**: Pure Ant Design standard components and Design Tokens via `theme.useToken()`. No raw CSS hacking; global styles in `src/index.css` configure base resets. Supports dark mode toggle via `antdTheme.darkAlgorithm`.
- **Date Management**: Day.js (`dayjs`)
- **HTTP Client**: Axios (`axios`)
- **Navigation** (routes in `src/App.tsx`, `src/finance/FinanceApp.tsx`, `src/todo/TodoApp.tsx`):
  - `/` redirects to `/finance/transactions`.
  - Finance: Monthly Transactions at `/finance/transactions/<boardId>/<YYYY-MM>` (`/finance`, `/finance/transactions`, any shorter form or a malformed month are replaced in history by the last viewed board and month, else the first board and the current month; an unknown board falls back to the first board), Needs attention at `/finance/attention`, Insights Dashboard at `/finance/dashboard`. URL helpers live in `src/finance/utils/transactionsLocation.ts`.
  - Todo: `/todo` redirects to `/todo/today`; `/todo/today`, `/todo/upcoming`, `/todo/projects`, `/todo/projects/<id>`, `/todo/tasks/<id>`, `/todo/tags`, `/todo/tags/<id>` (unknown `/todo/...` paths go to Today). See section 8.
  - Settings at `/settings` (Settings button in the sidebar profile section; finance amount shading for now). Any other path shows `src/shell/NotFound.tsx`.

---

## 2. Directory Structure
```
frontend/
├── index.html                  # HTML entry point (title: "xzapp")
├── package.json                # Scripts & dependencies (antd, @ant-design/plots, react-router, @dnd-kit, TipTap, chrono-node, dayjs, axios)
├── tsconfig.json / tsconfig.app.json / tsconfig.node.json
├── vite.config.ts              # Vite configuration (binds 0.0.0.0, proxies /api to VITE_BACKEND_URL, default http://backend:8000)
└── src/
    ├── main.tsx                # React root mount (`<BrowserRouter><App /></BrowserRouter>`)
    ├── index.css               # Global baseline styles & resets, plus todo's quick-add mirror, ProseMirror and drag-handle rules
    ├── App.tsx                 # Shell: theme (dark mode), providers (SettingsProvider, AmountModeProvider, ProjectsProvider), layout (Sider / mobile Drawer + header), sidebar badge counts, top-level routes
    ├── shell/
    │   ├── Sidebar.tsx         # Brand header, collapsible Finance / Todo menu (Todo > Projects nested), profile section; `BrandMark` logo
    │   └── NotFound.tsx        # 404 result with a "Back home" button
    ├── todo/                   # Todo app (see section 8)
    └── finance/
        ├── FinanceApp.tsx      # Finance routes, boards and selected board/month (URL sync), review request from the inbox
        ├── types.ts            # TypeScript interfaces (Board, MOB, Category, Transaction, Insights, etc.)
        ├── api.ts              # Axios API service functions under `/api/finance` (boards, mobs, categories, transactions, insights, csv, settings)
        ├── hooks/
        │   ├── useFeedback.ts      # Closeable toast wrapper around antd App message (success/error/warning/info/loading)
        │   ├── useAmountMode.ts    # Amount display mode context/hook (`compact` | `full`)
        │   └── useSettings.ts      # Global user settings context/hook (AppSettings, defaults, API mapping)
        ├── components/
        │   ├── index.ts            # Shared component exports
        │   ├── AmountModeProvider.tsx # Holds the amount display mode, persisted per device in localStorage (`amountMode`)
        │   ├── HumanAmount.tsx     # Amount display honoring the amount mode, tooltip popup, copy-on-click & a11y
        │   └── SettingsProvider.tsx# Loads settings from `/api/finance/settings/`, optimistic PATCH with revert on error
        ├── utils/
        │   ├── formatters.ts       # Amount formatting & InputNumber helpers (formatCurrency, formatWholeAmount, formatHumanAmount, amountFormatter/Parser, handleAmountKeyDown)
        │   ├── apiError.ts         # firstFieldError(): first DRF validation message for given fields
        │   ├── transactionsLocation.ts # Monthly Transactions URL parse/build (`/finance/transactions/<boardId>/<mob>`), per-device memory of the last board, month and mobile category filter (localStorage), and month helpers (`currentMob`, `monthLabel`, `nextMob`)
        │   ├── statusColor.ts      # Red/yellow/green threshold color utility, hook & shading options
        │   ├── categoryColors.ts   # CATEGORY_COLOR_POOL (20 colors, mirrors the backend pool) and randomCategoryColor()
        │   ├── budgetModes.ts      # BUDGET_MODE_LABEL / BUDGET_MODE_HELP: name and explanation of each budget mode (category modals, mode badge)
        │   └── expenseShade.ts     # getExpenseShadeColor() (red4->red8) / getIncomeShadeColor() (green4->green8): grey below min, ramp from min to max
        └── pages/
            ├── MonthlyTransactions.tsx # Monthly Transactions page: toolbar, review banner, table of the month, board/category/review modals and handlers
            ├── Attention.tsx       # Needs-attention inbox across boards (months to review, overdue and upcoming planned rows, over budget, negative pool)
            ├── Dashboard.tsx       # Analytics & insights dashboard (time scope, budget utilization, trends, breakdowns)
            ├── Settings.tsx        # Settings page: separate expense and income shading min/max, each with a live preview
            └── transactions/
                ├── TransactionsToolbar.tsx # Control Panel: board selector, create/edit board, MOB navigator, amount mode switch, CSV import/export
                ├── TransactionTypeToggle.tsx # `Segmented` used by the add/edit forms: Expense/Allocate in spending categories (Allocate disabled, with a tooltip, in a flow category), Deduction/Income in the income category; selected option filled with the error (negative) or success (positive) token
                ├── CreateCategoryModal.tsx # Create category (name, budget mode and color) with Enter submit
                ├── EditCategoryModal.tsx   # Rename, recolor or switch the budget mode of a category (a warning Alert while the mode differs: earlier months are recalculated), or delete it from the current MOB onward (no delete or mode for the income category)
                ├── CategoryColorField.tsx  # Color form item of both category modals: antd ColorPicker (hex, no alpha) with the pool as presets
                ├── BudgetModeField.tsx     # Budget form item of both category modals: Rollover / Budgeted / Flow buttons with the chosen mode explained below
                ├── CreateBoardModal.tsx    # Create board (name)
                ├── EditBoardModal.tsx      # Edit board name or delete board
                ├── MissingMobModal.tsx     # Prompt to initialize a non-current MOB
                ├── MonthReviewBanner.tsx   # Above the table of an ended month: "Review month" prompt, or the review date with "Open review"
                ├── MonthReviewModal.tsx    # Month-end review: figures vs plan, plan vs actual per spending category, unpaid rows to settle, mark reviewed / reopen
                ├── useMobData.ts           # Fetch MOB payload, derived loading, reload(), missing-MOB prompt
                └── table/
                    ├── TableView.tsx           # CategoryPane left of TransactionTable (desktop) or above MobileTransactionList (mobile), shared useTransactionMutations
                    ├── CategoryPane.tsx        # Every category shown in the MOB with its balance; desktop side pane (collapsible), mobile collapsed section
                    ├── categorySummary.ts      # summarizePoolOutflow() (rollover and budgeted allocations + flow spending of the month, paid and expected), summarizeCategory(): carry-over, allocated, funds/pool, remaining/unallocated, spent/income, percentages (paid and expected; paid remaining counts paid allocations, income and expenses only), isFlow()
                    ├── TransactionTable.tsx    # Desktop spreadsheet grid: cell selection, row multi-selection, keyboard navigation, draft row, sort/filter, right-click menu (bulk on selected rows)
                    ├── CellEditor.tsx          # In-cell editors (name with autocomplete, note, signed amount, date, category) with Enter/Tab/Esc/blur handling
                    ├── QuickAddBar.tsx         # One-line quick add (`coffee 25k food`, Enter) with name autocomplete and a preview of the row
                    ├── quickAdd.ts             # parseQuickAdd() / parseAmountToken() (k, rb, m, jt, b suffixes), matchSuggestions(), suggestionFill()
                    ├── useNameSuggestions.ts   # Board's names (`/boards/{id}/suggestions/`) fetched per mount; `remember()` adds a created row's name locally
                    ├── NameSuggestionLabel.tsx # Autocomplete entry: name, latest category and amount
                    ├── MobileTransactionList.tsx # Mobile compact list with category filter, long-press menu and the edit drawer
                    ├── TransactionDrawer.tsx   # Mobile bottom drawer editing all fields of one transaction (Save button, back button closes it)
                    ├── PaidBadge.tsx           # Paid badge of the table and mobile list
                    ├── RecurringIcon.tsx       # Sync icon (with tooltip) after the name of a recurring row, table and mobile list
                    ├── AllocationTag.tsx       # Blue "Allocation" tag (with tooltip) right after the name of an allocation row (`isAllocation()` in `rows.ts`: positive row of a spending category), table and mobile list
                    ├── BudgetModeBadge.tsx     # Neutral tag with a spending category's budget mode (Rollover / Budgeted / Flow), explained on hover; beside the name in the Category Pane
                    ├── CategoryLabel.tsx       # Category name after a dot in the category's color (`showColor={false}` drops the dot: Category Pane); the income category also gets a success-colored lock icon (Category cells, category filters, category dropdowns, mobile rows, Category Pane). `CategoryOptionLabel` renders a dropdown's selected category the same way
                    ├── useRowBlink.ts          # Scrolls just-created rows (`data-row-key`) to the center and blinks them twice (grid and mobile list)
                    ├── useTransactionMutations.ts # Optimistic update/create/delete, one reload once no write is pending
                    ├── rows.ts                 # Row model (RowValues), type labels, ordering, filters, `categoryOptionsFor()` (category dropdown options of the add/edit forms)
                    └── useTableHeight.ts       # Height left for the grid down to the bottom of the viewport; the last measurement per caller seeds the next mount
```

---

## 3. UI Element to Code Location Mapping

When user asks to change or style specific parts of the UI, use this lookup:

| User Description / UI Element | File | Component / Section | Exact Details & Behavior |
| :--- | :--- | :--- | :--- |
| **Settings Page / Button** | `src/finance/pages/Settings.tsx`, Settings button in the `src/shell/Sidebar.tsx` profile section | `/settings` | Two cards, expense shading and income shading, each with its own min/max (max must exceed min) and live preview; auto-saves to the backend on blur/Enter when valid and changed (no Save button) |
| **Create Category Modal** | `src/finance/pages/transactions/CreateCategoryModal.tsx` | `<Modal title="Create Category">` | Name, budget mode (`BudgetModeField`, preset to Flow) and color (`CategoryColorField`, preset to a random pool color each time the modal opens; board-level category, unique per board); Enter-to-submit, confirmLoading; backend errors shown via `firstFieldError(['name'])` |
| **Edit Category Modal** | `src/finance/pages/transactions/EditCategoryModal.tsx` | `<Modal title="Edit Category">` | Rename, switch the budget mode (`BudgetModeField`, not shown for the income category) and recolor (`CategoryColorField`), or delete from the selected MOB onward (Popconfirm explains rows from that MOB on are deleted); the income category has no delete button, only a lock note. Opened through `onEditCategory` (`MonthlyTransactions.tsx` -> `TableView`): the edit button of a category in the Category Pane, and on mobile in the category filter dropdown while a category is selected |
| **Create Board Modal** | `src/finance/pages/transactions/CreateBoardModal.tsx` | `<Modal title="Create New Board">` | Board name, Enter-to-submit, confirmLoading (the backend adds only the Income category); once created, the new board opens at the current month, whichever month was open before |
| **Edit Board Modal** | `src/finance/pages/transactions/EditBoardModal.tsx` | `<Modal title="Edit Board">` | Allows updating the board name or deleting the board with confirmation |
| **Add Category Button** | `src/finance/pages/transactions/table/CategoryPane.tsx` (desktop), `src/finance/pages/transactions/table/MobileTransactionList.tsx` (mobile) | Desktop: "+" in the Category Pane header; mobile: "Add category" button at the bottom of the category filter dropdown | Opens the Create Category modal for the board (`onAddCategory` from `MonthlyTransactions.tsx` through `TableView`); the new category then appears in the Category editor and filters |
| **Category Pane** | `src/finance/pages/transactions/table/CategoryPane.tsx`, math in `categorySummary.ts` | Desktop: `CATEGORY_PANE_WIDTH` card left of the grid, as tall as the grid (`useTableHeight`), header "Categories (n)" with "+" (Add category) and hide buttons; hidden it collapses to a show button (remembered per device, localStorage `transactions.categoryPaneCollapsed`). Mobile: collapsed `Collapse` section above the list (body max 50vh) | One row per category shown in the MOB (with or without rows), in board order. Click a row to filter the table to that category (click again to clear), Ctrl/Cmd-click to add it to or remove it from the filter (same multi-select as the grid's category header filter); the filtered rows are highlighted with a primary left edge; drag the handle (`@dnd-kit` vertical sortable, pointer or keyboard) to reorder: optimistic update of `boardMobData`, then `reorderCategories` with the shown categories' ids (reload on failure). Each row: drag handle, name (`CategoryLabel` without the color dot, bold), the budget mode badge (`BudgetModeBadge`, spending categories only) and edit pencil (Edit Category modal), then one line per figure (label left, value right), amounts as `<Paid> (<All>)` (bracket only when they differ). Rollover and budgeted: `Carry-over` (rollover only; budgeted resets monthly), `Allocated`, `Spent`, a divider, `Remaining`, `Remaining %` of funds and the bar; flow: only `Spent`; income: `Carry-over`, `Income`, a divider, `Allocated` and `Flow spending` (of the whole board, computed from the categories on screen by `summarizePoolOutflow`), a divider, `Unallocated`, and a bar splitting the pool into used (success) and unallocated (grey). Spent, Allocated (income) and Flow spending are shown negative. Amounts use the plain text color, except Remaining: its amount, percentage and bar share one red/yellow/green color at the `category` 20/50% thresholds; Unallocated is plain, red when the pool is over-spent. No hover breakdown |
| **Truncated / Human Amount Display** | `src/finance/components/HumanAmount.tsx` | `<HumanAmount>` | All amounts (transaction amounts pass `alwaysFull`). Compact mode: abbreviated (`formatHumanAmount`, e.g. `1.5 Mio`) with full amount tooltip (`formatCurrency`); full mode: `formatCurrency` with a "Click to copy" tooltip. Dashed underline affordance and click-to-copy of the full amount in both modes. On mobile the copy hint is dropped (so full mode has no tooltip) and a tap copies directly |
| **Control Panel** | `src/finance/pages/transactions/TransactionsToolbar.tsx` | `<TransactionsToolbar>` (top card of the Monthly Transactions page) | The card holding board selection (`boardSelector`: `Space.Compact` group of board `Select`, edit button, create button) and MOB selection (`mobNavigator`), plus the amount mode switch and CSV import/export |
| **Transactions Table (desktop)** | `src/finance/pages/transactions/table/TransactionTable.tsx` | Table view on desktop | One flat grid of the month (Date, Category, Name, Amount, Note), ledger order by default. There is no Type column: the amount's sign and color carry it, and the Amount cell shows the paid badge to the right of the amount. Header sort and filters (category, shared with the Category Pane through `TableView`; Amount has a tree filter of type = Income/Deduction/Allocation/Expense and status = Paid/Unpaid). Rows keep their place while editing and are re-ordered only when a sort or filter changes (or the month is reloaded); rows created since are slotted into their sorted place (before the first listed row that sorts after them) and stay listed even when a filter would hide them. Click a cell or press Enter/F2 to edit (`CellEditor`); each cell saves on its own (Enter saves and moves down, Tab/Shift+Tab save and keep editing along the row, blur saves, Esc cancels); the amount editor is signed (a negative amount saves as an expense/deduction, a positive one as an allocation/income); an empty name or a zero amount is not saved. Arrow keys / Tab move the selection; Space on any cell (or a click on the badge) toggles paid; Delete clears a note, or deletes the row after a confirmation; Esc clears the selection (cell and rows). Changing Category moves the row. The Category editor (and the mobile drawer's category select) lists the selectable categories from `categoryOptionsFor()`, in the same board order as the Category Pane, each with its color dot (`CategoryLabel`); search matches the name. Rows can be multi-selected with the checkbox column (header checkbox selects every listed row), Ctrl/Cmd-click (toggle) or Shift-click (range from the last toggled row); a click on a cell with a modifier selects without editing, and rows that leave the list (deleted, filtered out) drop out of the selection. Right-click on a row outside the selection: Mark as paid/unpaid, Make recurring / Stop recurring, Copy (prefilled draft), Delete. An allocation row shows `AllocationTag` right after its name and a blue (`colorInfo`) amount; a recurring row shows `RecurringIcon` after it. A write the server refuses (e.g. an allocation in a flow category) shows its `amount` / `category` error message (`useTransactionMutations`). Every copy (single or bulk, desktop or mobile) gets " (Copy)" appended to its name and is not recurring (`copyValues()` in `rows.ts`). Right-click on a selected row with several selected applies to all of them: Mark N transactions as paid / as unpaid, Make N recurring / Stop N recurring (each shown when some selected rows would change), Copy N transactions (created at once, one toast, copies blink), Clear selection, Delete N transactions (after a confirmation); the bulk writes are `updateRows` / `createRows` / `deleteRows` in `useTransactionMutations.ts`. Categories are edited from the Category Pane only. Clicking an amount copies it. Cell saves show no success toast |
| **Add Transaction (table)** | `src/finance/pages/transactions/table/TransactionTable.tsx` | "Add transaction" button above the grid, with a help icon button beside it that opens a popover listing the editing tips (`TABLE_TIPS`) | Inserts a draft row at the top (date: today if in the MOB, else its first day; category: the filtered one when exactly one is filtered; type follows the category until set) and opens its Category cell (Name when the category is prefilled); created once Category, Name and Amount are set and the selection leaves the row, then shown in its sorted place, scrolled to the center of the grid and blinked twice in 1 s (once with reduced motion; `useRowBlink`); Esc discards it but keeps what was typed (name, type, amount, note) for the next new row until a row is created (`draftBufferRef`, `DraftBuffer` in `rows.ts`); Delete discards it entirely; a failed create keeps the draft |
| **Transactions List (mobile table view)** | `src/finance/pages/transactions/table/MobileTransactionList.tsx`, `TransactionDrawer.tsx` | Table view on mobile | Category filter (shared with the Category Pane; new rows start in the filtered category; remembered per board on this device in localStorage `kanban.lastCategoryByBoard`) + Add button, rows in ledger order (a row created from the drawer or the quick add bar is scrolled to the center and blinks twice, `useRowBlink`; not when the category filter hides it) (date · category, name with `RecurringIcon` when recurring, note, amount, paid badge that toggles), long-press menu (Mark as paid/unpaid, Make recurring / Stop recurring, Copy, Delete); tapping a row opens a bottom drawer with every field, including a Recurring checkbox (Save sends only changed fields, Delete with confirmation); a new-row drawer closed without saving keeps what was typed for the next one until a row is created; the phone back button closes the drawer |
| **Compact / Full Amount Switch** | `src/finance/pages/transactions/TransactionsToolbar.tsx` | `amountModeToggle` (desktop: left of Import; mobile: row 1 before "...") | `1.2K` / `1,234` switch calling `setAmountMode` from `useAmountMode()`; applies app-wide to `HumanAmount` |
| **Expected vs Paid Stats Display** | `src/finance/pages/transactions/table/CategoryPane.tsx` | Category figures | `<Paid> (<All>)`: the bracketed figure includes unpaid (planned) rows |
| **MOB Period Navigator (Prev / Next Month)** | `src/finance/pages/transactions/TransactionsToolbar.tsx` | `mobNavigator` (Control Panel) | `Space.Compact` stepper (Prev button, month DatePicker, Next button), then a separate "This month" button (disabled on the current month), all updating `selectedMob` |
| **Missing MOB Creation Prompt** | `src/finance/pages/transactions/MissingMobModal.tsx` | `<MissingMobModal>` | Prompt asking user to initialize a new period; the previous month's income, allocation and recurring rows are copied in as unpaid. Shown for any month that does not exist, including one typed into the URL. Cancel replaces the URL with the board's default month (last viewed month on this device, else the current month); if that is the missing month too, the board area shows "This month hasn't been created yet." |
| **Quick Add Bar** | `src/finance/pages/transactions/table/QuickAddBar.tsx`, parsing in `quickAdd.ts` | Desktop: right of the help button above the grid; mobile: under the category filter row | One line, Enter creates a paid row dated like a new draft (`defaultDraftDate`): the last amount word (`25k`, `1.5jt`, `+8jt`, `150,000`) is the amount, the last words naming a selectable category (case-insensitive, up to 3 words, or `#prefix`) the category, the rest the name. A known name fills in a missing category and amount from its latest row; otherwise the category falls back to the single filtered one. No sign: expense in a spending category, income in the income category; `+` allocation/income, `-` expense/deduction. Typing a name (before an amount) lists known names (`matchSuggestions`); picking one sets the name. A preview line shows the row or what is missing; Esc clears; the created row is scrolled to and blinks (desktop and mobile) |
| **Name Autocomplete** | `src/finance/pages/transactions/table/CellEditor.tsx` (`NameEditor`), `TransactionDrawer.tsx` | Name cell editor (desktop) and the drawer's name field (mobile) | Lists the board's names (from `useNameSuggestions` in `TableView`) with their latest category and amount (`NameSuggestionLabel`); arrow keys pick one. On a new row a known name also fills in the empty category and amount (`suggestionFill`); existing rows only change their name |
| **Month Review** | `src/finance/pages/transactions/MonthReviewBanner.tsx`, `MonthReviewModal.tsx` | Banner above the table of an ended month; modal opened from it or from the needs-attention page | Banner: unreviewed month: info Alert with the number of unpaid rows and "Review month"; reviewed: "Reviewed on <date> · Open review". Modal: Income / Expenses / Net (paid with planned below) and Unallocated; biggest overspend Alert (or "Every budgeted category stayed within its funds."); plan vs actual table (Budget, Spent `<paid> (<all>)`, Left; over-budget first; flow categories have no budget); unpaid rows table (all selected by default) with Mark N paid, Move N to <next month> (one-off rows only) and Delete (Popconfirm), via `resolveUnpaid`; footer Mark as reviewed / Later, or Reopen / Close once reviewed (`markMobReviewed`) |
| **Needs Attention Page / Menu Item** | `src/finance/pages/Attention.tsx`, menu item in `src/shell/Sidebar.tsx` | `/finance/attention`; sidebar Finance > "Needs attention" with a count `Badge` (menu item `extra`) | Sections (hidden when empty): Months to review (Review opens the month and its review modal), Planned rows past their date (Mark paid per row, Mark all paid, Open), Over budget this month, Unallocated below zero, Coming up in the next 7 days; "All caught up" when nothing is listed; Refresh button |
| **Sidebar (Sider)** | `src/shell/Sidebar.tsx` (layout in `src/App.tsx`) | `<Sider>` (`Sidebar`) | Brand header (`BrandMark` "X" + "xzapp", click goes to `/`), navigation menu, profile section. The menu is an antd inline `Menu` with one collapsible submenu per app: **Finance** (Monthly Transactions, Needs attention with a count badge, Dashboard) and **Todo** (Today with a count badge of open tasks due before tomorrow, Upcoming, Projects (nested submenu: All projects, then one item per active project with its emoji or color dot and pending count), Tags). Leaf keys are the paths they open. Open submenus are remembered per device (localStorage `app.menuOpenKeys`, default both open) and the submenu of a newly visited page opens on its own; a closed section shows a dot on its icon when one of its badges is non-zero. Counts sit in the items' `extra` slot (a flex label would wrap in collapsed fly-outs). Desktop: the collapse button of the profile section shrinks it to an icon rail (`SIDER_COLLAPSED_WIDTH`): logo only, section icons opening fly-out submenus, avatar and the profile buttons stacked; remembered per device in localStorage `app.siderCollapsed`. The mobile drawer is never collapsed |
| **Sidebar Profile Section** | `src/shell/Sidebar.tsx` | Bottom of `Sidebar` | Avatar, user name and plan on top; below them one row of equal-width borderless (`variant="text"`) icon-only buttons with tooltips (`sidebarActions`): dark mode toggle (bulb / moon; the only theme toggle, also on mobile), Settings gear (primary color when on `/settings`), Sign out (disabled, tooltip "Sign out (coming soon)") and, on desktop only, Collapse / Expand sidebar. Collapsed: avatar only, the same buttons stacked in one full-width column with tooltips on the right |
| **Dashboard Page** | `src/finance/pages/Dashboard.tsx` | `<Dashboard>` | Multi-board selector, single MOB / range scope picker, summary cards, trend charts (Column, Pie, Line), category table with Allocated (allocation rows) vs expenses |
| **CSV Import & Export Buttons** | `src/finance/pages/transactions/TransactionsToolbar.tsx` | Control Panel right side (desktop) / "..." menu (mobile) | Import, sample CSV download (`SAMPLE_CSV`, with `is_paid` and an Income row), export via `importBoardCsv` / `exportBoardCsv` |

---

## 4. Responsive / Mobile Behavior
- `isMobile = Grid.useBreakpoint().md === false` (in `App.tsx`, `FinanceApp.tsx`, `TodoApp.tsx`, `MonthlyTransactions.tsx`; passed to `TransactionsToolbar` and `TableView`, which shows `MobileTransactionList` instead of the grid).
- `App.tsx`: sidebar becomes an off-canvas `Drawer` opened from a header button; page padding shrinks. The root `ConfigProvider` caps every `Tooltip`, `Popover` and `Popconfirm` at `calc(100vw - 32px)` so they wrap instead of overflowing the screen.
- Control Panel (`TransactionsToolbar`): controls collapse to a 2-row card.
- `TableView`: the Category Pane becomes a collapsed section above the list instead of a side pane.
- The app layout uses `100dvh` so the mobile browser toolbars do not hide the bottom of the page.

---

## 5. State & Data Flow Summary

1. **Shell (`src/App.tsx`)**:
   - `isDarkMode` (antd `darkAlgorithm`, localStorage `theme`), desktop sidebar collapsed state, mobile drawer.
   - Sidebar counts (`useSidebarCounts`): `attentionCount` = `getAttention()` re-fetched on every path change, on window focus and after `refreshAttention()` (passed to `FinanceApp` as `onAttentionChanged`, called by the needs-attention page and the month review); `todayCount` = open todo tasks with a deadline before tomorrow, re-fetched on path and project changes.
   - Providers wrap the layout: `SettingsProvider` (`useSettings()`, backed by `/api/finance/settings/`; defaults 0 / 1,000,000 for both expense and income shading until it loads), `AmountModeProvider` (`useAmountMode()`: `amountMode` `'compact'` default or `'full'`, per device in localStorage) and todo's `ProjectsProvider` (`useProjects()`, also used by the sidebar's project list).

   **Finance (`src/finance/FinanceApp.tsx`)**, mounted at `/finance/*` (unmounted while on other apps; returning resolves the last viewed board and month from localStorage):
   - `boards`, `selectedBoardId`, `selectedMob` (`'YYYY-MM'`). `activeBoardId` (the selected board if it exists, else the first) is what Monthly Transactions and Dashboard receive. On the transactions route an effect keeps the URL at `/finance/transactions/<activeBoardId>/<selectedMob>` with `navigate()`: user navigation pushes a history entry, while incomplete/invalid URLs and `replaceSelectedMob` (missing-month redirect) replace it. Path changes (back/forward, links) flow back into the board and month during render (`syncedPath`), not in an effect.
   - `openMonth(boardId, mob, review)` (needs-attention page) selects the board and month, navigates to its URL and, with `review`, sets `reviewRequest`, which `MonthlyTransactions` turns into an open review modal once that month is loaded; closing it or leaving the transactions page clears the request.
   - Last viewed board and month (`kanban.lastBoardId`, `kanban.lastMobByBoard`; key names predate the rename) are saved by `useMobData` only when a month loads and exists; they seed the initial selection when the URL names none. On mobile, `TableView` also saves the category filter per board (`kanban.lastCategoryByBoard`) and starts from it.
   - The mobile transaction drawer pushes a same-URL history entry (spreading react-router's entry state) so the phone back button closes it.

2. **Monthly Transactions (`src/finance/pages/MonthlyTransactions.tsx` + `pages/transactions/` hooks)**:
   - `useMobData`: `boardMobData` (board, period, visible categories with `carryover` and transactions, stats), derived `loading`, `reload()` after every mutation (stable across month changes, it fetches the latest selection), missing-MOB prompt.
   - Board/category modal state and handlers live in `MonthlyTransactions.tsx`, as does the review modal's open state.
   - `TableView` loads the board's name suggestions (`useNameSuggestions`) and passes them to the grid and the mobile list (quick add bar, name editor, drawer); rows created there are added to the list right away.
   - Table (`table/TableView.tsx`, mounted with a `board:mob` key so sort, filters and drafts reset per month, and memoized with stable props so a month switch does not re-render the outgoing month while the next one loads): `TableView` owns the category filter shared by the Category Pane, the grid and the mobile list (ids of deleted categories are dropped); the grid's type and paid filters stay local, and a category filter set from the pane re-orders the grid like a header filter change. `useTransactionMutations` applies each write to `boardMobData` at once (`setBoardMobData`), then calls `reload()` when no other write is pending, which also reverts a refused change. `TransactionTable` keeps the selected cell and edit mode in a small external store, not React state: moving the selection paints the outline directly on the cell (`data-cell` attribute) and only the cell entering or leaving edit mode re-renders (`GridCell` via `useSyncExternalStore`), so the table itself re-renders only on data, draft, sort or filter changes. The right-click menu is a single `Dropdown` anchored at the pointer (opened from the grid's `onContextMenu` on a data row), not one per row. The draft row and frozen row order are local state; editors hold their own value, so typing re-renders only the editor. The grid is denser than antd's small size (`cellPaddingBlockSM: 4` through a `ConfigProvider` token).

3. **Dashboard State (`src/finance/pages/Dashboard.tsx`)**:
   - `selectedBoardIds`: Filter for all boards or specific board subsets.
   - `timeScope`: Toggle between single MOB analysis or multi-MOB historical trends.
   - Fetches `getInsights(insightsParams)` inside an effect; `loading` is derived from a request key, and Refresh bumps a counter.

4. **API Communications (`src/finance/api.ts`)**: one Axios function per backend endpoint under `/api/finance` (see `backend/CLAUDE.md` section 4 for the endpoint list); response/payload types live in `src/finance/types.ts`.

---

## 6. Conventions
- Data fetching in effects: fetch inside the effect with `.then` and an `ignore` flag (oxlint `set-state-in-effect` flags effects that call local functions containing setState). Derive loading from a request key instead of `setLoading(true)` in the effect.
- Shared formatting lives in `src/finance/utils/formatters.ts`; do not define local formatters in pages.
- Use theme tokens (`theme.useToken()`) for colors, never hex values.
- Amounts are signed and colored by sign everywhere: negative red with its minus sign, positive green, no "+" prefix. `HumanAmount` does this by default (unless `style.color` or `statusPct` is given); money going out (Spent, Expenses, dashboard expenses) is negated for display. Exception: the Category Pane shows amounts in the plain text color and colors only Remaining by status. Transaction amounts use the expense/income shading ramps instead (`expenseShade.ts`), except allocations (positive rows of spending categories), which are `colorInfo` blue. Percentages and progress bars keep the red/yellow/green threshold colors.

---

## 7. Development & Build Commands
- `npm run dev`: Launch Vite local dev server (port 5173).
- `npm run build`: Run `tsc -b` type check and Vite production bundle.
- `npm run lint`: `oxlint --deny-warnings` (must stay clean; part of `make test`).
- `npm run preview`: Preview Vite build artifact.

---

## 8. Todo App (`src/todo/`)
Paths below are relative to `src/todo/`. Business rules: root `CLAUDE.md` ("Todo"). Pages render inside `TodoApp.tsx`'s `Content` (scrolls on its own, max width 960). Always navigate with absolute `/todo/...` paths.

### Routes (`TodoApp.tsx`)
| Path | Page |
| :--- | :--- |
| `/todo/projects` | `pages/ProjectsPage.tsx`: project cards (stats, progress), create/edit/archive/delete, drag to reorder, archived section |
| `/todo/projects/:projectId`, `/todo/tasks/:taskId` | `pages/TaskListPage.tsx`: browser tab title set to the open task's title (follows renames, restored on leaving), breadcrumb (on a task page led by a Back arrow to the parent task, or to the project for a top-level task), project header or task detail (title with its `#<id>` inline; click the title to edit it in place, a tinted background on hover that hugs the title text only (`.task-title-editable` in `src/index.css`, the id is a sibling with its own hover), no pencil icon; autosaved markdown description; once the title row scrolls out of view (`IntersectionObserver`), a floating sticky bar at the top of the scroll area (slightly wider than the card, background halfway between the card and the page) repeats the back arrow + breadcrumb, then the header in the same layout and title font (checkbox, title (ellipsis; click scrolls back to it), `#<id>`, edit / move / delete; then deadline, priority, tags, subtask progress), never the description; a button at the right of its breadcrumb row toggles a compact mode (smaller checkbox, title, buttons, metadata and padding), remembered per device in `localStorage['tasks.stickyHeaderCompact']`), quick add, sortable direct children with their descriptions rendered, comments section inside the task card, under the description (`components/TaskComments.tsx`), show-completed switch (`localStorage['tasks.showCompleted']`) and show-all-subs switch (`localStorage['tasks.showAllSubs']`: loads the whole subtree and nests each sibling group as its own sortable list); keyboard shortcuts `s` (show all subs) and `c` (show completed) toggle the switches when focus is not in a text field or modal (hinted in the switch labels' tooltips) |
| `/todo/today` | `pages/TodayPage.tsx`: overdue + due today across projects |
| `/todo/upcoming` | `pages/UpcomingPage.tsx`: by day (14 more days per click); drag a task onto another day to reschedule (time kept) |
| `/todo/tags`, `/todo/tags/:tagId` | `pages/TagsPage.tsx` (rename, recolor, delete), `pages/TagTasksPage.tsx` |

### Building blocks
- `api.ts` (axios under `/api/todo`, `errorMessage()`), `types.ts` (mirrors the serializers).
- `hooks/useLoader.ts`: fetch on deps change with stale-response guard, `reload()`, `setData()` for optimistic updates. Use it instead of setting state from effects (oxlint `set-state-in-effect`).
- `hooks/useLocalStorageFlag.ts`: a boolean remembered per device in localStorage, returned as `[value, set, toggle]`.
- `hooks/useShortcuts.ts`: page-level single-key shortcuts from a `{ key: handler }` map (one `keydown` listener on `window`); ignored in text fields, contenteditable, modals, with Ctrl/Cmd/Alt held and on key repeat.
- `components/GoToTaskBar.tsx`: mounted once in `TodoApp.tsx`, so it works on every Todo page. Ctrl+G (also from a text field, not from inside another modal) opens a floating bar (a footerless `Modal`); typing a task id looks the task up 0.5s after typing stops (`getTask`) and previews it (project and ancestors, title, open/completed, deadline, priority, subtask progress, tags, markdown description in a box that scrolls past 240px) or says it does not exist; Enter opens `/todo/tasks/<id>` (checked right away when pressed before the lookup finished), Esc closes.
- `hooks/useTaskActions.tsx`: complete (with Undo toast), edit, move, delete (confirm) for any task list; render its `modals` once per page.
- `hooks/projectsContext.ts` + `components/ProjectsProvider.tsx`: active projects for the sidebar and projects page.
- `components/TaskRow.tsx` (row: drag handle, priority checkbox, title with its `#<id>` in secondary text (`TaskId.tsx`, also used in the task page title: tinted background on hover from `.task-id` in `src/index.css`, clicking it copies the id with its `#` to the clipboard with a toast; only the title opens the task: it is a react-router `Link` to `/todo/tasks/<id>`, so middle-click / Cmd+click / Ctrl+click open it in a new tab; hover underline from `.task-title` in `src/index.css`; the row body does nothing on click), optional description, deadline, progress, comment count (a button: click toggles that task's comments inline under the row, loaded on first open, so subtask comments can be read, edited and deleted without opening the task, but not posted; also on Today / Upcoming / tag lists), tags, location, actions), `SortableTaskList.tsx` (dnd-kit sortable + DragOverlay, `renderBelow` slot for nested lists), `MarkdownView.tsx` (read-only markdown via the TipTap schema, no editor instance), `QuickAdd.tsx` (transparent input over a highlighted mirror; its (?) syntax help is the separate `QuickAddHelp`, placed by `TaskListPage.tsx` left of the "Show all subs" toggle), `MarkdownEditor.tsx` (TipTap + `@tiptap/markdown`), `TaskComments.tsx` (a task's comments oldest first: author, "MCP" tag and robot avatar for `is_mcp` comments, relative time with "edited", markdown body; edit in place for the user's own comments only, delete with a confirm for any; composer with a `MarkdownEditor`, Ctrl/Cmd+Enter or the Comment button to send; `inline` drops its heading and composer for the use in `TaskRow`, so posting a comment is only possible on the task page), `TaskEditModal.tsx`, `MoveTaskModal.tsx` (lazy TreeSelect), `ProjectModal.tsx`, `PriorityCheckbox.tsx`, `DeadlineLabel.tsx`, `ChildProgress.tsx`, `TagChip.tsx`, `ProjectBadge.tsx`, `Section.tsx`.
- `utils/quickAdd.ts` (`@tag`, `p1`-`p4`, chrono-node dates), `utils/deadline.ts` (dayjs `calendar`/`relativeTime` labels, all-day handling), `utils/priority.ts`, `utils/colors.ts` (mirrors the backend pool).
- The shared `src/index.css` holds only what tokens cannot do (quick-add mirror, ProseMirror content, drag-handle hover, task-title hover underline and editable-title hover background).
