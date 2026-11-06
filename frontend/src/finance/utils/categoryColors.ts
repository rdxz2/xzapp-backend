/**
 * Category colors: presets of the color picker and the pool a new category's color is picked from.
 * Mirrors `CATEGORY_COLOR_POOL` in backend/finance/models.py (used for categories created without a color).
 */
export const CATEGORY_COLOR_POOL = [
  '#f5222d', '#fa541c', '#fa8c16', '#faad14', '#fadb14',
  '#a0d911', '#52c41a', '#389e0d', '#13c2c2', '#08979c',
  '#1677ff', '#0958d9', '#2f54eb', '#722ed1', '#9254de',
  '#eb2f96', '#c41d7f', '#8c6d1f', '#795548', '#607d8b',
];

export const randomCategoryColor = () => CATEGORY_COLOR_POOL[Math.floor(Math.random() * CATEGORY_COLOR_POOL.length)];
