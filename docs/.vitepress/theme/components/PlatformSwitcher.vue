<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { usePlatform } from '../composables/usePlatform'

defineProps<{
  compact?: boolean
}>()

const { platform, isAutoDetected, platforms, setPlatform } = usePlatform()

const groupRef = ref<HTMLElement | null>(null)
const btnRefs = new Map<string, HTMLButtonElement>()
const thumbX = ref(0)
const thumbW = ref(0)
const thumbMeasured = ref(false)
const thumbAnimated = ref(false)
let resizeObserver: ResizeObserver | undefined

function setBtnRef(id: string, el: unknown) {
  if (el instanceof HTMLButtonElement) {
    btnRefs.set(id, el)
  } else {
    btnRefs.delete(id)
  }
}

function updateThumb(allowAnimate = true) {
  const activeBtn = btnRefs.get(platform.value)
  if (!activeBtn || activeBtn.offsetWidth === 0) {
    return
  }
  thumbX.value = activeBtn.offsetLeft
  thumbW.value = activeBtn.offsetWidth
  if (!thumbMeasured.value) {
    thumbMeasured.value = true
    requestAnimationFrame(() => {
      thumbAnimated.value = true
    })
  } else if (allowAnimate) {
    thumbAnimated.value = true
  }
}

watch(platform, () => {
  nextTick(() => updateThumb(true))
})

onMounted(() => {
  nextTick(() => updateThumb(false))
  if (typeof ResizeObserver !== 'undefined' && groupRef.value) {
    resizeObserver = new ResizeObserver(() => updateThumb(false))
    resizeObserver.observe(groupRef.value)
  }
  document.fonts?.ready?.then(() => updateThumb(false))
})

onUnmounted(() => {
  resizeObserver?.disconnect()
})
</script>

<template>
  <div
    ref="groupRef"
    class="ss-os-switch"
    :class="{
      'is-compact': compact,
      'has-thumb': thumbMeasured,
      'is-animated': thumbAnimated,
    }"
    role="group"
    aria-label="Выбор операционной системы"
  >
    <span
      class="ss-os-thumb"
      aria-hidden="true"
      :style="
        thumbMeasured
          ? { transform: `translateX(${thumbX}px)`, width: `${thumbW}px` }
          : undefined
      "
    />
    <button
      v-for="item in platforms"
      :key="item.id"
      :ref="(el) => setBtnRef(item.id, el)"
      type="button"
      class="ss-os-btn"
      :class="{ 'is-active': platform === item.id }"
      :aria-pressed="platform === item.id"
      :title="
        platform === item.id && isAutoDetected
          ? `${item.label} (определено автоматически)`
          : `Показать инструкции для ${item.label}`
      "
      @click="setPlatform(item.id)"
    >
      {{ item.shortLabel }}
    </button>
  </div>
</template>

<style scoped>
.ss-os-switch {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 3px;
  border-radius: 999px;
  background: var(--ss-surface);
  border: 1px solid var(--vp-c-border);
  isolation: isolate;
}

.ss-os-thumb {
  position: absolute;
  top: 3px;
  bottom: 3px;
  left: 0;
  border-radius: 999px;
  background: var(--ss-cta-bg);
  box-shadow: 0 2px 8px color-mix(in srgb, var(--ss-cta-bg) 35%, transparent);
  opacity: 0;
  pointer-events: none;
  z-index: 0;
  will-change: transform, width;
}

.ss-os-switch.has-thumb .ss-os-thumb {
  opacity: 1;
}

.ss-os-switch.is-animated .ss-os-thumb {
  transition:
    transform 0.28s cubic-bezier(0.22, 1, 0.36, 1),
    width 0.28s cubic-bezier(0.22, 1, 0.36, 1);
}

.ss-os-btn {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 12px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--vp-c-text-2);
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.2;
  cursor: pointer;
  white-space: nowrap;
  user-select: none;
  transition: color 0.2s ease, transform 0.14s ease;
}

.is-compact .ss-os-btn {
  padding: 4px 10px;
  font-size: 12px;
}

@media (hover: hover) {
  .ss-os-btn:hover {
    color: var(--vp-c-text-1);
  }
}

.ss-os-btn:active {
  transform: scale(0.95);
}

.ss-os-btn.is-active {
  color: var(--ss-cta-text);
}

.ss-os-switch:not(.has-thumb) .ss-os-btn.is-active {
  background: var(--ss-cta-bg);
}
</style>
