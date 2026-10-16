# Frontend Component & Architecture Guide (`CLAUDE.md`)

This guide outlines the frontend architecture, file structure, component hierarchy, UI element mappings, and common tasks for the Jajan web client. When requested to modify UI components (styles, buttons, forms, cards, etc.), refer directly to the exact file and line mappings below.

---

## 1. Tech Stack & Styling Philosophy
- **Framework**: React 19 + TypeScript + Vite
- **UI Component Library**: Ant Design (`antd` v6) with `@ant-design/icons` and `@ant-design/plots` for analytics
- **Styling Paradigm**: Pure Ant Design standard components and Design Tokens via `theme.useToken()`. No raw CSS hacking; global styles in `src/index.css` configure base resets. Supports dark mode toggle via `antdTheme.darkAlgorithm`.
- **Date Management**: Day.js (`dayjs`)
- **HTTP Client**: Axios (`axios`)
- **Navigation**: Dual-view application layout (Kanban Ledger at `/` or `/kanban` and Insights Dashboard at `/dashboard`).

---

## 2. Directory Structure
```
frontend/
├── index.html                  # HTML entry point (title: "Jajan - Financial Ledger")
├── package.json                # Scripts & dependencies (antd, @ant-design/plots, dayjs, axios)
├── tsconfig.json / tsconfig.app.json / tsconfig.node.json
├── vite.config.ts              # Vite configuration (proxies /api to http://localhost:8000)
└── src/
    ├── main.tsx                # React root mount (`<App />`)
    ├── index.css               # Global baseline styles & resets (html, body, #root height 100%)
    ├── types.ts                # TypeScript interfaces (Board, MOB, Category, Transaction, Insights, etc.)
    ├── api.ts                  # Axios API service functions (boards, mobs, categories, transactions, insights, csv)
    ├── App.tsx                 # Main layout, view routing, dark mode toggle, sidebar, board list
    ├── components/
    │   ├── index.ts            # Shared component exports
    │   └── HumanAmount.tsx     # Compact amount display with tooltip popup, copy-on-click & a11y
    ├── utils/
    │   └── statusColor.ts      # Red/yellow/green threshold color utility, hook & shading options
    └── pages/
        ├── Kanban.tsx          # Full Kanban ledger view (MOB header, period navigation, board modals, drag-and-drop)
        ├── Dashboard.tsx       # Analytics & insights dashboard (time scope, budget utilization, trends, breakdowns)
        └── kanban/
            ├── CategoryColumn.tsx      # Kanban column, category title, budget progress bar, single Add Transaction button, reordering
            ├── TransactionCard.tsx     # Transaction item card, date on secondary line above, amount, paid badge, context menu
            ├── TransactionAddCard.tsx  # In-place inline transaction creation card (with auto-opened DatePicker)
            ├── TransactionEditCard.tsx # In-place inline transaction editor card (with DatePicker, click to edit)
            ├── CreateCategoryModal.tsx # Modal for creating new categories with Enter key submit & unallocated balance
            ├── EditCategoryModal.tsx   # Modal for editing category name, monthly budget, and deletion
            ├── CreateBoardModal.tsx    # Modal for creating new board with Enter key submit & default income
            ├── EditBoardModal.tsx      # Modal for editing board name, default income, and board deletion
            ├── EditMonthIncomeModal.tsx# Modal for defining/updating month base income
            ├── StatsBanner.tsx         # Top summary banner (Starting Balance, Income, Expenses, Remaining, Expected stats)
            ├── formatters.ts           # Number and currency formatting utilities (amountFormatter, formatCurrency)
            ├── types.ts                # Kanban internal state types (ActiveFormState, EditingTxState)
            └── useColumnHeight.ts      # Custom hook calculating dynamic viewport height for Kanban columns
```

---

## 3. UI Element to Code Location Mapping

When user asks to change or style specific parts of the UI, use this lookup:

