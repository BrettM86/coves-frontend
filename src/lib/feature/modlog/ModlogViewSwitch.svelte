<script lang="ts">
  import { t } from '$lib/app/state/i18n'
  import { Icon, Lock } from '$lib/ui/kit/icon'

  let {
    view,
    publicHref,
    adminHref,
    onFollowLink,
  }: {
    view: 'public' | 'admin'
    publicHref: string
    adminHref: string
    onFollowLink: (event: MouseEvent, href: string) => void
  } = $props()

  const segmentClass =
    'inline-flex h-8 items-center justify-center gap-1.5 rounded-[9px] px-3.5 text-sm font-medium text-slate-600 hover:text-slate-900 aria-[current=page]:bg-white aria-[current=page]:text-slate-900 aria-[current=page]:shadow-sm dark:text-zinc-400 dark:hover:text-zinc-100 dark:aria-[current=page]:bg-zinc-800 dark:aria-[current=page]:text-zinc-100'
</script>

<nav
  data-modlog-view-switch
  aria-label={$t('modlog.view.label')}
  class="grid shrink-0 grid-cols-2 gap-0.5 rounded-xl bg-slate-200 p-[3px] dark:bg-zinc-900"
>
  <a
    data-modlog-view="public"
    href={publicHref}
    aria-current={view === 'public' ? 'page' : undefined}
    onclick={(event) => onFollowLink(event, publicHref)}
    class={segmentClass}
  >
    {$t('modlog.view.public')}
  </a>
  <a
    data-modlog-view="admin"
    href={adminHref}
    aria-current={view === 'admin' ? 'page' : undefined}
    onclick={(event) => onFollowLink(event, adminHref)}
    class={segmentClass}
  >
    <Icon src={Lock} size="14" />
    {$t('modlog.view.admin')}
  </a>
</nav>
