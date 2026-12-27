<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import DefaultTheme from 'vitepress/theme'
import PlatformSwitcher from './components/PlatformSwitcher.vue'
import ArticleToolbar from './components/ArticleToolbar.vue'
import ArticleContribute from './components/ArticleContribute.vue'
import ImageLightbox from './components/ImageLightbox.vue'
import { initPlatform } from './composables/usePlatform'

const { Layout } = DefaultTheme
const toastText = ref('')
let toastTimer: ReturnType<typeof setTimeout> | undefined
let sidebarObserver: MutationObserver | undefined

function updateDrawerTop() {
  const localNav = document.querySelector('.VPLocalNav') as HTMLElement | null
  const top = localNav ? Math.max(0, Math.round(localNav.getBoundingClientRect().bottom)) : 0
  document.documentElement.style.setProperty('--ss-drawer-top', `${top}px`)
}

function handleLocalNavToggle(event: MouseEvent) {
  const target = event.target as HTMLElement | null
  if (!target?.closest('.VPLocalNav .menu')) return
  updateDrawerTop()
  const sidebar = document.querySelector('.VPSidebar.open')
  if (sidebar) {
    event.preventDefault()
    event.stopPropagation()
    const backdrop = document.querySelector('.VPBackdrop') as HTMLElement | null
    backdrop?.click()
  }
}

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
  updateDrawerTop()
  document.addEventListener('click', handleAnchorClick)
  document.addEventListener('click', handleLocalNavToggle, { capture: true })
  window.addEventListener('resize', updateDrawerTop, { passive: true })
  window.addEventListener('scroll', updateDrawerTop, { passive: true })

  const sidebar = document.querySelector('.VPSidebar')
  if (sidebar) {
    sidebarObserver = new MutationObserver(updateDrawerTop)
    sidebarObserver.observe(sidebar, { attributes: true, attributeFilter: ['class'] })
  }
})

onUnmounted(() => {
  document.removeEventListener('click', handleAnchorClick)
  document.removeEventListener('click', handleLocalNavToggle, { capture: true })
  window.removeEventListener('resize', updateDrawerTop)
  window.removeEventListener('scroll', updateDrawerTop)
  sidebarObserver?.disconnect()
})
</script>

<template>
  <Layout>
    <template #nav-bar-content-before>
      <div class="ss-nav-extras">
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
  margin-left: 24px;
  margin-right: 0;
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