| User Description / UI Element | File | Component / Section | Exact Details & Behavior |
| :--- | :--- | :--- | :--- |
| **Transaction Add Button ("Add transaction")** | `src/pages/kanban/CategoryColumn.tsx` | Top of Category column body | `<Button type="dashed" icon={<PlusOutlined />} onClick={() => onOpenAddForm(category.id)}>Add transaction</Button>` |
| **Transaction Add In-place Form / Input Card** | `src/pages/kanban/TransactionAddCard.tsx` | Inline card | `<Card size="small">` with inputs for date (auto-opened DatePicker), name, amount (with comma formatting), note, Paid toggle, Confirm/Cancel buttons |
| **Transaction Edit In-place Card** | `src/pages/kanban/TransactionEditCard.tsx` | Inline card replacing clicked tx | Inline `<Card size="small">` with inputs to edit date, name, amount, and note directly |
| **Transaction Item Card** | `src/pages/kanban/TransactionCard.tsx` | Item card | `<Card size="small">` with date on secondary line above, name, amount, paid badge |
| **Transaction Context Menu (Right Click)** | `src/pages/kanban/TransactionCard.tsx` | Dropdown menu | Actions: "Mark as Paid" / "Mark as Unpaid", "Copy transaction", "Delete transaction" |
| **Transaction Amount Display** | `src/pages/kanban/TransactionCard.tsx` | Card right side | Colored by error token using `formatTransactionAmount()` |
| **Category Column Header** | `src/pages/kanban/CategoryColumn.tsx` | Column card header | Category name, remaining format (`Remaining: <Realized> (<Unrealized>) / <TotalBudget>`), hover Popover breakdown (Base Budget, Carryover, Total Quota), progress bar, edit pencil button, drag handle |
| **Create Category Modal** | `src/pages/kanban/CreateCategoryModal.tsx` | `<Modal title="Create Category">` | Allows creating a category for current MOB with Enter-to-submit, confirmLoading, optional `starting_balance`, total quota preview, and unallocated balance display |
| **Edit Category Modal** | `src/pages/kanban/EditCategoryModal.tsx` | `<Modal title="Edit Category">` | Allows modifying category `name`, `monthly_budget`, `starting_balance` (carryover), total quota preview, or deleting the category with cascading transaction warnings |
| **Create Board Modal** | `src/pages/kanban/CreateBoardModal.tsx` | `<Modal title="Create New Board">` | Allows creating a board with default income, Enter-to-submit, and confirmLoading |
| **Edit Board Modal** | `src/pages/kanban/EditBoardModal.tsx` | `<Modal title="Edit Board">` | Allows updating board name/income or deleting the board with confirmation |
| **Edit Month Income Modal** | `src/pages/kanban/EditMonthIncomeModal.tsx` | `<Modal title="Define Total Income for this Month">` | Allows defining/updating base income for the active MOB with Enter-to-submit |
| **Add Category Button** | `src/pages/Kanban.tsx` | Right end of Kanban columns | Dashed button opening Create Category modal for current MOB |
| **Stats / Insights Banner** | `src/pages/kanban/StatsBanner.tsx` | `<StatsBanner>` | 4 main statistic cards: Starting Balance, Total Income (`<TotalIncome> (<TotalUnallocated> unallocated)` with editable MOB income button), Total Expenses, Remaining Balance & Circle |
| **Truncated / Human Amount Display** | `src/components/HumanAmount.tsx` | `<HumanAmount>` | Displays compact abbreviated amounts (e.g. `1.5 Mio`, `200 K`) with full amount tooltip (`formatCurrency`), subtle dashed underline affordance, and click-to-copy |
| **Expected vs Paid Stats Toggle / Display** | `src/pages/kanban/StatsBanner.tsx` | Banner sub-row / metrics | Displays Expected Remaining and Expected Net Change considering unpaid items |
| **MOB Period Navigator (Prev / Next Month)** | `src/pages/Kanban.tsx` | Main header row | Left/Right arrow buttons and MOB selector dropdown updating `selectedMob` |
| **Missing MOB Creation Prompt** | `src/pages/Kanban.tsx` | Missing MOB banner/modal | Prompt asking user to initialize new period cloned from latest MOB |
| **Sidebar (Sider)** | `src/App.tsx` | `<Sider>` | Navigation menu (Kanban vs Dashboard), Board list, Add Board button, Dark mode toggle |
| **Dashboard Page** | `src/pages/Dashboard.tsx` | `<Dashboard>` | Multi-board selector, single MOB / range scope picker, summary cards, trend charts (Column, Pie, Line), category budget utilization table |
| **CSV Import & Export Buttons** | `src/pages/Kanban.tsx` | Header actions | Upload and download buttons triggering `importBoardCsv` and `exportBoardCsv` |

