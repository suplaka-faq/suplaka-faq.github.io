export interface CatalogItem {
  slug: string
  title: string
  description: string
  icon?: string
  accent?: string
}

export interface CatalogGroup {
  title: string
  sidebarTitle?: string
  columns?: number
  tile?: boolean
  items: CatalogItem[]
}

export interface CatalogData {
  cta: {
    slug: string
    sidebarGroup: string
    title: string
    description: string
  }
  groups: CatalogGroup[]
}

export interface PendingImage {
  id: string
  fileName: string
  webPath: string
  diskPath: string
  bytes: Uint8Array
  sizeBytes: number
  width: number
  height: number
  previewUrl: string
}

const MAX_WEBP_BYTES = 490 * 1024
const MAX_DIMENSION = 1600

const TRANSLIT_MAP: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
}

export function transliterateSlug(title: string): string {
  const lower = String(title || '').toLowerCase()
  let out = ''
  for (const ch of lower) {
    out += TRANSLIT_MAP[ch] !== undefined ? TRANSLIT_MAP[ch] : ch
  }
  return out
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
}

export function sanitizeImageName(rawName: string): string {
  const base = rawName.replace(/\.[^.]+$/, '')
  const slug = transliterateSlug(base)
  return (slug || `shot-${Date.now().toString(36)}`).slice(0, 40)
}

export interface ParsedGptResult {
  title?: string
  ogTitle?: string
  description?: string
  ogCategory?: string
  body: string
}

export function parseGptPaste(raw: string): ParsedGptResult {
  let text = String(raw || '').trim()
  // Unwrap single outer ```markdown ... ``` or ````markdown ... ````
  const fenceMatch = text.match(/^(`{3,4})(?:markdown|md)?\r?\n([\s\S]*?)\r?\n\1$/)
  if (fenceMatch) {
    text = fenceMatch[2].trim()
  }

  const result: ParsedGptResult = { body: text }

  // Parse optional YAML frontmatter block
  const fmMatch = text.match(/^---(?:yaml)?\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/i)
  if (fmMatch) {
    const fmBody = fmMatch[1]
    for (const line of fmBody.split(/\r?\n/)) {
      const m = line.match(/^([a-zA-Z]+)\s*:\s*(.*)$/)
      if (!m) continue
      const key = m[1]
      const val = m[2].trim().replace(/^["'](.*)["']$/, '$1')
      if (key === 'title' && val) result.title = val
      else if (key === 'ogTitle' && val) result.ogTitle = val
      else if (key === 'description' && val) result.description = val
      else if (key === 'ogCategory' && val) result.ogCategory = val
    }
    result.body = text.slice(fmMatch[0].length).replace(/^\r?\n/, '')
  }

  // Fallback title from first H1 if missing
  if (!result.title) {
    const h1 = result.body.match(/^#\s+(.+)$/m)
    if (h1) result.title = h1[1].replace(/\s*\{#[a-z0-9-]+\}\s*$/, '').trim()
  }

  return result
}

function yamlValue(value: string): string {
  const clean = value.replace(/\r?\n/g, ' ').trim()
  if (!clean) return '""'
  if (/[:#[\]{}&*!|>'"%@`]|^\s|\s$/.test(clean)) {
    return JSON.stringify(clean)
  }
  return clean
}

export function buildMarkdownFile(
  meta: { title: string; ogTitle: string; description: string; ogCategory: string },
  body: string,
): string {
  const lines = [
    '---',
    `title: ${yamlValue(meta.title)}`,
    `ogTitle: ${yamlValue(meta.ogTitle || meta.title)}`,
    `description: ${yamlValue(meta.description)}`,
    `ogCategory: ${yamlValue(meta.ogCategory || 'Справка')}`,
    '---',
    '',
    body.replace(/^\r?\n+/, '').replace(/\s+$/, ''),
    '',
  ]
  return lines.join('\n')
}

