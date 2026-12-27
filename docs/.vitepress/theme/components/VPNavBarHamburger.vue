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
    :aria-label="active ? 'Закрыть меню' : 'Меню'"
    :aria-expanded="active"
    aria-controls="VPNavScreen"
    @click="$emit('click')"
  >
    <span class="ss-dots-icon" aria-hidden="true">
      <span class="dot dot-1" />
      <span class="dot dot-2" />
      <span class="dot dot-3" />
    </span>
  </button>
</template>

<style scoped>
.VPNavBarHamburger {
  display: flex;
  justify-content: center;
  align-items: center;
  width: 44px;
  height: 44px;
  border-radius: 10px;
  color: var(--vp-c-text-1);
  transition: color 0.2s ease, background-color 0.18s ease, transform 0.12s ease;
}

@media (hover: hover) {
  .VPNavBarHamburger:hover {
    color: var(--vp-c-text-1);
    background: var(--vp-c-default-soft);
  }
}

.VPNavBarHamburger:active {
  transform: scale(0.92);
  background: var(--vp-c-default-soft);
}

@media (min-width: 768px) {
  .VPNavBarHamburger {
    display: none;
  }
}

.ss-dots-icon {
  position: relative;
  width: 20px;
  height: 20px;
  display: block;
}

.dot {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 3.5px;
  height: 3.5px;
  border-radius: 999px;
  background-color: currentColor;
  transform-origin: center;
  transition:
    transform 0.26s cubic-bezier(0.22, 1, 0.36, 1),
    width 0.26s cubic-bezier(0.22, 1, 0.36, 1),
    height 0.26s cubic-bezier(0.22, 1, 0.36, 1),
    opacity 0.18s ease;
}

.dot-1 {
  transform: translate(calc(-50% - 6.5px), -50%);
}

.dot-2 {
  transform: translate(-50%, -50%);
}

.dot-3 {
  transform: translate(calc(-50% + 6.5px), -50%);
}

.VPNavBarHamburger.active .dot-1 {
  width: 17px;
  height: 2px;
  transform: translate(-50%, -50%) rotate(45deg);
}

.VPNavBarHamburger.active .dot-2 {
  opacity: 0;
  transform: translate(-50%, -50%) scale(0.15);
}

.VPNavBarHamburger.active .dot-3 {
  width: 17px;
  height: 2px;
  transform: translate(-50%, -50%) rotate(-45deg);
}
</style>
