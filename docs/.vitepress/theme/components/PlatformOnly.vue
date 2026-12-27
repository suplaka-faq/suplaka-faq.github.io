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
  <div v-if="isVisible" class="ss-platform-block">
    <slot />
  </div>
</template>
