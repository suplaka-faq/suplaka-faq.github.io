import fs from 'node:fs/promises'
import path from 'node:path'

// Pure Node.js pre-build security & content audit (ZERO third-party imports).
// Must run BEFORE `npm run build` so untrusted PR files cannot execute code during build.

const ROOT = process.cwd()
const DOCS_DIR = path.join(ROOT, 'docs')
const PUBLIC_DIR = path.join(DOCS_DIR, 'public')
const IMAGES_DIR = path.join(PUBLIC_DIR, 'images')
const ALLOWLIST_PATH = path.join(ROOT, 'scripts', 'allowed-domains.json')

const MAX_IMAGE_BYTES = 500 * 1024 // 500 KB per WebP screenshot
const ALLOWED_FRONTMATTER_KEYS = new Set(['layout', 'title', 'ogTitle', 'description', 'ogCategory'])

const FORBIDDEN_ROOT_FILES = [
  /^\.npmrc$/i,
  /^postcss\.config\./i,
  /^\.postcssrc/i,
  /^vite\.config\./i,
  /^tailwind\.config\./i,
  /^CNAME$/i,
  /^\.domains$/i,
]

// Matches forbidden acronym in Latin or Cyrillic (including zero-width / dot tricks)
const FORBIDDEN_TERM_REGEX =
  /(?:v[\u200B-\u200D\uFEFF\u00AD._-]*[pр][\u200B-\u200D\uFEFF\u00AD._-]*n|в[\u200B-\u200D\uFEFF\u00AD._-]*п[\u200B-\u200D\uFEFF\u00AD._-]*н)/i
const FORBIDDEN_PHRASE_REGEX = /обход[а-яё\s-]{0,20}(?:бел(?:ых|ого)\s+списк|блокиров)/i
const DANGEROUS_SCHEME_REGEX = /\b(?:tg|vless|ss|vmess|trojan|javascript|vbscript):/i
const PROTOCOL_RELATIVE_REGEX = /(?:]\(\s*|href\s*=\s*["']?|src\s*=\s*["']?)\/\//i
const HTML_ENTITY_URL_REGEX = /(?:href|src)\s*=\s*["']?[^"'\s>]*&#/i
const URL_REGEX = /https?:\/\/[^\s)"'<>`]+/gi

const ALLOWED_DIV_CLASSES = new Set([
  'ss-grid-2',
  'ss-grid-3',
  'ss-info-card',
  'ss-info-card is-best',
  'ss-shots-grid',
])
const ALLOWED_SPAN_CLASSES = new Set(['ss-tag', 'ss-tag is-best', 'ss-step-badge'])
const ALLOWED_CATALOG_ICONS = new Set([
  'speed',
  'ping',
  'code',
  'route',
  'grid',
  'download',
  'shield',
  'radar',
  'help',
  'chat',
  'info',
  'book',
  'wrench',
  'globe',
  'zap',
])
const SAFE_SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const SAFE_SHOT_SRC_REGEX = /^\/images\/[a-z0-9/_-]+\.webp$/i
const SAFE_SHOT_SIZES = new Set(['normal', 'small', 'narrow'])
const SAFE_PLATFORM_OS_REGEX = /^(android|ios|desktop)(,(android|ios|desktop))*$/

function rel(absPath) {
  return path.relative(ROOT, absPath).replace(/\\/g, '/')
}

function hasWebpMagic(buf) {
  return (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  )
}

function isAllowedUrl(rawUrl, allowedPrefixes, exactUrls = []) {
  let parsed
  try {
    parsed = new URL(rawUrl)
  } catch {
    return { ok: false, reason: 'некорректный URL' }
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, reason: `протокол ${parsed.protocol} запрещён (только https:)` }
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'userinfo (логин/пароль в URL) запрещён' }
  }

  for (const exact of exactUrls) {
    let e
    try {
      e = new URL(exact)
    } catch {
      continue
    }
    if (
      parsed.origin === e.origin &&
      (parsed.pathname.replace(/\/+$/, '') || '/') === (e.pathname.replace(/\/+$/, '') || '/') &&
      parsed.search === e.search &&
      parsed.hash === e.hash
    ) {
      return { ok: true, host: parsed.hostname }
    }
  }

  for (const prefix of allowedPrefixes) {
    const p = new URL(prefix)
    if (parsed.origin !== p.origin) continue
    if (p.pathname === '/' || p.pathname === '') {
      return { ok: true, host: parsed.hostname }
    }
    const normPrefixPath = p.pathname.replace(/\/+$/, '')
    const normUrlPath = parsed.pathname.replace(/\/+$/, '')
    if (normUrlPath === normPrefixPath || normUrlPath.startsWith(`${normPrefixPath}/`)) {
      return { ok: true, host: parsed.hostname }
    }
  }
  return { ok: false, reason: `не входит в allowlist (${parsed.origin}${parsed.pathname})` }
}

async function scanTree(dir, errors, options = {}) {
  const { skipDirs = new Set() } = options
  const files = []
  let entries
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return files
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isSymbolicLink()) {
      errors.push(`[Security] Обнаружена символическая ссылка \`${rel(full)}\` — симлинки в репозитории запрещены.`)
      continue
    }
    if (entry.isDirectory()) {
      if (skipDirs.has(entry.name)) continue
      files.push(...(await scanTree(full, errors, options)))
    } else if (entry.isFile()) {
      files.push(full)
    }
  }
  return files
}

