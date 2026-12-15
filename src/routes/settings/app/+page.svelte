<script lang="ts">
  import { locale, t } from '$lib/app/state/i18n'
  import { settings } from '$lib/app/state/settings.svelte'
  import { TIMEFRAME_OPTIONS } from '$lib/api/coves/sort'
  import ViewSelect from '$lib/feature/filter/ViewSelect.svelte'
  import SegmentedControl from '$lib/ui/form/SegmentedControl.svelte'
  import { CommonList } from '$lib/ui/layout'
  import { Option, Select } from '$lib/ui/kit'
  import {
    Icon,
    ArrowDownWideNarrow,
    ArrowRightLeft,
    ArrowUpDown,
    Calendar,
    ChartColumn,
    Clock,
    Columns3,
    Dock,
    Earth,
    Equal,
    ExternalLink,
    FileText,
    Flame,
    Image,
    Languages,
    Maximize2,
    MessageSquareMore,
    Server,
    Sparkles,
    Star,
    Table,
    Tag,
    Trophy,
  } from '$lib/ui/kit/icon'
  import Setting from '../Setting.svelte'
  import ToggleSetting from '../ToggleSetting.svelte'

  let localeMap: Map<
    string,
    {
      name: string
    }
  > = new Map([
    ['en', { name: 'English' }],
    ['ar', { name: 'العربية' }],
    ['he', { name: 'עברית' }],
    ['bg', { name: 'български' }],
    ['de', { name: 'Deutsch' }],
    ['es', { name: 'Español' }],
    ['et', { name: 'eesti keel' }],
    ['fi', { name: 'suomi' }],
    ['fr', { name: 'Français' }],
    ['hu', { name: 'Magyar' }],
    ['ja', { name: '日本語' }],
    ['nl', { name: 'Nederlands' }],
    ['pl', { name: 'Polski' }],
    ['pt', { name: 'Português (PT)' }],
    ['pt-BR', { name: 'Português (BR)' }],
    ['tr', { name: 'Türkçe' }],
    ['ru', { name: 'Русский' }],
    ['zh-Hans', { name: '简体中文' }],
    ['zh-Hant', { name: '繁體中文' }],
  ])
</script>

