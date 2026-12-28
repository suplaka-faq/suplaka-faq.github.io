<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
// @ts-expect-error virtual module provided by Vite plugin in config.mts
import editorData from 'virtual:editor-data'
import {
  ALLOWED_CATEGORIES,
  formatIssuesForGpt,
  validateArticle,
  type DomainAllowlist,
} from '../editor/validator'
import {
  moveBlockInBody,
  parseArticleBlocks,
  removeBlockFromBody,
  type PreviewOs,
} from '../editor/markdownPreview'
import {
  buildCatalogHintText,
  buildGitHubWebSubmitUrl,
  buildMarkdownFile,
  convertImageToWebp,
  createPullRequestWithToken,
  downloadBinaryFile,
  downloadTextFile,
  fetchPullRequestForPreview,
  parseGptPaste,
  parsePrNumber,
  pickLocalProjectDir,
  saveChangesLocally,
  transliterateSlug,
  type CatalogData,
  type FsDirHandle,
  type LoadedPrPreview,
  type PendingImage,
} from '../editor/storage'

interface EditorArticle {
  slug: string
  title: string
  ogTitle: string
  description: string
  ogCategory: string
  body: string
}

const TOKEN_STORAGE_KEY = 'ss-editor-gh-token'
const GUIDE_DISMISSED_KEY = 'ss-editor-guide-dismissed'
const MAX_UNDO_STEPS = 30

const ICON_OPTIONS = [
  { value: 'speed', label: 'Скорость' },
  { value: 'ping', label: 'Пинг' },
  { value: 'code', label: 'Код' },
  { value: 'route', label: 'Маршрут' },
  { value: 'grid', label: 'Сетка' },
  { value: 'download', label: 'Загрузка' },
  { value: 'shield', label: 'Щит' },
  { value: 'radar', label: 'Радар' },
  { value: 'help', label: 'Вопрос' },
  { value: 'chat', label: 'Чат' },
  { value: 'info', label: 'Инфо' },
  { value: 'book', label: 'Книга' },
  { value: 'wrench', label: 'Ключ' },
  { value: 'globe', label: 'Сеть' },
  { value: 'zap', label: 'Молния' },
] as const

const BLOCK_INSERT_OPTIONS = [
  {
    kind: 'heading' as const,
    title: 'Заголовок раздела',
    desc: '## Новый раздел с якорем для ссылки',
  },
  {
    kind: 'cards' as const,
    title: 'Две карточки рядом',
    desc: 'Наглядное сравнение двух вариантов',
  },
  {
    kind: 'warning' as const,
    title: 'Блок «Важно»',
    desc: 'Выделенная рамка с предупреждением',
  },
  {
    kind: 'diagram' as const,
    title: 'Схема маршрута',
    desc: 'Цепочка узлов со стрелками',
  },
  {
    kind: 'platform' as const,
    title: 'Текст для конкретной ОС',
    desc: 'Показывается только на Android, iOS или ПК',
  },
] as const

const allArticles: EditorArticle[] = editorData.articles || []
const initialCatalog: CatalogData = editorData.catalog
const allowlist: DomainAllowlist = editorData.allowlist || { allowedPrefixes: [], exactUrls: [] }
const existingImages: Record<string, string[]> = editorData.existingImages || {}
const gptPromptText: string = editorData.gptPrompt || ''
const repoUrl: string = editorData.repoUrl || ''
const repoBranch: string = editorData.repoBranch || 'main'

// Editor state
const selectedKey = ref<string>(allArticles[0]?.slug || '__new__')
const isNewArticle = computed(() => selectedKey.value === '__new__')
const slug = ref('')
const slugTouched = ref(false)
const title = ref('')
const ogTitle = ref('')
const description = ref('')
const ogCategory = ref<string>('Справка')
const body = ref('')
const originalBody = ref('')
const undoStack = ref<string[]>([])

// Catalog placement state
const catalogGroupIndex = ref(0)
const catalogTitle = ref('')
const catalogDescription = ref('')
const catalogIcon = ref('info')
const isCtaArticle = computed(() => !isNewArticle.value && slug.value.trim() === initialCatalog.cta.slug)

// UI state
const metaOpen = ref(false)
const activeMobileTab = ref<'edit' | 'preview'>('edit')
const previewOs = ref<PreviewOs>('android')
const issuesOpen = ref(false)
const gptMenuOpen = ref(false)
const insertMenuOpen = ref(false)
const isDraggingFile = ref(false)
const isConvertingImage = ref(false)
const isSaving = ref(false)
const isLocalhost = ref(false)
const ghWebOpened = ref(false)
const ghWebPrefilled = ref(false)
const guideOpen = ref(true)
const activePr = ref<LoadedPrPreview | null>(null)
const activePrArticleIndex = ref(0)
const prCompareMode = ref<'after' | 'before'>('after')
const prInput = ref('')
const isLoadingPr = ref(false)
let suppressKeyWatch = false
const toastText = ref('')
const statusBanner = ref<{ kind: 'ok' | 'err'; text: string; url?: string } | null>(null)
let toastTimer: ReturnType<typeof setTimeout> | undefined

// Modals
const promptModalOpen = ref(false)
const pasteModalOpen = ref(false)
const connectModalOpen = ref(false)
const pasteBuffer = ref('')
const tokenDraft = ref('')

// Connections & images
const localDirHandle = ref<FsDirHandle | null>(null)
const localDirName = ref('')
const savedToken = ref('')
const pendingImages = ref<PendingImage[]>([])

const textareaRef = ref<HTMLTextAreaElement | null>(null)
const fileInputRef = ref<HTMLInputElement | null>(null)
const mdFileInputRef = ref<HTMLInputElement | null>(null)
const gptMenuRef = ref<HTMLElement | null>(null)
const insertMenuRef = ref<HTMLElement | null>(null)

function showToast(msg: string) {
  toastText.value = msg
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toastText.value = ''
  }, 2400)
}

function pushUndoSnapshot(snapshot = body.value) {
  const stack = undoStack.value
  if (stack.length > 0 && stack[stack.length - 1] === snapshot) return
  stack.push(snapshot)
  if (stack.length > MAX_UNDO_STEPS) {
    stack.splice(0, stack.length - MAX_UNDO_STEPS)
  }
}

function handleUndo() {
  if (undoStack.value.length === 0) return
  const prev = undoStack.value.pop()
  if (prev !== undefined) {
    body.value = prev
    showToast('Последнее изменение отменено')
  }
}

function handleResetBody() {
  if (body.value === originalBody.value) return
  pushUndoSnapshot()
  body.value = originalBody.value
  showToast('Текст сброшен к исходному (можно отменить)')
}

function closeAllMenus() {
  gptMenuOpen.value = false
  insertMenuOpen.value = false
}

function onDocumentClick(e: MouseEvent) {
  const target = e.target as Node | null
  if (!target) return
  if (gptMenuOpen.value && gptMenuRef.value && !gptMenuRef.value.contains(target)) {
    gptMenuOpen.value = false
  }
  if (insertMenuOpen.value && insertMenuRef.value && !insertMenuRef.value.contains(target)) {
    insertMenuOpen.value = false
  }
}

function onDocumentKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    closeAllMenus()
    promptModalOpen.value = false
    pasteModalOpen.value = false
    connectModalOpen.value = false
  }
}

function revokeAllPendingImages(forceAll = false) {
  const prUrls = !forceAll && activePr.value
    ? new Set(activePr.value.images.map((i) => i.previewUrl))
    : new Set<string>()
  for (const img of pendingImages.value) {
    if (!prUrls.has(img.previewUrl)) {
      URL.revokeObjectURL(img.previewUrl)
    }
  }
  if (forceAll && activePr.value) {
    for (const img of activePr.value.images) {
      URL.revokeObjectURL(img.previewUrl)
    }
  }
  pendingImages.value = []
}

function findCatalogLocation(articleSlug: string, sourceCatalog: CatalogData = initialCatalog) {
  for (let gi = 0; gi < sourceCatalog.groups.length; gi++) {
    const group = sourceCatalog.groups[gi]
    const item = group.items.find((it) => it.slug === articleSlug)
    if (item) {
      return { groupIndex: gi, item }
    }
  }
  return null
}

function syncCategoryFromGroup() {
  const grp = initialCatalog.groups[catalogGroupIndex.value]
  if (grp?.title) ogCategory.value = grp.title
}

function loadArticleByKey(key: string) {
  statusBanner.value = null
  issuesOpen.value = false
  ghWebOpened.value = false
  ghWebPrefilled.value = false
  closeAllMenus()
  undoStack.value = []
  revokeAllPendingImages()

  if (key === '__new__') {
    slug.value = ''
    slugTouched.value = false
    title.value = ''
    ogTitle.value = ''
    description.value = ''
    const starter =
      '# Заголовок статьи\n\nКороткий главный ответ в 1–2 предложения.\n\n## Раздел {#section}\n\n- **Тезис.** Короткое пояснение.\n'
    body.value = starter
    originalBody.value = starter
    catalogGroupIndex.value = Math.min(2, Math.max(0, initialCatalog.groups.length - 1))
    syncCategoryFromGroup()
    catalogTitle.value = ''
    catalogDescription.value = ''
    catalogIcon.value = 'info'
    metaOpen.value = true
    return
  }

  const art = allArticles.find((a) => a.slug === key)
  if (!art) return
  slug.value = art.slug
  slugTouched.value = true
  title.value = art.title
  ogTitle.value = art.ogTitle
  description.value = art.description
  ogCategory.value = art.ogCategory || 'Справка'
  body.value = art.body
  originalBody.value = art.body
  metaOpen.value = false

  const loc = findCatalogLocation(art.slug)
  if (loc) {
    catalogGroupIndex.value = loc.groupIndex
    catalogTitle.value = loc.item.title
    catalogDescription.value = loc.item.description
    catalogIcon.value = loc.item.icon || 'info'
  } else {
    catalogGroupIndex.value = 0
    catalogTitle.value = ''
    catalogDescription.value = ''
    catalogIcon.value = 'info'
  }
}

watch(selectedKey, (nextKey) => {
  if (suppressKeyWatch) {
    suppressKeyWatch = false
    return
  }
  if (activePr.value) {
    revokeAllPendingImages(true)
    activePr.value = null
    prCompareMode.value = 'after'
  }
  loadArticleByKey(nextKey)
})

watch(title, (val) => {
  if (isNewArticle.value && !slugTouched.value) {
    slug.value = transliterateSlug(val)
  }
})

function applyPrArticle(index: number) {
  const pr = activePr.value
  if (!pr || !pr.articles[index]) return
  activePrArticleIndex.value = index
  prCompareMode.value = 'after'
  undoStack.value = []
  issuesOpen.value = false
  closeAllMenus()

  const art = pr.articles[index]
  const parsed = art.parsed
  const existing = allArticles.find((a) => a.slug === art.slug)

  if (existing && selectedKey.value !== existing.slug) {
    suppressKeyWatch = true
    selectedKey.value = existing.slug
  } else if (!existing && selectedKey.value !== '__new__') {
    suppressKeyWatch = true
    selectedKey.value = '__new__'
  }

  slug.value = art.slug
  slugTouched.value = true
  title.value = parsed.title || existing?.title || art.slug
  ogTitle.value = parsed.ogTitle || existing?.ogTitle || ''
  description.value = parsed.description || existing?.description || ''
  ogCategory.value =
    parsed.ogCategory && (ALLOWED_CATEGORIES as readonly string[]).includes(parsed.ogCategory)
      ? parsed.ogCategory
      : existing?.ogCategory || 'Справка'
  body.value = parsed.body
  originalBody.value = parsed.body
  metaOpen.value = false

  const catSource = pr.catalogData || initialCatalog
  const loc = findCatalogLocation(art.slug, catSource)
  if (loc) {
    catalogGroupIndex.value = Math.min(loc.groupIndex, Math.max(0, initialCatalog.groups.length - 1))
    catalogTitle.value = loc.item.title
    catalogDescription.value = loc.item.description
    catalogIcon.value = loc.item.icon || 'info'
  }

  pendingImages.value = pr.images.filter((img) => img.webPath.startsWith(`/images/${art.slug}/`))
}

