// Reads design tokens (src/ui/tokens.css) for code that can't use CSS directly, such as WebGL colours.
export const token = (name: string, fallback: string): string => {
  if (typeof window === 'undefined') return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
};