export async function convertImageToWebp(file: File, slug: string): Promise<PendingImage> {
  const bitmap = await createImageBitmap(file)
  try {
    const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height))
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Не удалось инициализировать Canvas для конвертации в WebP.')
    ctx.drawImage(bitmap, 0, 0, width, height)

    const qualities = [0.84, 0.78, 0.72, 0.65]
    let chosen: Blob | null = null
    for (const q of qualities) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/webp', q),
      )
      if (!blob) throw new Error('Браузер не смог закодировать изображение в WebP.')
      chosen = blob
      if (blob.size <= MAX_WEBP_BYTES) break
    }
    if (!chosen) throw new Error('Не удалось сформировать WebP-файл.')

    const buffer = await chosen.arrayBuffer()
    const bytes = new Uint8Array(buffer)
    const safeSlug = transliterateSlug(slug) || 'draft'
    const fileName = `${sanitizeImageName(file.name)}.webp`
    const webPath = `/images/${safeSlug}/${fileName}`
    const diskPath = `docs/public/images/${safeSlug}/${fileName}`
    const previewUrl = URL.createObjectURL(chosen)

    return {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      fileName,
      webPath,
      diskPath,
      bytes,
      sizeBytes: bytes.length,
      width,
      height,
      previewUrl,
    }
  } finally {
    bitmap.close()
  }
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

