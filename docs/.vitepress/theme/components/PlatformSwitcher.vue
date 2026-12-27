<script setup lang="ts">
import { usePlatform } from '../composables/usePlatform'

defineProps<{
  compact?: boolean
}>()

const { platform, isAutoDetected, platforms, setPlatform } = usePlatform()
</script>

<template>
  <div
    class="ss-os-switch"
    :class="{ 'is-compact': compact }"
    role="group"
    aria-label="Выбор операционной системы"
  >
    <button
      v-for="item in platforms"
      :key="item.id"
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
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 3px;
  border-radius: 999px;
  background: var(--ss-surface);
  border: 1px solid var(--vp-c-border);
}

.ss-os-btn {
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
  transition: background-color 0.18s ease, color 0.18s ease;
}

.is-compact .ss-os-btn {
  padding: 4px 10px;
  font-size: 12px;
}

.ss-os-btn:hover {
  color: var(--vp-c-text-1);
}

.ss-os-btn.is-active {
  background: var(--ss-cta-bg);
  color: var(--ss-cta-text);
  font-weight: 700;
}

.ss-auto-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentColor;
  opacity: 0.7;
}
</style>
