<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import DefaultTheme from 'vitepress/theme'
import PlatformSwitcher from './components/PlatformSwitcher.vue'
import ArticleToolbar from './components/ArticleToolbar.vue'
import ArticleContribute from './components/ArticleContribute.vue'
import ImageLightbox from './components/ImageLightbox.vue'
import { initPlatform } from './composables/usePlatform'
import { SITE_META } from '../site-meta.mjs'

const { Layout } = DefaultTheme
const toastText = ref('')
let toastTimer: ReturnType<typeof setTimeout> | undefined

function showToast(msg: string) {
  toastText.value = msg
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toastText.value = ''
  }, 1800)
}

async function handleAnchorClick(event: MouseEvent) {
  const target = event.target as HTMLElement | null
  const anchor = target?.closest('a.header-anchor') as HTMLAnchorElement | null
  if (!anchor) return

  const url = new URL(anchor.href, window.location.href).toString()
  try {
    await navigator.clipboard.writeText(url)
    showToast('Ссылка на раздел скопирована')
  } catch {
    // Fallback ignored if clipboard blocked
  }
}

onMounted(() => {
  initPlatform()
  document.addEventListener('click', handleAnchorClick)
})

onUnmounted(() => {
  document.removeEventListener('click', handleAnchorClick)
})
</script>

<template>
  <Layout>
    <template #nav-bar-content-before>
      <div class="ss-nav-extras">
        <span class="ss-nav-badge">{{ SITE_META.badgeText }}</span>
        <PlatformSwitcher compact />
      </div>
    </template>

    <template #doc-before>
      <ArticleToolbar />
    </template>

    <template #doc-footer-before>
      <ArticleContribute />
    </template>

    <template #layout-bottom>
      <ImageLightbox />
      <Transition name="ss-toast">
        <div v-if="toastText" class="ss-toast" role="status" aria-live="polite">
          {{ toastText }}
        </div>
      </Transition>
    </template>
  </Layout>
</template>

<style scoped>
.ss-nav-extras {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-right: 12px;
}

@media (max-width: 1120px) {
  .ss-nav-extras .ss-nav-badge {
    display: none;
  }
}

@media (max-width: 959px) {
  .ss-nav-extras {
    display: none;
  }
}

.ss-toast {
  position: fixed;
  right: 20px;
  bottom: 20px;
  z-index: 9998;
  padding: 10px 16px;
  border-radius: 12px;
  background: var(--ss-cta-bg);
  color: var(--ss-cta-text);
  font-size: 13.5px;
  font-weight: 700;
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.35);
}

.ss-toast-enter-active,
.ss-toast-leave-active {
  transition: opacity 0.18s ease, transform 0.18s ease;
}

.ss-toast-enter-from,
.ss-toast-leave-to {
  opacity: 0;
  transform: translateY(8px);
}
</style>
