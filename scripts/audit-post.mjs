import fs from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import { SITE_META } from '../docs/.vitepress/site-meta.mjs'

const ROOT = process.cwd()
const DOCS_DIR = path.join(ROOT, 'docs')
const PUBLIC_DIR = path.join(DOCS_DIR, 'public')
const DIST_DIR = path.join(DOCS_DIR, '.vitepress', 'dist')
const ALLOWLIST_PATH = path.join(ROOT, 'scripts', 'allowed-domains.json')
const CODEOWNERS_PATH = path.join(ROOT, '.github', 'CODEOWNERS')

const STRICT_RELEASE = process.env.STRICT_RELEASE === '1'
const EXTERNAL_FONT_REGEX = /fonts\.googleapis\.com|fonts\.gstatic\.com/i
const FORBIDDEN_TERM_REGEX =
  /(?:v[\u200B-\u200D\uFEFF\u00AD._-]*[pр][\u200B-\u200D\uFEFF\u00AD._-]*n|в[\u200B-\u200D\uFEFF\u00AD._-]*п[\u200B-\u200D\uFEFF\u00AD._-]*н)/i

function rel(absPath) {
  return path.relative(ROOT, absPath).replace(/\\/g, '/')
}

async function walkFiles(dir, errors) {
  const out = []
  let entries
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isSymbolicLink()) {
      errors.push(`[Security] Символическая ссылка в сборке/ресурсах: \`${rel(full)}\`.`)
      continue
    }
    if (entry.isDirectory()) {
      out.push(...(await walkFiles(full, errors)))
    } else if (entry.isFile()) {
      out.push(full)
    }
  }
  return out
}

function isAllowedExternalUrl(rawUrl, allowedPrefixes, exactUrls = []) {
  let parsed
  try {
    parsed = new URL(rawUrl)
  } catch {
    return false
  }
  if (parsed.protocol !== 'https:') return false
  if (parsed.username || parsed.password) return false

  for (const exact of exactUrls) {
    if (!exact) continue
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
      return true
    }
  }

  for (const prefix of allowedPrefixes) {
    if (!prefix) continue
    let p
    try {
      p = new URL(prefix)
    } catch {
      continue
    }
    if (parsed.origin !== p.origin) continue
    if (p.pathname === '/' || p.pathname === '') return true
    const normPrefixPath = p.pathname.replace(/\/+$/, '')
    const normUrlPath = parsed.pathname.replace(/\/+$/, '')
    if (normUrlPath === normPrefixPath || normUrlPath.startsWith(`${normPrefixPath}/`)) {
      return true
    }
  }
  return false
}

