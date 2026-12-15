<script lang="ts">
  import SegmentedControl from '$lib/ui/form/SegmentedControl.svelte'
  import { Button, Label, TextArea } from '$lib/ui/kit'
  import type { TextAreaProps } from '$lib/ui/kit/forms/TextArea.svelte'
  import { tick, type Snippet } from 'svelte'
  import {
    Icon,
    Bold,
    TextQuote,
    Code,
    Heading,
    Italic,
    Link,
    Strikethrough,
    SquareCode,
    EyeOff,
  } from '$lib/ui/kit/icon'
  import type { ClassValue } from 'svelte/elements'
  import { t } from '$lib/app/state/i18n'
  import Markdown from './Markdown.svelte'
  import { insertMarkup, type MarkupKind } from './insert-markup'

  let textArea: HTMLTextAreaElement | undefined = $state()

  /**
   * Apply a toolbar insertion. The caret arithmetic lives in `insertMarkup`;
   * this only moves it from the textarea and back, so the selection the author
   * is left with is the one that module decided on.
   */
  function apply(kind: MarkupKind) {
    if (!textArea) return
    const inserted = insertMarkup(
      textArea.value,
      textArea.selectionStart,
      textArea.selectionEnd,
      kind,
    )
    textArea.value = inserted.value
    value = inserted.value
    textArea.focus()
    textArea.selectionStart = inserted.selectionStart
    textArea.selectionEnd = inserted.selectionEnd
  }

  /**
   * Replaces the text through `edit`, given the caret, and leaves the caret
   * where `edit` puts it. A textarea keeps its caret while a button outside
   * it has focus; in the preview, the caret is the end of the text.
   */
  export function insert(
    edit: (text: string, caret: number) => { text: string; caret: number },
  ) {
    const current = value ?? ''
    const inserted = edit(current, textArea?.selectionEnd ?? current.length)
    value = inserted.text
    if (!textArea) return
    textArea.value = inserted.text
    textArea.focus()
    textArea.selectionStart = inserted.caret
    textArea.selectionEnd = inserted.caret
  }

  // Indexed by the raw KeyboardEvent.key, so the lookup is a plain string and
  // may miss.
  const shortcuts: Record<string, MarkupKind | undefined> = {
    b: 'bold',
    i: 'italic',
    s: 'strikethrough',
    h: 'heading',
    k: 'link',
  }

  async function adjustHeight() {
    await tick()
    if (textArea) {
      textArea.style.height = 'auto' // Reset height to auto to calculate new height
      textArea.style.height = `${textArea.scrollHeight}px` // Set height to the scrollHeight
    }
  }

  function handleKeydown(
    event: KeyboardEvent & {
      currentTarget: EventTarget & HTMLTextAreaElement
    },
  ) {
    if (event.ctrlKey && event.key === 'Enter') {
      event.preventDefault()
      const form = textArea?.closest('form')
      if (form) form.requestSubmit() // Automatically submits the form
    }
  }

  interface Props extends TextAreaProps {
    value?: string
    label?: string | undefined
    previewButton?: boolean
    tools?: boolean
    disabled?: boolean
    rows?: number
    beforePreview?: (input?: string) => string
    /**
     * Replaces the built-in markdown preview. PostForm and CommentForm hand in
     * a snippet that renders the compiled rich text, so the preview shows what
     * every client will render rather than what a markdown parser makes of it.
     */
    preview?: Snippet<[string]>
    previewing?: boolean
    class?: ClassValue
    customLabel?: import('svelte').Snippet
    children?: import('svelte').Snippet
  }

  let {
    value = $bindable(),
    label = undefined,
    previewButton = true,
    tools = true,
    disabled = false,
    required = false,
    rows = 2,
    // should be preprocess instead
    beforePreview = (input) => input ?? '',
    preview,
    previewing = $bindable(false),
    class: clazz = '',
    customLabel,
    children,
    ...rest
  }: Props = $props()

  // Ties the caption to the textarea; a caller's own id wins.
  const generatedId = $props.id()
  let textAreaId = $derived(rest.id ?? generatedId)

  $effect(() => {
    if (!previewing && value) adjustHeight()
  })