export function downloadTextFile(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function downloadBinaryFile(
  filename: string,
  bytes: Uint8Array,
  mimeType = 'application/octet-stream',
) {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  const blob = new Blob([copy], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function buildGitHubWebSubmitUrl(options: {
  repoUrl: string
  baseBranch: string
  slug: string
  title: string
  isNew: boolean
  articleContent: string
}): { url: string; prefilled: boolean } {
  const cleanRepo = options.repoUrl.replace(/\/+$/, '')
  const branch = encodeURIComponent(options.baseBranch)

  if (!options.isNew) {
    return {
      url: `${cleanRepo}/edit/${branch}/docs/${encodeURIComponent(options.slug)}/index.md`,
      prefilled: false,
    }
  }

  const base =
    `${cleanRepo}/new/${branch}` +
    `?filename=${encodeURIComponent(`docs/${options.slug}/index.md`)}` +
    `&message=${encodeURIComponent(`docs: новая статья ${options.slug}`)}`

  const encodedValue = encodeURIComponent(options.articleContent)
  if (encodedValue.length <= 6500) {
    return {
      url: `${base}&value=${encodedValue}`,
      prefilled: true,
    }
  }

  return {
    url: base,
    prefilled: false,
  }
}

export function buildCatalogHintText(options: {
  slug: string
  groupTitle: string
  cardTitle: string
  cardDescription: string
  icon: string
}): string {
  const entry = {
    slug: options.slug,
    title: options.cardTitle,
    description: options.cardDescription,
    icon: options.icon || 'info',
  }
  return `Группа в меню: ${options.groupTitle}\n${JSON.stringify(entry, null, 2)}`
}

// File System Access API (Chrome / Edge desktop)
export type FsDirHandle = FileSystemDirectoryHandle

export async function pickLocalProjectDir(): Promise<FsDirHandle> {
  const picker = (window as unknown as { showDirectoryPicker?: (opts: object) => Promise<FsDirHandle> })
    .showDirectoryPicker
  if (!picker) {
    throw new Error('Ваш браузер не поддерживает прямую запись в папку. Используйте Chrome/Edge или GitHub-токен.')
  }
  return picker({ mode: 'readwrite' })
}

async function writeRelativeFile(
  root: FsDirHandle,
  relPath: string,
  data: string | Uint8Array,
) {
  const parts = relPath.split('/').filter(Boolean)
  let dir = root
  for (let i = 0; i < parts.length - 1; i++) {
    dir = await dir.getDirectoryHandle(parts[i], { create: true })
  }
  const fileHandle = await dir.getFileHandle(parts[parts.length - 1], { create: true })
  const writable = await fileHandle.createWritable()
  if (typeof data === 'string') {
    await writable.write(data)
  } else {
    const copy = new Uint8Array(data.byteLength)
    copy.set(data)
    await writable.write(copy)
  }
  await writable.close()
}

export async function saveChangesLocally(
  root: FsDirHandle,
  payload: {
    articlePath: string
    articleContent: string
    catalogJson?: string
    images: PendingImage[]
  },
) {
  await writeRelativeFile(root, payload.articlePath, payload.articleContent)
  if (payload.catalogJson !== undefined) {
    await writeRelativeFile(root, 'docs/catalog.json', payload.catalogJson)
  }
  for (const img of payload.images) {
    await writeRelativeFile(root, img.diskPath, img.bytes)
  }
}

function parseRepoSlug(repoUrl: string): { owner: string; repo: string } {
  const m = repoUrl.match(/github\.com\/([^/]+)\/([^/]+?)(?:\.git|\/)?$/i)
  if (!m) return { owner: 'suplaka-faq', repo: 'suplaka-faq.github.io' }
  return { owner: m[1], repo: m[2] }
}

async function ghFetch(url: string, token: string, init?: RequestInit) {
  const res = await fetch(url, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  })
  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(`GitHub API ${res.status}: ${errText.slice(0, 220) || res.statusText}`)
  }
  return res.json()
}

export async function createPullRequestWithToken(options: {
  token: string
  repoUrl: string
  baseBranch: string
  slug: string
  title: string
  isNew: boolean
  articlePath: string
  articleContent: string
  catalogJson?: string
  images: PendingImage[]
}): Promise<{ prUrl: string; branch: string }> {
  const { owner, repo } = parseRepoSlug(options.repoUrl)
  const apiBase = `https://api.github.com/repos/${owner}/${repo}`

  // 1. Get base branch ref and commit tree
  const refData = await ghFetch(`${apiBase}/git/ref/heads/${encodeURIComponent(options.baseBranch)}`, options.token)
  const baseCommitSha: string = refData.object.sha
  const baseCommit = await ghFetch(`${apiBase}/git/commits/${baseCommitSha}`, options.token)
  const baseTreeSha: string = baseCommit.tree.sha

  // 2. Create blobs for all changed files
  const treeItems: Array<{ path: string; mode: string; type: string; sha: string }> = []

  const articleBlob = await ghFetch(`${apiBase}/git/blobs`, options.token, {
    method: 'POST',
    body: JSON.stringify({ content: options.articleContent, encoding: 'utf-8' }),
  })
  treeItems.push({ path: options.articlePath, mode: '100644', type: 'blob', sha: articleBlob.sha })

  if (options.catalogJson !== undefined) {
    const catBlob = await ghFetch(`${apiBase}/git/blobs`, options.token, {
      method: 'POST',
      body: JSON.stringify({ content: options.catalogJson, encoding: 'utf-8' }),
    })
    treeItems.push({ path: 'docs/catalog.json', mode: '100644', type: 'blob', sha: catBlob.sha })
  }

  for (const img of options.images) {
    const imgBlob = await ghFetch(`${apiBase}/git/blobs`, options.token, {
      method: 'POST',
      body: JSON.stringify({ content: bytesToBase64(img.bytes), encoding: 'base64' }),
    })
    treeItems.push({ path: img.diskPath, mode: '100644', type: 'blob', sha: imgBlob.sha })
  }

  // 3. Create tree & commit
  const newTree = await ghFetch(`${apiBase}/git/trees`, options.token, {
    method: 'POST',
    body: JSON.stringify({ base_tree: baseTreeSha, tree: treeItems }),
  })

  const commitMsg = `${options.isNew ? 'docs: новая статья' : 'docs: обновление статьи'} ${options.slug}`
  const newCommit = await ghFetch(`${apiBase}/git/commits`, options.token, {
    method: 'POST',
    body: JSON.stringify({
      message: commitMsg,
      tree: newTree.sha,
      parents: [baseCommitSha],
    }),
  })

  // 4. Create branch
  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 12)
  const branch = `editor/${options.slug}-${stamp}`
  await ghFetch(`${apiBase}/git/refs`, options.token, {
    method: 'POST',
    body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: newCommit.sha }),
  })

  // 5. Open Pull Request
  const pr = await ghFetch(`${apiBase}/pulls`, options.token, {
    method: 'POST',
    body: JSON.stringify({
      title: `${options.isNew ? 'Новая статья' : 'Правка статьи'}: ${options.title}`,
      head: branch,
      base: options.baseBranch,
      body: [
        `Предложено через встроенный редактор \`/editor/\`.`,
        '',
        `- Статья: \`${options.articlePath}\``,
        options.catalogJson !== undefined ? `- Обновлена навигация: \`docs/catalog.json\`` : '',
        options.images.length ? `- Загружено WebP-скриншотов: **${options.images.length}**` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    }),
  })

  return { prUrl: pr.html_url as string, branch }
}

