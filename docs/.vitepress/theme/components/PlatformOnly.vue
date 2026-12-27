<script setup lang="ts">
import { computed } from 'vue'
import { usePlatform, type PlatformId } from '../composables/usePlatform'

const props = defineProps<{
  /** Comma-separated platform IDs: 'android', 'ios', 'desktop' */
  os: string
}>()

const { platform } = usePlatform()

const allowed = computed<PlatformId[]>(() =>
  props.os
    .split(',')
    .map((s) => s.trim().toLowerCase() as PlatformId)
    .filter(Boolean),
)

const isVisible = computed(() => allowed.value.includes(platform.value))
</script>

<template>
  <Transition name="ss-platform">
    <div v-if="isVisible" class="ss-platform-block">
      <slot />
    </div>
  </Transition>
</template>

<style scoped>
.ss-platform-enter-active {
  transition: opacity 0.24s ease, transform 0.24s cubic-bezier(0.22, 1, 0.36, 1);
}

.ss-platform-enter-from {
  opacity: 0;
  transform: translateY(5px);
}
</style>
