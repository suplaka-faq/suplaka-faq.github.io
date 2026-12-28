export interface DomainAllowlist {
  allowedPrefixes: string[]
  exactUrls: string[]
}

export interface ArticleInput {
  slug: string
  title: string
  ogTitle: string
  description: string
  ogCategory: string
  body: string
  showInCatalog?: boolean
  catalogTitle?: string
  catalogDescription?: string
}

export interface ValidationIssue {
  category: 'Meta' | 'Content' | 'Security' | 'Anti-Phishing' | 'Images' | 'Catalog'
  message: string
  line?: number
}

export const ALLOWED_CATEGORIES = [
  'С чего начать',
  'Скорость и задержка',
  'Настройка',
  'Справка',
  'Помощь',
  'Поддержка',
  'О проекте',
] as const

export const ALLOWED_DIV_CLASSES = new Set([
  'ss-grid-2',
  'ss-grid-3',
  'ss-info-card',
  'ss-info-card is-best',
  'ss-shots-grid',
])

export const ALLOWED_SPAN_CLASSES = new Set(['ss-tag', 'ss-tag is-best', 'ss-step-badge'])
export const SAFE_SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export const SAFE_SHOT_SRC_REGEX = /^\/images\/[a-z0-9/_-]+\.webp$/i
const SAFE_SHOT_SIZES = new Set(['normal', 'small', 'narrow'])
const SAFE_PLATFORM_OS_REGEX = /^(android|ios|desktop)(,(android|ios|desktop))*$/
const DANGEROUS_SCHEME_REGEX = /\b(?:tg|vless|ss|vmess|trojan|javascript|vbscript):/i
const PROTOCOL_RELATIVE_REGEX = /(?:]\(\s*|href\s*=\s*["']?|src\s*=\s*["']?)\/\//i
const HTML_ENTITY_URL_REGEX = /(?:href|src)\s*=\s*["']?[^"'\s>]*&#/i
const URL_REGEX = /https?:\/\/[^\s)"'<>`]+/gi
const FORBIDDEN_PHRASE_REGEX = /обход[а-яё\s-]{0,20}(?:бел(?:ых|ого)\s+списк|блокиров)/i

function buildRestrictedTermRegex(): RegExp {
  const sep = '[\\u200B-\\u200D\\uFEFF\\u00AD._-]*'
  const c1 = String.fromCharCode(118)
  const c2 = `[${String.fromCharCode(112)}${String.fromCharCode(1088)}]`
  const c3 = String.fromCharCode(110)
  const k1 = String.fromCharCode(1074)
  const k2 = String.fromCharCode(1087)
  const k3 = String.fromCharCode(1085)
  return new RegExp(`(?:${c1}${sep}${c2}${sep}${c3}|${k1}${sep}${k2}${sep}${k3})`, 'i')
}

const RESTRICTED_TERM_REGEX = buildRestrictedTermRegex()

export function stripCodeBlocksAndInline(text: string): string {
  let cleaned = text.replace(/^```[\s\S]*?^```/gm, (m) => m.replace(/[^\r\n]/g, ' '))
  cleaned = cleaned.replace(/`[^`\n]+`/g, (m) => ' '.repeat(m.length))
  return cleaned
}

export function isAllowedUrl(
  rawUrl: string,
  allowlist: DomainAllowlist,
): { ok: boolean; reason?: string } {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return { ok: false, reason: 'некорректный URL' }
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, reason: `протокол ${parsed.protocol} запрещён (только https:)` }
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'логин/пароль в URL запрещены' }
  }

  for (const exact of allowlist.exactUrls || []) {
    try {
      const e = new URL(exact)
      const p1 = parsed.pathname.replace(/\/+$/, '') || '/'
      const p2 = e.pathname.replace(/\/+$/, '') || '/'
      if (parsed.origin === e.origin && p1 === p2 && parsed.search === e.search && parsed.hash === e.hash) {
        return { ok: true }
      }
    } catch {
      continue
    }
  }

  for (const prefix of allowlist.allowedPrefixes || []) {
    try {
      const p = new URL(prefix)
      if (parsed.origin !== p.origin) continue
      if (p.pathname === '/' || p.pathname === '') return { ok: true }
      const normPrefixPath = p.pathname.replace(/\/+$/, '')
      const normUrlPath = parsed.pathname.replace(/\/+$/, '')
      if (normUrlPath === normPrefixPath || normUrlPath.startsWith(`${normPrefixPath}/`)) {
        return { ok: true }
      }
    } catch {
      continue
    }
  }

  return { ok: false, reason: `ссылка не входит в allowlist (${parsed.origin}${parsed.pathname})` }
}

function parseAttributes(attrString: string) {
  const attrs: Array<{ name: string; value: string }> = []
  const re = /([:@#a-zA-Z_][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
  let m: RegExpExecArray | null
  while ((m = re.exec(attrString)) !== null) {
    attrs.push({
      name: m[1],
      value: m[2] ?? m[3] ?? m[4] ?? '',
    })
  }
  const leftover = attrString.replace(re, '').trim()
  return { attrs, leftover }
}

function lineOfIndex(text: string, index: number): number {
  let line = 1
  for (let i = 0; i < index && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) line++
  }
  return line
}

export function validateArticle(
  input: ArticleInput,
  allowlist: DomainAllowlist,
  existingImages: Record<string, string[]>,
  pendingImagePaths: Set<string>,
): ValidationIssue[] {
  const issues: ValidationIssue[] = []

  // 1. Metadata validation
  const slug = input.slug.trim()
  if (!slug) {
    issues.push({ category: 'Meta', message: 'Укажите латинский slug статьи (например: smart-location).' })
  } else if (!SAFE_SLUG_REGEX.test(slug)) {
    issues.push({
      category: 'Meta',
      message: `Некорректный slug «${slug}»: допустимы только строчная латиница, цифры и дефис.`,
    })
  } else if (slug === 'editor') {
    issues.push({ category: 'Meta', message: 'Slug «editor» зарезервирован под сам редактор.' })
  }

  if (!input.title.trim()) {
    issues.push({ category: 'Meta', message: 'Заполните заголовок статьи (title).' })
  }
  if (!input.description.trim()) {
    issues.push({ category: 'Meta', message: 'Заполните краткое описание (description).' })
  }
  if (!ALLOWED_CATEGORIES.includes(input.ogCategory as (typeof ALLOWED_CATEGORIES)[number])) {
    issues.push({
      category: 'Meta',
      message: `Недопустимая категория «${input.ogCategory}». Выберите из списка.`,
    })
  }

  // Check meta fields for restricted terms
  const metaFields: Array<[string, string]> = [
    ['title', input.title],
    ['ogTitle', input.ogTitle],
    ['description', input.description],
    ['catalogTitle', input.catalogTitle || ''],
    ['catalogDescription', input.catalogDescription || ''],
  ]
  for (const [label, value] of metaFields) {
    if (!value) continue
    if (RESTRICTED_TERM_REGEX.test(value)) {
      issues.push({
        category: 'Content',
        message: `В поле «${label}» найден запрещённый 3-буквенный термин. Замените на «подключение», «соединение» или «клиент».`,
      })
    }
    if (FORBIDDEN_PHRASE_REGEX.test(value)) {
      issues.push({
        category: 'Content',
        message: `В поле «${label}» нежелательная формулировка. Используйте «работа при белых списках (БС)».`,
      })
    }
  }

  if (input.showInCatalog) {
    const cTitle = (input.catalogTitle || input.title).trim()
    const cDesc = (input.catalogDescription || input.description).trim()
    if (/[<>]/.test(cTitle) || /[<>]/.test(cDesc)) {
      issues.push({
        category: 'Catalog',
        message: 'В названии или описании карточки для меню запрещены символы < и >.',
      })
    }
  }

  // 2. Line-by-line restricted terms across full body (same as audit-pre)
  const lines = input.body.split(/\r?\n/)
  lines.forEach((line, idx) => {
    const lineNo = idx + 1
    if (RESTRICTED_TERM_REGEX.test(line)) {
      issues.push({
        category: 'Content',
        line: lineNo,
        message: 'Недопустимый 3-буквенный термин. Замените на «подключение», «соединение», «клиент», «сервис» или «туннель».',
      })
    }
    if (FORBIDDEN_PHRASE_REGEX.test(line)) {
      issues.push({
        category: 'Content',
        line: lineNo,
        message: 'Нежелательная формулировка. Замените на нейтральную формулировку работы при белых списках (БС).',
      })
    }
  })

  // 3. Prose checks (ignoring code blocks and inline code)
  const prose = stripCodeBlocksAndInline(input.body)

  for (const m of prose.matchAll(/<!--/g)) {
    issues.push({
      category: 'Security',
      line: lineOfIndex(prose, m.index ?? 0),
      message: 'HTML-комментарии (включая @include) запрещены.',
    })
  }
  for (const m of prose.matchAll(/^\s*<<</gm)) {
    issues.push({
      category: 'Security',
      line: lineOfIndex(prose, m.index ?? 0),
      message: 'Вставка файлов через <<< запрещена.',
    })
  }
  for (const m of prose.matchAll(/\{\{|\}\}/g)) {
    issues.push({
      category: 'Security',
      line: lineOfIndex(prose, m.index ?? 0),
      message: 'Vue-интерполяция {{ ... }} запрещена.',
    })
  }

  // Available images set (existing on disk + uploaded in this session)
  const allKnownImages = new Set<string>(pendingImagePaths)
  for (const list of Object.values(existingImages)) {
    for (const p of list) allKnownImages.add(p)
  }

  // 4. HTML / Vue tag allowlist
  const tagRegex = /<(\/?)([A-Za-z][A-Za-z0-9-]*)((?:\s+[^<>]*?)?)\s*\/?>/g
  let proseWithoutTags = prose
  for (const m of prose.matchAll(tagRegex)) {
    const isClosing = m[1] === '/'
    const tagName = m[2]
    const attrStr = m[3] || ''
    const lineNo = lineOfIndex(prose, m.index ?? 0)
    proseWithoutTags = proseWithoutTags.replace(m[0], (chunk) => chunk.replace(/[^\r\n]/g, ' '))

    if (isClosing) {
      if (!['div', 'span', 'h4', 'p', 'PlatformOnly'].includes(tagName)) {
        issues.push({
          category: 'Security',
          line: lineNo,
          message: `Неразрешённый закрывающий тег </${tagName}>.`,
        })
      }
      continue
    }

    const { attrs, leftover } = parseAttributes(attrStr)
    if (leftover) {
      issues.push({
        category: 'Security',
        line: lineNo,
        message: `Подозрительные атрибуты в <${tagName}>: ${leftover}`,
      })
      continue
    }

    let badAttr = false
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
        issues.push({
          category: 'Security',
          line: lineNo,
          message: `Запрещённый атрибут/директива «${name}» на <${tagName}>.`,
        })
        badAttr = true
        break
      }
      if (/javascript:|vbscript:|data:|&#|&colon;/i.test(value)) {
        issues.push({
          category: 'Security',
          line: lineNo,
          message: `Подозрительное значение атрибута «${name}» на <${tagName}>.`,
        })
        badAttr = true
        break
      }
    }
    if (badAttr) continue

    if (tagName === 'div') {
      for (const { name, value } of attrs) {
        if (name !== 'class' || !ALLOWED_DIV_CLASSES.has(value.trim())) {
          issues.push({
            category: 'Security',
            line: lineNo,
            message: `Неразрешённый атрибут ${name}="${value}" на <div>.`,
          })
        }
      }
    } else if (tagName === 'span') {
      for (const { name, value } of attrs) {
        if (name !== 'class' || !ALLOWED_SPAN_CLASSES.has(value.trim())) {
          issues.push({
            category: 'Security',
            line: lineNo,
            message: `Неразрешённый атрибут ${name}="${value}" на <span>.`,
          })
        }
      }
    } else if (['h4', 'p', 'RefreshIcon', 'SupportChannels', 'AboutCredits'].includes(tagName)) {
      if (attrs.length > 0) {
        issues.push({
          category: 'Security',
          line: lineNo,
          message: `Тег <${tagName}> не должен принимать атрибуты.`,
        })
      }
    } else if (tagName === 'PlatformOnly') {
      if (attrs.length !== 1 || attrs[0].name !== 'os' || !SAFE_PLATFORM_OS_REGEX.test(attrs[0].value.trim())) {
        issues.push({
          category: 'Security',
          line: lineNo,
          message: 'Некорректный атрибут os на <PlatformOnly> (допустимы android, ios, desktop через запятую).',
        })
      }
    } else if (tagName === 'Shot') {
      const allowedShotAttrs = new Set(['src', 'alt', 'caption', 'size'])
      let src = ''
      for (const { name, value } of attrs) {
        if (!allowedShotAttrs.has(name)) {
          issues.push({
            category: 'Security',
            line: lineNo,
            message: `Неразрешённый атрибут «${name}» на <Shot>.`,
          })
        }
        if (name === 'src') src = value.trim()
        if (name === 'size' && !SAFE_SHOT_SIZES.has(value.trim())) {
          issues.push({
            category: 'Security',
            line: lineNo,
            message: `Некорректный size="${value}" на <Shot> (normal, small или narrow).`,
          })
        }
      }
      if (!SAFE_SHOT_SRC_REGEX.test(src)) {
        issues.push({
          category: 'Security',
          line: lineNo,
          message: `Недопустимый src="${src}" в <Shot> (только /images/.../*.webp).`,
        })
      } else if (!allKnownImages.has(src)) {
        issues.push({
          category: 'Images',
          line: lineNo,
          message: `Скриншот ${src} не найден. Загрузите файл или проверьте путь.`,
        })
      }
    } else if (tagName === 'BridgeDiagram') {
      if (attrs.length !== 1 || attrs[0].name !== 'nodes-json') {
        issues.push({
          category: 'Security',
          line: lineNo,
          message: '<BridgeDiagram> допускает только статический атрибут nodes-json.',
        })
      } else {
        try {
          const parsed = JSON.parse(attrs[0].value)
          if (!Array.isArray(parsed) || parsed.length === 0 || parsed.length > 6) {
            throw new Error('должен быть массив из 1..6 узлов')
          }
          for (const node of parsed) {
            if (!node || typeof node.title !== 'string' || (node.sub !== undefined && typeof node.sub !== 'string')) {
              throw new Error('у каждого узла должен быть строковый title и опциональный sub')
            }
            if (/[<>]/.test(node.title) || (node.sub && /[<>]/.test(node.sub))) {
              throw new Error('символы < и > запрещены в BridgeDiagram')
            }
          }
        } catch (err) {
          issues.push({
            category: 'Security',
            line: lineNo,
            message: `Некорректный nodes-json в <BridgeDiagram>: ${(err as Error).message}`,
          })
        }
      }
    } else {
      issues.push({
        category: 'Security',
        line: lineNo,
        message: `Неразрешённый тег <${tagName}>.`,
      })
    }
  }

  // 5. markdown-it-attrs `{...}` outside heading anchors
  proseWithoutTags.split(/\r?\n/).forEach((line, idx) => {
    const withoutHeadingId = /^#{1,6}\s/.test(line)
      ? line.replace(/\s*\{#[a-z0-9-]+\}\s*$/, '')
      : line
    if (/\{[^}\n]+\}/.test(withoutHeadingId)) {
      issues.push({
        category: 'Security',
        line: idx + 1,
        message: 'Конструкции {...} запрещены вне якорей заголовков {#slug}.',
      })
    }
  })

  // 6. URL safety checks
  if (DANGEROUS_SCHEME_REGEX.test(prose)) {
    issues.push({
      category: 'Anti-Phishing',
      message: 'Обнаружена запрещённая схема ссылки (tg://, javascript:, vless:// и т.п.).',
    })
  }
  if (PROTOCOL_RELATIVE_REGEX.test(prose)) {
    issues.push({
      category: 'Anti-Phishing',
      message: 'Обнаружена protocol-relative ссылка (//...).',
    })
  }
  if (HTML_ENTITY_URL_REGEX.test(prose)) {
    issues.push({
      category: 'Anti-Phishing',
      message: 'Обнаружена обфускация URL через HTML-сущности.',
    })
  }

  for (const match of prose.matchAll(URL_REGEX)) {
    const rawUrl = match[0].replace(/[.,;:!?)]+$/, '')
    const check = isAllowedUrl(rawUrl, allowlist)
    if (!check.ok) {
      issues.push({
        category: 'Anti-Phishing',
        line: lineOfIndex(prose, match.index ?? 0),
        message: `Запрещённая ссылка ${rawUrl}: ${check.reason}.`,
      })
    }
  }

  return issues
}

export function formatIssuesForGpt(issues: ValidationIssue[], slug: string): string {
  const lines = [
    `В статье «${slug || 'черновик'}» нашлись замечания автопроверки. Исправь только их и верни обновлённый Markdown без лишних пояснений:`,
    '',
    ...issues.map((issue) => {
      const loc = issue.line ? ` (строка ${issue.line})` : ''
      return `- [${issue.category}]${loc} ${issue.message}`
    }),
  ]
  return lines.join('\n')
}
