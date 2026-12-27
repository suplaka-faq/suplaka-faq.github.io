<script lang="ts" setup>
import localSearchIndex from '@localSearchIndex'
import {
  computedAsync,
  debouncedWatch,
  onKeyStroke,
  useEventListener,
  useLocalStorage,
  useScrollLock,
  useSessionStorage,
} from '@vueuse/core'
import { useFocusTrap } from '@vueuse/integrations/useFocusTrap'
import Mark from 'mark.js/src/vanilla.js'
import MiniSearch, { type SearchResult } from 'minisearch'
import { dataSymbol, inBrowser, useData, useRouter } from 'vitepress'
import {
  computed,
  createApp,
  markRaw,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
  watchEffect,
  type Ref,
} from 'vue'
import type { ModalTranslations } from 'vitepress/types/local-search'
import { pathToFile } from 'vitepress/dist/client/app/utils'
import { escapeRegExp } from 'vitepress/dist/client/shared'
import { LRUCache } from 'vitepress/dist/client/theme-default/support/lru'
import { createSearchTranslate } from 'vitepress/dist/client/theme-default/support/translation'

const emit = defineEmits<{
  (e: 'close'): void
}>()

const el = shallowRef<HTMLElement>()
const resultsEl = shallowRef<HTMLElement>()
const searchInput = ref<HTMLInputElement>()

/* Visual viewport lock for mobile keyboards & browser chrome */
const vvHeight = ref<number | null>(null)
const vvTop = ref<number>(0)

function syncVisualViewport() {
  if (typeof window === 'undefined' || !window.visualViewport) return
  vvHeight.value = Math.round(window.visualViewport.height)
  vvTop.value = Math.round(window.visualViewport.offsetTop)
}

const modalStyle = computed(() => {
  if (vvHeight.value === null) return undefined
  return {
    '--ss-vvh': `${vvHeight.value}px`,
    '--ss-vvt': `${vvTop.value}px`,
  }
})

/* Search */
const searchIndexData = shallowRef(localSearchIndex)

if (import.meta.hot) {
  import.meta.hot.accept('/@localSearchIndex', (m) => {
    if (m) {
      searchIndexData.value = m.default
    }
  })
}

interface Result {
  title: string
  titles: string[]
  text?: string
}

const vitePressData = useData()
const { activate } = useFocusTrap(el, {
  immediate: false,
  allowOutsideClick: true,
  clickOutsideDeactivates: true,
  escapeDeactivates: true,
  preventScroll: true,
})
const { localeIndex, theme } = vitePressData

const searchIndex = computedAsync(async () =>
  markRaw(
    MiniSearch.loadJSON<Result>(
      (await searchIndexData.value[localeIndex.value]?.())?.default,
      {
        fields: ['title', 'titles', 'text'],
        storeFields: ['title', 'titles'],
        searchOptions: {
          fuzzy: 0.2,
          prefix: true,
          boost: { title: 4, text: 2, titles: 1 },
          ...(theme.value.search?.provider === 'local' &&
            theme.value.search.options?.miniSearch?.searchOptions),
        },
        ...(theme.value.search?.provider === 'local' &&
          theme.value.search.options?.miniSearch?.options),
      },
    ),
  ),
)

const disableQueryPersistence = computed(() => {
  return (
    theme.value.search?.provider === 'local' &&
    theme.value.search.options?.disableQueryPersistence === true
  )
})

const filterText = disableQueryPersistence.value
  ? ref('')
  : useSessionStorage('vitepress:local-search-filter', '')

const showDetailedList = useLocalStorage(
  'vitepress:local-search-detailed-list',
  theme.value.search?.provider === 'local' &&
    theme.value.search.options?.detailedView === true,
)

const disableDetailedView = computed(() => {
  return (
    theme.value.search?.provider === 'local' &&
    (theme.value.search.options?.disableDetailedView === true ||
      theme.value.search.options?.detailedView === false)
  )
})

const buttonText = computed(() => {
  const options = theme.value.search?.options ?? theme.value.algolia
  return (
    options?.locales?.[localeIndex.value]?.translations?.button?.buttonText ||
    options?.translations?.button?.buttonText ||
    'Поиск'
  )
})