async function loadPrPreview(prNumber: number) {
  if (isLoadingPr.value) return
  isLoadingPr.value = true
  statusBanner.value = null
  try {
    const loaded = await fetchPullRequestForPreview({
      repoUrl,
      prNumber,
      token: savedToken.value || undefined,
    })
    revokeAllPendingImages(true)
    activePr.value = loaded
    prInput.value = String(prNumber)
    applyPrArticle(0)
    connectModalOpen.value = false
    if (window.innerWidth <= 1024) {
      activeMobileTab.value = 'preview'
    }
    const extra = loaded.images.length ? `, картинок: ${loaded.images.length}` : ''
    statusBanner.value = {
      kind: 'ok',
      text: `Загружен PR #${loaded.number}: «${loaded.title}» (${loaded.articles.length} ст.${extra}).`,
      url: loaded.htmlUrl,
    }
    showToast(`PR #${loaded.number} открыт в превью`)
  } catch (err) {
    statusBanner.value = {
      kind: 'err',
      text: (err as Error).message || 'Не удалось загрузить PR.',
    }
  } finally {
    isLoadingPr.value = false
  }
}

async function handleOpenPrFromInput() {
  const num = parsePrNumber(prInput.value)
  if (!num) {
    statusBanner.value = {
      kind: 'err',
      text: 'Укажите номер PR (например, 12) или полную ссылку на Pull Request.',
    }
    return
  }
  await loadPrPreview(num)
}

function exitPrPreview() {
  revokeAllPendingImages(true)
  activePr.value = null
  prCompareMode.value = 'after'
  prInput.value = ''
  try {
    const url = new URL(window.location.href)
    if (url.searchParams.has('pr')) {
      url.searchParams.delete('pr')
      window.history.replaceState({}, '', url.pathname + (url.search || ''))
    }
  } catch {
    // Ignore history API errors
  }
  loadArticleByKey(selectedKey.value)
  showToast('Вы вышли из просмотра PR')
}

async function loadMarkdownFile(file: File) {
  try {
    const text = await file.text()
    const parsed = parseGptPaste(text)
    if (activePr.value) {
      revokeAllPendingImages(true)
      activePr.value = null
      prCompareMode.value = 'after'
    }
    pushUndoSnapshot()
    if (parsed.title) title.value = parsed.title
    if (parsed.ogTitle) ogTitle.value = parsed.ogTitle
    if (parsed.description) description.value = parsed.description
    if (parsed.ogCategory && (ALLOWED_CATEGORIES as readonly string[]).includes(parsed.ogCategory)) {
      ogCategory.value = parsed.ogCategory
      if (isNewArticle.value) {
        const grpIdx = initialCatalog.groups.findIndex((g) => g.title === parsed.ogCategory)
        if (grpIdx !== -1) catalogGroupIndex.value = grpIdx
      }
    }
    const baseName = file.name.replace(/\.(md|markdown)$/i, '').toLowerCase()
    if (isNewArticle.value && !slugTouched.value) {
      if (baseName && baseName !== 'index' && /^[a-z0-9-]+$/.test(baseName)) {
        slug.value = baseName
      } else if (parsed.title) {
        slug.value = transliterateSlug(parsed.title)
      }
    }
    body.value = parsed.body
    connectModalOpen.value = false
    if (window.innerWidth <= 1024) {
      activeMobileTab.value = 'preview'
    }
    showToast(`Файл ${file.name} загружен в редактор`)
  } catch (err) {
    statusBanner.value = { kind: 'err', text: `Не удалось прочитать файл: ${(err as Error).message}` }
  }
}

function onPickMdClick() {
  mdFileInputRef.value?.click()
}

function onMdFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) {
    loadMarkdownFile(file)
    input.value = ''
  }
}

function dismissGuide() {
  guideOpen.value = false
  try {
    window.localStorage.setItem(GUIDE_DISMISSED_KEY, '1')
  } catch {
    // Ignore storage errors
  }
}

function openGuide() {
  guideOpen.value = true
  try {
    window.localStorage.removeItem(GUIDE_DISMISSED_KEY)
  } catch {
    // Ignore storage errors
  }
}

// Initial load
loadArticleByKey(selectedKey.value)

onMounted(() => {
  document.addEventListener('click', onDocumentClick)
  document.addEventListener('keydown', onDocumentKeydown)

  isLocalhost.value = ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname)

  try {
    if (window.localStorage.getItem(GUIDE_DISMISSED_KEY) === '1') {
      guideOpen.value = false
    }
    const stored = window.localStorage.getItem(TOKEN_STORAGE_KEY)
    if (stored) {
      savedToken.value = stored
      tokenDraft.value = stored
    }
  } catch {
    // Ignore storage errors
  }

  const params = new URLSearchParams(window.location.search)
  const prParam = params.get('pr')
  const prNum = prParam ? parsePrNumber(prParam) : null
  if (prNum) {
    loadPrPreview(prNum)
    return
  }

  if (params.get('new') === '1' || params.get('mode') === 'new') {
    selectedKey.value = '__new__'
  } else {
    const requested = params.get('article')?.trim().toLowerCase()
    if (requested) {
      const found = allArticles.find((a) => a.slug === requested)
      if (found) selectedKey.value = found.slug
    }
  }
})

onUnmounted(() => {
  document.removeEventListener('click', onDocumentClick)
  document.removeEventListener('keydown', onDocumentKeydown)
  revokeAllPendingImages(true)
  if (toastTimer) clearTimeout(toastTimer)
})

const pendingImagePaths = computed(() => new Set(pendingImages.value.map((i) => i.webPath)))
const pendingPreviewUrls = computed(() => {
  const map = new Map<string, string>()
  for (const img of pendingImages.value) {
    map.set(img.webPath, img.previewUrl)
  }
  return map
})

const isDirtyBody = computed(() => body.value !== originalBody.value)
const hasSaveDestination = computed(() => Boolean(localDirHandle.value || savedToken.value))

const issues = computed(() =>
  validateArticle(
    {
      slug: slug.value,
      title: title.value,
      ogTitle: ogTitle.value,
      description: description.value,
      ogCategory: ogCategory.value,
      body: body.value,
      showInCatalog: !isCtaArticle.value,
      catalogTitle: catalogTitle.value,
      catalogDescription: catalogDescription.value,
    },
    allowlist,
    existingImages,
    pendingImagePaths.value,
  ),
)

watch(
  () => issues.value.length,
  (count) => {
    if (count === 0 && statusBanner.value?.kind === 'err' && statusBanner.value.text.startsWith('Сначала исправьте замечания')) {
      statusBanner.value = null
    }
  },
)

const prExistingArticle = computed(() =>
  activePr.value ? allArticles.find((a) => a.slug === slug.value.trim()) || null : null,
)

const isViewingBefore = computed(
  () => Boolean(activePr.value && prCompareMode.value === 'before' && prExistingArticle.value),
)

const previewBlocks = computed(() => {
  if (isViewingBefore.value && prExistingArticle.value) {
    return parseArticleBlocks(prExistingArticle.value.body, previewOs.value, new Map())
  }
  return parseArticleBlocks(body.value, previewOs.value, pendingPreviewUrls.value)
})

const primaryActionLabel = computed(() => {
  if (isSaving.value) return 'Отправка…'
  if (localDirHandle.value) return 'Сохранить на диск'
  if (savedToken.value) return 'Отправить PR'
  return 'Отправить на проверку'
})

const primaryActionTitle = computed(() => {
  if (localDirHandle.value) return `Записать файлы в папку «${localDirName.value}»`
  if (savedToken.value) return 'Создать Pull Request в GitHub по токену'
  return 'Проверить статью и выбрать способ отправки на проверку'
})

const currentSlugImages = computed(() => {
  const s = slug.value.trim()
  return s ? existingImages[s] || [] : []
})

