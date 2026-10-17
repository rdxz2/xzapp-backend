---
name: dev-frontend
description: Instructions and best practices for developing the Jajan frontend (React 19, TypeScript, Ant Design v6, page routing, enter-to-submit form patterns, modal development & maintenance, and repetitive utilities/components).
---

# Jajan Frontend Development Guide (`dev-frontend`)

This skill provides step-by-step instructions, design patterns, and code conventions for developing and maintaining the Jajan frontend web application.

---

## 1. Tech Stack & Architecture Overview

- **Framework**: React 19 + TypeScript + Vite (`frontend/`)
- **UI & Components**: Ant Design (`antd` v6) + `@ant-design/icons` + `@ant-design/plots`
- **Styling Philosophy**: 
  - Pure Ant Design standard components and Design Tokens via `theme.useToken()`.
  - **No raw CSS hacking or hardcoded hex colors** for theme elements; ensure full compatibility with dark mode toggle (`darkAlgorithm`).
- **Date Management**: Day.js (`dayjs`)
- **HTTP Client**: Axios (`axios`) in `src/api.ts` with strict TypeScript models in `src/types.ts`.
- **Directory Layout**: see `frontend/CLAUDE.md` section 2 (single source of truth).

---

## 2. Page & Routing Development

The application uses a lightweight browser history router built into `src/App.tsx` (without heavy external routing libraries).

### How Routing Works
- Active page is tracked by `currentRoute` state (`'transactions' | 'dashboard' | 'settings' | 'not_found'`).
- `window.location.pathname` matches:
  - `'/'`, `'/transactions/...'` or legacy `'/transactions/<kanban|table>/...'` / `'/kanban/...'` -> `MonthlyTransactions` (see `src/utils/transactionsLocation.ts`)
  - `'/dashboard'` -> `Dashboard`
  - Other paths -> `<Result status="404" />`
- State is synchronized with browser Back/Forward buttons via `window.addEventListener('popstate', ...)`.
- Navigation occurs via `navigateTo(targetRoute)` which executes `window.history.pushState({}, '', targetPath)`.

### Step-by-Step: Adding a New Page
When adding a new page (e.g. `Settings`):

1. **Create the page component** under `src/pages/Settings.tsx`:
   ```tsx
   import React from 'react';
   import { Layout, Typography, theme } from 'antd';
   import type { Board } from '../types';

   interface SettingsProps {
     boards: Board[];
     isDarkMode: boolean;
   }

   export const Settings: React.FC<SettingsProps> = ({ boards, isDarkMode }) => {
     const { token } = theme.useToken();
     return (
       <div style={{ padding: 24, background: token.colorBgLayout, height: '100%', overflowY: 'auto' }}>
         <Typography.Title level={3}>Settings</Typography.Title>
         {/* Page content */}
       </div>
     );
   };
   ```

2. **Update the route type** in `src/App.tsx`:
   ```tsx
   type AppRoute = 'transactions' | 'dashboard' | 'settings' | 'not_found';
   ```

3. **Update `getCurrentRoute` and `navigateTo`** in `src/App.tsx`:
   ```tsx
   const getCurrentRoute = (): AppRoute => {
     const path = window.location.pathname;
     if (isTransactionsPath(path)) return 'transactions';
     if (path === '/dashboard') return 'dashboard';
     if (path === '/settings') return 'settings';
     return 'not_found';
   };

   const navigateTo = (route: AppRoute) => {
     const pathMap: Record<AppRoute, string> = {
       transactions: '/transactions',
       dashboard: '/dashboard',
       settings: '/settings',
       not_found: '/404',
     };
     const targetPath = pathMap[route] || '/transactions';
     if (window.location.pathname !== targetPath) {
       window.history.pushState({}, '', targetPath);
     }
     setCurrentRoute(route);
   };
   ```

