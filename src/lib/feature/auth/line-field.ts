// Auth forms (log in, create account) use a single underline rather than a
// box. The underline keeps at least 3:1 contrast against the page (WCAG
// 1.4.11), focus turns it into a 2px line in the accent colour, and the
// input is 48px tall so it stays a comfortable tap target.
export const labelClass = 'text-sm font-medium text-muted'
export const lineClass = `group flex items-center gap-2 border-b border-input-border transition-[border-color,box-shadow]
  focus-within:border-primary-900 dark:focus-within:border-primary-100
  focus-within:shadow-[0_1px_0_0_var(--color-primary-900)]
  dark:focus-within:shadow-[0_1px_0_0_var(--color-primary-100)]`
export const inputClass = `min-h-12 min-w-0 flex-1 bg-transparent py-2 text-base
  outline-hidden placeholder:text-meta`
export const iconClass = `shrink-0 text-meta transition-colors
  group-focus-within:text-primary-900 dark:group-focus-within:text-primary-100`
