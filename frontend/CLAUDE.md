# Frontend Component & Architecture Guide (`CLAUDE.md`)

This guide outlines the frontend architecture, file structure, component hierarchy, UI element mappings, and common tasks for the Jajan web client. When requested to modify UI components (styles, buttons, forms, cards, etc.), refer directly to the exact file and line mappings below.

---

## 1. Tech Stack & Styling Philosophy
- **Framework**: React 19 + TypeScript + Vite
- **UI Component Library**: Ant Design (`antd` v6) with `@ant-design/icons`
- **Styling Paradigm**: Pure Ant Design standard components and Design Tokens via `theme.useToken()`. No raw CSS hacking; global styles in `src/index.css` only configure base resets. Supports dark mode toggle via `antdTheme.darkAlgorithm`.
- **Date Management**: Day.js (`dayjs`)
- **HTTP Client**: Axios (`axios`)

---

## 2. Directory Structure
```
frontend/
├── index.html                  # HTML entry point (title: "Jajan - Financial Ledger")
├── package.json                # Scripts & dependencies
├── tsconfig.json / tsconfig.app.json / tsconfig.node.json
├── vite.config.ts              # Vite configuration (proxies /api to http://localhost:8000)
└── src/
    ├── main.tsx                # React root mount (`<App />`)
    ├── index.css               # Global baseline styles & resets (html, body, #root height 100%)
    ├── types.ts                # TypeScript interfaces (Board, Category, Transaction, Stats, etc.)
    ├── api.ts                  # Axios API service functions
    ├── App.tsx                 # Main layout, state management, sidebar, headers, modals
    ├── KanbanBoard.tsx         # Kanban columns, date cards, transaction cards, in-place forms, drag-and-drop
    └── StatsBanner.tsx         # Top summary banner with stats and circular progress
```

---

## 3. UI Element to Code Location Mapping

When user asks to change or style specific parts of the UI, use this lookup:

| User Description / UI Element | File | Component / Section | Exact Details & Behavior |
| :--- | :--- | :--- | :--- |
| **Transaction Add Button ("+" button)** | `src/KanbanBoard.tsx` | Inside `dates.map()`, header row of date card | `<Button type="text" size="small" icon={<PlusOutlined />} onClick={() => handleOpenAddForm(category.id, dStr)} />` |
| **Transaction Add In-place Form / Input Card** | `src/KanbanBoard.tsx` | Active form block (`isFormActive`) | Inline `<Card size="small">` with inputs for date, name, amount, note, and Cancel/Confirm buttons |
| **Transaction Confirm Button** | `src/KanbanBoard.tsx` | Inside active form `<Space>` actions | `<Button type="primary" size="small" icon={<CheckOutlined />} loading={submitting} disabled={!activeForm.name \|\| !activeForm.amount} onClick={handleSubmitForm}>Confirm</Button>` |
| **Transaction Cancel Button** | `src/KanbanBoard.tsx` | Inside active form `<Space>` actions | `<Button size="small" icon={<CloseOutlined />} onClick={handleCancelForm}>Cancel</Button>` (saves draft to `formBuffer`) |
| **Transaction Item Card** | `src/KanbanBoard.tsx` | Inside `dateTxs.map()` | Draggable `<Card size="small" draggable>` rendering transaction name, note, formatted amount, drag handle |
| **Transaction Drag Handle** | `src/KanbanBoard.tsx` | Inside transaction card | `<DragOutlined style={{ color: token.colorTextTertiary, fontSize: 12, cursor: 'grab' }} />` |
| **Transaction Amount Display** | `src/KanbanBoard.tsx` | Inside transaction card header | `<Text strong style={{ color: isIncome ? token.colorSuccess : token.colorError }}>` |
| **Transaction Copy Button** | `src/KanbanBoard.tsx` | Transaction actions row | `<Button type="text" size="small" icon={<CopyOutlined />} onClick={() => handleCopyTransaction(category.id, tx)} />` |
| **Transaction Move Date Button** | `src/KanbanBoard.tsx` | Transaction actions row | `<Button type="text" size="small" icon={<DragOutlined />} onClick={() => handleOpenMoveModal(tx)} />` |
| **Transaction Delete Button** | `src/KanbanBoard.tsx` | Transaction actions row | `<Popconfirm onConfirm={() => onDeleteTransaction(tx.id)}><Button type="text" danger size="small" icon={<DeleteOutlined />} /></Popconfirm>` |
| **Move Date Modal** | `src/KanbanBoard.tsx` | Bottom modal `<Modal title="Move Transaction Date">` | Contains `<DatePicker>` for selecting destination date |
| **Add Category Button / Card** | `src/KanbanBoard.tsx` | Right end of Kanban board | `<Button type="dashed" style={{ minWidth: 200, height: 120, ... }} onClick={onAddCategoryClick} icon={<PlusOutlined />}>Add Category</Button>` |
| **Add Category Modal** | `src/App.tsx` | `<Modal title="Add Category">` | Ant Design `<Form>` with `name` Input and `category_type` Radio Group (`income` / `expense`) |
| **Kanban Column / Category Card** | `src/KanbanBoard.tsx` | Outer category card loop (`categories.map`) | `<Card style={{ width: 360, minWidth: 360, ... }}>` with Category Name, Income/Expense Tag, Category Total |
| **Date Container / Date Row** | `src/KanbanBoard.tsx` | Date sub-card loop (`dates.map`) | `<Card size="small">` with date header label and drop target styling when dragged over |
| **Stats / Insights Banner** | `src/StatsBanner.tsx` | `<StatsBanner>` | `<Row gutter={[16, 16]}>` with 4 stat cards |
| - Starting Balance Card | `src/StatsBanner.tsx` | Col 1 | `<Statistic title="Starting Balance" ... />` with `<WalletOutlined />` |
| - Total Income Card | `src/StatsBanner.tsx` | Col 2 | `<Statistic title="Total Income" ... />` with `<ArrowUpOutlined />` and `token.colorSuccess` |
| - Total Expenses Card | `src/StatsBanner.tsx` | Col 3 | `<Statistic title="Total Expenses" ... />` with `<ArrowDownOutlined />` and `token.colorError` |
| - Remaining Balance & Circle | `src/StatsBanner.tsx` | Col 4 | `<Statistic title="Remaining" ... />` with Ant Design circular `<Progress type="circle" />` |
| **Sidebar (Sider)** | `src/App.tsx` | `<Sider width={260}>` | App logo/title, Dark Mode Switch, MOB selector, Boards list, Add Board button |
| **Dark Mode Toggle** | `src/App.tsx` | Inside Sider header | `<Switch checkedChildren={<BulbFilled />} unCheckedChildren={<BulbOutlined />} checked={isDarkMode} onChange={setIsDarkMode} />` |
| **Month of Book (MOB) Selector** | `src/App.tsx` | Inside Sider | `<Select style={{ width: '100%' }} value={selectedMob} onChange={setSelectedMob} options={mobOptions} />` |
| **Board List Menu** | `src/App.tsx` | Inside Sider | `<Menu mode="inline" selectedKeys={[String(selectedBoardId)]} items={...} />` |
| **Add Board Button (Sidebar)** | `src/App.tsx` | Sider "BOARDS / BUCKETS" label row | `<Button type="text" size="small" icon={<PlusOutlined />} onClick={() => setIsCreateBoardModalOpen(true)} />` |
| **Add Board Button (Header)** | `src/App.tsx` | Main Content `<Header>` right side | `<Button type="primary" icon={<PlusOutlined />} onClick={() => setIsCreateBoardModalOpen(true)}>New Board</Button>` |
| **Create Board Modal** | `src/App.tsx` | `<Modal title="Create New Board">` | Form fields: `name` (text), `reset_day` (InputNumber 1-28), `initial_starting_balance` (InputNumber) |

