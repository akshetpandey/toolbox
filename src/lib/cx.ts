/**
 * Joins class names without merging conflicting Tailwind utilities. The app
 * shell uses it to stay small; components that accept overrides use `cn`.
 */
export function cx(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(' ')
}