watchEffect(() => {
  if (disableDetailedView.value) {
    showDetailedList.value = false
  }
})

const results: Ref<(SearchResult & Result)[]> = shallowRef([])
const enableNoResults = ref(false)

watch(filterText, () => {
  enableNoResults.value = false
})

const mark = computedAsync(async () => {
  if (!resultsEl.value) return
  return markRaw(new Mark(resultsEl.value))
}, null)

const cache = new LRUCache<string, Map<string, string>>(16)

debouncedWatch(
  () => [searchIndex.value, filterText.value, showDetailedList.value] as const,
  async ([index, filterTextValue, showDetailedListValue], old, onCleanup) => {
    if (old?.[0] !== index) {
      cache.clear()
    }

    let canceled = false
    onCleanup(() => {
      canceled = true
    })

    if (!index) return

    results.value = index
      .search(filterTextValue)
      .slice(0, 16) as (SearchResult & Result)[]
    enableNoResults.value = true

    const mods = showDetailedListValue
      ? await Promise.all(results.value.map((r) => fetchExcerpt(r.id)))
      : []
    if (canceled) return

    for (const { id, mod } of mods) {
      const mapId = id.slice(0, id.indexOf('#'))
      let map = cache.get(mapId)
      if (map) continue
      map = new Map()
      cache.set(mapId, map)
      const comp = mod.default ?? mod
      if (comp?.render || comp?.setup) {
        const app = createApp(comp)
        app.config.warnHandler = () => {}
        app.provide(dataSymbol, vitePressData)
        Object.defineProperties(app.config.globalProperties, {
          $frontmatter: {
            get() {
              return vitePressData.frontmatter.value
            },
          },
          $params: {
            get() {
              return vitePressData.page.value.params
            },
          },
        })
        const div = document.createElement('div')
        app.mount(div)
        const headings = div.querySelectorAll('h1, h2, h3, h4, h5, h6')
        headings.forEach((heading) => {
          const href = heading.querySelector('a')?.getAttribute('href')
          const anchor = href?.startsWith('#') && href.slice(1)
          if (!anchor) return
          let html = ''
          let cur: Element | null = heading
          while ((cur = cur.nextElementSibling) && !/^h[1-6]$/i.test(cur.tagName)) {
            html += cur.outerHTML
          }
          map!.set(anchor, html)
        })
        app.unmount()
      }
      if (canceled) return
    }

    const terms = new Set<string>()
    results.value = results.value.map((r) => {
      const [id, anchor] = r.id.split('#')
      const map = cache.get(id)
      const text = map?.get(anchor) ?? ''
      for (const term in r.match) {
        terms.add(term)
      }
      return { ...r, text }
    })

    await nextTick()
    if (canceled) return

    await new Promise((r) => {
      mark.value?.unmark({
        done: () => {
          if (terms.size > 0) {
            mark.value?.markRegExp(formMarkRegex(terms), { done: r })
          } else {
            r(undefined)
          }
        },
      })
    })

    // Scroll only inside the results list — never yank the page/viewport
    if (resultsEl.value) {
      resultsEl.value.scrollTop = 0
    }
    const excerpts = el.value?.querySelectorAll('.result .excerpt') ?? []
    for (const excerpt of excerpts) {
      const firstMark = excerpt.querySelector('mark[data-markjs="true"]') as HTMLElement | null
      if (firstMark && excerpt instanceof HTMLElement) {
        excerpt.scrollTop = Math.max(0, firstMark.offsetTop - excerpt.clientHeight / 2)
      }
    }
  },
  { debounce: 180, immediate: true },
)

async function fetchExcerpt(id: string) {
  const file = pathToFile(id.slice(0, id.indexOf('#')))
  try {
    if (!file) throw new Error(`Cannot find file for id: ${id}`)
    return { id, mod: await import(/*@vite-ignore*/ file) }
  } catch (e) {
    console.error(e)
    return { id, mod: {} }
  }
}

/* Search input focus */
const disableReset = computed(() => filterText.value?.length <= 0)

function focusSearchInput(select = true) {
  if (!searchInput.value) return
  try {
    searchInput.value.focus({ preventScroll: true })
  } catch {
    searchInput.value.focus()
  }
  if (select) searchInput.value.select()
}