---

## 4. State & Data Flow Summary

1. **Root State (`src/App.tsx`)**:
   - `boards`: List of all user boards (`Board[]`).
   - `selectedBoardId`: Current active board ID.
   - `selectedMob`: Selected period string in `'YYYY-MM'` format.
   - `boardMobData`: Complete data payload for the active board and MOB (contains `board`, `period`, `categories` with transactions, `stats`).
   - `formBuffer`: Retained form input buffer (`{ name, amount, note }`) persisted across clicking different date "+" buttons.
   - `isDarkMode`: Controls theme algorithm (`darkAlgorithm` vs `defaultAlgorithm`).

2. **Board Interactions (`src/KanbanBoard.tsx`)**:
   - Date cards support HTML5 drag and drop (`draggable`, `onDragStart`, `onDragOver`, `onDrop`) to move transactions between dates within the same category.
   - Adding a transaction activates inline state `activeForm` on the specific date card.
   - Copying pre-fills `activeForm` and `formBuffer` with existing transaction values.

3. **API Communications (`src/api.ts`)**:
   - `getBoards()` -> `GET /api/boards/`
   - `createBoard(payload)` -> `POST /api/boards/`
   - `getBoardMobData(boardId, mob)` -> `GET /api/boards/{id}/mob_data/?mob={mob}`
   - `createCategory(payload)` -> `POST /api/categories/`
   - `createTransaction(payload)` -> `POST /api/transactions/`
   - `updateTransaction(id, payload)` -> `PATCH /api/transactions/{id}/`
   - `moveTransactionDate(id, targetDate)` -> `POST /api/transactions/{id}/move_date/`
   - `deleteTransaction(id)` -> `DELETE /api/transactions/{id}/`

---

## 5. Development & Build Commands
- `npm run dev`: Launch Vite local dev server (port 5173).
- `npm run build`: Run `tsc -b` type check and Vite production bundle.
- `npm run lint`: Fast linting using `oxlint`.
- `npm run preview`: Preview Vite build artifact.
