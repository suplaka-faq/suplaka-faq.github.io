import { ref, readonly } from 'vue'

interface LightboxState {
  open: boolean
  src: string
  alt: string
  caption: string
}

const state = ref<LightboxState>({
  open: false,
  src: '',
  alt: '',
  caption: '',
})

export function openLightbox(src: string, alt = '', caption = ''): void {
  state.value = { open: true, src, alt, caption }
}

export function closeLightbox(): void {
  state.value = { ...state.value, open: false }
}

export function useLightbox() {
  return {
    state: readonly(state),
    openLightbox,
    closeLightbox,
  }
}