function buildShotTag(webPath: string): string {
  const safeAlt = (title.value.trim() || 'Скриншот').replace(/"/g, '')
  return `<Shot src="${webPath}" alt="${safeAlt}" caption="Подпись" size="small" />`
}

function isImageInBody(webPath: string): boolean {
  return body.value.includes(webPath)
}

function insertAtCursor(snippet: string) {
  pushUndoSnapshot()
  const el = textareaRef.value
  if (!el) {
    body.value += (body.value.endsWith('\n') ? '' : '\n') + snippet
    return
  }

  const start = el.selectionStart ?? body.value.length
  const end = el.selectionEnd ?? start
  const isDefaultStart = document.activeElement !== el && start === 0 && end === 0

  if (isDefaultStart) {
    const cleanSnippet = snippet.replace(/^\r?\n+/, '')
    const base = body.value.replace(/\s+$/, '')
    const next = base ? `${base}\n\n${cleanSnippet}` : cleanSnippet
    body.value = next
    nextTick(() => {
      el.focus()
      el.setSelectionRange(next.length, next.length)
      el.scrollTop = el.scrollHeight
    })
    return
  }

  const before = body.value.slice(0, start)
  const after = body.value.slice(end)
  body.value = before + snippet + after
  nextTick(() => {
    el.focus()
    const pos = start + snippet.length
    el.setSelectionRange(pos, pos)
  })
}

function insertSnippet(kind: 'cards' | 'diagram' | 'platform' | 'warning' | 'heading') {
  insertMenuOpen.value = false
  const snippets: Record<typeof kind, string> = {
    cards: `\n<div class="ss-grid-2">\n  <div class="ss-info-card">\n    <span class="ss-tag">Обычный</span>\n    <h4>Вариант 1</h4>\n    <p>Короткое пояснение в 1–2 предложения.</p>\n  </div>\n  <div class="ss-info-card is-best">\n    <span class="ss-tag is-best">Рекомендуем</span>\n    <h4>Вариант 2</h4>\n    <p>Короткое пояснение в 1–2 предложения.</p>\n  </div>\n</div>\n`,
    diagram: `\n<BridgeDiagram nodes-json='[{"title":"Устройство","sub":"Ваш клиент"},{"title":"Сервер","sub":"Локация"}]' />\n`,
    platform: `\n<PlatformOnly os="android">\nТекст только для Android.\n</PlatformOnly>\n`,
    warning: `\n::: warning Важно\nКороткое предупреждение.\n:::\n`,
    heading: `\n## Название раздела {#section-slug}\n\n`,
  }
  insertAtCursor(snippets[kind])
}

function handleRemoveBlock(startLine: number, endLine: number) {
  pushUndoSnapshot()
  body.value = removeBlockFromBody(body.value, startLine, endLine)
  showToast('Блок удалён (можно отменить)')
}

function handleMoveBlock(index: number, direction: -1 | 1) {
  const next = moveBlockInBody(body.value, previewBlocks.value, index, direction)
  if (next === body.value) return
  pushUndoSnapshot()
  body.value = next
}

async function copyText(text: string, successMsg: string) {
  try {
    await navigator.clipboard.writeText(text)
    showToast(successMsg)
  } catch {
    showToast('Не удалось скопировать — выделите текст вручную')
  }
}

async function handleCopyGptPrompt() {
  gptMenuOpen.value = false
  await copyText(gptPromptText, 'Инструкция для ИИ скопирована')
}

function handleOpenPromptModal() {
  gptMenuOpen.value = false
  promptModalOpen.value = true
}

function handleOpenPasteModal() {
  gptMenuOpen.value = false
  pasteModalOpen.value = true
}

function applyGptPaste() {
  pushUndoSnapshot()
  const parsed = parseGptPaste(pasteBuffer.value)
  if (parsed.title) title.value = parsed.title
  if (parsed.ogTitle) ogTitle.value = parsed.ogTitle
  if (parsed.description) description.value = parsed.description
  if (parsed.ogCategory && (ALLOWED_CATEGORIES as readonly string[]).includes(parsed.ogCategory)) {
    ogCategory.value = parsed.ogCategory
    if (isNewArticle.value) {
      const grpIdx = initialCatalog.groups.findIndex((g) => g.title === parsed.ogCategory)
      if (grpIdx !== -1) catalogGroupIndex.value = grpIdx
    }
  }
  if (isNewArticle.value && !slugTouched.value && parsed.title) {
    slug.value = transliterateSlug(parsed.title)
  }
  body.value = parsed.body
  pasteModalOpen.value = false
  pasteBuffer.value = ''
  showToast('Текст от ИИ вставлен')
}

async function processImageFiles(files: FileList | File[]) {
  const list = Array.from(files).filter((f) => f.type.startsWith('image/'))
  if (!list.length) return
  const targetSlug = slug.value.trim() || 'draft'
  isConvertingImage.value = true
  try {
    for (const file of list) {
      const converted = await convertImageToWebp(file, targetSlug)
      let candidate = converted
      let suffix = 2
      while (pendingImages.value.some((p) => p.webPath === candidate.webPath)) {
        const base = converted.fileName.replace(/\.webp$/, '')
        const nextName = `${base}-${suffix}.webp`
        candidate = {
          ...converted,
          fileName: nextName,
          webPath: `/images/${targetSlug}/${nextName}`,
          diskPath: `docs/public/images/${targetSlug}/${nextName}`,
        }
        suffix++
      }
      pendingImages.value.push(candidate)
      insertAtCursor(`\n${buildShotTag(candidate.webPath)}\n`)
    }
    showToast(`Добавлено WebP-изображений: ${list.length} (без EXIF)`)
  } catch (err) {
    statusBanner.value = { kind: 'err', text: `Ошибка конвертации: ${(err as Error).message}` }
  } finally {
    isConvertingImage.value = false
  }
}

function onDropFiles(e: DragEvent) {
  isDraggingFile.value = false
  const files = e.dataTransfer?.files
  if (!files?.length) return
  const list = Array.from(files)
  const mdFile = list.find((f) => /\.(md|markdown)$/i.test(f.name))
  if (mdFile) {
    loadMarkdownFile(mdFile)
  }
  const images = list.filter((f) => f.type.startsWith('image/'))
  if (images.length > 0) {
    processImageFiles(images)
  }
}

function onPasteEditor(e: ClipboardEvent) {
  const items = e.clipboardData?.files
  if (items && items.length > 0 && Array.from(items).some((f) => f.type.startsWith('image/'))) {
    e.preventDefault()
    processImageFiles(items)
  }
}

function onPickImageClick() {
  fileInputRef.value?.click()
}

function onFileInputChange(e: Event) {
  const input = e.target as HTMLInputElement
  if (input.files?.length) {
    processImageFiles(input.files)
    input.value = ''
  }
}

function removePendingImage(id: string) {
  const idx = pendingImages.value.findIndex((i) => i.id === id)
  if (idx === -1) return
  const target = pendingImages.value[idx]
  URL.revokeObjectURL(target.previewUrl)
  pendingImages.value.splice(idx, 1)

  const escaped = target.webPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const shotRegex = new RegExp(`\\r?\\n?<Shot\\b[^>]*\\bsrc=["']${escaped}["'][^>]*\\/>\\r?\\n?`, 'g')
  const nextBody = body.value.replace(shotRegex, '\n').replace(/\n{3,}/g, '\n\n').trim()
  if (nextBody !== body.value.trim()) {
    pushUndoSnapshot()
    body.value = nextBody ? `${nextBody}\n` : ''
  }
}

function buildUpdatedCatalogJson(): string | undefined {
  const artSlug = slug.value.trim()
  if (!artSlug || initialCatalog.cta.slug === artSlug) return undefined

  const next: CatalogData = JSON.parse(JSON.stringify(initialCatalog))
  let preservedAccent: string | undefined
  let origGroupIdx = -1
  let origItemIdx = -1

  for (let gi = 0; gi < next.groups.length; gi++) {
    const idx = next.groups[gi].items.findIndex((it) => it.slug === artSlug)
    if (idx !== -1) {
      origGroupIdx = gi
      origItemIdx = idx
      preservedAccent = next.groups[gi].items[idx].accent
      break
    }
  }

  const targetGroupIdx = next.groups[catalogGroupIndex.value] ? catalogGroupIndex.value : 0
  const targetGroup = next.groups[targetGroupIdx]
  const entry: {
    slug: string
    title: string
    description: string
    icon: string
    accent?: string
  } = {
    slug: artSlug,
    title: (catalogTitle.value || title.value).trim(),
    description: (catalogDescription.value || description.value).trim(),
    icon: catalogIcon.value || 'info',
  }
  if (preservedAccent) {
    entry.accent = preservedAccent
  }

  if (origGroupIdx === targetGroupIdx && origItemIdx !== -1) {
    targetGroup.items[origItemIdx] = entry
  } else {
    if (origGroupIdx !== -1 && origItemIdx !== -1) {
      next.groups[origGroupIdx].items.splice(origItemIdx, 1)
    }
    targetGroup.items.push(entry)
  }

  const serialized = `${JSON.stringify(next, null, 2)}\n`
  const original = `${JSON.stringify(initialCatalog, null, 2)}\n`
  return serialized === original ? undefined : serialized
}

function buildArticlePayload() {
  const artSlug = slug.value.trim()
  const articlePath = `docs/${artSlug}/index.md`
  const articleContent = buildMarkdownFile(
    {
      title: title.value,
      ogTitle: ogTitle.value,
      description: description.value,
      ogCategory: ogCategory.value,
    },
    body.value,
  )
  const catalogJson = buildUpdatedCatalogJson()
  return { artSlug, articlePath, articleContent, catalogJson }
}

function ensureValidBeforeSave(): boolean {
  if (issues.value.length > 0) {
    issuesOpen.value = true
    statusBanner.value = {
      kind: 'err',
      text: `Сначала исправьте замечания (${issues.value.length}).`,
    }
    return false
  }
  return true
}

const catalogHintText = computed(() => {
  const artSlug = slug.value.trim()
  if (!artSlug || initialCatalog.cta.slug === artSlug) return ''
  if (!isNewArticle.value && !buildUpdatedCatalogJson()) return ''
  const targetGroup = initialCatalog.groups[catalogGroupIndex.value] || initialCatalog.groups[0]
  return buildCatalogHintText({
    slug: artSlug,
    groupTitle: targetGroup?.title || 'Справка',
    cardTitle: (catalogTitle.value || title.value).trim(),
    cardDescription: (catalogDescription.value || description.value).trim(),
    icon: catalogIcon.value || 'info',
  })
})

function closeSubmitModal() {
  connectModalOpen.value = false
  ghWebOpened.value = false
  ghWebPrefilled.value = false
}

function handleDownloadMd() {
  if (!ensureValidBeforeSave()) return
  const { artSlug, articleContent } = buildArticlePayload()
  downloadTextFile(`${artSlug}.md`, articleContent)
  showToast(`Файл ${artSlug}.md скачан`)
}

function handleDownloadPendingImages() {
  const imgs = pendingImages.value
  if (imgs.length === 0) return
  imgs.forEach((img, idx) => {
    setTimeout(() => {
      downloadBinaryFile(img.fileName, img.bytes, 'image/webp')
    }, idx * 150)
  })
  showToast('WebP-скриншоты скачаны')
}

async function handleSubmitViaGitHubWeb() {
  if (!ensureValidBeforeSave()) return
  const { artSlug, articleContent } = buildArticlePayload()
  let copied = true
  try {
    await navigator.clipboard.writeText(articleContent)
  } catch {
    copied = false
  }

  const { url, prefilled } = buildGitHubWebSubmitUrl({
    repoUrl,
    baseBranch: repoBranch,
    slug: artSlug,
    title: title.value.trim(),
    isNew: isNewArticle.value,
    articleContent,
  })
  window.open(url, '_blank', 'noopener,noreferrer')
  ghWebOpened.value = true
  ghWebPrefilled.value = prefilled

  let text: string
  if (isNewArticle.value && prefilled) {
    text = `GitHub открыт: файл docs/${artSlug}/index.md уже заполнен. Подтвердите отправку кнопками Commit changes… → Propose changes → Create pull request.`
  } else if (isNewArticle.value) {
    text = copied
      ? 'Текст скопирован! На GitHub вставьте его (Ctrl+V) и нажмите Commit changes… → Propose changes → Create pull request.'
      : 'GitHub открыт. Скопируйте текст статьи вручную, вставьте его и создайте Pull Request.'
  } else {
    text = copied
      ? 'Текст скопирован! На GitHub замените файл (Ctrl+A → Ctrl+V) и нажмите Commit changes… → Propose changes → Create pull request.'
      : 'GitHub открыт. Скопируйте текст статьи вручную, замените файл и создайте Pull Request.'
  }

  statusBanner.value = { kind: 'ok', text }
  showToast(copied ? 'Текст скопирован, GitHub открыт' : 'GitHub открыт')
}

async function handleConnectLocalDir() {
  try {
    const handle = await pickLocalProjectDir()
    localDirHandle.value = handle
    localDirName.value = handle.name
    closeSubmitModal()
    statusBanner.value = { kind: 'ok', text: `Подключена папка проекта: ${handle.name}` }
    showToast(`Папка «${handle.name}» подключена`)
  } catch (err) {
    if ((err as Error).name === 'AbortError') return
    statusBanner.value = { kind: 'err', text: (err as Error).message }
  }
}

function handleSaveToken() {
  const trimmed = tokenDraft.value.trim()
  savedToken.value = trimmed
  try {
    if (trimmed) window.localStorage.setItem(TOKEN_STORAGE_KEY, trimmed)
    else window.localStorage.removeItem(TOKEN_STORAGE_KEY)
  } catch {
    // Ignore storage errors
  }
  closeSubmitModal()
  showToast(trimmed ? 'GitHub-токен сохранён в браузере' : 'Токен удалён из браузера')
}

function handleDisconnectAll() {
  localDirHandle.value = null
  localDirName.value = ''
  savedToken.value = ''
  tokenDraft.value = ''
  try {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY)
  } catch {
    // Ignore
  }
  showToast('Подключения сброшены')
}