4. **Add to the Sidebar Menu items** in `src/App.tsx`:
   ```tsx
   <Menu
     mode="inline"
     selectedKeys={[currentRoute]}
     onSelect={({ key }) => navigateTo(key as AppRoute)}
     items={[
       { key: 'transactions', icon: <CalendarOutlined />, label: 'Monthly Transactions' },
       { key: 'dashboard', icon: <BarChartOutlined />, label: 'Dashboard' },
       { key: 'settings', icon: <SettingOutlined />, label: 'Settings' },
     ]}
   />
   ```

5. **Render the component in the Content slot** in `src/App.tsx`:
   ```tsx
   {currentRoute === 'transactions' && <MonthlyTransactions ... />}
   {currentRoute === 'dashboard' && <Dashboard ... />}
   {currentRoute === 'settings' && <Settings boards={boards} isDarkMode={isDarkMode} />}
   ```

---

## 3. Developing Forms for Inputs with "Enter to Submit"

In React and Ant Design, pressing `Enter` to submit can fail for two reasons:
1. In modals, action buttons live inside the modal `footer` (outside the `<Form>` DOM element). Standard HTML requires an explicit submit button inside `<form>`.
2. Custom keydown listeners (e.g. on numeric inputs) might intercept or block `Enter`.

### Pattern A: In-Place / Inline Forms (Card Forms)
Used in `TransactionAddCard.tsx` and `TransactionEditCard.tsx`.

```tsx
<form
  onSubmit={(e) => {
    e.preventDefault();
    onSubmit();
  }}
  style={{ width: '100%', margin: 0, padding: 0 }}
>
  <Space vertical size={8} style={{ width: '100%' }}>
    {/* 1. First input with autoFocus for instant keyboard input */}
    <Input
      size="small"
      placeholder="Name (e.g. Groceries)"
      value={formState.name}
      onChange={(e) => onFieldChange('name', e.target.value)}
      autoFocus
    />

    {/* 2. Number input with formatters and safe key handling */}
    <InputNumber
      size="small"
      placeholder="Amount"
      min={0}
      formatter={amountFormatter}
      parser={amountParser}
      onKeyDown={handleAmountKeyDown} // Allows 'Enter' through!
      value={formState.amount}
      onChange={(val) => onFieldChange('amount', val)}
    />

    {/* 3. Actions: Submit button MUST have htmlType="submit" */}
    <Space style={{ justifyContent: 'flex-end', width: '100%' }}>
      <Button size="small" htmlType="button" onClick={onCancel}>
        Cancel
      </Button>
      <Button
        type="primary"
        size="small"
        htmlType="submit" // Triggers form.onSubmit when Enter is pressed anywhere
        loading={submitting}
        disabled={!formState.name || !formState.amount || submitting}
      >
        Save
      </Button>
    </Space>
  </Space>
</form>
```

### Pattern B: Ant Design Form in Modals
Used when building or editing items inside `<Modal>`.

To ensure pressing `Enter` in any `<Input>` or `<InputNumber>` submits the modal form:
1. Place a **hidden submit button** `<button type="submit" style={{ display: 'none' }} tabIndex={-1} />` inside `<Form>`.
2. Keep `onOk={() => form.submit()}` on the `<Modal>`.
3. Handle form submission in `<Form onFinish={handleFinish}>`.

```tsx
<Modal
  title="Create Item"
  open={open}
  onCancel={onCancel}
  onOk={() => form.submit()}
  confirmLoading={loading}
>
  <Form
    form={form}
    layout="vertical"
    onFinish={handleFinish}
  >
    {/* Hidden native submit button enables 'Enter' key submission */}
    <button type="submit" style={{ display: 'none' }} tabIndex={-1} />

    <Form.Item
      name="name"
      label="Name"
      rules={[{ required: true, message: 'Please enter a name' }]}
    >
      <Input placeholder="Enter name" autoFocus />
    </Form.Item>

    <Form.Item
      name="amount"
      label="Amount"
      rules={[{ required: true, message: 'Please enter an amount' }]}
    >
      <InputNumber
        style={{ width: '100%' }}
        formatter={amountFormatter}
        parser={amountParser}
        onKeyDown={handleAmountKeyDown}
      />
    </Form.Item>
  </Form>
</Modal>
```

