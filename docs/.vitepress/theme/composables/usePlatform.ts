import { ref, readonly } from 'vue'

export type PlatformId = 'android' | 'ios' | 'desktop'

export interface PlatformOption {
  id: PlatformId
  label: string
  shortLabel: string
}

export const PLATFORMS: PlatformOption[] = [
  { id: 'android', label: 'Android', shortLabel: 'Android' },
  { id: 'ios', label: 'iOS', shortLabel: 'iOS' },
  { id: 'desktop', label: 'ПК', shortLabel: 'ПК' },
]

const STORAGE_KEY = 'ss_guide_platform_v1'

const currentPlatform = ref<PlatformId>('desktop')
const isAutoDetected = ref(true)
let initialized = false

function parsePlatformValue(raw: string | null): PlatformId | null {
  if (!raw) return null
  const val = raw.trim().toLowerCase()
  if (val === 'ios' || val === 'iphone' || val === 'ipad') return 'ios'
  if (val === 'android') return 'android'
  if (val === 'desktop' || val === 'pc' || val === 'windows' || val === 'macos' || val === 'linux') {
    return 'desktop'
  }
  return null
}

function detectPlatformFromBrowser(): PlatformId {
  if (typeof navigator === 'undefined') return 'desktop'

  const uaDataPlatform = (navigator as Navigator & { userAgentData?: { platform?: string } })
    .userAgentData?.platform
  if (uaDataPlatform) {
    const p = uaDataPlatform.toLowerCase()
    if (p.includes('android')) return 'android'
    if (p.includes('ios')) return 'ios'
  }

  const ua = navigator.userAgent || ''
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios'
  // iPadOS 13+ reports Macintosh in UA but has multi-touch
  if (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1) return 'ios'
  if (/Android/i.test(ua)) return 'android'

  return 'desktop'
}

export function initPlatform(): void {
  if (initialized || typeof window === 'undefined') return
  initialized = true

  const params = new URLSearchParams(window.location.search)
  const fromQuery = parsePlatformValue(params.get('os'))
  if (fromQuery) {
    currentPlatform.value = fromQuery
    isAutoDetected.value = false
    return
  }

  try {
    const saved = parsePlatformValue(window.localStorage.getItem(STORAGE_KEY))
    if (saved) {
      currentPlatform.value = saved
      isAutoDetected.value = false
      return
    }
  } catch {
    // Ignore storage access errors in private mode
  }

  currentPlatform.value = detectPlatformFromBrowser()
  isAutoDetected.value = true
}

export function setPlatform(platform: PlatformId): void {
  currentPlatform.value = platform
  isAutoDetected.value = false
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, platform)
    } catch {
      // Ignore storage access errors
    }
  }
}

export function usePlatform() {
  return {
    platform: readonly(currentPlatform),
    isAutoDetected: readonly(isAutoDetected),
    platforms: PLATFORMS,
    initPlatform,
    setPlatform,
  }
}