function isAllowedVitePressScript(attrs, body) {
  const trimmedBody = body.trim()
  // 1. Main VitePress app bundle
  if (/type="module"/.test(attrs) && /src="\/assets\/app\.[A-Za-z0-9_-]+\.js"/.test(attrs) && trimmedBody === '') {
    return true
  }
  // 2. VitePress theme bootstrap script
  if (/id="check-dark-mode"/.test(attrs) && trimmedBody.length < 400 && !/https?:|fetch\(|eval\(/i.test(trimmedBody)) {
    return true
  }
  // 3. VitePress macOS class helper
  if (/id="check-mac-os"/.test(attrs) && trimmedBody.length < 200 && !/https?:|fetch\(|eval\(/i.test(trimmedBody)) {
    return true
  }
  // 4. VitePress hash map / site data preload
  if (
    attrs.trim() === '' &&
    /^window\.__VP_(?:HASH_MAP|SITE_DATA)__=/.test(trimmedBody) &&
    !/fetch\(|eval\(|Function\(/i.test(trimmedBody)
  ) {
    return true
  }
  return false
}

async function auditImagesAndOg(errors, summary) {
  const imageFiles = await walkFiles(path.join(PUBLIC_DIR, 'images'), errors)
  const ogFiles = await walkFiles(path.join(PUBLIC_DIR, 'og'), errors)

  summary.imageCount = imageFiles.length
  summary.ogCount = ogFiles.length
  let totalBytes = 0

  for (const file of imageFiles) {
    const stat = await fs.stat(file)
    totalBytes += stat.size
    try {
      const meta = await sharp(file).metadata()
      if (meta.format !== 'webp') {
        errors.push(`[Security] Файл \`${rel(file)}\` имеет реальный формат \`${meta.format}\` вместо \`webp\`.`)
      }
      if (meta.exif || meta.xmp || meta.iptc || meta.icc || meta.hasProfile) {
        errors.push(`[Privacy] В \`${rel(file)}\` обнаружены метаданные (EXIF/XMP/IPTC/ICC). Запустите \`npm run images:optimize\`.`)
      }
    } catch (err) {
      errors.push(`[Images] Ошибка чтения \`${rel(file)}\`: ${err.message}`)
    }
  }

  for (const file of ogFiles) {
    try {
      const meta = await sharp(file).metadata()
      if (meta.format !== 'png') {
        errors.push(`[OG] Файл \`${rel(file)}\` имеет формат \`${meta.format}\` вместо \`png\`.`)
      }
      if (meta.exif || meta.xmp || meta.iptc || meta.icc || meta.hasProfile) {
        errors.push(`[Privacy] В OG-файле \`${rel(file)}\` обнаружены метаданные.`)
      }
    } catch (err) {
      errors.push(`[OG] Ошибка чтения \`${rel(file)}\`: ${err.message}`)
    }
  }

  summary.imagesTotalKB = Number((totalBytes / 1024).toFixed(1))
}

async function auditDist(errors, warnings, summary) {
  try {
    await fs.access(DIST_DIR)
  } catch {
    errors.push('[Build] Папка `docs/.vitepress/dist` не найдена. Сначала выполните `npm run build`.')
    return
  }

  const allowlistRaw = JSON.parse(await fs.readFile(ALLOWLIST_PATH, 'utf8'))
  const allowedPrefixes = [
    ...(allowlistRaw.allowedPrefixes || []),
    SITE_META.siteUrl,
    SITE_META.repoUrl,
    SITE_META.authorUrl,
  ].filter(Boolean)
  const exactUrls = (allowlistRaw.exactUrls || []).filter(Boolean)

  // 1. robots.txt check
  const robotsPath = path.join(DIST_DIR, 'robots.txt')
  try {
    const robots = await fs.readFile(robotsPath, 'utf8')
    if (!/User-agent:\s*TelegramBot[\s\S]*?Allow:\s*\//i.test(robots)) {
      errors.push('[SEO/TG] В `dist/robots.txt` отсутствует разрешение `Allow: /` для `TelegramBot`.')
    }
    if (!/User-agent:\s*\*[\s\S]*?Disallow:\s*\//i.test(robots)) {
      errors.push('[SEO] В `dist/robots.txt` отсутствует запрет `Disallow: /` для `User-agent: *`.')
    }
  } catch {
    errors.push('[SEO] Файл `dist/robots.txt` отсутствует.')
  }

  // 2. sitemap.xml must NOT exist
  try {
    await fs.access(path.join(DIST_DIR, 'sitemap.xml'))
    errors.push('[SEO] Найден `dist/sitemap.xml` — для неиндексируемого сайта он должен быть отключён.')
  } catch {
    // expected
  }

  const allDistFiles = await walkFiles(DIST_DIR, errors)

  // 3. Disallow unexpected SVG/dotfiles in dist/
  for (const file of allDistFiles) {
    const relDist = path.relative(DIST_DIR, file).replace(/\\/g, '/')
    const base = path.basename(relDist)
    if (relDist.endsWith('.svg') && relDist !== 'favicon.svg') {
      errors.push(`[Security] Неразрешённый SVG-файл в сборке: \`dist/${relDist}\`.`)
    }
    if (base === '.domains' || base === 'CNAME') {
      errors.push(`[Security] Неразрешённый файл домена в сборке: \`dist/${relDist}\`.`)
    }
  }

  // 4. Audit every built HTML file
  const htmlFiles = allDistFiles.filter((f) => f.endsWith('.html'))
  summary.htmlCount = htmlFiles.length

  for (const file of htmlFiles) {
    const html = await fs.readFile(file, 'utf8')
    const relPath = path.relative(DIST_DIR, file).replace(/\\/g, '/')

    // Required privacy & noindex meta tags
    if (!html.includes('name="referrer" content="no-referrer"')) {
      errors.push(`[Privacy] В \`dist/${relPath}\` отсутствует \`<meta name="referrer" content="no-referrer">\`.`)
    }
    if (!html.includes('name="robots" content="noindex, nofollow, noarchive, nosnippet, noimageindex"')) {
      errors.push(`[SEO] В \`dist/${relPath}\` отсутствует полный мета-тег \`robots\` с \`noindex\` и \`noimageindex\`.`)
    }
    if (!html.includes('name="googlebot" content="noindex, nofollow, noimageindex"')) {
      errors.push(`[SEO] В \`dist/${relPath}\` отсутствует мета-тег \`googlebot\` с \`noindex, noimageindex\`.`)
    }
    if (!html.includes('name="yandex" content="noindex, nofollow, noimageindex"')) {
      errors.push(`[SEO] В \`dist/${relPath}\` отсутствует мета-тег \`yandex\` с \`noindex, noimageindex\`.`)
    }
    if (EXTERNAL_FONT_REGEX.test(html)) {
      errors.push(`[Privacy] В \`dist/${relPath}\` обнаружена ссылка на внешние Google Fonts.`)
    }

    // Strict <script> allowlist in compiled HTML
    const scriptRegex = /<script([^>]*)>([\s\S]*?)<\/script>/gi
    let htmlWithoutScripts = html
    for (const m of html.matchAll(scriptRegex)) {
      if (!isAllowedVitePressScript(m[1] || '', m[2] || '')) {
        errors.push(`[Security] Обнаружен неожиданный тег \`<script>\` в \`dist/${relPath}\`.`)
      }
      htmlWithoutScripts = htmlWithoutScripts.replace(m[0], '')
    }

    // No inline event handlers in HTML
    if (/\son[a-z]+\s*=/i.test(htmlWithoutScripts)) {
      errors.push(`[Security] Обнаружен inline-обработчик события (\`on*=\`) в \`dist/${relPath}\`.`)
    }

    // No forbidden terms in visible HTML text and user-facing meta/alt/title attributes
    // (ignores VitePress internal CSS class names like VPNav / VPNavBar)
    const visibleText = htmlWithoutScripts
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
    const userAttrs = [...htmlWithoutScripts.matchAll(/\b(?:content|alt|title|aria-label)="([^"]*)"/gi)]
      .map((m) => m[1])
      .join(' ')
    if (FORBIDDEN_TERM_REGEX.test(visibleText) || FORBIDDEN_TERM_REGEX.test(userAttrs)) {
      errors.push(`[Content] В собранном \`dist/${relPath}\` обнаружен запрещённый термин.`)
    }

    // Verify og:image exists on disk (including 404.html)
    const ogImgMatch = html.match(/property="og:image" content="([^"]+)"/)
    if (!ogImgMatch) {
      errors.push(`[OG] В \`dist/${relPath}\` отсутствует мета-тег \`og:image\`.`)
    } else {
      const ogRel = ogImgMatch[1].replace(/^https?:\/\/[^/]+/, '').replace(/^\/+/, '')
      try {
        await fs.access(path.join(DIST_DIR, ogRel))
      } catch {
        errors.push(`[OG] Файл превью \`dist/${ogRel}\`, указанный в \`${relPath}\`, не найден.`)
      }
    }

    // Verify every external href/src in HTML against allowlist
    const attrUrlRegex = /\b(?:href|src|action|formaction)="([^"]+)"/gi
    for (const m of htmlWithoutScripts.matchAll(attrUrlRegex)) {
      const url = m[1].trim()
      if (!url || url.startsWith('#') || url.startsWith('/') && !url.startsWith('//') || url.startsWith('data:image/')) {
        continue
      }
      if (url.startsWith('//') || /^(?:javascript|vbscript|tg|vless|ss|vmess|trojan|http):/i.test(url)) {
        errors.push(`[Anti-Phishing] Небезопасная ссылка \`${url}\` в \`dist/${relPath}\`.`)
        continue
      }
      if (/^https:\/\//i.test(url) && !isAllowedExternalUrl(url, allowedPrefixes, exactUrls)) {
        errors.push(`[Anti-Phishing] Неразрешённая внешняя ссылка \`${url}\` в \`dist/${relPath}\`.`)
      }
    }

    // Placeholder check in built HTML
    if (html.includes('REPLACE_WITH_ORG') || html.includes('example.github.io')) {
      const msg = `[Release] В \`dist/${relPath}\` остались плейсхолдеры (\`REPLACE_WITH_ORG\` / \`example.github.io\`). Замените перед публикацией.`
      if (STRICT_RELEASE) errors.push(msg)
      else warnings.push(msg)
    }
  }

  // 5. Check compiled local search index (covers all <PlatformOnly> branches too!)
  const searchChunks = allDistFiles.filter((f) => path.basename(f).startsWith('@localSearchIndexroot'))
  for (const chunk of searchChunks) {
    const js = await fs.readFile(chunk, 'utf8')
    if (FORBIDDEN_TERM_REGEX.test(js)) {
      errors.push(`[Content] В поисковом индексе \`${rel(chunk)}\` обнаружен запрещённый термин (проверьте блоки \`<PlatformOnly>\`).`)
    }
  }

  // 6. Check CODEOWNERS placeholder on release builds
  try {
    const codeowners = await fs.readFile(CODEOWNERS_PATH, 'utf8')
    if (codeowners.includes('REPLACE_WITH_ORG')) {
      const msg = '[Release] В `.github/CODEOWNERS` остался плейсхолдер `REPLACE_WITH_ORG`.'
      if (STRICT_RELEASE) errors.push(msg)
      else warnings.push(msg)
    }
  } catch {
    errors.push('[Security] Файл `.github/CODEOWNERS` отсутствует.')
  }
}

async function main() {
  const errors = []
  const warnings = []
  const summary = {}

  await auditImagesAndOg(errors, summary)
  await auditDist(errors, warnings, summary)

  const uniqueWarnings = [...new Set(warnings)]
  const lines = [
    `## Результат post-build аудита (audit:post)`,
    ``,
    `- HTML-страниц проверено: **${summary.htmlCount ?? 0}**`,
    `- WebP-изображений без EXIF/ICC: **${summary.imageCount ?? 0}** (${summary.imagesTotalKB ?? 0} КБ)`,
    `- OG-карточек PNG без метаданных: **${summary.ogCount ?? 0}**`,
    ``,
  ]

  if (errors.length === 0) {
    lines.push(`**Статус: POST-BUILD АУДИТ ПРОЙДЕН (0 ошибок)**`)
  } else {
    lines.push(`**Статус: НАЙДЕНЫ ОШИБКИ (${errors.length})**`, ``)
    for (const err of errors) lines.push(`- ${err}`)
  }

  if (uniqueWarnings.length > 0) {
    lines.push(``, `### Предупреждения (блокируются при \`STRICT_RELEASE=1\` в deploy)`)
    for (const warn of uniqueWarnings.slice(0, 5)) lines.push(`- ${warn}`)
    if (uniqueWarnings.length > 5) {
      lines.push(`- …и ещё ${uniqueWarnings.length - 5} аналогичных предупреждений`)
    }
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