> [!TIP]
> Always verify that custom `onKeyDown` handlers whitelist the `'Enter'` key. Notice in `src/utils/formatters.ts`, `handleAmountKeyDown` explicitly checks `['Backspace', 'Delete', 'Tab', 'Escape', 'Enter', ...].includes(e.key)`.

---

## 4. Developing & Maintaining Modals

### Design Rules for Modals
1. **Never inline large modals into page components**:
   - Extract each modal into a dedicated file under `src/pages/transactions/` (e.g. `EditCategoryModal.tsx`, `CreateBoardModal.tsx`).
   - Keeps parent pages like `MonthlyTransactions.tsx` readable and maintainable.
2. **Standard Props Interface**:
   ```tsx
   interface MyModalProps {
     open: boolean;
     confirmLoading?: boolean;
     initialData?: MyDataType | null;
     onOk?: () => void;
     onCancel: () => void;
     onFinish: (values: FormValues) => Promise<void> | void;
     onDelete?: () => Promise<void> | void; // For modals with deletion capability
   }
   ```
3. **Form Lifecycle & Reset**:
   - Initialize fields in `useEffect` when `open` becomes `true` or `initialData` changes:
     ```tsx
     useEffect(() => {
       if (open && initialData) {
         form.setFieldsValue(initialData);
       } else if (open) {
         form.resetFields();
       }
     }, [open, initialData, form]);
     ```
   - On modal cancel/close, invoke `form.resetFields()`.
4. **Destructive Actions (`Delete`)**:
   - Modals that support deletion should place a red `<Popconfirm>` on the left side of the footer, keeping `Cancel` and `Save` on the right (see `EditCategoryModal.tsx`):
     ```tsx
     footer={
       <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
         {onDelete ? (
           <Popconfirm
             title="Delete category?"
             description="All transactions in this category will also be deleted."
             onConfirm={onDelete}
             okText="Yes"
             cancelText="No"
             okButtonProps={{ danger: true, loading: deleteLoading }}
             disabled={confirmLoading || deleteLoading}
           >
             <Button danger loading={deleteLoading} disabled={confirmLoading} icon={<DeleteOutlined />}>
               Delete
             </Button>
           </Popconfirm>
         ) : <div />}
         <div style={{ display: 'flex', gap: 8 }}>
           <Button onClick={onCancel} disabled={confirmLoading || deleteLoading}>
             Cancel
           </Button>
           <Button type="primary" loading={confirmLoading} disabled={deleteLoading} onClick={onOk}>
             Save
           </Button>
         </div>
       </div>
     }
     ```
5. **Mask & Interaction Protection**:
   - While submitting (`confirmLoading` or `deleteLoading`), disable modal closing:
     `maskClosable={!confirmLoading && !deleteLoading}` and `closable={!confirmLoading && !deleteLoading}`.

---

## 5. Using Repetitive Components & Functions

Whenever implementing new UI or logic, reuse existing utilities instead of recreating them.

### A. Number & Currency Formatters (`src/utils/formatters.ts`)
| Utility | Use Case | Example Output |
| :--- | :--- | :--- |
| `formatCurrency(val)` | Standard currency display with 1-2 decimal places | `1,250.00` |
| `formatHumanAmount(val)` | Compact abbreviated amounts for charts & badges | `1.5 K`, `2.4 Mio`, `1.2 Bio` |
| `formatTransactionAmount(val)` | Absolute formatted transaction number | `45,000.00` |
| `amountFormatter(val)` | Comma separators for Ant Design `InputNumber` | `1000000` -> `1,000,000` |
| `amountParser(val)` | Strips commas and non-digits back to raw number | `1,000,000` -> `1000000` |
| `handleAmountKeyDown(e)` | Restricts keys on `InputNumber` to digits & navigation | Whitelists numbers, `.`, `Enter`, arrows |

