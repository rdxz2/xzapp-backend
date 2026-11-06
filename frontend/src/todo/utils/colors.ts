// Mirrors COLOR_POOL in backend/todo/models.py
export const COLOR_POOL = [
  '#f5222d', '#fa541c', '#fa8c16', '#faad14', '#fadb14',
  '#a0d911', '#52c41a', '#13c2c2', '#1677ff', '#2f54eb',
  '#722ed1', '#eb2f96', '#cf1322', '#d46b08', '#389e0d',
  '#08979c', '#0958d9', '#531dab', '#c41d7f', '#8c8c8c',
];

export const randomColor = () => COLOR_POOL[Math.floor(Math.random() * COLOR_POOL.length)];