---

## 4. State & Data Flow Summary

1. **Root State (`src/App.tsx`)**:
   - `currentRoute`: Active view (`'kanban'` or `'dashboard'`), synchronized with browser history (`pushState` / `popstate`).
   - `boards`: List of all user boards (`Board[]`).
   - `selectedBoardId`: Current active board ID.
   - `selectedMob`: Selected period string in `'YYYY-MM'` format.
   - `isDarkMode`: Controls Ant Design theme (`darkAlgorithm` vs `defaultAlgorithm`).

2. **Kanban State & Interactions (`src/pages/Kanban.tsx` & subcomponents)**:
   - `boardMobData`: Full payload for the selected board and MOB (`board`, `period`, `categories` with transactions, `stats`).
   - `activeForm`: In-place transaction creation state targeting specific category and date.
   - `editingTx`: In-place editing state for an existing transaction.
   - `formBuffer`: Saved name/amount/note draft retained when clicking different date "+" buttons.
   - HTML5 drag and drop:
     - Transactions can be dragged between dates within a category.
     - Category columns can be dragged to reorder (`reorderCategories`).

3. **Dashboard State (`src/pages/Dashboard.tsx`)**:
   - `selectedBoardIds`: Filter for all boards or specific board subsets.
   - `timeScope`: Toggle between single MOB analysis or multi-MOB historical trends.
   - Powered by `getInsights(params)`.

4. **API Communications (`src/api.ts`)**:
   - `getBoards()` -> `GET /api/boards/`
   - `createBoard(payload)` -> `POST /api/boards/`
   - `updateBoard(id, payload)` -> `PATCH /api/boards/{id}/`
   - `deleteBoard(id)` -> `DELETE /api/boards/{id}/`
   - `getBoardMobData(boardId, mob, autoCreate)` -> `GET /api/boards/{id}/mob_data/?mob={mob}&auto_create={bool}`
   - `updateMobIncome(mobId, income)` -> `PATCH /api/mobs/{id}/`
   - `createCategory(payload)` -> `POST /api/categories/`
   - `updateCategory(id, payload)` -> `PATCH /api/categories/{id}/`
   - `deleteCategory(id)` -> `DELETE /api/categories/{id}/`
   - `reorderCategories(categoryIds)` -> `POST /api/categories/reorder/`
   - `createTransaction(payload)` -> `POST /api/transactions/`
   - `updateTransaction(id, payload)` -> `PATCH /api/transactions/{id}/`
   - `moveTransactionDate(id, targetDate)` -> `POST /api/transactions/{id}/move_date/`
   - `deleteTransaction(id)` -> `DELETE /api/transactions/{id}/`
   - `importBoardCsv(boardId, file)` -> `POST /api/boards/{id}/import_csv/`
   - `exportBoardCsv(boardId)` -> `GET /api/boards/{id}/export_csv/`
   - `importCategoryCsv(categoryId, file)` -> `POST /api/categories/{id}/import_csv/`
   - `getInsights(params)` -> `GET /api/boards/insights/`

---

## 5. Development & Build Commands
- `npm run dev`: Launch Vite local dev server (port 5173).
- `npm run build`: Run `tsc -b` type check and Vite production bundle.
- `npm run lint`: Fast linting using `oxlint`.
- `npm run preview`: Preview Vite build artifact.
