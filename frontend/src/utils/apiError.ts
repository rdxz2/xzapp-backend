// Returns the first DRF validation message for the given fields, or the fallback.
export const firstFieldError = (err: unknown, fields: string[], fallback: string): string => {
  const data = (err as { response?: { data?: Record<string, unknown> } }).response?.data;
  for (const field of fields) {
    const value = data?.[field];
    if (Array.isArray(value) && value.length > 0) return String(value[0]);
    if (typeof value === 'string' && value) return value;
  }
  return fallback;
};