</script>

<div>
  {#if label || customLabel}
    <Label
      for={textAreaId}
      class={required
        ? "after:content-['*'] after:text-red-500 after:ml-1"
        : ''}
    >
      {#if label}
        {label}
      {:else if customLabel}
        {@render customLabel?.()}
      {/if}
    </Label>
  {/if}
  <div
    class={[
      'form-field flex flex-col',
      'rounded-2xl overflow-hidden transition-colors shadow-xs',
      label && 'mt-1',
      clazz,
    ]}
  >
    {#if previewing}
      <div class="p-5 overflow-auto text-sm resize-y min-h-48">
        {#if preview}
          {@render preview(value ?? '')}
        {:else}
          <Markdown source={beforePreview(value)} />
        {/if}
      </div>
    {:else}
      {#if tools}
        <!--Toolbar-->
        <div
          class={[
            '*:shrink-0 flex flex-row overflow-auto p-1.5 gap-1.5',
            disabled && 'opacity-60 pointer-events-none',
          ]}
        >
          <Button
            onclick={() => apply('bold')}
            title="Bold"
            size="custom"
            class="w-8 h-8"
            rounding="lg"
          >
            <Icon src={Bold} size="16" />
          </Button>
          <Button
            onclick={() => apply('italic')}
            title="Italic"
            size="custom"
            class="w-8 h-8"
            rounding="lg"
          >
            <Icon src={Italic} size="16" />
          </Button>
          <Button
            onclick={() => apply('link')}
            title="Link"
            size="custom"
            class="w-8 h-8"
            rounding="lg"
          >
            <Icon src={Link} size="16" />
          </Button>
          <Button
            onclick={() => apply('heading')}
            title="Header"
            size="custom"
            class="w-8 h-8"
            rounding="lg"
          >
            <Icon src={Heading} size="16" />
          </Button>
          <Button
            onclick={() => apply('strikethrough')}
            title="Strikethrough"
            size="custom"
            class="w-8 h-8"
            rounding="lg"
          >
            <Icon src={Strikethrough} size="16" />
          </Button>
          <Button
            onclick={() => apply('quote')}
            title="Quote"
            size="custom"
            class="w-8 h-8"
            rounding="lg"
          >
            <Icon src={TextQuote} size="16" />
          </Button>
          <Button
            onclick={() => apply('code')}
            title="Code"
            size="custom"
            class="w-8 h-8"
            rounding="lg"
          >
            <Icon src={Code} size="16" />
          </Button>
          <Button
            onclick={() => apply('codeBlock')}
            title="Code block"
            size="custom"
            class="w-8 h-8"
            rounding="lg"
          >
            <Icon src={SquareCode} size="16" />
          </Button>
          <Button
            onclick={() => apply('spoiler')}
            title="Spoiler"
            size="custom"
            class="w-8 h-8"
            rounding="lg"
          >
            <Icon src={EyeOff} size="16" />
          </Button>
        </div>
      {/if}
      <!--Actual text area-->
      <TextArea
        class="z-0 border-0 rounded-none ring-0! resize-none"
        bind:value
        bind:element={textArea}
        onkeydown={(e) => {
          if (disabled) return
          if (e.ctrlKey || e.metaKey) {
            handleKeydown(e)
            const kind = shortcuts[e.key]
            if (kind) {
              e.preventDefault()
              apply(kind)
            }
          }
        }}
        oninput={adjustHeight}
        {rows}
        {required}
        {...rest}
        id={textAreaId}
      />
    {/if}

    {#if previewButton}
      <div
        class="p-2 flex flex-wrap items-center w-full bg-recessed border-t border-card-border gap-1"
      >
        {#if previewButton}
          <SegmentedControl
            bind:selected={previewing}
            options={[false, true]}
            optionNames={[$t('form.edit'), $t('form.preview')]}
          />
        {/if}
        {@render children?.()}
      </div>
    {/if}
  </div>
</div>
