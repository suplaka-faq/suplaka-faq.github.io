<script lang="ts" setup>
defineProps<{
  active: boolean
}>()

defineEmits<{
  (e: 'click'): void
}>()
</script>

<template>
  <button
    type="button"
    class="VPNavBarHamburger"
    :class="{ active }"
    aria-label="Меню"
    :aria-expanded="active"
    aria-controls="VPNavScreen"
    @click="$emit('click')"
  >
    <span v-if="!active" class="vpi-more-horizontal icon" aria-hidden="true" />
    <span v-else class="close-icon" aria-hidden="true" />
  </button>
</template>

<style scoped>
.VPNavBarHamburger {
  display: flex;
  justify-content: center;
  align-items: center;
  width: 48px;
  height: 64px;
  color: var(--vp-c-text-1);
  transition: color 0.25s;
}

.VPNavBarHamburger:hover {
  color: var(--vp-c-text-2);
}

@media (min-width: 768px) {
  .VPNavBarHamburger {
    display: none;
  }
}

.icon {
  font-size: 20px;
}

.close-icon {
  position: relative;
  width: 16px;
  height: 16px;
}

.close-icon::before,
.close-icon::after {
  content: '';
  position: absolute;
  top: 7px;
  left: 0;
  width: 16px;
  height: 2px;
  border-radius: 1px;
  background-color: currentColor;
}

.close-icon::before {
  transform: rotate(45deg);
}

.close-icon::after {
  transform: rotate(-45deg);
}
</style>