function stripCodeBlocksAndInline(text) {
  // Remove fenced code blocks ```...```
  let cleaned = text.replace(/^```[\s\S]*?^```/gm, '')
  // Remove inline code `...`
  cleaned = cleaned.replace(/`[^`\n]+`/g, '')
  return cleaned
}

function parseAttributes(attrString) {
  const attrs = []
  const re = /([:@#a-zA-Z_][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
  let m
  let consumed = ''
  while ((m = re.exec(attrString)) !== null) {
    const name = m[1]
    const value = m[2] ?? m[3] ?? m[4] ?? ''
    attrs.push({ name, value })
    consumed += m[0]
  }
  const leftover = attrString.replace(re, '').trim()
  return { attrs, leftover }
}

async function validateTag(tagName, isClosing, attrStr, fileRel, errors) {
  if (isClosing) {
    if (!['div', 'span', 'h4', 'p', 'PlatformOnly'].includes(tagName)) {
      errors.push(`[Security] Неразрешённый закрывающий тег \`</${tagName}>\` в \`${fileRel}\`.`)
    }
    return
  }

  const { attrs, leftover } = parseAttributes(attrStr)
  if (leftover) {
    errors.push(`[Security] Подозрительный синтаксис атрибутов в \`<${tagName}>\` в \`${fileRel}\`: \`${leftover}\`.`)
    return
  }

  for (const { name, value } of attrs) {
    const lower = name.toLowerCase()
    if (
      lower.startsWith('on') ||
      lower === 'style' ||
      lower.startsWith('v-') ||
      name.startsWith(':') ||
      name.startsWith('@') ||
      name.startsWith('#')
    ) {
      errors.push(`[Security] Запрещённый атрибут/директива \`${name}\` на теге \`<${tagName}>\` в \`${fileRel}\`.`)
      return
    }
    if (/javascript:|vbscript:|data:|&#|&colon;/i.test(value)) {
      errors.push(`[Security] Подозрительное значение атрибута \`${name}\` в \`${fileRel}\`.`)
      return
    }
  }

  if (tagName === 'div') {
    for (const { name, value } of attrs) {
      if (name !== 'class' || !ALLOWED_DIV_CLASSES.has(value.trim())) {
        errors.push(`[Security] Неразрешённый атрибут \`${name}="${value}"\` на \`<div>\` в \`${fileRel}\`.`)
      }
    }
    return
  }

  if (tagName === 'span') {
    for (const { name, value } of attrs) {
      if (name !== 'class' || !ALLOWED_SPAN_CLASSES.has(value.trim())) {
        errors.push(`[Security] Неразрешённый атрибут \`${name}="${value}"\` на \`<span>\` в \`${fileRel}\`.`)
      }
    }
    return
  }

  if (['h4', 'p', 'HomeDashboard', 'SupportChannels', 'AboutCredits', 'RefreshIcon', 'ArticleEditor'].includes(tagName)) {
    if (attrs.length > 0) {
      errors.push(`[Security] Тег \`<${tagName}>\` в \`${fileRel}\` не должен принимать атрибуты.`)
    }
    return
  }

  if (tagName === 'PlatformOnly') {
    if (attrs.length !== 1 || attrs[0].name !== 'os' || !SAFE_PLATFORM_OS_REGEX.test(attrs[0].value.trim())) {
      errors.push(`[Security] Некорректный атрибут на \`<PlatformOnly>\` в \`${fileRel}\`.`)
    }
    return
  }

  if (tagName === 'Shot') {
    const allowedShotAttrs = new Set(['src', 'alt', 'caption', 'size'])
    let src = ''
    for (const { name, value } of attrs) {
      if (!allowedShotAttrs.has(name)) {
        errors.push(`[Security] Неразрешённый атрибут \`${name}\` на \`<Shot>\` в \`${fileRel}\`.`)
      }
      if (name === 'src') src = value.trim()
      if (name === 'size' && !SAFE_SHOT_SIZES.has(value.trim())) {
        errors.push(`[Security] Некорректный size="${value}" на \`<Shot>\` в \`${fileRel}\`.`)
      }
    }
    if (!SAFE_SHOT_SRC_REGEX.test(src)) {
      errors.push(`[Security] Недопустимый \`src="${src}"\` в \`<Shot>\` в \`${fileRel}\` (допускается только \`/images/.../*.webp\`).`)
    } else {
      const diskPath = path.join(PUBLIC_DIR, src.replace(/^\/+/, ''))
      try {
        await fs.access(diskPath)
      } catch {
        errors.push(`[Images] Ссылка на отсутствующее изображение \`${src}\` в \`${fileRel}\`.`)
      }
    }
    return
  }

  if (tagName === 'BridgeDiagram') {
    if (attrs.length !== 1 || attrs[0].name !== 'nodes-json') {
      errors.push(`[Security] \`<BridgeDiagram>\` в \`${fileRel}\` допускает только статический атрибут \`nodes-json\`.`)
      return
    }
    try {
      const parsed = JSON.parse(attrs[0].value)
      if (!Array.isArray(parsed) || parsed.length === 0 || parsed.length > 6) {
        throw new Error('must be array of 1..6 nodes')
      }
      for (const node of parsed) {
        if (!node || typeof node.title !== 'string' || (node.sub !== undefined && typeof node.sub !== 'string')) {
          throw new Error('each node must have string title and optional string sub')
        }
        if (/[<>]/.test(node.title) || (node.sub && /[<>]/.test(node.sub))) {
          throw new Error('HTML brackets not allowed in BridgeDiagram nodes')
        }
      }
    } catch (err) {
      errors.push(`[Security] Некорректный \`nodes-json\` в \`<BridgeDiagram>\` в \`${fileRel}\`: ${err.message}`)
    }
    return
  }

  errors.push(`[Security] Неразрешённый HTML/Vue-тег \`<${tagName}>\` в \`${fileRel}\`.`)
}