function onSearchBarClick(event: PointerEvent) {
  if (event.pointerType === 'mouse') {
    focusSearchInput(false)
  }
}

/* Search keyboard selection */
const selectedIndex = ref(-1)
const disableMouseOver = ref(true)

watch(results, (r) => {
  selectedIndex.value = r.length ? 0 : -1
  scrollToSelectedResult()
})

function scrollToSelectedResult() {
  nextTick(() => {
    const container = resultsEl.value
    const selectedEl = container?.querySelector('.result.selected') as HTMLElement | null
    if (!container || !selectedEl) return
    const itemTop = selectedEl.offsetTop
    const itemBottom = itemTop + selectedEl.offsetHeight
    if (itemTop < container.scrollTop) {
      container.scrollTop = itemTop
    } else if (itemBottom > container.scrollTop + container.clientHeight) {
      container.scrollTop = itemBottom - container.clientHeight
    }
  })
}

onKeyStroke('ArrowUp', (event) => {
  event.preventDefault()
  if (!results.value.length) return
  selectedIndex.value--
  if (selectedIndex.value < 0) {
    selectedIndex.value = results.value.length - 1
  }
  disableMouseOver.value = true
  scrollToSelectedResult()
})

onKeyStroke('ArrowDown', (event) => {
  event.preventDefault()
  if (!results.value.length) return
  selectedIndex.value++
  if (selectedIndex.value >= results.value.length) {
    selectedIndex.value = 0
  }
  disableMouseOver.value = true
  scrollToSelectedResult()
})

const router = useRouter()

onKeyStroke('Enter', (e) => {
  if (e.isComposing) return
  if (e.target instanceof HTMLButtonElement && e.target.type !== 'submit') return

  const selectedPackage = results.value[selectedIndex.value]
  if (e.target instanceof HTMLInputElement && !selectedPackage) {
    e.preventDefault()
    return
  }

  if (selectedPackage) {
    router.go(selectedPackage.id)
    emit('close')
  }
})

onKeyStroke('Escape', () => {
  emit('close')
})

const defaultTranslations: { modal: ModalTranslations } = {
  modal: {
    displayDetails: 'Показать подробности',
    resetButtonTitle: 'Сбросить поиск',
    backButtonTitle: 'Закрыть поиск',
    noResultsText: 'Ничего не найдено по запросу',
    footer: {
      selectText: 'выбрать',
      selectKeyAriaLabel: 'Enter',
      navigateText: 'перейти',
      navigateUpKeyAriaLabel: 'Стрелка вверх',
      navigateDownKeyAriaLabel: 'Стрелка вниз',
      closeText: 'закрыть',
      closeKeyAriaLabel: 'Escape',
    },
  },
}

const translate = createSearchTranslate(defaultTranslations)

// History & scroll lock
const isLocked = useScrollLock(inBrowser ? document.body : null)
let pushedHistory = false

onMounted(() => {
  syncVisualViewport()
  window.visualViewport?.addEventListener('resize', syncVisualViewport)
  window.visualViewport?.addEventListener('scroll', syncVisualViewport)

  window.history.pushState({ ssSearch: true }, '', null)
  pushedHistory = true

  nextTick(() => {
    isLocked.value = true
    focusSearchInput()
    nextTick().then(() => activate())
  })
})

useEventListener('popstate', () => {
  pushedHistory = false
  emit('close')
})

onBeforeUnmount(() => {
  window.visualViewport?.removeEventListener('resize', syncVisualViewport)
  window.visualViewport?.removeEventListener('scroll', syncVisualViewport)
  isLocked.value = false
  if (pushedHistory && window.history.state?.ssSearch) {
    pushedHistory = false
  }
})

function resetSearch() {
  filterText.value = ''
  nextTick().then(() => focusSearchInput(false))
}

function formMarkRegex(terms: Set<string>) {
  return new RegExp(
    [...terms]
      .sort((a, b) => b.length - a.length)
      .map((term) => `(${escapeRegExp(term)})`)
      .join('|'),
    'gi',
  )
}