export function parsePrNumber(raw: string): number | null {
  const s = String(raw || '').trim()
  if (!s) return null
  const numMatch = s.match(/^#?(\d+)$/)
  if (numMatch) {
    const n = Number(numMatch[1])
    return Number.isInteger(n) && n > 0 ? n : null
  }
  const urlMatch = s.match(/\/pull\/(\d+)(?:[/?#]|$)/i)
  if (urlMatch) {
    const n = Number(urlMatch[1])
    return Number.isInteger(n) && n > 0 ? n : null
  }
  return null
}

export function hasWebpMagic(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  )
}

export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/[\r\n\s]/g, '')
  const binary = atob(clean)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

export function base64ToUtf8(b64: string): string {
  return new TextDecoder('utf-8').decode(base64ToBytes(b64))
}

export interface LoadedPrArticle {
  slug: string
  path: string
  status: string
  parsed: ParsedGptResult
}

export interface LoadedPrPreview {
  number: number
  title: string
  author: string
  state: string
  htmlUrl: string
  articles: LoadedPrArticle[]
  images: PendingImage[]
  touchedCatalog: boolean
  catalogData: CatalogData | null
}

async function ghPublicFetch(url: string, token?: string) {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
  }
  if (token && token.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`
  }
  const res = await fetch(url, { headers })
  if (!res.ok) {
    if (res.status === 404) {
      throw new Error('NOT_FOUND')
    }
    if (res.status === 403 || res.status === 429) {
      throw new Error('RATE_LIMIT')
    }
    const errText = await res.text().catch(() => '')
    throw new Error(`GitHub API ${res.status}: ${errText.slice(0, 180) || res.statusText}`)
  }
  return res.json()
}

async function fetchBlobBase64(apiBase: string, file: { sha?: string; contents_url?: string }, token?: string): Promise<string> {
  if (file.sha) {
    try {
      const blob = await ghPublicFetch(`${apiBase}/git/blobs/${encodeURIComponent(file.sha)}`, token)
      if (typeof blob?.content === 'string') return blob.content
    } catch (err) {
      if ((err as Error).message === 'RATE_LIMIT') throw err
      // Fallback to contents_url below
    }
  }
  if (file.contents_url) {
    const contentData = await ghPublicFetch(file.contents_url, token)
    if (typeof contentData?.content === 'string') return contentData.content
  }
  throw new Error('Не удалось загрузить содержимое файла из GitHub API.')
}

export async function fetchPullRequestForPreview(options: {
  repoUrl: string
  prNumber: number
  token?: string
}): Promise<LoadedPrPreview> {
  const { owner, repo } = parseRepoSlug(options.repoUrl)
  const apiBase = `https://api.github.com/repos/${owner}/${repo}`
  const prNumber = options.prNumber
  const token = options.token

  let prData: {
    number: number
    title: string
    state: string
    html_url: string
    user?: { login?: string }
  }
  try {
    prData = await ghPublicFetch(`${apiBase}/pulls/${prNumber}`, token)
  } catch (err) {
    const msg = (err as Error).message
    if (msg === 'NOT_FOUND') throw new Error(`PR #${prNumber} не найден в репозитории.`)
    if (msg === 'RATE_LIMIT') {
      throw new Error('Превышен лимит анонимных запросов GitHub API (60/час). Сохраните токен в блоке «Для мейнтейнеров».')
    }
    throw err
  }

  let files: Array<{
    filename: string
    status: string
    sha?: string
    contents_url?: string
  }>
  try {
    files = await ghPublicFetch(`${apiBase}/pulls/${prNumber}/files?per_page=100`, token)
  } catch (err) {
    const msg = (err as Error).message
    if (msg === 'RATE_LIMIT') {
      throw new Error('Превышен лимит анонимных запросов GitHub API (60/час). Сохраните токен в блоке «Для мейнтейнеров».')
    }
    throw err
  }

  const articles: LoadedPrArticle[] = []
  const images: PendingImage[] = []
  let touchedCatalog = false
  let catalogData: CatalogData | null = null

  for (const file of files) {
    if (file.status === 'removed') continue

    const articleMatch = file.filename.match(/^docs\/([a-z0-9-]+)\/index\.md$/)
    if (articleMatch && articleMatch[1] !== 'editor') {
      const b64 = await fetchBlobBase64(apiBase, file, token)
      const rawText = base64ToUtf8(b64)
      articles.push({
        slug: articleMatch[1],
        path: file.filename,
        status: file.status,
        parsed: parseGptPaste(rawText),
      })
      continue
    }

    const imgMatch = file.filename.match(/^docs\/public\/images\/([a-z0-9-]+)\/([^/]+\.webp)$/i)
    if (imgMatch) {
      try {
        const b64 = await fetchBlobBase64(apiBase, file, token)
        const bytes = base64ToBytes(b64)
        if (bytes.length > 500 * 1024 || !hasWebpMagic(bytes)) continue
        const copy = new Uint8Array(bytes.byteLength)
        copy.set(bytes)
        const blob = new Blob([copy], { type: 'image/webp' })
        let width = 0
        let height = 0
        try {
          const bmp = await createImageBitmap(blob)
          width = bmp.width
          height = bmp.height
          bmp.close()
        } catch {
          // Ignore dimension probe failures
        }
        const previewUrl = URL.createObjectURL(blob)
        images.push({
          id: `pr-${prNumber}-${imgMatch[1]}-${imgMatch[2]}`,
          fileName: imgMatch[2],
          webPath: `/images/${imgMatch[1]}/${imgMatch[2]}`,
          diskPath: file.filename,
          bytes,
          sizeBytes: bytes.length,
          width,
          height,
          previewUrl,
        })
      } catch {
        // Skip unreadable image blobs
      }
      continue
    }

    if (file.filename === 'docs/catalog.json') {
      touchedCatalog = true
      try {
        const b64 = await fetchBlobBase64(apiBase, file, token)
        catalogData = JSON.parse(base64ToUtf8(b64)) as CatalogData
      } catch {
        catalogData = null
      }
    }
  }

  if (articles.length === 0) {
    for (const img of images) URL.revokeObjectURL(img.previewUrl)
    throw new Error(`В PR #${prNumber} нет изменённых статей docs/<slug>/index.md.`)
  }

  return {
    number: prData.number,
    title: prData.title || `PR #${prNumber}`,
    author: prData.user?.login || 'unknown',
    state: prData.state || 'open',
    htmlUrl: prData.html_url,
    articles,
    images,
    touchedCatalog,
    catalogData,
  }
}
