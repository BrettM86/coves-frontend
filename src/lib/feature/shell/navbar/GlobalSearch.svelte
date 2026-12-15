<script lang="ts">
  import { t } from '$lib/app/state/i18n'
  import { afterNavigate } from '$app/navigation'
  import { page } from '$app/state'
  import { tick } from 'svelte'
  import { Option, Select } from '$lib/ui/kit'
  import {
    ChevronDown,
    Icon,
    MessageSquare,
    Newspaper,
    Search,
    UserRound,
    Users,
  } from '$lib/ui/kit/icon'

  const exploring = $derived(page.url.pathname === '/explore/communities')
  const params = $derived(
    exploring || page.url.pathname === '/search'
      ? page.url.searchParams
      : undefined,
  )
  const type = $derived(exploring ? 'communities' : params?.get('type'))
  const query = $derived(params?.get('q')?.trim() ?? '')
  const sections = [
    { value: 'posts', label: 'content.posts', icon: Newspaper },
    { value: 'comments', label: 'content.comments', icon: MessageSquare },
    { value: 'communities', label: 'content.communities', icon: Users },
    { value: 'people', label: 'routes.search.people', icon: UserRound },
  ]
  const urlSection = $derived(
    sections.find((item) => item.value === type) ?? sections[0],
  )
  let section = $derived(urlSection)
  // Sorting and paging the current results should preserve an unsubmitted draft.
  const formKey = $derived(
    params
      ? JSON.stringify([page.url.pathname, urlSection.value, query])
      : page.url.pathname + page.url.search,
  )
  let menuOpen = $state(false)
  let form = $state<HTMLFormElement>()

  afterNavigate(() => {
    menuOpen = false
  })

  async function chooseSection(value: string | undefined) {
    const next = sections.find((item) => item.value === value)
    if (!next || next === section) return
    section = next
    // Submit only after the form field reflects the new section.
    await tick()
    if (query && form?.reportValidity()) form.requestSubmit()
  }
</script>

{#key formKey}
  <form
    bind:this={form}
    role="search"
    action="/search"
    method="get"
    class="flex items-center h-10 w-full rounded-lg border border-input-border bg-recessed focus-within:border-current/60 focus-within:ring-2 focus-within:ring-current/10"
  >
    <input
      type="search"
      name="q"
      value={query}
      aria-label={$t('routes.search.global')}
      placeholder={$t('routes.search.global')}
      required
      maxlength="500"
      class="min-w-0 flex-1 h-full pl-3 pr-1 outline-none md:text-sm placeholder:text-muted"
    />
    <Select
      bind:open={menuOpen}
      placement="bottom-end"
      bind:value={() => section.value, chooseSection}
    >
      {#snippet target(attachment)}
        <button
          {@attach attachment}
          type="button"
          aria-label={$t('routes.search.section', {
            section: $t(section.label),
          })}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onkeydown={(event) => {
            if (menuOpen && event.key === 'Escape') {
              event.preventDefault()
              event.stopPropagation()
              menuOpen = false
            }
          }}
          class="h-full text-sm cursor-pointer text-muted hover:text-inherit"
        >
          <span
            class="flex items-center gap-1.5 border-l border-current/20 pl-3 pr-1"
          >
            {$t(section.label)}
            <Icon src={ChevronDown} size="14" />
          </span>
        </button>
        <select hidden name="type" value={section.value}>
          {#each sections as item (item.value)}
            <Option value={item.value} icon={item.icon}>
              {$t(item.label)}
            </Option>
          {/each}
        </select>
      {/snippet}
    </Select>
    <button
      type="submit"
      aria-label={$t('routes.search.query')}
      class="grid place-items-center size-10 cursor-pointer hover:bg-current/10 rounded-r-lg"
    >
      <Icon src={Search} size="18" />
    </button>
  </form>
{/key}
