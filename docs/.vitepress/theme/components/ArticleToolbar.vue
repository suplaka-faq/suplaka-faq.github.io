<script setup lang="ts">
import { ref } from 'vue'
import { usePlatform } from '../composables/usePlatform'
import PlatformSwitcher from './PlatformSwitcher.vue'

const { platform } = usePlatform()
const copiedMode = ref<'none' | 'clean' | 'os'>('none')
let timer: ReturnType<typeof setTimeout> | undefined

async function copyUrl(includeOs: boolean) {
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  url.hash = ''
  if (includeOs) {
    url.searchParams.set('os', platform.value)
  } else {
    url.searchParams.delete('os')
  }

  try {
    await navigator.clipboard.writeText(url.toString())
  } catch {
    const input = document.createElement('textarea')
    input.value = url.toString()
    input.style.position = 'fixed'
    input.style.opacity = '0'
    document.body.appendChild(input)
    input.select()
    document.execCommand('copy')
    document.body.removeChild(input)
  }

  copiedMode.value = includeOs ? 'os' : 'clean'
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => {
    copiedMode.value = 'none'
  }, 1800)
}
</script>

<template>
  <div class="ss-doc-toolbar">
    <div class="ss-toolbar-left">
      <button
        type="button"
        class="ss-copy-btn"
        :class="{ 'is-copied': copiedMode === 'clean' }"
        @click="copyUrl(false)"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            v-if="copiedMode === 'clean'"
            d="M5 13l4 4L19 7"
          />
          <path
            v-else
            d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"
          />
        </svg>
        <span>{{ copiedMode === 'clean' ? 'Ссылка скопирована' : 'Скопировать ссылку' }}</span>
      </button>

      <button
        type="button"
        class="ss-copy-btn is-subtle"
        :class="{ 'is-copied': copiedMode === 'os' }"
        :title="`Скопировать ссылку сразу с выбранной платформой (?os=${platform})`"
        @click="copyUrl(true)"
      >
        <span>{{ copiedMode === 'os' ? 'Скопировано ✓' : `+ ?os=${platform}` }}</span>
      </button>
    </div>

    <div class="ss-toolbar-os-mobile">
      <PlatformSwitcher compact />
    </div>
  </div>
</template>

<style scoped>
.ss-doc-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 18px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--vp-c-divider);
}

.ss-toolbar-left {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.ss-copy-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 10px;
  border: 1px solid var(--vp-c-border);
  background: var(--ss-surface);
  color: var(--vp-c-text-1);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.18s ease, background-color 0.18s ease, color 0.18s ease, transform 0.12s ease;
}

.ss-copy-btn:active {
  transform: scale(0.96);
}

.ss-copy-btn svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

@media (hover: hover) {
  .ss-copy-btn:hover {
    border-color: var(--vp-c-brand-1);
    color: var(--ss-accent-text);
  }
}

.ss-copy-btn.is-subtle {
  color: var(--vp-c-text-2);
  font-size: 12.5px;
}

.ss-copy-btn.is-copied {
  border-color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
  color: var(--ss-accent-text);
}

.ss-toolbar-os-mobile {
  display: none;
}

@media (max-width: 959px) {
  .ss-toolbar-os-mobile {
    display: block;
  }
}
</style>
