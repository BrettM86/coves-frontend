// Auth forms (log in, create account) use a single underline rather than a
// box. The underline keeps at least 3:1 contrast against the page (WCAG
// 1.4.11), focus turns it into a 2px line in the accent colour, and the
// input is 48px tall so it stays a comfortable tap target.
export const labelClass =
  'text-sm font-medium text-slate-600 dark:text-zinc-400'
export const lineClass = `group flex items-center gap-2 border-b border-slate-500
  dark:border-zinc-500 transition-[border-color,box-shadow]
  focus-within:border-primary-900 dark:focus-within:border-primary-100
  focus-within:shadow-[0_1px_0_0_var(--color-primary-900)]
  dark:focus-within:shadow-[0_1px_0_0_var(--color-primary-100)]`
export const inputClass = `min-h-12 min-w-0 flex-1 bg-transparent py-2 text-base
  outline-hidden placeholder:text-slate-500 dark:placeholder:text-zinc-400`
export const iconClass = `shrink-0 text-slate-500 dark:text-zinc-400 transition-colors
  group-focus-within:text-primary-900 dark:group-focus-within:text-primary-100`
