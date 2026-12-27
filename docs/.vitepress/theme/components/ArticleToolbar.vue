<script setup lang="ts">
import { computed, ref } from 'vue'
import { usePlatform } from '../composables/usePlatform'
import PlatformSwitcher from './PlatformSwitcher.vue'

const { platform, platforms } = usePlatform()
const copiedMode = ref<'none' | 'clean' | 'os'>('none')
let timer: ReturnType<typeof setTimeout> | undefined

const platformLabel = computed(
  () => platforms.find((p) => p.id === platform.value)?.label ?? platform.value
)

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
      <div
        class="ss-copy-split"
        :class="{ 'is-copied': copiedMode !== 'none' }"
        role="group"
        aria-label="Копирование ссылки на статью"
      >
        <button
          type="button"
          class="ss-copy-part is-main"
          :class="{ 'is-copied': copiedMode === 'clean' }"
          title="Скопировать ссылку на статью (устройство определится автоматически)"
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
          class="ss-copy-part is-os"
          :class="{ 'is-copied': copiedMode === 'os' }"
          :title="`Скопировать ссылку сразу для ${platformLabel}`"
          @click="copyUrl(true)"
        >
          <svg v-if="copiedMode === 'os'" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 13l4 4L19 7" />
          </svg>
          <span>{{ copiedMode === 'os' ? `Для ${platformLabel}` : `для ${platformLabel}` }}</span>
        </button>
      </div>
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

.ss-copy-split {
  display: inline-flex;
  align-items: stretch;
  border-radius: 10px;
  border: 1px solid var(--vp-c-border);
  background: var(--ss-surface);
  overflow: hidden;
  transition: border-color 0.18s ease;
}

.ss-copy-split.is-copied {
  border-color: var(--vp-c-brand-1);
}

@media (hover: hover) {
  .ss-copy-split:hover {
    border-color: color-mix(in srgb, var(--vp-c-brand-1) 65%, var(--vp-c-border));
  }
}

.ss-copy-part {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border: 0;
  background: transparent;
  color: var(--vp-c-text-1);
  font-size: 13px;
  font-weight: 600;
  line-height: 1.35;
  cursor: pointer;
  transition: background-color 0.16s ease, color 0.16s ease;
}

.ss-copy-part.is-os {
  padding: 6px 11px;
  border-left: 1px solid var(--vp-c-divider);
  color: var(--vp-c-text-2);
  font-size: 12.5px;
  font-weight: 500;
}

.ss-copy-part svg {
  width: 15px;
  height: 15px;
  flex-shrink: 0;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

@media (hover: hover) {
  .ss-copy-part:hover {
    background: var(--vp-c-bg-soft);
    color: var(--ss-accent-text);
  }
}

.ss-copy-part:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: -2px;
}

.ss-copy-part.is-copied {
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
