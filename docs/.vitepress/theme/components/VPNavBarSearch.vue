<script lang="ts" setup>
import { onKeyStroke } from '@vueuse/core'
import { computed, defineAsyncComponent, ref } from 'vue'
import { useData } from 'vitepress'

const VPLocalSearchBox = defineAsyncComponent(
  () => import('./VPLocalSearchBox.vue'),
)

const { theme } = useData()

const buttonText = computed(
  () => theme.value.search?.options?.translations?.button?.buttonText || 'Поиск',
)
const buttonAriaLabel = computed(
  () => theme.value.search?.options?.translations?.button?.buttonAriaLabel || 'Поиск',
)

const showSearch = ref(false)

function openSearch() {
  // Close any open mobile drawer or header menu before opening search
  if (typeof document !== 'undefined') {
    const sidebarOpen = document.querySelector('.VPSidebar.open')
    if (sidebarOpen) {
      ;(document.querySelector('.VPBackdrop') as HTMLElement | null)?.click()
    }
    const hamburgerActive = document.querySelector('.VPNavBarHamburger.active') as HTMLElement | null
    if (hamburgerActive) {
      hamburgerActive.click()
    }
  }
  showSearch.value = true
}

function isEditingContent(event: KeyboardEvent): boolean {
  const element = event.target as HTMLElement | null
  if (!element) return false
  const tagName = element.tagName
  return (
    element.isContentEditable ||
    tagName === 'INPUT' ||
    tagName === 'SELECT' ||
    tagName === 'TEXTAREA'
  )
}

onKeyStroke('/', (event) => {
  if (!isEditingContent(event)) {
    event.preventDefault()
    openSearch()
  }
})
</script>

<template>
  <div class="VPNavBarSearch">
    <Teleport to="body">
      <Transition name="ss-search">
        <VPLocalSearchBox v-if="showSearch" @close="showSearch = false" />
      </Transition>
    </Teleport>

    <div id="local-search">
      <button
        type="button"
        class="DocSearch DocSearch-Button"
        :aria-label="buttonAriaLabel"
        @click="openSearch"
      >
        <span class="DocSearch-Button-Container">
          <span class="vp-icon DocSearch-Search-Icon"></span>
          <span class="DocSearch-Button-Placeholder">{{ buttonText }}</span>
        </span>
      </button>
    </div>
  </div>
</template>

<style>
.VPNavBarSearch {
  display: flex;
  align-items: center;
}

@media (min-width: 768px) {
  .VPNavBarSearch {
    flex-grow: 1;
    padding-left: 24px;
  }
}

@media (min-width: 960px) {
  .VPNavBarSearch {
    padding-left: 32px;
  }
}

.DocSearch-Button {
  display: flex;
  justify-content: center;
  align-items: center;
  margin: 0;
  padding: 0;
  width: 44px;
  height: 44px;
  border-radius: 10px;
  background: transparent;
  transition: border-color 0.2s ease, background-color 0.18s ease, transform 0.12s ease;
}

.DocSearch-Button:active {
  transform: scale(0.94);
  background: var(--vp-c-default-soft);
}

@media (hover: hover) {
  .DocSearch-Button:hover {
    background: var(--vp-c-default-soft);
  }
}

.DocSearch-Button:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}

.DocSearch-Button:focus:not(:focus-visible) {
  outline: none !important;
}

@media (min-width: 768px) {
  .DocSearch-Button {
    justify-content: flex-start;
    border: 1px solid transparent;
    border-radius: 10px;
    padding: 0 14px 0 12px;
    width: 100%;
    height: 40px;
    background-color: var(--vp-c-bg-alt);
  }

  .DocSearch-Button:active {
    background-color: var(--vp-c-bg-alt);
  }
}

@media (min-width: 768px) and (hover: hover) {
  .DocSearch-Button:hover {
    border-color: var(--vp-c-brand-1);
    background: var(--vp-c-bg-alt);
  }
}

.DocSearch-Button .DocSearch-Button-Container {
  display: flex;
  align-items: center;
}

.DocSearch-Button .DocSearch-Search-Icon {
  position: relative;
  width: 17px;
  height: 17px;
  color: var(--vp-c-text-1);
  fill: currentColor;
  transition: color 0.2s ease;
}

@media (min-width: 768px) {
  .DocSearch-Button .DocSearch-Search-Icon {
    top: 1px;
    margin-right: 8px;
    width: 14px;
    height: 14px;
    color: var(--vp-c-text-2);
  }
}

.DocSearch-Button .DocSearch-Button-Placeholder {
  display: none;
  margin-top: 2px;
  padding: 0;
  font-size: 13px;
  font-weight: 500;
  color: var(--vp-c-text-2);
  transition: color 0.2s ease;
}

@media (hover: hover) {
  .DocSearch-Button:hover .DocSearch-Button-Placeholder {
    color: var(--vp-c-text-1);
  }
}

@media (min-width: 768px) {
  .DocSearch-Button .DocSearch-Button-Placeholder {
    display: inline-block;
  }
}

.DocSearch-Search-Icon {
  --icon: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' stroke-width='1.6' viewBox='0 0 20 20'%3E%3Cpath fill='none' stroke='currentColor' stroke-linecap='round' stroke-linejoin='round' d='m14.386 14.386 4.088 4.088-4.088-4.088A7.533 7.533 0 1 1 3.733 3.733a7.533 7.533 0 0 1 10.653 10.653z'/%3E%3C/svg%3E");
}

/* Search modal enter/leave transition */
.ss-search-enter-active,
.ss-search-leave-active {
  transition: opacity 0.2s ease;
}

.ss-search-enter-active .shell,
.ss-search-leave-active .shell {
  transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease;
}

.ss-search-enter-from,
.ss-search-leave-to {
  opacity: 0;
}

.ss-search-enter-from .shell,
.ss-search-leave-to .shell {
  opacity: 0;
  transform: translateY(-10px) scale(0.98);
}

@media (max-width: 767px) {
  .ss-search-enter-from .shell,
  .ss-search-leave-to .shell {
    transform: translateY(14px);
  }
}
</style>