function onMouseMove(e: MouseEvent) {
  if (!disableMouseOver.value) return
  const target = (e.target as HTMLElement)?.closest<HTMLAnchorElement>('.result')
  const index = Number.parseInt(target?.dataset.index || '')
  if (index >= 0 && index !== selectedIndex.value) {
    selectedIndex.value = index
  }
  disableMouseOver.value = false
}
</script>

<template>
  <div
    ref="el"
    role="dialog"
    aria-modal="true"
    aria-labelledby="localsearch-label"
    class="VPLocalSearchBox"
    :style="modalStyle"
  >
    <div class="backdrop" @click="$emit('close')" />

    <div class="shell">
      <form
        class="search-bar"
        @pointerup="onSearchBarClick($event)"
        @submit.prevent=""
      >
        <label
          :title="buttonText"
          id="localsearch-label"
          for="localsearch-input"
        >
          <span aria-hidden="true" class="vpi-search search-icon local-search-icon" />
        </label>
        <div class="search-actions before">
          <button
            type="button"
            class="back-button"
            :title="translate('modal.backButtonTitle')"
            :aria-label="translate('modal.backButtonTitle')"
            @click="$emit('close')"
          >
            <span class="vpi-arrow-left local-search-icon" aria-hidden="true" />
          </button>
        </div>
        <input
          ref="searchInput"
          v-model="filterText"
          :aria-activedescendant="selectedIndex > -1 ? 'localsearch-item-' + selectedIndex : undefined"
          aria-autocomplete="both"
          :aria-controls="results?.length ? 'localsearch-list' : undefined"
          aria-labelledby="localsearch-label"
          autocapitalize="off"
          autocomplete="off"
          autocorrect="off"
          class="search-input"
          id="localsearch-input"
          enterkeyhint="go"
          maxlength="64"
          :placeholder="buttonText"
          spellcheck="false"
          type="search"
        />
        <div class="search-actions">
          <button
            v-if="!disableDetailedView"
            class="toggle-layout-button"
            type="button"
            :class="{ 'detailed-list': showDetailedList }"
            :title="translate('modal.displayDetails')"
            :aria-label="translate('modal.displayDetails')"
            @click="selectedIndex > -1 && (showDetailedList = !showDetailedList)"
          >
            <span class="vpi-layout-list local-search-icon" aria-hidden="true" />
          </button>

          <button
            class="clear-button"
            type="reset"
            :disabled="disableReset"
            :title="translate('modal.resetButtonTitle')"
            :aria-label="translate('modal.resetButtonTitle')"
            @click="resetSearch"
          >
            <span class="vpi-delete local-search-icon" aria-hidden="true" />
          </button>
        </div>
      </form>

      <ul
        ref="resultsEl"
        :id="results?.length ? 'localsearch-list' : undefined"
        :role="results?.length ? 'listbox' : undefined"
        :aria-labelledby="results?.length ? 'localsearch-label' : undefined"
        class="results"
        @mousemove="onMouseMove"
      >
        <li
          v-for="(p, index) in results"
          :key="p.id"
          :id="'localsearch-item-' + index"
          :aria-selected="selectedIndex === index ? 'true' : 'false'"
          role="option"
        >
          <a
            :href="p.id"
            class="result"
            :class="{ selected: selectedIndex === index }"
            :aria-label="[...p.titles, p.title].join(' > ')"
            @mouseenter="!disableMouseOver && (selectedIndex = index)"
            @focusin="selectedIndex = index"
            @click="$emit('close')"
            :data-index="index"
          >
            <div>
              <div class="titles">
                <span class="title-icon" aria-hidden="true">#</span>
                <span
                  v-for="(t, tIdx) in p.titles"
                  :key="tIdx"
                  class="title"
                >
                  <span class="text" v-html="t" />
                  <span class="vpi-chevron-right local-search-icon" aria-hidden="true" />
                </span>
                <span class="title main" :class="{ 'has-parents': p.titles.length > 0 }">
                  <span class="text" v-html="p.title" />
                </span>
              </div>

              <div v-if="showDetailedList" class="excerpt-wrapper">
                <div v-if="p.text" class="excerpt" inert>
                  <div class="vp-doc" v-html="p.text" />
                </div>
                <div class="excerpt-gradient-bottom" />
                <div class="excerpt-gradient-top" />
              </div>
            </div>
          </a>
        </li>
        <li
          v-if="filterText && !results.length && enableNoResults"
          class="no-results"
        >
          {{ translate('modal.noResultsText') }} «<strong>{{ filterText }}</strong>»
        </li>
      </ul>

      <div class="search-keyboard-shortcuts">
        <span>
          <kbd :aria-label="translate('modal.footer.navigateUpKeyAriaLabel')">
            <span class="vpi-arrow-up navigate-icon" aria-hidden="true" />
          </kbd>
          <kbd :aria-label="translate('modal.footer.navigateDownKeyAriaLabel')">
            <span class="vpi-arrow-down navigate-icon" aria-hidden="true" />
          </kbd>
          {{ translate('modal.footer.navigateText') }}
        </span>
        <span>
          <kbd :aria-label="translate('modal.footer.selectKeyAriaLabel')">
            <span class="vpi-corner-down-left navigate-icon" aria-hidden="true" />
          </kbd>
          {{ translate('modal.footer.selectText') }}
        </span>
        <span>
          <kbd :aria-label="translate('modal.footer.closeKeyAriaLabel')">esc</kbd>
          {{ translate('modal.footer.closeText') }}
        </span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.VPLocalSearchBox {
  position: fixed;
  z-index: 200;
  top: var(--ss-vvt, 0px);
  left: 0;
  right: 0;
  height: var(--ss-vvh, 100dvh);
  display: flex;
  justify-content: center;
  align-items: flex-start;
  overflow: hidden;
  -webkit-tap-highlight-color: transparent;
}

