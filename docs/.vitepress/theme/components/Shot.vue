<script setup lang="ts">
import { computed } from 'vue'
import imageDimensions from 'virtual:image-dimensions'
import { useLightbox } from '../composables/useLightbox'

const SAFE_IMAGE_SRC = /^\/images\/[a-z0-9/_-]+\.webp$/i

const props = defineProps<{
  src: string
  alt: string
  caption?: string
  size?: 'normal' | 'small' | 'narrow'
}>()

const safeSrc = computed(() => (SAFE_IMAGE_SRC.test(props.src) ? props.src : ''))
const dims = computed(() => (safeSrc.value ? imageDimensions[safeSrc.value] : undefined))
const triggerStyle = computed(() => {
  if (!dims.value) return undefined
  const limit = props.size === 'small' ? 420 : props.size === 'narrow' ? 380 : dims.value.width
  const maxWidth = Math.min(dims.value.width, limit)
  return {
    maxWidth: `min(100%, ${maxWidth}px)`,
    aspectRatio: `${dims.value.width} / ${dims.value.height}`,
  }
})

const { openLightbox } = useLightbox()

function handleOpen() {
  if (!safeSrc.value) return
  openLightbox(safeSrc.value, props.alt, props.caption || props.alt)
}
</script>

<template>
  <figure v-if="safeSrc" class="ss-shot" :class="[size ? `is-${size}` : '']">
    <button
      type="button"
      class="ss-shot-trigger"
      :style="triggerStyle"
      :aria-label="`Увеличить изображение: ${alt}`"
      @click="handleOpen"
    >
      <img
        :src="safeSrc"
        :alt="alt"
        :width="dims?.width"
        :height="dims?.height"
        loading="lazy"
        decoding="async"
      />
      <span class="ss-shot-zoom" aria-hidden="true">
        <svg viewBox="0 0 24 24">
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-4.2-4.2M11 8v6M8 11h6" />
        </svg>
      </span>
    </button>
    <figcaption v-if="caption">{{ caption }}</figcaption>
  </figure>
</template>

<style scoped>
.ss-shot {
  margin: 16px 0;
  text-align: center;
}

.ss-shot-trigger {
  position: relative;
  display: block;
  margin: 0 auto;
  width: 100%;
  max-width: 100%;
  padding: 0;
  border: 1px solid var(--vp-c-border);
  border-radius: 14px;
  overflow: hidden;
  background: var(--vp-c-bg-soft);
  cursor: zoom-in;
  transition: border-color 0.2s ease, transform 0.2s ease, box-shadow 0.2s ease;
}

.ss-shot.is-small .ss-shot-trigger {
  max-width: min(100%, 420px);
}

.ss-shot.is-narrow .ss-shot-trigger {
  max-width: min(100%, 380px);
}

.ss-shot-trigger:active {
  transform: scale(0.985);
}

@media (hover: hover) {
  .ss-shot-trigger:hover {
    border-color: var(--ss-accent-ring);
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.28);
  }
}

.ss-shot img {
  display: block;
  width: 100%;
  max-width: 100%;
  height: 100%;
  object-fit: cover;
  margin: 0;
}

.ss-shot-zoom {
  position: absolute;
  right: 10px;
  bottom: 10px;
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 9px;
  background: rgba(13, 15, 18, 0.78);
  color: #f1f4f8;
  opacity: 0;
  transition: opacity 0.18s ease;
  backdrop-filter: blur(4px);
}

@media (hover: none) {
  .ss-shot-zoom {
    opacity: 0.78;
  }
}

.ss-shot-zoom svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

@media (hover: hover) {
  .ss-shot-trigger:hover .ss-shot-zoom {
    opacity: 1;
  }
}

.ss-shot-trigger:focus-visible .ss-shot-zoom {
  opacity: 1;
}

.ss-shot figcaption {
  margin-top: 7px;
  font-size: 12.5px;
  color: var(--vp-c-text-2);
}
</style>