**Usage with `<InputNumber>`**:
```tsx
import { amountFormatter, amountParser, handleAmountKeyDown } from '../../utils/formatters';

<InputNumber
  min={0}
  formatter={amountFormatter}
  parser={amountParser}
  onKeyDown={handleAmountKeyDown}
  placeholder="0.00"
/>
```

### B. Theme Tokens for Styling (`theme.useToken()`)
To ensure full light/dark mode support, **never hardcode hex colors**. Always read from the design tokens:
```tsx
import { theme } from 'antd';

const { token } = theme.useToken();

// Common tokens:
// token.colorPrimary         -> Primary blue (#1677ff in light mode)
// token.colorError           -> Error red (used for expenses / danger)
// token.colorSuccess         -> Success green (used for income / paid)
// token.colorBgContainer     -> Card & modal background
// token.colorBgLayout        -> Main page layout background
// token.colorBorderSecondary -> Card and divider border color
// token.colorTextSecondary   -> Secondary/subdued text
// token.colorFillAlter       -> Subtle pill/tag background
```

### C. Ant Design App Context (`AntdApp.useApp()`)
Do not import static `message` or `Modal` directly from `'antd'` for user feedback. Use the hook provided by the Ant Design App context to preserve dark mode and token inheritance:
```tsx
import { App as AntdApp } from 'antd';

const MyComponent = () => {
  const { message, modal, notification } = AntdApp.useApp();

  const handleAction = async () => {
    try {
      await apiCall();
      message.success('Item updated successfully');
    } catch {
      message.error('Failed to update item');
    }
  };
};
```

### D. Centralized API Layer (`src/api.ts` & `src/types.ts`)
- All backend endpoints are centralized in `src/api.ts`.
- Never write raw `axios.get` or `fetch` inside components.
- Always add TypeScript interface definitions to `src/types.ts`.
- Example:
  ```ts
  // In src/types.ts
  export interface CategoryPayload {
    name: string;
    order?: number;
  }

  // In src/api.ts
  export const updateCategory = async (id: number, payload: CategoryPayload): Promise<Category> => {
    const response = await api.patch<Category>(`/categories/${id}/`, payload);
    return response.data;
  };
  ```

### E. Paid / Unpaid Pill Toggle Component Pattern
For transaction payment status toggles, reuse the established clickable pill badge:
```tsx
<span
  onClick={() => onTogglePaid(!isPaid)}
  title={isPaid ? 'Paid (click to mark unpaid)' : 'Unpaid (click to mark paid)'}
  style={{
    display: 'inline-flex',
    alignItems: 'center',
    padding: '3px 8px',
    borderRadius: 4,
    fontSize: 12,
    fontWeight: 600,
    cursor: 'pointer',
    userSelect: 'none',
    transition: 'all 0.2s ease',
    backgroundColor: isPaid ? token.colorPrimary : token.colorFillAlter,
    color: isPaid ? '#ffffff' : token.colorTextQuaternary,
    border: `1px solid ${isPaid ? token.colorPrimary : token.colorBorderSecondary}`,
  }}
>
  Paid
</span>
```

### F. Viewport-Filling Table Height (`src/pages/transactions/table/useTableHeight.ts`)
When a panel should fill the space between its top edge and the bottom of the viewport:
```tsx
import { useTableHeight } from './useTableHeight';

const gridRef = useRef<HTMLDivElement | null>(null);
const height = useTableHeight(gridRef, rows.length); // Recomputes on resize and when the key changes
```

---

## 6. Pre-Commit & Verification Protocol

Before completing any frontend feature or refactoring:
1. **Typecheck & Build**: Run `npm run build` inside `frontend/` to ensure zero TypeScript errors or Vite bundler issues:
   ```bash
   cd frontend && npm run build
   ```
2. **Synchronize Documentation**: If you added new pages, routes, or component files, update:
   - `frontend/CLAUDE.md`: Component layout, page routings, and UI element mappings.
   - Root `CLAUDE.md`: System-wide architecture and feature set.