.backdrop {
  position: absolute;
  inset: 0;
  background: rgba(5, 7, 11, 0.62);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}

.shell {
  position: relative;
  z-index: 1;
  padding: 16px;
  margin: min(64px, 8vh) 16px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  background: var(--ss-surface, var(--vp-local-search-bg));
  border: 1px solid var(--vp-c-border);
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.45);
  width: min(100% - 32px, 760px);
  max-height: calc(var(--ss-vvh, 100dvh) - min(64px, 8vh) - 32px);
  border-radius: 18px;
  overflow: hidden;
}

@media (max-width: 767px) {
  .backdrop {
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    background: var(--vp-c-bg);
  }

  .shell {
    margin: 0;
    width: 100%;
    height: 100%;
    max-height: 100%;
    border: 0;
    border-radius: 0;
    box-shadow: none;
    background: var(--vp-c-bg);
    padding:
      max(12px, env(safe-area-inset-top))
      max(14px, env(safe-area-inset-right))
      max(12px, env(safe-area-inset-bottom))
      max(14px, env(safe-area-inset-left));
  }
}

.search-bar {
  flex: none;
  border: 1px solid var(--vp-c-border);
  border-radius: 12px;
  display: flex;
  align-items: center;
  padding: 2px 6px 2px 10px;
  background: var(--vp-c-bg-alt);
  cursor: text;
  transition: border-color 0.18s ease, box-shadow 0.18s ease;
}

@media (max-width: 767px) {
  .search-bar {
    padding: 2px 4px;
  }
}

.search-bar:focus-within {
  border-color: var(--vp-c-brand-1);
  box-shadow: 0 0 0 3px var(--vp-c-brand-soft);
}

.local-search-icon {
  display: block;
  font-size: 18px;
}

.navigate-icon {
  display: block;
  font-size: 14px;
}

.search-icon {
  margin: 8px 6px 8px 4px;
  color: var(--vp-c-text-2);
}

@media (max-width: 767px) {
  .search-icon {
    display: none;
  }
}

.search-input {
  padding: 8px 10px;
  font-size: 16px;
  line-height: 1.4;
  width: 100%;
  min-width: 0;
  color: var(--vp-c-text-1);
  -webkit-appearance: none;
}

.search-input::-webkit-search-cancel-button {
  display: none;
}

@media (max-width: 767px) {
  .search-input {
    padding: 8px 4px;
  }
}

.search-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  flex: none;
}

@media (min-width: 768px) {
  .search-actions.before {
    display: none;
  }
}

