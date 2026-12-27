<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue'
import { useLightbox } from '../composables/useLightbox'

const { state, closeLightbox } = useLightbox()

function onKeyDown(e: KeyboardEvent) {
  if (e.key === 'Escape' && state.value.open) {
    closeLightbox()
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown)
})

onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown)
})
</script>

<template>
  <Transition name="ss-lb">
    <div
      v-if="state.open"
      class="ss-lightbox"
      role="dialog"
      aria-modal="true"
      :aria-label="state.alt || 'Просмотр изображения'"
      @click.self="closeLightbox"
    >
      <button
        type="button"
        class="ss-lb-close"
        aria-label="Закрыть просмотр"
        @click="closeLightbox"
      >
        ✕
      </button>
      <div class="ss-lb-inner" @click.self="closeLightbox">
        <img :src="state.src" :alt="state.alt" class="ss-lb-img" />
        <p v-if="state.caption" class="ss-lb-caption">{{ state.caption }}</p>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.ss-lightbox {
  position: fixed;
  inset: 0;
  z-index: 9999;
  display: grid;
  place-items: center;
  padding: 24px 16px;
  background: rgba(7, 9, 12, 0.88);
  backdrop-filter: blur(6px);
  cursor: zoom-out;
}

.ss-lb-inner {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  max-width: 96vw;
  max-height: 92vh;
}

.ss-lb-img {
  max-width: 94vw;
  max-height: 82vh;
  object-fit: contain;
  border-radius: 14px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.55);
  cursor: default;
}

.ss-lb-caption {
  margin: 0;
  padding: 6px 14px;
  border-radius: 999px;
  background: rgba(21, 24, 29, 0.9);
  border: 1px solid rgba(255, 255, 255, 0.1);
  color: #e5eaf1;
  font-size: 13px;
  text-align: center;
}

.ss-lb-close {
  position: fixed;
  top: max(16px, env(safe-area-inset-top));
  right: max(16px, env(safe-area-inset-right));
  width: 40px;
  height: 40px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  background: rgba(21, 24, 29, 0.85);
  color: #ffffff;
  font-size: 18px;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, transform 0.12s ease;
}

@media (hover: hover) {
  .ss-lb-close:hover {
    background: rgba(82, 158, 244, 0.22);
    border-color: #529ef4;
  }
}

.ss-lb-close:active {
  transform: scale(0.92);
}

.ss-lb-enter-active,
.ss-lb-leave-active {
  transition: opacity 0.2s ease;
}

.ss-lb-enter-active .ss-lb-inner,
.ss-lb-leave-active .ss-lb-inner {
  transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease;
}

.ss-lb-enter-from,
.ss-lb-leave-to {
  opacity: 0;
}

.ss-lb-enter-from .ss-lb-inner,
.ss-lb-leave-to .ss-lb-inner {
  opacity: 0;
  transform: scale(0.95);
}
</style>
