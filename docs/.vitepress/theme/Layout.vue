<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, ref } from 'vue'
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
let lockSyncTimer: ReturnType<typeof setTimeout> | undefined
let cleanupHashAlign: (() => void) | undefined

function findHashTarget(rawHash: string): HTMLElement | null {
  if (!rawHash || rawHash === '#') return null
  let id = rawHash.slice(1)
  try {
    id = decodeURIComponent(id)
  } catch {
    // Keep raw id if percent-decoding fails
  }
  return id ? document.getElementById(id) : null
}

function scrollToHash(rawHash: string): boolean {
  const target = findHashTarget(rawHash)
  if (!target) return false
  target.scrollIntoView({ block: 'start', behavior: 'auto' })
  return true
}

function alignInitialHash() {
  const initialHash = window.location.hash
  if (!initialHash || initialHash === '#') return

  let cancelled = false
  const cancel = () => {
    cancelled = true
    teardown()
  }

  const events: Array<keyof WindowEventMap> = ['wheel', 'touchstart', 'pointerdown', 'keydown']
  const onLoad = () => {
    if (!cancelled && window.location.hash === initialHash) {
      scrollToHash(initialHash)
    }
  }

  let timeoutId: ReturnType<typeof setTimeout> | undefined

  const teardown = () => {
    for (const ev of events) {
      window.removeEventListener(ev, cancel)
    }
    window.removeEventListener('load', onLoad)
    if (timeoutId) {
      clearTimeout(timeoutId)
      timeoutId = undefined
    }
  }

  for (const ev of events) {
    window.addEventListener(ev, cancel, { passive: true, once: true })
  }
  if (document.readyState !== 'complete') {
    window.addEventListener('load', onLoad, { once: true })
  }
  timeoutId = setTimeout(teardown, 2500)
  cleanupHashAlign = teardown

  nextTick(() => {
    if (cancelled || window.location.hash !== initialHash) return
    requestAnimationFrame(() => {
      if (cancelled || window.location.hash !== initialHash) return
      scrollToHash(initialHash)
    })
  })

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      if (cancelled || window.location.hash !== initialHash) return
      requestAnimationFrame(() => {
        if (cancelled || window.location.hash !== initialHash) return
        scrollToHash(initialHash)
      })
    })
  }
}

function updateDrawerTop() {
  const localNav = document.querySelector('.VPLocalNav') as HTMLElement | null
  const top = localNav ? Math.max(0, Math.round(localNav.getBoundingClientRect().bottom)) : 0
  document.documentElement.style.setProperty('--ss-drawer-top', `${top}px`)
}

function scheduleScrollLockSync() {
  if (lockSyncTimer) clearTimeout(lockSyncTimer)
  lockSyncTimer = setTimeout(() => {
    const sidebarOpen = !!document.querySelector('.VPSidebar.open')
    const navScreenOpen = !!document.querySelector('.VPNavBarHamburger.active')
    if (sidebarOpen || navScreenOpen) {
      document.body.style.overflow = 'hidden'
    }
  }, 320)
}

let isClosingSibling = false

function closeHeaderMenu() {
  const navBtn = document.querySelector('.VPNavBarHamburger.active') as HTMLElement | null
  if (!navBtn) return false
  navBtn.click()
  return true
}

function closeSidebarDrawer() {
  const sidebar = document.querySelector('.VPSidebar.open')
  if (!sidebar) return false
  const backdrop = document.querySelector('.VPBackdrop') as HTMLElement | null
  backdrop?.click()
  return true
}

function closeOutlineDropdown() {
  const outlineBtn = document.querySelector(
    '.VPLocalNavOutlineDropdown button.open',
  ) as HTMLElement | null
  if (!outlineBtn) return false
  outlineBtn.click()
  return true
}

function handleMutualMenuToggle(event: MouseEvent) {
  if (isClosingSibling) return
  const target = event.target as HTMLElement | null
  if (!target) return

  // Clicking "Разделы" (sidebar toggle)
  if (target.closest('.VPLocalNav .menu')) {
    isClosingSibling = true
    try {
      if (closeHeaderMenu()) {
        scheduleScrollLockSync()
        requestAnimationFrame(updateDrawerTop)
      }
      closeOutlineDropdown()
      updateDrawerTop()
      if (closeSidebarDrawer()) {
        event.preventDefault()
        event.stopPropagation()
      }
    } finally {
      isClosingSibling = false
    }
    return
  }

  // Clicking "На этой странице" (outline dropdown toggle)
  if (target.closest('.VPLocalNavOutlineDropdown button')) {
    isClosingSibling = true
    try {
      closeHeaderMenu()
      closeSidebarDrawer()
    } finally {
      isClosingSibling = false
    }
    return
  }

  // Clicking "три точки" (header nav screen toggle)
  if (target.closest('.VPNavBarHamburger')) {
    isClosingSibling = true
    try {
      if (closeSidebarDrawer()) {
        scheduleScrollLockSync()
      }
      closeOutlineDropdown()
    } finally {
      isClosingSibling = false
    }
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
  alignInitialHash()
  document.addEventListener('click', handleAnchorClick)
  document.addEventListener('click', handleMutualMenuToggle, { capture: true })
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
  document.removeEventListener('click', handleMutualMenuToggle, { capture: true })
  window.removeEventListener('resize', updateDrawerTop)
  window.removeEventListener('scroll', updateDrawerTop)
  sidebarObserver?.disconnect()
  if (lockSyncTimer) clearTimeout(lockSyncTimer)
  cleanupHashAlign?.()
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
  transition: opacity 0.2s ease, transform 0.24s cubic-bezier(0.22, 1, 0.36, 1);
}

.ss-toast-enter-from,
.ss-toast-leave-to {
  opacity: 0;
  transform: translateY(10px) scale(0.96);
}
</style>