.search-actions button {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 9px;
  color: var(--vp-c-text-2);
  transition: color 0.16s ease, background-color 0.16s ease, transform 0.12s ease;
}

@media (hover: hover) {
  .search-actions button:not([disabled]):hover {
    color: var(--vp-c-text-1);
    background: var(--vp-c-default-soft);
  }
}

.search-actions button:not([disabled]):active {
  transform: scale(0.92);
  background: var(--vp-c-default-soft);
}

.search-actions button.toggle-layout-button.detailed-list {
  color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
}

.search-actions button.clear-button:disabled {
  opacity: 0.32;
}

.search-keyboard-shortcuts {
  flex: none;
  font-size: 0.78rem;
  color: var(--vp-c-text-3);
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  line-height: 14px;
  padding: 2px 2px 0;
}

.search-keyboard-shortcuts span {
  display: flex;
  align-items: center;
  gap: 5px;
}

@media (max-width: 767px) {
  .search-keyboard-shortcuts {
    display: none;
  }
}

.search-keyboard-shortcuts kbd {
  background: var(--vp-c-bg-alt);
  border-radius: 6px;
  padding: 3px 6px;
  min-width: 24px;
  display: inline-block;
  text-align: center;
  vertical-align: middle;
  border: 1px solid var(--vp-c-border);
  font-size: 0.75rem;
}

.results {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
}

.result {
  display: flex;
  align-items: center;
  gap: 8px;
  border-radius: 12px;
  line-height: 1.3;
  border: 1.5px solid var(--vp-c-divider);
  background: var(--vp-c-bg-alt);
  outline: none;
  transition: border-color 0.14s ease, background-color 0.14s ease, transform 0.12s ease;
}

.result:active {
  transform: scale(0.99);
}

.result > div {
  padding: 11px 14px;
  width: 100%;
  overflow: hidden;
}

.titles {
  display: block;
  position: relative;
  padding: 1px 0;
  line-height: 1.4;
}

.title {
  display: inline;
  font-size: 14px;
}

.title .local-search-icon {
  display: inline-block;
  vertical-align: -3px;
  font-size: 15px;
  margin: 0 3px;
  opacity: 0.5;
}

.title.main {
  display: inline;
  font-weight: 600;
}

.title.main.has-parents {
  display: block;
  margin-top: 3px;
}

.titles > .title-icon {
  display: inline;
  margin-right: 5px;
  opacity: 0.65;
  font-weight: 600;
  color: var(--vp-c-brand-1);
}

.result.selected {
  background: var(--vp-c-brand-soft);
  border-color: var(--vp-c-brand-1);
}

.excerpt-wrapper {
  position: relative;
}

.excerpt {
  opacity: 0.62;
  pointer-events: none;
  max-height: 128px;
  overflow: hidden;
  position: relative;
  margin-top: 6px;
}

.result.selected .excerpt {
  opacity: 1;
}

.excerpt :deep(*) {
  font-size: 0.8rem !important;
  line-height: 1.35 !important;
}

.titles :deep(mark),
.excerpt :deep(mark) {
  background-color: var(--vp-local-search-highlight-bg);
  color: var(--vp-local-search-highlight-text);
  border-radius: 3px;
  padding: 0 3px;
}

.excerpt :deep(.vp-code-group) .tabs {
  display: none;
}

.excerpt :deep(.vp-code-group) div[class*='language-'] {
  border-radius: 8px !important;
}

.excerpt-gradient-bottom {
  position: absolute;
  bottom: -1px;
  left: 0;
  width: 100%;
  height: 10px;
  background: linear-gradient(transparent, var(--vp-c-bg-alt));
}

.excerpt-gradient-top {
  position: absolute;
  top: -1px;
  left: 0;
  width: 100%;
  height: 10px;
  background: linear-gradient(var(--vp-c-bg-alt), transparent);
}

.result.selected .titles,
.result.selected .title-icon {
  color: var(--ss-accent-text);
}

.no-results {
  font-size: 0.9rem;
  text-align: center;
  color: var(--vp-c-text-2);
  padding: 20px 12px;
}

svg {
  flex: none;
}
</style>