async function auditFrontmatter(content, fileRel, errors) {
  const fmMatch = content.match(/^---([^\r\n]*)\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)
  if (!fmMatch) {
    errors.push(`[Frontmatter] В \`${fileRel}\` отсутствует корректный YAML frontmatter.`)
    return content
  }
  const lang = fmMatch[1].trim()
  if (lang !== '' && lang.toLowerCase() !== 'yaml') {
    errors.push(`[Security] В \`${fileRel}\` указан запрещённый движок frontmatter \`---${lang}\` (разрешён только YAML).`)
  }
  const fmBody = fmMatch[2]
  for (const line of fmBody.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const keyMatch = line.match(/^([a-zA-Z0-9_-]+)\s*:/)
    if (!keyMatch) {
      errors.push(`[Frontmatter] Неподдерживаемая многострочная/вложенная структура frontmatter в \`${fileRel}\`: \`${trimmed}\`.`)
      continue
    }
    const key = keyMatch[1]
    if (!ALLOWED_FRONTMATTER_KEYS.has(key)) {
      errors.push(`[Security] Запрещённый ключ frontmatter \`${key}\` в \`${fileRel}\` (разрешены: ${[...ALLOWED_FRONTMATTER_KEYS].join(', ')}).`)
    }
  }
  return content.slice(fmMatch[0].length)
}