<CommonList>
  <Setting icon={Languages}>
    {#snippet title()}
      {$t('settings.app.lang.title')}
    {/snippet}
    {#snippet description()}
      <p>
        {$t('settings.app.lang.description')}
      </p>
    {/snippet}
    <Select
      bind:value={
        () => settings.language ?? '',
        (value) => (settings.language = value || null)
      }
      aria-label={$t('settings.app.lang.title')}
    >
      <Option icon={Languages} value="">
        {$t('settings.app.lang.auto')}
      </Option>
      {#each localeMap.entries() as [key, value]}
        <Option
          data-label={key == 'placeholder'}
          disabled={key == 'placeholder'}
          value={key}
        >
          {value.name}
        </Option>
      {/each}
    </Select>
  </Setting>
  {#if $locale == 'he' || $locale == 'ar'}
    <ToggleSetting
      bind:checked={settings.useRtl}
      title={$t('settings.app.lang.useRtl.title')}
    ></ToggleSetting>
  {/if}
  <Setting icon={Columns3}>
    {#snippet title()}
      <span>{$t('settings.app.view.title')}</span>
    {/snippet}
    <ViewSelect showLabel={false} />
    {#snippet description()}
      <p>
        {#if settings.view == 'cozy'}
          {$t('settings.app.view.cozy')}
        {:else if settings.view == 'compact'}
          {$t('settings.app.view.compact')}
        {/if}
      </p>
    {/snippet}
  </Setting>
  <Setting
    optionClass="flex-2 max-w-full flex-wrap min-w-0 "
    icon={ChartColumn}
  >
    {#snippet title()}
      <span>{$t('settings.app.sort.title')}</span>
    {/snippet}
    {#snippet description()}
      <span>{$t('settings.app.sort.description')}</span>
    {/snippet}
    <div
      class="flex flex-row flex-wrap
      flex-1 gap-2 w-full lg:w-max max-w-full lg:self-end"
    >
      <Select bind:value={settings.defaultSort.feed}>
        {#snippet customLabel()}
          <div class="flex items-center gap-1">
            <Icon src={Earth} size="16" />
            {$t('filter.feed.label')}
          </div>
        {/snippet}
        <Option icon={Earth} value="discover">
          {$t('filter.feed.discover')}
        </Option>
        <Option icon={Sparkles} value="timeline">
          {$t('filter.feed.forYou')}
        </Option>
      </Select>
      <Select bind:value={settings.defaultSort.sort}>
        {#snippet customLabel()}
          <div class="flex items-center gap-1">
            <Icon src={ChartColumn} size="14" />
            {$t('filter.sort.label')}
          </div>
        {/snippet}

        <Option icon={Flame} value="hot">{$t('filter.sort.hot')}</Option>
        <Option icon={Trophy} value="top">
          {$t('filter.sort.top.label')}
        </Option>
        <Option icon={Star} value="new">{$t('filter.sort.new')}</Option>
      </Select>
      {#if settings.defaultSort.sort === 'top'}
        <Select bind:value={settings.defaultSort.timeframe}>
          {#snippet customLabel()}
            <div class="flex items-center gap-1">
              <Icon src={Clock} size="14" />
              {$t('filter.sort.top.time.label')}
            </div>
          {/snippet}

          {#each TIMEFRAME_OPTIONS as option (option.value)}
            <Option icon={Clock} value={option.value}>
              {$t(option.labelKey)}
            </Option>
          {/each}
        </Select>
      {/if}
      <Select bind:value={settings.defaultSort.comments}>
        {#snippet customLabel()}
          <div class="flex items-center gap-1">
            <Icon src={MessageSquareMore} size="14" />
            {$t('content.comments')}
          </div>
        {/snippet}

        <Option icon={Flame} value="hot">{$t('filter.sort.hot')}</Option>
        <Option icon={Trophy} value="top">
          {$t('filter.sort.top.label')}
        </Option>
        <Option icon={Star} value="new">{$t('filter.sort.new')}</Option>
      </Select>
    </div>
  </Setting>
  <ToggleSetting
    icon={ArrowDownWideNarrow}
    bind:checked={settings.infiniteScroll}
    title={$t('settings.app.infiniteScroll.title')}
    description={$t('settings.app.infiniteScroll.description')}
  />
  <Setting icon={Image}>
    {#snippet title()}
      <span>{$t('settings.app.thumbnailSide.title')}</span>
    {/snippet}
    {#snippet description()}
      <span>
        {$t('settings.app.thumbnailSide.description')}
      </span>
    {/snippet}
    <SegmentedControl
      options={[true, false]}
      optionNames={[
        $t('settings.app.thumbnailSide.left'),
        $t('settings.app.thumbnailSide.right'),
      ]}
      bind:selected={settings.leftAlign}
    />
  </Setting>
  <ToggleSetting
    icon={ArrowRightLeft}
    bind:checked={settings.posts.reverseActions}
    title={$t('settings.app.reverseActions.title')}
    description={$t('settings.app.reverseActions.description')}
  />
  <ToggleSetting
    icon={Table}
    supportedPlatforms={{ desktop: true, tablet: false, mobile: false }}
    bind:checked={settings.newWidth}
    title={$t('settings.app.limitLayoutWidth.title')}
    description={$t('settings.app.limitLayoutWidth.description')}
  />
  <ToggleSetting
    icon={Calendar}
    bind:checked={settings.absoluteDates}
    title={$t('settings.app.absoluteDates.title')}
    description={$t('settings.app.absoluteDates.description')}
  />
  <ToggleSetting
    icon={ArrowUpDown}
    bind:checked={settings.voteRatioBar}
    title={$t('settings.app.voteRatioBar.title')}
    description={$t('settings.app.voteRatioBar.description')}
  />
  <ToggleSetting
    icon={Server}
    bind:checked={settings.showSoftwareLogos}
    title={$t('settings.app.softwareLogos.title')}
    description={$t('settings.app.softwareLogos.description')}
  />
  <ToggleSetting
    icon={Dock}
    supportedPlatforms={{ desktop: false, tablet: false, mobile: true }}
    bind:checked={settings.dock.autoHide}
    title={$t('settings.navigation.autoHide.title')}
    description={$t('settings.navigation.autoHide.description')}
  />
  <ToggleSetting
    icon={ExternalLink}
    bind:checked={settings.openLinksInNewTab}
    title={$t('settings.app.postsInNewTab.title')}
    description={$t('settings.app.postsInNewTab.description')}
  />
  <Setting icon={FileText}>
    {#snippet title()}
      <span>{$t('settings.app.font.title')}</span>
    {/snippet}
    {#snippet description()}
      <span>{$t('settings.app.font.description')}</span>
    {/snippet}
    <Select
      bind:value={settings.font}
      aria-label={$t('settings.app.font.title')}
    >
      <Option value="inter">Inter</Option>
      <Option value="system">System UI</Option>
      <Option value="browser">Browser</Option>
    </Select>
  </Setting>
  <ToggleSetting
    icon={Maximize2}
    bind:checked={settings.expandImages}
    title={$t('settings.app.expandImages.title')}
    description={$t('settings.app.expandImages.description')}
  />
  <ToggleSetting
    icon={Equal}
    bind:checked={settings.posts.deduplicateEmbed}
    title={$t('settings.app.duplicateTitles.title')}
    description={$t('settings.app.duplicateTitles.description')}
  />
  <ToggleSetting
    icon={ExternalLink}
    bind:checked={settings.posts.titleOpensUrl}
    title={$t('settings.app.titleOpensUrl.title')}
    description={$t('settings.app.titleOpensUrl.description')}
  />
  <ToggleSetting
    icon={Tag}
    title={$t('settings.app.titleTags.title')}
    description={$t('settings.app.titleTags.description')}
    bind:checked={settings.parseTags}
  />
</CommonList>
