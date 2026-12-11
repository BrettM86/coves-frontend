import { writable } from 'svelte/store'

type ToastType = keyof typeof toastColors

const neutral =
  'bg-inset-surface text-slate-900 border-inset-border dark:text-zinc-100'

export const toastColors = {
  error:
    'bg-[color-mix(in_srgb,var(--color-error)_10%,var(--color-inset-surface))] text-error border-error/30',
  warning:
    'bg-[color-mix(in_srgb,var(--color-warning)_12%,var(--color-inset-surface))] text-warning border-warning/30',
  success:
    'bg-[color-mix(in_srgb,var(--color-success)_10%,var(--color-inset-surface))] text-success border-success/30',
  info: neutral,
}

export interface Toast {
  id: number
  title?: string
  content: string
  type: ToastType
  loading?: boolean
  long?: boolean
  action?: () => void
}

export const toasts = writable<Toast[]>([])

export function toast({
  title,
  content,
  type = 'info',
  duration = 5000,
  loading = false,
  long = false,
  action,
}: {
  title?: string
  content: string
  type?: ToastType
  duration?: number
  loading?: boolean
  long?: boolean
  action?: () => void
}) {
  let id = 0

  toasts.update((toasts) => {
    id = Math.max(0, ...toasts.map((t) => t.id)) + 1

    return [
      ...toasts,
      {
        id: id,
        content: content,
        title: title,
        type: type,
        loading: loading,
        long: long,
        action: action,
      },
    ]
  })

  setTimeout(() => {
    toasts.update((toasts) => toasts.filter((toast) => toast.id != id))
  }, duration)

  return id
}

export const removeToast = (id: number) =>
  toasts.update((toasts) => toasts.filter((toast) => toast.id != id))