async function main() {
  const errors = []
  const summary = { mdCount: 0, imageCount: 0, externalUrls: new Set() }

  // 1. Check root directory for symlinks & forbidden auto-loaded config files
  const rootEntries = await fs.readdir(ROOT, { withFileTypes: true })
  for (const entry of rootEntries) {
    const full = path.join(ROOT, entry.name)
    if (entry.isSymbolicLink()) {
      errors.push(`[Security] Символическая ссылка в корне репозитория: \`${entry.name}\`.`)
      continue
    }
    for (const pattern of FORBIDDEN_ROOT_FILES) {
      if (pattern.test(entry.name)) {
        errors.push(`[Security] Запрещённый конфигурационный файл в корне: \`${entry.name}\`.`)
      }
    }
  }

  // 2. Scan repository for symlinks (skip node_modules, .git, .vitepress/cache, .vitepress/dist)
  const repoFiles = await scanTree(ROOT, errors, {
    skipDirs: new Set(['node_modules', '.git', 'cache', 'dist']),
  })

  // 3. Enforce strict allowlist of files inside docs/ (outside docs/.vitepress/)
  const mdFiles = []
  const imageFiles = []
  const vitepressSourceFiles = []

  for (const file of repoFiles) {
    const relPath = rel(file)
    if (relPath.startsWith('docs/.vitepress/')) {
      if (/\.(vue|ts|mts|mjs|js)$/.test(relPath)) {
        vitepressSourceFiles.push(file)
      }
      continue
    }
    if (!relPath.startsWith('docs/')) continue

    if (relPath.startsWith('docs/public/images/')) {
      imageFiles.push(file)
    } else if (relPath.startsWith('docs/public/og/')) {
      if (!relPath.endsWith('.png')) {
        errors.push(`[Security] Неразрешённый файл в \`docs/public/og/\`: \`${relPath}\`.`)
      }
    } else if (relPath === 'docs/public/robots.txt' || relPath === 'docs/public/favicon.svg') {
      // Allowed static files
    } else if (relPath.startsWith('docs/public/')) {
      errors.push(`[Security] Неразрешённый файл в \`docs/public/\`: \`${relPath}\` (запрещены .html, .svg, .domains, CNAME и прочие файлы).`)
    } else if (relPath === 'docs/catalog.json') {
      // Validated separately below
    } else if (relPath.endsWith('.md')) {
      mdFiles.push(file)
    } else {
      errors.push(`[Security] Неразрешённый файл в \`docs/\`: \`${relPath}\` (допускаются только *.md, docs/catalog.json и одобренные файлы в docs/public/).`)
    }
  }

  // 4. Validate WebP magic bytes and file size BEFORE build/sharp ever runs
  summary.imageCount = imageFiles.length
  for (const imgFile of imageFiles) {
    const relPath = rel(imgFile)
    if (!relPath.toLowerCase().endsWith('.webp')) {
      errors.push(`[Images] Файл \`${relPath}\` имеет неверный формат — допускается только \`.webp\`.`)
      continue
    }
    const buf = await fs.readFile(imgFile)
    if (buf.length > MAX_IMAGE_BYTES) {
      errors.push(`[Images] Файл \`${relPath}\` весит ${(buf.length / 1024).toFixed(1)} КБ (лимит ${MAX_IMAGE_BYTES / 1024} КБ).`)
    }
    if (!hasWebpMagic(buf)) {
      errors.push(`[Security] Файл \`${relPath}\` не имеет сигнатуры WebP (RIFF....WEBP) — возможна подмена формата.`)
    }
  }

  // 5. Load allowed URL prefixes
  const allowlistRaw = JSON.parse(await fs.readFile(ALLOWLIST_PATH, 'utf8'))
  const allowedPrefixes = allowlistRaw.allowedPrefixes || []
  const exactUrls = allowlistRaw.exactUrls || []

  // 6. Audit all Markdown articles
  summary.mdCount = mdFiles.length
  for (const file of mdFiles) {
    const fileRel = rel(file)
    const content = await fs.readFile(file, 'utf8')

    // 6a. Frontmatter strict check
    const body = await auditFrontmatter(content, fileRel, errors)

    // 6b. Forbidden words / phrases across entire file
    content.split(/\r?\n/).forEach((line, idx) => {
      if (FORBIDDEN_TERM_REGEX.test(line)) {
        errors.push(`[Content] Недопустимый термин в \`${fileRel}:${idx + 1}\`. Используйте «подключение», «соединение», «клиент», «сервис» или «туннель».`)
      }
      if (FORBIDDEN_PHRASE_REGEX.test(line)) {
        errors.push(`[Content] Нежелательная формулировка в \`${fileRel}:${idx + 1}\` (замените на нейтральную формулировку работы в режиме БС).`)
      }
    })

    const prose = stripCodeBlocksAndInline(body)

    // 6c. Disallow VitePress @include, <<< snippets, HTML comments, Mustache {{ }}
    if (/<!--/.test(prose)) {
      errors.push(`[Security] HTML-комментарии (включая \`<!-- @include -->\`) запрещены в \`${fileRel}\`.`)
    }
    if (/^\s*<<</m.test(prose)) {
      errors.push(`[Security] Вставка файлов через \`<<<\` запрещена в \`${fileRel}\`.`)
    }
    if (/\{\{|\}\}/.test(prose)) {
      errors.push(`[Security] Vue-интерполяция \`{{ ... }}\` запрещена в \`${fileRel}\`.`)
    }

    // 6d. Validate every HTML/Vue tag against strict allowlist
    const tagRegex = /<(\/?)([A-Za-z][A-Za-z0-9-]*)((?:\s+[^<>]*?)?)\s*\/?>/g
    let proseWithoutTags = prose
    for (const m of prose.matchAll(tagRegex)) {
      const isClosing = m[1] === '/'
      const tagName = m[2]
      const attrStr = m[3] || ''
      await validateTag(tagName, isClosing, attrStr, fileRel, errors)
      proseWithoutTags = proseWithoutTags.replace(m[0], ' ')
    }

    // 6e. Check remaining markdown-it-attrs `{...}` (allow ONLY heading anchors `{#slug}` at end of heading)
    proseWithoutTags.split(/\r?\n/).forEach((line, idx) => {
      const withoutHeadingId = /^#{1,6}\s/.test(line)
        ? line.replace(/\s*\{#[a-z0-9-]+\}\s*$/, '')
        : line
      if (/\{[^}\n]+\}/.test(withoutHeadingId)) {
        errors.push(`[Security] Атрибуты \`{...}\` (markdown-it-attrs) запрещены вне ID заголовков в \`${fileRel}:${idx + 1}\`.`)
      }
    })

    // 6f. Check dangerous URL schemes, protocol-relative URLs, and HTML-entity obfuscation
    if (DANGEROUS_SCHEME_REGEX.test(prose)) {
      errors.push(`[Anti-Phishing] Обнаружена запрещённая схема ссылки (tg://, javascript:, vless:// и т.п.) в \`${fileRel}\`.`)
    }
    if (PROTOCOL_RELATIVE_REGEX.test(prose)) {
      errors.push(`[Anti-Phishing] Обнаружена protocol-relative ссылка (\`//...\`) в \`${fileRel}\`.`)
    }
    if (HTML_ENTITY_URL_REGEX.test(prose)) {
      errors.push(`[Anti-Phishing] Обнаружена обфускация URL через HTML-сущности в \`${fileRel}\`.`)
    }

    // 6g. Strict external URL allowlist (fail-closed)
    for (const match of prose.matchAll(URL_REGEX)) {
      const rawUrl = match[0].replace(/[.,;:!?)]+$/, '')
      const check = isAllowedUrl(rawUrl, allowedPrefixes, exactUrls)
      if (!check.ok) {
        errors.push(`[Anti-Phishing] Запрещённая ссылка \`${rawUrl}\` в \`${fileRel}\`: ${check.reason}.`)
      } else {
        summary.externalUrls.add(check.host)
      }
    }
  }

  // 7. Validate docs/catalog.json (navigation & home cards)
  const catalogPath = path.join(DOCS_DIR, 'catalog.json')
  try {
    const rawCatalog = await fs.readFile(catalogPath, 'utf8')
    if (FORBIDDEN_TERM_REGEX.test(rawCatalog) || FORBIDDEN_PHRASE_REGEX.test(rawCatalog)) {
      errors.push('[Content] В `docs/catalog.json` обнаружен запрещённый термин или нежелательная формулировка.')
    }
    const catalog = JSON.parse(rawCatalog)
    const checkTextField = (val, label) => {
      if (typeof val !== 'string' || !val.trim()) {
        errors.push(`[Catalog] Поле \`${label}\` в \`docs/catalog.json\` должно быть непустой строкой.`)
        return
      }
      if (/[<>]/.test(val)) {
        errors.push(`[Security] В поле \`${label}\` в \`docs/catalog.json\` запрещены HTML-символы \`<\` / \`>\`.`)
      }
    }
    const checkSlug = async (slug, label) => {
      if (typeof slug !== 'string' || !SAFE_SLUG_REGEX.test(slug)) {
        errors.push(`[Catalog] Некорректный slug \`${slug}\` в \`${label}\` (разрешены только строчная латиница, цифры и дефис).`)
        return
      }
      try {
        await fs.access(path.join(DOCS_DIR, slug, 'index.md'))
      } catch {
        errors.push(`[Catalog] Раздел \`${slug}\` в \`${label}\` ссылается на несуществующий файл \`docs/${slug}/index.md\`.`)
      }
    }

    if (!catalog?.cta || typeof catalog.cta !== 'object') {
      errors.push('[Catalog] В `docs/catalog.json` отсутствует блок `cta`.')
    } else {
      await checkSlug(catalog.cta.slug, 'cta.slug')
      checkTextField(catalog.cta.sidebarGroup, 'cta.sidebarGroup')
      checkTextField(catalog.cta.title, 'cta.title')
      checkTextField(catalog.cta.description, 'cta.description')
    }

    if (!Array.isArray(catalog?.groups) || catalog.groups.length === 0) {
      errors.push('[Catalog] В `docs/catalog.json` отсутствует непустой массив `groups`.')
    } else {
      for (let gIdx = 0; gIdx < catalog.groups.length; gIdx++) {
        const group = catalog.groups[gIdx]
        checkTextField(group?.title, `groups[${gIdx}].title`)
        if (group?.sidebarTitle !== undefined && group.sidebarTitle !== '') {
          checkTextField(group.sidebarTitle, `groups[${gIdx}].sidebarTitle`)
        }
        if (group?.columns !== undefined && group.columns !== 2 && group.columns !== 3) {
          errors.push(`[Catalog] Поле \`groups[${gIdx}].columns\` допускает только 2 или 3.`)
        }
        if (!Array.isArray(group?.items) || group.items.length === 0) {
          errors.push(`[Catalog] В \`groups[${gIdx}].items\` должен быть непустой список статей.`)
          continue
        }
        for (let iIdx = 0; iIdx < group.items.length; iIdx++) {
          const item = group.items[iIdx]
          const prefix = `groups[${gIdx}].items[${iIdx}]`
          await checkSlug(item?.slug, `${prefix}.slug`)
          checkTextField(item?.title, `${prefix}.title`)
          checkTextField(item?.description, `${prefix}.description`)
          if (item?.icon !== undefined && !ALLOWED_CATALOG_ICONS.has(item.icon)) {
            errors.push(`[Catalog] Неразрешённая иконка \`${item.icon}\` в \`${prefix}.icon\`.`)
          }
          if (item?.accent !== undefined && item.accent !== '' && item.accent !== 'amber') {
            errors.push(`[Catalog] Неразрешённый акцент \`${item.accent}\` в \`${prefix}.accent\`.`)
          }
        }
      }
    }
  } catch (err) {
    errors.push(`[Catalog] Ошибка чтения или парсинга \`docs/catalog.json\`: ${err.message}`)
  }

  // 8. Also scan VitePress theme source files for forbidden terms
  for (const vpFile of vitepressSourceFiles) {
    const content = (await fs.readFile(vpFile, 'utf8')).replace(/\bVPNav[A-Za-z]*\b/g, '')
    if (FORBIDDEN_TERM_REGEX.test(content)) {
      errors.push(`[Content] Недопустимый термин найден в \`${rel(vpFile)}\`.`)
    }
  }

  // Output summary
  const lines = [
    `## Результат pre-build аудита (audit:pre)`,
    ``,
    `- Markdown-статей проверено: **${summary.mdCount}**`,
    `- WebP-изображений проверено (магия + размер): **${summary.imageCount}**`,
    `- Внешние домены в статьях: ${[...summary.externalUrls].sort().map((d) => `\`${d}\``).join(', ') || 'нет'}`,
    ``,
  ]

  if (errors.length === 0) {
    lines.push(`**Статус: PRE-BUILD АУДИТ ПРОЙДЕН (0 ошибок)**`)
  } else {
    lines.push(`**Статус: НАЙДЕНЫ ОШИБКИ (${errors.length})**`, ``)
    for (const err of errors) lines.push(`- ${err}`)
  }

  const report = lines.join('\n')
  console.log(report)

  if (process.env.GITHUB_STEP_SUMMARY) {
    await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, `${report}\n\n`, 'utf8')
  }

  if (errors.length > 0) process.exit(1)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