async function handlePrimaryAction() {
  closeAllMenus()
  if (!ensureValidBeforeSave()) return

  if (!hasSaveDestination.value) {
    ghWebOpened.value = false
    connectModalOpen.value = true
    return
  }

  const { artSlug, articlePath, articleContent, catalogJson } = buildArticlePayload()

  isSaving.value = true
  statusBanner.value = null
  try {
    if (localDirHandle.value) {
      await saveChangesLocally(localDirHandle.value, {
        articlePath,
        articleContent,
        catalogJson,
        images: pendingImages.value,
      })
      originalBody.value = body.value
      statusBanner.value = {
        kind: 'ok',
        text: `Сохранено на диск: ${articlePath}${catalogJson ? ' + docs/catalog.json' : ''}${pendingImages.value.length ? ` + ${pendingImages.value.length} WebP` : ''}`,
      }
      showToast('Сохранено в локальную папку')
    } else if (savedToken.value) {
      const res = await createPullRequestWithToken({
        token: savedToken.value,
        repoUrl,
        baseBranch: repoBranch,
        slug: artSlug,
        title: title.value.trim(),
        isNew: isNewArticle.value,
        articlePath,
        articleContent,
        catalogJson,
        images: pendingImages.value,
      })
      originalBody.value = body.value
      statusBanner.value = {
        kind: 'ok',
        text: `Создан Pull Request (${res.branch}). После автопроверки его можно принять.`,
        url: res.prUrl,
      }
      showToast('Pull Request создан')
    }
  } catch (err) {
    statusBanner.value = { kind: 'err', text: `Ошибка сохранения: ${(err as Error).message}` }
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <div class="ss-editor">
    <div class="ss-ed-intro">
      <span>Правки и новые статьи попадают на сайт после проверки в GitHub.</span>
      <div class="ss-ed-intro-actions">
        <button v-if="!guideOpen" type="button" class="ss-ed-intro-btn" @click="openGuide">
          Как отправить правку?
        </button>
        <a v-if="!isNewArticle && slug" :href="`/${slug}/`" class="ss-ed-intro-link">
          Открыть статью ↗
        </a>
      </div>
    </div>

    <section v-if="guideOpen" class="ss-ed-guide" aria-label="Как отправить правку">
      <div class="ss-ed-guide-grid">
        <div class="ss-ed-guide-step">
          <span class="ss-ed-step-num">1</span>
          <div>
            <strong>Выберите или создайте статью</strong>
            <small>Сверху в списке выберите нужную страницу или нажмите «+ Новая статья».</small>
          </div>
        </div>
        <div class="ss-ed-guide-step">
          <span class="ss-ed-step-num">2</span>
          <div>
            <strong>Поправьте текст</strong>
            <small>Править можно руками или через «Помощь ИИ». Справа сразу видно готовое превью.</small>
          </div>
        </div>
        <div class="ss-ed-guide-step">
          <span class="ss-ed-step-num">3</span>
          <div>
            <strong>Нажмите «Отправить на проверку»</strong>
            <small>Когда сверху горит зелёное «Всё ок», нажмите синюю кнопку — статья проверится и скопируется целиком.</small>
          </div>
        </div>
        <div class="ss-ed-guide-step">
          <span class="ss-ed-step-num">4</span>
          <div>
            <strong>Подтвердите на GitHub</strong>
            <small>Искать место в файле не нужно: замените текст целиком (<code>Ctrl+A → Ctrl+V</code>) и нажмите 3 зелёные кнопки. Или просто скачайте <code>.md</code> и скиньте в чат.</small>
          </div>
        </div>
      </div>
      <div class="ss-ed-guide-foot">
        <button type="button" class="ss-ed-btn is-small" @click="dismissGuide">Понятно, скрыть</button>
      </div>
    </section>

    <!-- Active PR preview bar -->
    <div v-if="activePr" class="ss-ed-pr-bar" role="region" aria-label="Просмотр Pull Request">
      <div class="ss-ed-pr-meta">
        <span class="ss-ed-pr-pill">PR #{{ activePr.number }}</span>
        <strong>{{ activePr.title }}</strong>
        <span class="ss-ed-pr-author">@{{ activePr.author }}</span>
      </div>
      <div class="ss-ed-pr-controls">
        <select
          v-if="activePr.articles.length > 1"
          :value="activePrArticleIndex"
          class="ss-ed-pr-select"
          aria-label="Статья в PR"
          @change="applyPrArticle(Number(($event.target as HTMLSelectElement).value))"
        >
          <option v-for="(art, idx) in activePr.articles" :key="art.path" :value="idx">
            /{{ art.slug }}/
          </option>
        </select>

        <div v-if="prExistingArticle" class="ss-ed-os-switch" role="group" aria-label="Сравнение версий">
          <button
            type="button"
            :class="{ 'is-active': prCompareMode === 'after' }"
            @click="prCompareMode = 'after'"
          >
            Стало (PR)
          </button>
          <button
            type="button"
            :class="{ 'is-active': prCompareMode === 'before' }"
            @click="prCompareMode = 'before'"
          >
            Было (на сайте)
          </button>
        </div>

        <a
          v-if="activePr.htmlUrl.startsWith('https://')"
          :href="activePr.htmlUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="ss-ed-btn is-small"
        >
          Открыть PR ↗
        </a>
        <button type="button" class="ss-ed-btn is-small" @click="exitPrPreview">
          Выйти из PR
        </button>
      </div>
    </div>

    <!-- Simplified Top Toolbar -->
    <header class="ss-ed-bar">
      <div class="ss-ed-bar-group">
        <select
          v-model="selectedKey"
          class="ss-ed-select"
          aria-label="Выбор статьи"
          title="Выберите статью для правки"
        >
          <option v-for="art in allArticles" :key="art.slug" :value="art.slug">
            {{ art.title || art.slug }} (/{{ art.slug }}/)
          </option>
          <option value="__new__">+ Новая статья</option>
        </select>
        <button
          type="button"
          class="ss-ed-btn"
          title="Создать новую статью с нуля"
          @click="selectedKey = '__new__'"
        >
          + Новая статья
        </button>
      </div>

      <div class="ss-ed-bar-group ss-ed-bar-actions">
        <!-- AI Helper Dropdown -->
        <div ref="gptMenuRef" class="ss-ed-dropdown">
          <button
            type="button"
            class="ss-ed-btn"
            :aria-expanded="gptMenuOpen"
            title="Готовый промпт и вставка ответа от ИИ"
            @click.stop="insertMenuOpen = false; gptMenuOpen = !gptMenuOpen"
          >
            Помощь ИИ <span class="ss-ed-caret" aria-hidden="true">▾</span>
          </button>

          <div v-if="gptMenuOpen" class="ss-ed-menu ss-ed-menu-right" role="menu">
            <button type="button" class="ss-ed-menu-item" role="menuitem" @click="handleCopyGptPrompt">
              <strong>Скопировать инструкцию для ИИ</strong>
              <small>Готовый промпт под правила и стиль сайта</small>
            </button>
            <button type="button" class="ss-ed-menu-item" role="menuitem" @click="handleOpenPasteModal">
              <strong>Вставить ответ ИИ</strong>
              <small>Сам уберёт обёртку и разложит шапку по полям</small>
            </button>
            <div class="ss-ed-menu-divider" />
            <button type="button" class="ss-ed-menu-item is-compact" role="menuitem" @click="handleOpenPromptModal">
              <span>Посмотреть текст инструкции…</span>
            </button>
          </div>
        </div>

        <!-- Validation status -->
        <button
          type="button"
          class="ss-ed-status-pill"
          :class="issues.length === 0 ? 'is-ok' : 'is-err'"
          :title="issues.length === 0 ? 'Ошибок нет — статью можно сохранять' : 'Нажмите, чтобы увидеть список ошибок'"
          @click="issuesOpen = !issuesOpen"
        >
          <span class="ss-ed-dot" aria-hidden="true" />
          {{ issues.length === 0 ? 'Всё ок' : `Исправить: ${issues.length}` }}
        </button>

        <!-- Primary Save + Settings gear -->
        <div class="ss-ed-save-group">
          <button
            type="button"
            class="ss-ed-btn is-primary"
            :disabled="isSaving"
            :title="primaryActionTitle"
            @click="handlePrimaryAction"
          >
            {{ primaryActionLabel }}
          </button>
          <button
            v-if="hasSaveDestination"
            type="button"
            class="ss-ed-btn is-icon"
            title="Изменить способ отправки"
            aria-label="Изменить способ отправки"
            @click="ghWebOpened = false; connectModalOpen = true"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </button>
        </div>
      </div>
    </header>

    <!-- Status / result banner -->
    <div v-if="statusBanner" class="ss-ed-banner" :class="`is-${statusBanner.kind}`" role="status">
      <span>{{ statusBanner.text }}</span>
      <a
        v-if="statusBanner.url && statusBanner.url.startsWith('https://')"
        :href="statusBanner.url"
        target="_blank"
        rel="noopener noreferrer"
        class="ss-ed-banner-link"
      >
        Открыть PR →
      </a>
      <button type="button" class="ss-ed-banner-close" aria-label="Скрыть" @click="statusBanner = null">×</button>
    </div>

    <!-- Expandable validation panel -->
    <section v-if="issuesOpen" class="ss-ed-issues">
      <div class="ss-ed-issues-head">
        <strong>{{ issues.length === 0 ? 'Проверка пройдена без ошибок' : `Найдено замечаний: ${issues.length}` }}</strong>
        <div class="ss-ed-issues-btns">
          <button
            v-if="issues.length > 0"
            type="button"
            class="ss-ed-btn is-small"
            title="Скопировать ошибки, чтобы отправить их обратно ИИ"
            @click="copyText(formatIssuesForGpt(issues, slug), 'Список ошибок скопирован для ИИ')"
          >
            Скопировать ошибки для ИИ
          </button>
          <button type="button" class="ss-ed-btn is-small" @click="issuesOpen = false">Скрыть</button>
        </div>
      </div>
      <ul v-if="issues.length > 0" class="ss-ed-issues-list">
        <li v-for="(issue, idx) in issues" :key="idx">
          <span class="ss-ed-issue-tag">{{ issue.category }}</span>
          <span v-if="issue.line" class="ss-ed-issue-line">стр. {{ issue.line }}</span>
          <span>{{ issue.message }}</span>
        </li>
      </ul>
    </section>

    <!-- Collapsible metadata bar (collapsed by default for existing articles) -->
    <section class="ss-ed-meta">
      <button type="button" class="ss-ed-meta-toggle" @click="metaOpen = !metaOpen">
        <span class="ss-ed-meta-title">Настройки статьи и меню</span>
        <span class="ss-ed-meta-summary">
          {{ slug ? `/${slug}/` : 'без slug' }} · {{ isCtaArticle ? 'Главная кнопка' : (initialCatalog.groups[catalogGroupIndex]?.title || ogCategory) }}
        </span>
        <span class="ss-ed-meta-action">{{ metaOpen ? 'Свернуть' : 'Настроить' }}</span>
      </button>

      <div v-show="metaOpen" class="ss-ed-meta-body">
        <div class="ss-ed-meta-grid is-2">
          <label class="ss-ed-field">
            <span>Заголовок статьи</span>
            <input v-model="title" type="text" placeholder="Например: Умная локация" />
          </label>
          <label class="ss-ed-field">
            <span>Адрес статьи (slug)</span>
            <input
              v-model="slug"
              type="text"
              placeholder="smart-location"
              :readonly="!isNewArticle"
              @input="slugTouched = true"
            />
          </label>
        </div>

        <div class="ss-ed-meta-grid is-2">
          <label class="ss-ed-field">
            <span>Краткое описание (для превью в Telegram)</span>
            <input v-model="description" type="text" placeholder="1–2 коротких предложения" />
          </label>
          <label class="ss-ed-field">
            <span>Заголовок для Telegram (необязательно)</span>
            <input v-model="ogTitle" type="text" placeholder="По умолчанию совпадает с основным" />
          </label>
        </div>

        <div class="ss-ed-catalog-row">
          <div v-if="isCtaArticle" class="ss-ed-cta-note">
            Закреплена главной кнопкой вверху страницы
          </div>

          <div v-else class="ss-ed-catalog-fields">
            <label class="ss-ed-field">
              <span>Раздел на главной и в меню</span>
              <select v-model.number="catalogGroupIndex" @change="syncCategoryFromGroup">
                <option v-for="(grp, gi) in initialCatalog.groups" :key="grp.title" :value="gi">
                  {{ grp.title }}
                </option>
              </select>
            </label>
            <label class="ss-ed-field">
              <span>Название карточки</span>
              <input v-model="catalogTitle" type="text" :placeholder="title || 'Краткое название'" />
            </label>
            <label class="ss-ed-field">
              <span>Подпись на карточке</span>
              <input v-model="catalogDescription" type="text" :placeholder="description || 'До 70 символов'" />
            </label>

            <div class="ss-ed-icon-picker">
              <span class="ss-ed-icon-label">Иконка</span>
              <div class="ss-ed-icons">
                <button
                  v-for="ic in ICON_OPTIONS"
                  :key="ic.value"
                  type="button"
                  class="ss-ed-icon-btn"
                  :class="{ 'is-active': catalogIcon === ic.value }"
                  :title="ic.label"
                  :aria-label="ic.label"
                  @click="catalogIcon = ic.value"
                >
                  <svg v-if="ic.value === 'speed'" viewBox="0 0 24 24"><path d="M12 15l4-5M4.5 18a9 9 0 1 1 15 0H4.5z" /></svg>
                  <svg v-else-if="ic.value === 'ping'" viewBox="0 0 24 24"><path d="M3 12h4l2.5-6 4 12 2.5-6H21" /></svg>
                  <svg v-else-if="ic.value === 'code'" viewBox="0 0 24 24"><path d="M8 9l-3 3 3 3M16 9l3 3-3 3M13.5 6l-3 12" /></svg>
                  <svg v-else-if="ic.value === 'route'" viewBox="0 0 24 24"><path d="M4 8h13l-3-3M20 16H7l3 3" /></svg>
                  <svg v-else-if="ic.value === 'grid'" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="2" /><rect x="14" y="3" width="7" height="7" rx="2" /><rect x="3" y="14" width="7" height="7" rx="2" /><rect x="14" y="14" width="7" height="7" rx="2" /></svg>
                  <svg v-else-if="ic.value === 'download'" viewBox="0 0 24 24"><path d="M12 3v12m0 0l-4-4m4 4l4-4" /><path d="M5 17v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2" /></svg>
                  <svg v-else-if="ic.value === 'shield'" viewBox="0 0 24 24"><path d="M12 3l7 4v5c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V7l7-4z" /><path d="M9 12l2 2 4-4" /></svg>
                  <svg v-else-if="ic.value === 'radar'" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4" /><path d="M12 12l6-6" /></svg>
                  <svg v-else-if="ic.value === 'help'" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 0 1 5 .5c0 1.8-2.5 2-2.5 3.5M12 17h.01" /></svg>
                  <svg v-else-if="ic.value === 'chat'" viewBox="0 0 24 24"><path d="M6 4h12a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-5l-4.5 3.5V17H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z" /></svg>
                  <svg v-else-if="ic.value === 'book'" viewBox="0 0 24 24"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" /></svg>
                  <svg v-else-if="ic.value === 'wrench'" viewBox="0 0 24 24"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" /></svg>
                  <svg v-else-if="ic.value === 'globe'" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14.5 14.5 0 0 1 0 18M12 3a14.5 14.5 0 0 0 0 18" /></svg>
                  <svg v-else-if="ic.value === 'zap'" viewBox="0 0 24 24"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" /></svg>
                  <svg v-else viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M12 10v6M12 7h.01" /></svg>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- Mobile tab switcher -->
    <div class="ss-ed-mobile-tabs">
      <button
        type="button"
        :class="{ 'is-active': activeMobileTab === 'edit' }"
        @click="activeMobileTab = 'edit'"
      >
        Редактор
      </button>
      <button
        type="button"
        :class="{ 'is-active': activeMobileTab === 'preview' }"
        @click="activeMobileTab = 'preview'"
      >
        Превью
      </button>
    </div>

    <!-- Main split workspace -->
    <div class="ss-ed-split">
      <!-- Left pane: Markdown -->
      <div
        class="ss-ed-pane"
        :class="{ 'is-hidden-mobile': activeMobileTab !== 'edit', 'is-dragging': isDraggingFile }"
        @dragover.prevent="isDraggingFile = true"
        @dragleave.prevent="isDraggingFile = false"
        @drop.prevent="onDropFiles"
      >
        <div class="ss-ed-pane-head">
          <div class="ss-ed-pane-tools">
            <button
              type="button"
              class="ss-ed-chip is-upload"
              title="Выбрать PNG или JPG — сожмём в WebP и уберём EXIF"
              @click="onPickImageClick"
            >
              {{ isConvertingImage ? 'Сжатие…' : '+ Добавить фото' }}
            </button>

            <div ref="insertMenuRef" class="ss-ed-dropdown">
              <button
                type="button"
                class="ss-ed-chip"
                :aria-expanded="insertMenuOpen"
                title="Вставить готовый блок оформления"
                @click.stop="gptMenuOpen = false; insertMenuOpen = !insertMenuOpen"
              >
                + Вставить блок <span class="ss-ed-caret" aria-hidden="true">▾</span>
              </button>

              <div v-if="insertMenuOpen" class="ss-ed-menu" role="menu">
                <button
                  v-for="opt in BLOCK_INSERT_OPTIONS"
                  :key="opt.kind"
                  type="button"
                  class="ss-ed-menu-item"
                  role="menuitem"
                  @mousedown.prevent
                  @click="insertSnippet(opt.kind)"
                >
                  <strong>{{ opt.title }}</strong>
                  <small>{{ opt.desc }}</small>
                </button>
              </div>
            </div>

            <input
              ref="fileInputRef"
              type="file"
              accept="image/*"
              multiple
              class="ss-ed-file-input"
              @change="onFileInputChange"
            />
          </div>

          <div class="ss-ed-pane-history">
            <button
              type="button"
              class="ss-ed-chip"
              :disabled="undoStack.length === 0"
              title="Отменить последнюю вставку, удаление или перестановку блока"
              @click="handleUndo"
            >
              ↶ Отменить
            </button>
            <button
              v-if="isDirtyBody"
              type="button"
              class="ss-ed-chip is-danger"
              title="Вернуть текст статьи к исходному виду"
              @click="handleResetBody"
            >
              Сбросить
            </button>
          </div>
        </div>

        <textarea
          ref="textareaRef"
          v-model="body"
          class="ss-ed-textarea"
          spellcheck="false"
          placeholder="Вставьте готовый Markdown от ИИ. Скриншоты можно перетащить прямо сюда или вставить через Ctrl+V."
          @paste="onPasteEditor"
        />

        <!-- Pending images strip -->
        <div v-if="pendingImages.length > 0" class="ss-ed-media-strip">
          <div v-for="img in pendingImages" :key="img.id" class="ss-ed-media-card">
            <img :src="img.previewUrl" :alt="img.fileName" />
            <div class="ss-ed-media-info">
              <strong>{{ img.fileName }}</strong>
              <small>{{ (img.sizeBytes / 1024).toFixed(1) }} КБ · {{ img.width }}×{{ img.height }} · WebP</small>
            </div>
            <div class="ss-ed-media-actions">
              <template v-if="isImageInBody(img.webPath)">
                <span class="ss-ed-media-badge">В тексте</span>
                <button
                  type="button"
                  class="ss-ed-chip"
                  title="Скопировать тег скриншота, чтобы вставить в другое место через Ctrl+V"
                  @click="copyText(buildShotTag(img.webPath), 'Тег скриншота скопирован — вставьте Ctrl+V в нужное место')"
                >
                  Скопировать тег
                </button>
              </template>
              <template v-else>
                <button
                  type="button"
                  class="ss-ed-chip"
                  title="Вставить скриншот в текущую позицию курсора (или в конец статьи)"
                  @mousedown.prevent
                  @click="insertAtCursor(`\n${buildShotTag(img.webPath)}\n`); showToast('Скриншот вставлен')"
                >
                  Вставить
                </button>
                <button
                  type="button"
                  class="ss-ed-chip"
                  title="Скопировать тег скриншота, чтобы вставить в нужное место через Ctrl+V"
                  @click="copyText(buildShotTag(img.webPath), 'Тег скриншота скопирован — вставьте Ctrl+V в нужное место')"
                >
                  Скопировать тег
                </button>
              </template>
              <button
                type="button"
                class="ss-ed-chip is-danger"
                title="Удалить это фото из статьи"
                @click="removePendingImage(img.id)"
              >
                ×
              </button>
            </div>
          </div>
        </div>

        <div v-else-if="currentSlugImages.length > 0" class="ss-ed-existing-hint">
          <span>Уже есть в статье:</span>
          <button
            v-for="path in currentSlugImages"
            :key="path"
            type="button"
            class="ss-ed-chip"
            title="Вставить это фото в текст статьи"
            @mousedown.prevent
            @click="insertAtCursor(`\n${buildShotTag(path)}\n`); showToast('Скриншот вставлен')"
          >
            {{ path.split('/').pop() }}
          </button>
        </div>

        <div v-if="isDraggingFile" class="ss-ed-drop-overlay">
          Отпустите PNG/JPG — сожмём в WebP и уберём EXIF
        </div>
      </div>

      <!-- Right pane: Interactive Block Preview -->
      <div class="ss-ed-pane" :class="{ 'is-hidden-mobile': activeMobileTab !== 'preview' }">
        <div class="ss-ed-pane-head">
          <span class="ss-ed-preview-label">Превью<span class="ss-ed-preview-hint"> · наведите на блок, чтобы удалить</span></span>
          <div class="ss-ed-os-switch" role="group" aria-label="Устройство в превью">
            <button
              type="button"
              :class="{ 'is-active': previewOs === 'android' }"
              @click="previewOs = 'android'"
            >
              Android
            </button>
            <button
              type="button"
              :class="{ 'is-active': previewOs === 'ios' }"
              @click="previewOs = 'ios'"
            >
              iOS
            </button>
            <button
              type="button"
              :class="{ 'is-active': previewOs === 'desktop' }"
              @click="previewOs = 'desktop'"
            >
              ПК
            </button>
          </div>
        </div>

        <div class="ss-ed-preview-scroll">
          <div v-if="isViewingBefore" class="ss-ed-before-note">
            Текущая опубликованная версия на сайте (режим сравнения — только чтение).
          </div>
          <article class="vp-doc ss-ed-preview-doc">
            <div v-if="previewBlocks.length === 0" class="ss-pv-empty">
              Статья пока пустая. Вставьте текст от ИИ или добавьте первый блок слева.
            </div>

            <div
              v-for="(blk, idx) in previewBlocks"
              :key="blk.id"
              class="ss-pv-block"
              :class="{ 'is-hidden-os': blk.hiddenForOs, 'is-readonly': isViewingBefore }"
            >
              <div v-if="!isViewingBefore" class="ss-pv-actions">
                <span class="ss-pv-badge">{{ blk.label }}</span>
                <button
                  type="button"
                  class="ss-pv-act-btn"
                  :disabled="idx === 0"
                  title="Переместить выше"
                  aria-label="Переместить блок выше"
                  @click="handleMoveBlock(idx, -1)"
                >
                  ↑
                </button>
                <button
                  type="button"
                  class="ss-pv-act-btn"
                  :disabled="idx === previewBlocks.length - 1"
                  title="Переместить ниже"
                  aria-label="Переместить блок ниже"
                  @click="handleMoveBlock(idx, 1)"
                >
                  ↓
                </button>
                <button
                  type="button"
                  class="ss-pv-act-btn is-delete"
                  title="Удалить этот блок"
                  aria-label="Удалить этот блок"
                  @click="handleRemoveBlock(blk.startLine, blk.endLine)"
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" />
                  </svg>
                  <span>Удалить</span>
                </button>
              </div>

              <div v-if="blk.hiddenForOs" class="ss-pv-hidden-stub">
                Скрытый блок ({{ blk.osLabel }}) — переключите ОС сверху, чтобы увидеть содержимое
              </div>
              <div v-else class="ss-pv-content" v-html="blk.html" />
            </div>
          </article>
        </div>
      </div>
    </div>

    <div v-if="gptMenuOpen || insertMenuOpen" class="ss-ed-sheet-backdrop" @click="closeAllMenus" />

    <!-- Modal: AI Prompt -->
    <div v-if="promptModalOpen" class="ss-ed-modal-backdrop" @click.self="promptModalOpen = false">
      <div class="ss-ed-modal" role="dialog" aria-modal="true" aria-label="Инструкция для ИИ">
        <div class="ss-ed-modal-head">
          <h3>Инструкция для ИИ</h3>
          <button type="button" class="ss-ed-banner-close" @click="promptModalOpen = false">×</button>
        </div>
        <p class="ss-ed-modal-desc">
          Скопируйте в системные инструкции вашего ИИ-помощника или вставьте первым сообщением в чат. После этого отправляйте обычный черновик текста.
        </p>
        <textarea class="ss-ed-modal-textarea" readonly :value="gptPromptText" />
        <div class="ss-ed-modal-foot">
          <button type="button" class="ss-ed-btn" @click="promptModalOpen = false">Закрыть</button>
          <button
            type="button"
            class="ss-ed-btn is-primary"
            @click="copyText(gptPromptText, 'Инструкция для ИИ скопирована')"
          >
            Скопировать инструкцию
          </button>
        </div>
      </div>
    </div>

    <!-- Modal: Paste from AI -->
    <div v-if="pasteModalOpen" class="ss-ed-modal-backdrop" @click.self="pasteModalOpen = false">
      <div class="ss-ed-modal" role="dialog" aria-modal="true" aria-label="Вставить ответ ИИ">
        <div class="ss-ed-modal-head">
          <h3>Вставить ответ ИИ</h3>
          <button type="button" class="ss-ed-banner-close" @click="pasteModalOpen = false">×</button>
        </div>
        <p class="ss-ed-modal-desc">
          Вставьте блок кода, который выдал ИИ. Мы автоматически снимем внешнюю обёртку <code>```markdown</code> и подставим поля шапки, если они есть.
        </p>
        <textarea
          v-model="pasteBuffer"
          class="ss-ed-modal-textarea"
          placeholder="Вставьте ответ сюда…"
        />
        <div class="ss-ed-modal-foot">
          <button type="button" class="ss-ed-btn" @click="pasteModalOpen = false">Отмена</button>
          <button
            type="button"
            class="ss-ed-btn is-primary"
            :disabled="!pasteBuffer.trim()"
            @click="applyGptPaste"
          >
            Подставить в редактор
          </button>
        </div>
      </div>
    </div>

    <!-- Modal: Submit for review -->
    <div v-if="connectModalOpen" class="ss-ed-modal-backdrop" @click.self="closeSubmitModal">
      <div
        class="ss-ed-modal"
        role="dialog"
        aria-modal="true"
        :aria-label="isNewArticle ? 'Предложить новую статью' : 'Предложить правку статьи'"
      >
        <div class="ss-ed-modal-head">
          <h3>{{ isNewArticle ? 'Предложить новую статью' : 'Предложить правку статьи' }}</h3>
          <button type="button" class="ss-ed-banner-close" aria-label="Закрыть" @click="closeSubmitModal">×</button>
        </div>

        <div class="ss-ed-connect-card is-recommended">
          <h4>Через GitHub (Pull Request на проверку)</h4>

          <ol class="ss-ed-steps">
            <li class="ss-ed-step" :class="{ 'is-done': ghWebOpened }">
              <span class="ss-ed-step-num" aria-hidden="true">{{ ghWebOpened ? '✓' : '1' }}</span>
              <div class="ss-ed-step-body">
                <strong>Откройте GitHub</strong>
                <p>
                  Понадобится бесплатный аккаунт GitHub. В буфер скопируется <strong>вся статья целиком</strong>.
                </p>
                <div class="ss-ed-connect-row">
                  <button type="button" class="ss-ed-btn is-primary" @click="handleSubmitViaGitHubWeb">
                    {{ ghWebOpened ? 'Скопировать ещё раз и открыть GitHub →' : 'Скопировать текст и открыть GitHub →' }}
                  </button>
                </div>
                <p v-if="ghWebOpened" class="ss-ed-gh-next">
                  Текст скопирован, вкладка GitHub открыта — перейдите к шагу 2.
                </p>
              </div>
            </li>

            <li class="ss-ed-step">
              <span class="ss-ed-step-num" aria-hidden="true">2</span>
              <div class="ss-ed-step-body">
                <strong>Замените файл <code>docs/{{ slug || 'slug' }}/index.md</code></strong>
                <p v-if="isNewArticle && ghWebOpened && ghWebPrefilled">
                  Текст уже подставлен в поле — просто проверьте его и переходите к шагу 3.
                </p>
                <p v-else-if="isNewArticle">
                  На GitHub откроется создание нового файла. Если поле пустое, просто вставьте скопированный текст (<code>Ctrl+V</code> или долгое нажатие → «Вставить»).
                </p>
                <p v-else>
                  На GitHub откроется файл <code>index.md</code> — это и есть вся статья. <strong>Искать нужное место вручную не нужно:</strong> кликните в поле текста, выделите всё и замените (<code>Ctrl+A → Ctrl+V</code>; на телефоне — долгое нажатие → «Выбрать всё» → «Вставить»).
                </p>
              </div>
            </li>

            <li class="ss-ed-step">
              <span class="ss-ed-step-num" aria-hidden="true">3</span>
              <div class="ss-ed-step-body">
                <strong>Подтвердите отправку (3 зелёные кнопки подряд)</strong>
                <div class="ss-ed-gh-chain" aria-label="Последовательность кнопок на GitHub">
                  <span class="ss-ed-gh-btn">Commit changes…</span>
                  <span class="ss-ed-gh-arrow" aria-hidden="true">→</span>
                  <span class="ss-ed-gh-btn">Propose changes</span>
                  <span class="ss-ed-gh-arrow" aria-hidden="true">→</span>
                  <span class="ss-ed-gh-btn">Create pull request</span>
                </div>
                <p>GitHub спрашивает подтверждение дважды — это нормально, так создаётся заявка на проверку.</p>
              </div>
            </li>
          </ol>

          <div v-if="pendingImages.length > 0" class="ss-ed-subbox">
            <strong>Шаг 4. Прикрепите новые скриншоты ({{ pendingImages.length }} шт.)</strong>
            <small>Скачайте готовые WebP-файлы без EXIF и перетащите их в комментарий к созданному PR на GitHub.</small>
            <div class="ss-ed-connect-row">
              <button type="button" class="ss-ed-btn is-small" @click="handleDownloadPendingImages">
                Скачать WebP-скриншоты ({{ pendingImages.length }})
              </button>
            </div>
          </div>

          <div v-if="catalogHintText" class="ss-ed-subbox">
            <strong>Заметка для меню (вставьте в описание перед Create pull request)</strong>
            <pre class="ss-ed-hint-pre">{{ catalogHintText }}</pre>
            <div class="ss-ed-connect-row">
              <button
                type="button"
                class="ss-ed-btn is-small"
                @click="copyText(catalogHintText, 'Заметка для меню скопирована')"
              >
                Скопировать заметку для меню
              </button>
            </div>
          </div>

          <div class="ss-ed-fallback-row">
            <span>Не хочется возиться с GitHub?</span>
            <button type="button" class="ss-ed-btn is-small" @click="handleDownloadMd">
              Скачать {{ slug ? `${slug}.md` : 'статью.md' }}
            </button>
            <button
              v-if="pendingImages.length > 0"
              type="button"
              class="ss-ed-btn is-small"
              @click="handleDownloadPendingImages"
            >
              WebP ({{ pendingImages.length }})
            </button>
            <span>и скиньте в чат сообщества.</span>
          </div>
        </div>

        <details class="ss-ed-advanced" :open="hasSaveDestination">
          <summary>Для мейнтейнеров</summary>

          <div class="ss-ed-advanced-body">
            <div class="ss-ed-connect-card">
              <h4>Проверить присланный PR или .md-файл</h4>
              <p>
                Откройте любой Pull Request в живом превью (с картинками и сравнением «Стало / Было») или загрузите готовый <code>.md</code>-файл из чата.
              </p>
              <div class="ss-ed-pr-input-row">
                <input
                  v-model="prInput"
                  type="text"
                  class="ss-ed-token-input"
                  placeholder="Номер PR (например, 12) или ссылка"
                  @keydown.enter.prevent="handleOpenPrFromInput"
                />
                <button
                  type="button"
                  class="ss-ed-btn is-primary"
                  :disabled="isLoadingPr || !prInput.trim()"
                  @click="handleOpenPrFromInput"
                >
                  {{ isLoadingPr ? 'Загрузка…' : 'Открыть PR' }}
                </button>
              </div>
              <div class="ss-ed-connect-row">
                <button type="button" class="ss-ed-btn is-small" @click="onPickMdClick">
                  Открыть .md файл
                </button>
                <input
                  ref="mdFileInputRef"
                  type="file"
                  accept=".md,.markdown,text/markdown,text/plain"
                  class="ss-ed-file-input"
                  @change="onMdFileChange"
                />
              </div>
            </div>

            <div class="ss-ed-connect-card">
              <h4>Отправка Pull Request по токену</h4>
              <p>
                Токен хранится только в вашем браузере (<code>localStorage</code>) и отправляется только в GitHub API.
                Выпуск: <code>github.com → Settings → Developer settings → Fine-grained tokens</code>, права
                <strong>Contents: Read and write</strong> и <strong>Pull requests: Read and write</strong> только на этот репозиторий.
              </p>
              <input
                v-model="tokenDraft"
                type="password"
                class="ss-ed-token-input"
                placeholder="github_pat_..."
                autocomplete="off"
              />
              <div class="ss-ed-connect-row">
                <button type="button" class="ss-ed-btn is-primary" @click="handleSaveToken">
                  Сохранить токен
                </button>
                <button
                  v-if="localDirHandle || savedToken"
                  type="button"
                  class="ss-ed-btn"
                  @click="handleDisconnectAll"
                >
                  Сбросить подключения
                </button>
              </div>
            </div>

            <div v-if="isLocalhost" class="ss-ed-connect-card">
              <h4>Сохранить в папку на ПК</h4>
              <p>Доступно только локально в Chrome/Edge: записывает статью, <code>docs/catalog.json</code> и WebP-скриншоты прямо на диск.</p>
              <div class="ss-ed-connect-row">
                <button type="button" class="ss-ed-btn" @click="handleConnectLocalDir">
                  {{ localDirHandle ? `Сменить папку (${localDirName})` : 'Выбрать папку проекта' }}
                </button>
              </div>
            </div>
          </div>
        </details>

        <div class="ss-ed-modal-foot">
          <button type="button" class="ss-ed-btn" @click="closeSubmitModal">Закрыть</button>
        </div>
      </div>
    </div>

    <!-- Local toast -->
    <Transition name="ss-toast">
      <div v-if="toastText" class="ss-ed-toast" role="status">{{ toastText }}</div>
    </Transition>
  </div>
</template>

<style scoped>
.ss-editor {
  max-width: 1460px;
  margin: 0 auto;
  padding: 18px 20px 36px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.ss-ed-intro {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
  padding: 2px 4px 0;
  font-size: 13px;
  color: var(--vp-c-text-2);
}

.ss-ed-intro-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 16px;
}

.ss-ed-intro-btn {
  padding: 0;
  border: none;
  background: transparent;
  color: var(--ss-accent-text);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}

.ss-ed-intro-btn:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.ss-ed-intro-link {
  color: var(--ss-accent-text);
  font-weight: 600;
  text-decoration: none;
  white-space: nowrap;
}

.ss-ed-intro-link:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.ss-ed-guide {
  padding: 14px 16px;
  border-radius: 16px;
  border: 1px solid color-mix(in srgb, var(--vp-c-brand-1) 36%, var(--vp-c-border));
  background: color-mix(in srgb, var(--vp-c-brand-soft) 24%, var(--ss-surface-card));
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.ss-ed-guide-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}

.ss-ed-guide-step {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.ss-ed-guide-step strong {
  display: block;
  font-size: 13px;
  font-weight: 700;
  line-height: 1.3;
  color: var(--vp-c-text-1);
}

.ss-ed-guide-step small {
  display: block;
  margin-top: 3px;
  font-size: 12.5px;
  line-height: 1.45;
  color: var(--vp-c-text-2);
}

.ss-ed-guide-foot {
  display: flex;
  justify-content: flex-end;
}

.ss-ed-step-num {
  flex: none;
  width: 24px;
  height: 24px;
  border-radius: 999px;
  display: grid;
  place-items: center;
  font-size: 12px;
  font-weight: 800;
  background: var(--vp-c-brand-soft);
  color: var(--ss-accent-text);
  border: 1px solid color-mix(in srgb, var(--vp-c-brand-1) 40%, transparent);
}

.ss-ed-pr-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 14px;
  padding: 10px 14px;
  border-radius: 14px;
  border: 1px solid color-mix(in srgb, var(--vp-c-brand-1) 48%, var(--vp-c-border));
  background: color-mix(in srgb, var(--vp-c-brand-soft) 30%, var(--ss-surface));
}

.ss-ed-pr-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  font-size: 13.5px;
  min-width: 0;
  overflow-wrap: anywhere;
}

.ss-ed-pr-pill {
  padding: 2px 8px;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 800;
  background: var(--ss-cta-bg);
  color: var(--ss-cta-text);
}

.ss-ed-pr-author {
  font-size: 12.5px;
  color: var(--vp-c-text-2);
}

.ss-ed-pr-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.ss-ed-pr-select {
  height: 30px;
  padding: 0 9px;
  border-radius: 8px;
  border: 1px solid var(--vp-c-border);
  background: var(--vp-c-bg);
  color: var(--vp-c-text-1);
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
}

.ss-ed-before-note {
  margin-bottom: 12px;
  padding: 8px 12px;
  border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--ss-amber) 38%, transparent);
  background: var(--ss-amber-soft);
  color: var(--ss-amber);
  font-size: 12.5px;
  font-weight: 600;
}

.ss-pv-block.is-readonly:hover,
.ss-pv-block.is-readonly:focus-within {
  border-color: transparent;
  background: transparent;
}

.ss-ed-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 11px 14px;
  border-radius: 16px;
  border: 1px solid var(--vp-c-border);
  background: var(--ss-surface-card);
}

.ss-ed-bar-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.ss-ed-select {
  height: 36px;
  max-width: 300px;
  padding: 0 12px;
  border-radius: 10px;
  border: 1px solid var(--vp-c-border);
  background: var(--vp-c-bg);
  color: var(--vp-c-text-1);
  font: inherit;
  font-size: 13.5px;
  font-weight: 600;
}

.ss-ed-btn {
  min-height: 36px;
  padding: 7px 13px;
  border-radius: 10px;
  border: 1px solid var(--vp-c-border);
  background: var(--vp-c-bg);
  color: var(--vp-c-text-1);
  font: inherit;
  font-size: 13.5px;
  font-weight: 600;
  line-height: 1.25;
  text-align: center;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  transition: border-color 0.16s ease, background-color 0.16s ease, opacity 0.16s ease;
}

.ss-ed-btn:hover:not(:disabled) {
  border-color: var(--ss-accent-ring);
  background: var(--ss-surface-hover);
}

.ss-ed-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.ss-ed-btn.is-primary {
  background: var(--ss-cta-bg);
  border-color: var(--ss-cta-bg);
  color: var(--ss-cta-text);
  font-weight: 700;
}

.ss-ed-btn.is-primary:hover:not(:disabled) {
  background: var(--ss-cta-bg-hover);
  border-color: var(--ss-cta-bg-hover);
}

.ss-ed-btn.is-small {
  height: 30px;
  padding: 0 10px;
  font-size: 12.5px;
}

.ss-ed-btn.is-icon {
  width: 36px;
  padding: 0;
  justify-content: center;
  color: var(--vp-c-text-2);
}

.ss-ed-btn.is-icon svg {
  width: 17px;
  height: 17px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.9;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.ss-ed-save-group {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.ss-ed-caret {
  font-size: 11px;
  opacity: 0.72;
}

/* Dropdown menus */
.ss-ed-dropdown {
  position: relative;
}

.ss-ed-sheet-backdrop {
  display: none;
}

.ss-ed-menu {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  z-index: 60;
  min-width: 270px;
  max-width: calc(100vw - 24px);
  padding: 6px;
  border-radius: 13px;
  border: 1px solid var(--vp-c-border);
  background: var(--vp-c-bg-elv);
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.38);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.ss-ed-menu-right {
  left: auto;
  right: 0;
}

.ss-ed-menu-item {
  width: 100%;
  padding: 8px 10px;
  border: none;
  border-radius: 9px;
  background: transparent;
  color: var(--vp-c-text-1);
  font: inherit;
  text-align: left;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 2px;
  transition: background-color 0.14s ease;
}

.ss-ed-menu-item:hover {
  background: var(--ss-surface-hover);
}

.ss-ed-menu-item strong {
  font-size: 13px;
  font-weight: 700;
  line-height: 1.3;
}

.ss-ed-menu-item small {
  font-size: 11.5px;
  line-height: 1.35;
  color: var(--vp-c-text-3);
}

.ss-ed-menu-item.is-compact {
  padding: 6px 10px;
  font-size: 12.5px;
  color: var(--vp-c-text-2);
}

.ss-ed-menu-divider {
  height: 1px;
  margin: 4px 6px;
  background: var(--vp-c-divider);
}

/* Status pill */
.ss-ed-status-pill {
  height: 36px;
  padding: 0 12px;
  border-radius: 10px;
  border: 1px solid var(--vp-c-border);
  background: var(--vp-c-bg);
  font: inherit;
  font-size: 13px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  cursor: pointer;
}

.ss-ed-status-pill.is-ok {
  color: #22c55e;
  border-color: rgba(34, 197, 94, 0.35);
  background: rgba(34, 197, 94, 0.1);
}

.ss-ed-status-pill.is-err {
  color: var(--ss-red);
  border-color: color-mix(in srgb, var(--ss-red) 45%, transparent);
  background: var(--ss-red-soft);
}

.ss-ed-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: currentColor;
}

/* Result banner */
.ss-ed-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border-radius: 12px;
  font-size: 13.5px;
  font-weight: 600;
  overflow-wrap: anywhere;
  word-break: break-word;
}

.ss-ed-banner.is-ok {
  border: 1px solid rgba(34, 197, 94, 0.35);
  background: rgba(34, 197, 94, 0.1);
  color: var(--vp-c-text-1);
}

.ss-ed-banner.is-err {
  border: 1px solid color-mix(in srgb, var(--ss-red) 45%, transparent);
  background: var(--ss-red-soft);
  color: var(--vp-c-text-1);
}

.ss-ed-banner-link {
  color: var(--ss-accent-text);
  font-weight: 700;
  text-decoration: underline;
}

.ss-ed-banner-close {
  margin-left: auto;
  border: none;
  background: transparent;
  color: var(--vp-c-text-2);
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
  padding: 0 4px;
}

/* Validation panel */
.ss-ed-issues {
  padding: 12px 16px;
  border-radius: 14px;
  border: 1px solid var(--vp-c-border);
  background: var(--ss-surface);
}

.ss-ed-issues-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 13.5px;
}

.ss-ed-issues-btns {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.ss-ed-issues-list {
  margin: 10px 0 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 13px;
}

.ss-ed-issues-list li {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 8px;
  background: var(--vp-c-bg);
  border: 1px solid var(--vp-c-divider);
  overflow-wrap: anywhere;
  word-break: break-word;
}

.ss-ed-issue-tag {
  padding: 1px 7px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 700;
  background: var(--ss-red-soft);
  color: var(--ss-red);
}

.ss-ed-issue-line {
  font-family: var(--vp-font-family-mono);
  font-size: 11.5px;
  color: var(--vp-c-text-3);
}

/* Collapsible metadata section */
.ss-ed-meta {
  border-radius: 16px;
  border: 1px solid var(--vp-c-border);
  background: var(--ss-surface-card);
  overflow: hidden;
}

.ss-ed-meta-toggle {
  width: 100%;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 10px 16px;
  border: none;
  background: transparent;
  color: var(--vp-c-text-1);
  font: inherit;
  font-size: 13.5px;
  cursor: pointer;
  text-align: left;
}

.ss-ed-meta-title {
  font-weight: 700;
}

.ss-ed-meta-summary {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--vp-c-text-3);
}

.ss-ed-meta-action {
  margin-left: auto;
  padding: 3px 10px;
  border-radius: 8px;
  border: 1px solid var(--vp-c-border);
  background: var(--vp-c-bg);
  color: var(--ss-accent-text);
  font-size: 12px;
  font-weight: 700;
}

.ss-ed-meta-body {
  padding: 12px 16px 16px;
  border-top: 1px solid var(--vp-c-divider);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.ss-ed-meta-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}

.ss-ed-meta-grid.is-2 {
  grid-template-columns: 1.5fr 1fr;
}

.ss-ed-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.ss-ed-field > span {
  font-size: 12px;
  font-weight: 600;
  color: var(--vp-c-text-2);
}

.ss-ed-field input,
.ss-ed-field select,
.ss-ed-token-input {
  height: 36px;
  padding: 0 11px;
  border-radius: 10px;
  border: 1px solid var(--vp-c-border);
  background: var(--vp-c-bg);
  color: var(--vp-c-text-1);
  font: inherit;
  font-size: 13.5px;
}

.ss-ed-field input:focus,
.ss-ed-field select:focus,
.ss-ed-token-input:focus {
  outline: none;
  border-color: var(--vp-c-brand-1);
}

.ss-ed-catalog-row {
  padding-top: 10px;
  border-top: 1px solid var(--vp-c-divider);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ss-ed-cta-note {
  font-size: 13px;
  font-weight: 600;
  color: var(--vp-c-text-2);
}

.ss-ed-catalog-fields {
  display: grid;
  grid-template-columns: 1.1fr 1fr 1.5fr;
  gap: 10px;
}

.ss-ed-icon-picker {
  grid-column: 1 / -1;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.ss-ed-icon-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--vp-c-text-2);
}

.ss-ed-icons {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.ss-ed-icon-btn {
  width: 34px;
  height: 34px;
  display: grid;
  place-items: center;
  border-radius: 9px;
  border: 1px solid var(--vp-c-border);
  background: var(--vp-c-bg);
  color: var(--vp-c-text-2);
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease, color 0.14s ease;
}

.ss-ed-icon-btn.is-active {
  border-color: var(--vp-c-brand-1);
  background: var(--vp-c-brand-soft);
  color: var(--ss-accent-text);
}

.ss-ed-icon-btn svg {
  width: 17px;
  height: 17px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

/* Split workspace */
.ss-ed-mobile-tabs {
  display: none;
  gap: 6px;
  padding: 4px;
  border-radius: 12px;
  border: 1px solid var(--vp-c-border);
  background: var(--ss-surface);
}

.ss-ed-mobile-tabs button {
  flex: 1;
  height: 34px;
  border-radius: 9px;
  border: none;
  background: transparent;
  color: var(--vp-c-text-2);
  font: inherit;
  font-size: 13.5px;
  font-weight: 700;
  cursor: pointer;
}

.ss-ed-mobile-tabs button.is-active {
  background: var(--ss-cta-bg);
  color: var(--ss-cta-text);
}

.ss-ed-split {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  min-height: 68vh;
}

.ss-ed-pane {
  position: relative;
  display: flex;
  flex-direction: column;
  border-radius: 16px;
  border: 1px solid var(--vp-c-border);
  background: var(--ss-surface-card);
  overflow: visible;
  min-height: 68vh;
}

.ss-ed-pane.is-dragging {
  border-color: var(--vp-c-brand-1);
}

.ss-ed-pane-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 12px;
  border-radius: 15px 15px 0 0;
  border-bottom: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-alt);
}

.ss-ed-pane-tools,
.ss-ed-pane-history {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.ss-ed-chip {
  height: 30px;
  padding: 0 11px;
  border-radius: 9px;
  border: 1px solid var(--vp-c-border);
  background: var(--vp-c-bg);
  color: var(--vp-c-text-1);
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease, opacity 0.14s ease;
}

.ss-ed-chip:hover:not(:disabled) {
  border-color: var(--ss-accent-ring);
  background: var(--ss-surface-hover);
}

.ss-ed-chip:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.ss-ed-chip.is-upload {
  background: var(--vp-c-brand-soft);
  border-color: color-mix(in srgb, var(--vp-c-brand-1) 42%, transparent);
  color: var(--ss-accent-text);
  font-weight: 700;
}

.ss-ed-chip.is-danger {
  color: var(--ss-red);
}

.ss-ed-file-input {
  display: none;
}

.ss-ed-textarea {
  flex: 1;
  width: 100%;
  min-height: 540px;
  padding: 16px;
  border: none;
  resize: none;
  background: transparent;
  color: var(--vp-c-text-1);
  font-family: var(--vp-font-family-mono);
  font-size: 13.5px;
  line-height: 1.62;
}

.ss-ed-textarea:focus {
  outline: none;
}

.ss-ed-media-strip {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px;
  border-radius: 0 0 15px 15px;
  border-top: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-alt);
}

.ss-ed-media-card {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 8px;
  border-radius: 10px;
  border: 1px solid var(--vp-c-border);
  background: var(--vp-c-bg);
}

.ss-ed-media-card img {
  width: 44px;
  height: 44px;
  border-radius: 7px;
  object-fit: cover;
  flex: none;
}

.ss-ed-media-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  font-size: 12.5px;
}

.ss-ed-media-info strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ss-ed-media-info small {
  color: var(--vp-c-text-3);
}

.ss-ed-media-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
}

.ss-ed-media-badge {
  height: 26px;
  padding: 0 9px;
  border-radius: 8px;
  font-size: 12px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  color: #22c55e;
  border: 1px solid rgba(34, 197, 94, 0.35);
  background: rgba(34, 197, 94, 0.1);
  white-space: nowrap;
}

.ss-ed-existing-hint {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  border-radius: 0 0 15px 15px;
  border-top: 1px solid var(--vp-c-divider);
  font-size: 12px;
  color: var(--vp-c-text-3);
}

.ss-ed-drop-overlay {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  padding: 24px;
  border-radius: 15px;
  background: rgba(20, 117, 215, 0.22);
  backdrop-filter: blur(4px);
  color: #ffffff;
  font-size: 18px;
  font-weight: 800;
  text-align: center;
  pointer-events: none;
}

/* Preview pane */
.ss-ed-preview-label {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--vp-c-text-2);
}

.ss-ed-os-switch {
  display: inline-flex;
  padding: 2px;
  border-radius: 9px;
  border: 1px solid var(--vp-c-border);
  background: var(--vp-c-bg);
}

.ss-ed-os-switch button {
  height: 24px;
  padding: 0 9px;
  border-radius: 7px;
  border: none;
  background: transparent;
  color: var(--vp-c-text-2);
  font: inherit;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}

.ss-ed-os-switch button.is-active {
  background: var(--ss-cta-bg);
  color: var(--ss-cta-text);
}

.ss-ed-preview-scroll {
  flex: 1;
  overflow-y: auto;
  padding: 22px 24px 44px;
  max-height: 78vh;
}

.ss-pv-empty {
  padding: 36px 20px;
  text-align: center;
  border-radius: 14px;
  border: 1px dashed var(--vp-c-border);
  color: var(--vp-c-text-3);
  font-size: 14px;
}

/* Interactive block wrapper */
.ss-pv-block {
  position: relative;
  border-radius: 12px;
  padding: 4px 8px;
  margin: 0 -8px 2px;
  border: 1px solid transparent;
  transition: border-color 0.14s ease, background-color 0.14s ease;
}

.ss-pv-block:hover,
.ss-pv-block:focus-within {
  border-color: color-mix(in srgb, var(--vp-c-brand-1) 45%, transparent);
  background: color-mix(in srgb, var(--vp-c-brand-soft) 32%, transparent);
}

.ss-pv-actions {
  position: absolute;
  top: 6px;
  right: 8px;
  z-index: 10;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px;
  border-radius: 9px;
  border: 1px solid var(--vp-c-border);
  background: var(--vp-c-bg-elv);
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.3);
  opacity: 0;
  pointer-events: none;
  transform: translateY(-2px);
  transition: opacity 0.14s ease, transform 0.14s ease;
}

.ss-pv-block:hover > .ss-pv-actions,
.ss-pv-block:focus-within > .ss-pv-actions {
  opacity: 1;
  pointer-events: auto;
  transform: translateY(0);
}

.ss-pv-badge {
  padding: 0 6px;
  font-size: 11px;
  font-weight: 700;
  color: var(--vp-c-text-3);
  white-space: nowrap;
}

.ss-pv-act-btn {
  height: 24px;
  min-width: 24px;
  padding: 0 6px;
  border-radius: 6px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--vp-c-text-2);
  font: inherit;
  font-size: 11.5px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  cursor: pointer;
  transition: background-color 0.12s ease, color 0.12s ease;
}

.ss-pv-act-btn:hover:not(:disabled) {
  background: var(--vp-c-bg-alt);
  color: var(--vp-c-text-1);
}

.ss-pv-act-btn:disabled {
  opacity: 0.32;
  cursor: not-allowed;
}

.ss-pv-act-btn.is-delete:hover:not(:disabled) {
  background: var(--ss-red-soft);
  color: var(--ss-red);
}

.ss-pv-act-btn svg {
  width: 13px;
  height: 13px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.ss-pv-block.is-hidden-os {
  margin: 8px -8px;
  padding: 10px 12px;
  border: 1px dashed var(--vp-c-border);
  background: var(--vp-c-bg-alt);
}

.ss-pv-hidden-stub {
  font-size: 12.5px;
  color: var(--vp-c-text-3);
}

.ss-pv-content :deep(h1:first-child) {
  margin-top: 4px;
}

.ss-pv-content :deep(> :last-child) {
  margin-bottom: 6px;
}

.ss-ed-preview-doc :deep(.ss-shot) {
  margin: 12px 0;
  text-align: center;
}

.ss-ed-preview-doc :deep(.ss-shot-preview-frame) {
  display: block;
  margin: 0 auto;
  max-width: 100%;
  border-radius: 14px;
  border: 1px solid var(--vp-c-border);
  overflow: hidden;
  background: var(--vp-c-bg-soft);
}

.ss-ed-preview-doc :deep(.ss-shot.is-small .ss-shot-preview-frame) {
  max-width: min(100%, 420px);
}

.ss-ed-preview-doc :deep(.ss-shot.is-narrow .ss-shot-preview-frame) {
  max-width: min(100%, 380px);
}

.ss-ed-preview-doc :deep(.ss-shot img) {
  display: block;
  width: 100%;
  height: auto;
  margin: 0;
}

.ss-ed-preview-doc :deep(.ss-shot figcaption) {
  margin-top: 7px;
  font-size: 12.5px;
  color: var(--vp-c-text-2);
}

.ss-ed-preview-doc :deep(.ss-bridge) {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 12px 0;
}

.ss-ed-preview-doc :deep(.ss-bridge-node) {
  flex: 1;
  padding: 12px 14px;
  border-radius: 14px;
  border: 1px solid var(--vp-c-border);
  background: var(--ss-surface);
  text-align: center;
}

.ss-ed-preview-doc :deep(.ss-bridge-node strong) {
  display: block;
  font-size: 14px;
  font-weight: 700;
}

.ss-ed-preview-doc :deep(.ss-bridge-node small) {
  display: block;
  margin-top: 2px;
  font-size: 12.5px;
  color: var(--vp-c-text-2);
}

.ss-ed-preview-doc :deep(.ss-bridge-arrow) {
  flex: none;
  font-size: 18px;
  font-weight: 800;
  color: var(--ss-accent-text);
}

.ss-ed-preview-doc :deep(.ss-preview-warn) {
  padding: 10px 12px;
  margin: 10px 0;
  border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--ss-amber) 45%, transparent);
  background: var(--ss-amber-soft);
  color: var(--ss-amber);
  font-size: 13px;
  font-weight: 600;
}

.ss-ed-preview-doc :deep(.ss-preview-code pre) {
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--vp-c-bg-alt);
  border: 1px solid var(--vp-c-divider);
  overflow-x: auto;
}

/* Modals */
.ss-ed-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 9990;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgba(0, 0, 0, 0.65);
  backdrop-filter: blur(4px);
}

.ss-ed-modal {
  width: min(720px, 100%);
  max-height: 90vh;
  overflow-y: auto;
  padding: 20px;
  border-radius: 18px;
  border: 1px solid var(--vp-c-border);
  background: var(--vp-c-bg-elv);
  display: flex;
  flex-direction: column;
  gap: 12px;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
}

.ss-ed-modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.ss-ed-modal-head h3 {
  margin: 0;
  font-size: 18px;
  font-weight: 800;
}

.ss-ed-modal-desc {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.5;
  color: var(--vp-c-text-2);
}

.ss-ed-modal-textarea {
  width: 100%;
  min-height: 280px;
  padding: 12px 14px;
  border-radius: 12px;
  border: 1px solid var(--vp-c-border);
  background: var(--vp-c-bg);
  color: var(--vp-c-text-1);
  font-family: var(--vp-font-family-mono);
  font-size: 12.5px;
  line-height: 1.55;
  resize: vertical;
}

.ss-ed-modal-foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.ss-ed-connect-card {
  flex: none;
  padding: 14px;
  border-radius: 14px;
  border: 1px solid var(--vp-c-border);
  background: var(--ss-surface);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ss-ed-connect-card h4 {
  margin: 0;
  font-size: 14.5px;
  font-weight: 700;
}

.ss-ed-connect-card p {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--vp-c-text-2);
}

.ss-ed-connect-card.is-recommended {
  border-color: color-mix(in srgb, var(--vp-c-brand-1) 48%, var(--vp-c-border));
  background: color-mix(in srgb, var(--vp-c-brand-soft) 24%, var(--ss-surface));
}

.ss-ed-gh-next {
  padding: 8px 10px;
  border-radius: 9px;
  border: 1px solid rgba(34, 197, 94, 0.35);
  background: rgba(34, 197, 94, 0.1);
  color: var(--vp-c-text-1) !important;
  font-weight: 600;
}

.ss-ed-subbox {
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.ss-ed-subbox strong {
  font-size: 13px;
  font-weight: 700;
}

.ss-ed-subbox small {
  font-size: 12px;
  line-height: 1.45;
  color: var(--vp-c-text-2);
}

.ss-ed-hint-pre {
  margin: 0;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg-alt);
  color: var(--vp-c-text-1);
  font-family: var(--vp-font-family-mono);
  font-size: 11.5px;
  line-height: 1.5;
  overflow-x: auto;
  white-space: pre-wrap;
  word-break: break-word;
}

.ss-ed-advanced {
  flex: none;
  border-radius: 14px;
  border: 1px solid var(--vp-c-border);
  background: var(--vp-c-bg-alt);
  overflow: hidden;
}

.ss-ed-advanced summary {
  padding: 11px 14px;
  font-size: 13px;
  font-weight: 600;
  color: var(--vp-c-text-2);
  cursor: pointer;
  user-select: none;
}

.ss-ed-advanced summary:hover {
  color: var(--vp-c-text-1);
}

.ss-ed-advanced-body {
  padding: 0 12px 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ss-ed-steps {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.ss-ed-step {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg);
}

.ss-ed-step.is-done {
  border-color: rgba(34, 197, 94, 0.35);
}

.ss-ed-step.is-done .ss-ed-step-num {
  background: rgba(34, 197, 94, 0.14);
  border-color: rgba(34, 197, 94, 0.45);
  color: #22c55e;
}

.ss-ed-step-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.ss-ed-step-body strong {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--vp-c-text-1);
}

.ss-ed-gh-chain {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.ss-ed-gh-btn {
  padding: 3px 9px;
  border-radius: 7px;
  font-size: 12px;
  font-weight: 700;
  background: rgba(35, 134, 54, 0.16);
  border: 1px solid rgba(46, 160, 67, 0.45);
  color: #3fb950;
  white-space: nowrap;
}

.ss-ed-gh-arrow {
  font-size: 12px;
  color: var(--vp-c-text-3);
}

.ss-ed-fallback-row {
  margin-top: 2px;
  padding-top: 10px;
  border-top: 1px solid var(--vp-c-divider);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  font-size: 12.5px;
  color: var(--vp-c-text-2);
}

.ss-ed-pr-input-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.ss-ed-pr-input-row .ss-ed-token-input {
  flex: 1;
  min-width: 180px;
}

.ss-ed-connect-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.ss-ed-toast {
  position: fixed;
  right: 20px;
  bottom: 20px;
  z-index: 9999;
  padding: 10px 16px;
  border-radius: 12px;
  background: var(--ss-cta-bg);
  color: var(--ss-cta-text);
  font-size: 13.5px;
  font-weight: 700;
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.35);
}

@media (hover: none), (max-width: 720px) {
  .ss-pv-actions {
    position: static;
    flex-wrap: wrap;
    max-width: 100%;
    margin-bottom: 6px;
    opacity: 1;
    pointer-events: auto;
    transform: none;
  }

  .ss-pv-hidden-stub {
    padding-right: 0;
  }
}

@media (hover: none), (max-width: 640px) {
  .ss-ed-preview-hint {
    display: none;
  }
}

@media (max-width: 1024px) {
  .ss-ed-guide-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .ss-ed-meta-grid,
  .ss-ed-meta-grid.is-2,
  .ss-ed-catalog-fields {
    grid-template-columns: 1fr;
  }

  .ss-ed-mobile-tabs {
    display: flex;
  }

  .ss-ed-split {
    grid-template-columns: 1fr;
  }

  .ss-ed-pane.is-hidden-mobile {
    display: none;
  }

  .ss-ed-preview-scroll {
    max-height: none;
  }
}

@media (max-width: 960px) {
  .ss-ed-menu-right {
    left: 0;
    right: auto;
  }
}

@media (max-width: 720px) {
  .ss-ed-guide-grid {
    grid-template-columns: 1fr;
  }

  .ss-ed-pr-input-row .ss-ed-btn {
    width: 100%;
    justify-content: center;
  }

  .ss-editor {
    padding: 12px 12px 28px;
    gap: 10px;
  }

  .ss-ed-bar {
    padding: 10px;
    gap: 8px;
  }

  .ss-ed-bar-group {
    width: 100%;
  }

  .ss-ed-bar-group:first-child {
    flex-wrap: nowrap;
  }

  .ss-ed-select {
    flex: 1;
    min-width: 0;
    max-width: none;
  }

  .ss-ed-bar-group:first-child > .ss-ed-btn {
    flex: none;
    white-space: nowrap;
  }

  .ss-ed-bar-actions > .ss-ed-dropdown {
    flex: 1;
  }

  .ss-ed-bar-actions > .ss-ed-dropdown > .ss-ed-btn {
    width: 100%;
    justify-content: center;
  }

  .ss-ed-status-pill {
    flex: 1;
    justify-content: center;
  }

  .ss-ed-save-group {
    width: 100%;
  }

  .ss-ed-save-group .is-primary {
    flex: 1;
    justify-content: center;
  }

  .ss-ed-sheet-backdrop {
    display: block;
    position: fixed;
    inset: 0;
    z-index: 9990;
    background: rgba(0, 0, 0, 0.5);
    backdrop-filter: blur(2px);
  }

  .ss-ed-menu,
  .ss-ed-menu.ss-ed-menu-right {
    position: fixed;
    left: 12px;
    right: 12px;
    top: auto;
    bottom: max(12px, env(safe-area-inset-bottom));
    min-width: 0;
    width: auto;
    max-width: none;
    max-height: 75vh;
    overflow-y: auto;
    z-index: 9992;
    padding: 8px;
    border-radius: 16px;
  }

  .ss-ed-menu-item {
    padding: 11px 12px;
  }

  .ss-ed-meta-toggle {
    padding: 10px 12px;
    gap: 6px 8px;
  }

  .ss-ed-meta-summary {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ss-ed-pane {
    min-height: 55vh;
  }

  .ss-ed-pane-head {
    padding: 8px 10px;
  }

  .ss-ed-textarea {
    min-height: 360px;
    padding: 12px;
    font-size: 14px;
  }

  .ss-ed-media-card {
    flex-wrap: wrap;
  }

  .ss-ed-media-actions {
    width: 100%;
  }

  .ss-ed-preview-scroll {
    padding: 14px 14px 28px;
  }

  .ss-pv-block {
    margin: 0 -4px 4px;
    padding: 4px;
  }

  .ss-ed-modal-backdrop {
    padding: 10px;
  }

  .ss-ed-modal {
    padding: 16px;
    border-radius: 16px;
    max-height: 92vh;
  }

  .ss-ed-modal-textarea {
    min-height: 200px;
  }
}

@media (max-width: 640px) {
  .ss-ed-preview-doc :deep(.ss-bridge) {
    flex-direction: column;
  }

  .ss-ed-preview-doc :deep(.ss-bridge-node) {
    width: 100%;
  }

  .ss-ed-preview-doc :deep(.ss-bridge-arrow) {
    transform: rotate(90deg);
  }

  .ss-ed-preview-doc :deep(table) {
    display: block;
    overflow-x: auto;
    max-width: 100%;
  }

  .ss-ed-toast {
    left: 12px;
    right: 12px;
    bottom: max(14px, env(safe-area-inset-bottom));
    text-align: center;
  }
}

@media (max-width: 520px) {
  .ss-ed-connect-row .ss-ed-btn,
  .ss-ed-modal-foot .ss-ed-btn {
    width: 100%;
    justify-content: center;
  }

  .ss-ed-modal-foot {
    flex-wrap: wrap;
  }
}
</style>
