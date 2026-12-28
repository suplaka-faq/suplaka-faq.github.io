import { ALLOWED_DIV_CLASSES, ALLOWED_SPAN_CLASSES, SAFE_SHOT_SRC_REGEX } from './validator'

export type PreviewOs = 'android' | 'ios' | 'desktop'

export type PreviewBlockKind =
  | 'heading'
  | 'paragraph'
  | 'list'
  | 'cards'
  | 'shot'
  | 'diagram'
  | 'callout'
  | 'platform'
  | 'code'
  | 'table'
  | 'quote'
  | 'hr'

export interface PreviewBlock {
  id: string
  kind: PreviewBlockKind
  label: string
  startLine: number // 0-indexed inclusive
  endLine: number // 0-indexed inclusive
  html: string
  hiddenForOs?: boolean
  osLabel?: string
}

function escapeHtml(text: string): string {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function sanitizeHref(raw: string): string {
  const url = raw.trim()
  if (url.startsWith('/') && !url.startsWith('//')) return escapeHtml(url)
  if (url.startsWith('#')) return escapeHtml(url)
  if (/^https:\/\//i.test(url)) return escapeHtml(url)
  return '#'
}

function parseAttrs(attrString: string): Record<string, string> {
  const out: Record<string, string> = {}
  const re = /([a-zA-Z_][\w:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
  let m: RegExpExecArray | null
  while ((m = re.exec(attrString)) !== null) {
    out[m[1]] = m[2] ?? m[3] ?? m[4] ?? ''
  }
  return out
}

const REFRESH_ICON_HTML =
  '<span class="ss-inline-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg></span>'

const OS_LABEL_MAP: Record<string, string> = {
  android: 'Android',
  ios: 'iOS',
  desktop: 'ПК',
}

function formatOsList(raw: string): string {
  const parts = raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .map((os) => OS_LABEL_MAP[os] || os)
  return parts.length > 0 ? `Только для ${parts.join(', ')}` : 'Для выбранной ОС'
}

const CALLOUT_LABELS: Record<string, string> = {
  tip: 'Совет',
  warning: 'Важно',
  info: 'Справка',
  danger: 'Внимание',
  details: 'Спойлер',
}

const CALLOUT_DEFAULT_TITLES: Record<string, string> = {
  tip: 'Совет',
  warning: 'Важно',
  info: 'Справка',
  danger: 'Внимание',
  details: 'Подробнее',
}

function renderShot(attrStr: string, pendingPreviewUrls: Map<string, string>): string {
  const attrs = parseAttrs(attrStr)
  const rawSrc = (attrs.src || '').trim()
  if (!SAFE_SHOT_SRC_REGEX.test(rawSrc)) {
    return `<div class="ss-preview-warn">Недопустимый src: ${escapeHtml(rawSrc)}</div>`
  }
  const src = pendingPreviewUrls.get(rawSrc) || rawSrc
  const alt = escapeHtml(attrs.alt || '')
  const caption = attrs.caption ? `<figcaption>${escapeHtml(attrs.caption)}</figcaption>` : ''
  const sizeClass =
    attrs.size === 'small' ? ' is-small' : attrs.size === 'narrow' ? ' is-narrow' : ''
  return `<figure class="ss-shot${sizeClass}"><div class="ss-shot-preview-frame"><img src="${escapeHtml(src)}" alt="${alt}" loading="lazy" /></div>${caption}</figure>`
}

function renderBridgeDiagram(attrStr: string): string {
  const attrs = parseAttrs(attrStr)
  const rawJson = attrs['nodes-json']
  if (!rawJson) return '<div class="ss-preview-warn">BridgeDiagram: отсутствует nodes-json</div>'
  try {
    const parsed = JSON.parse(rawJson)
    if (!Array.isArray(parsed)) throw new Error('не массив')
    const nodes = parsed
      .filter((n) => n && typeof n.title === 'string')
      .slice(0, 6)
      .map((n, idx, arr) => {
        const sub = typeof n.sub === 'string' && n.sub ? `<small>${escapeHtml(n.sub)}</small>` : ''
        const arrow =
          idx < arr.length - 1 ? '<span class="ss-bridge-arrow" aria-hidden="true">→</span>' : ''
        return `<div class="ss-bridge-node"><strong>${escapeHtml(n.title)}</strong>${sub}</div>${arrow}`
      })
      .join('')
    return `<div class="ss-bridge">${nodes}</div>`
  } catch {
    return '<div class="ss-preview-warn">BridgeDiagram: некорректный JSON</div>'
  }
}

function renderInline(raw: string, placeholders: Map<string, string>): string {
  const codeTokens: string[] = []
  let work = raw.replace(/`([^`\n]+)`/g, (_m, code) => {
    const idx = codeTokens.push(`<code>${escapeHtml(code)}</code>`) - 1
    return `\u0000CODE_${idx}\u0000`
  })

  work = escapeHtml(work)

  // Links [text](url)
  work = work.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label, href) => {
    const safe = sanitizeHref(href)
    const ext = /^https:\/\//i.test(href.trim()) ? ' target="_blank" rel="noopener noreferrer"' : ''
    return `<a href="${safe}"${ext}>${label}</a>`
  })

  // Bold & italic
  work = work.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  work = work.replace(/\*([^*\n]+)\*/g, '<em>$1</em>')

  // Restore inline code
  work = work.replace(/\u0000CODE_(\d+)\u0000/g, (_m, idx) => codeTokens[Number(idx)] || '')

  // Restore safe HTML tokens
  work = work.replace(/\u0000PH_(\d+)\u0000/g, (_m, idx) => placeholders.get(String(idx)) || '')

  return work
}

function renderFragment(
  rawText: string,
  activeOs: PreviewOs,
  pendingPreviewUrls: Map<string, string>,
): string {
  // Handle nested PlatformOnly blocks cleanly inside fragments (e.g. inside callouts)
  let work = rawText.replace(
    /<PlatformOnly\s+os=["']([^"']+)["']\s*>([\s\S]*?)<\/PlatformOnly>/gi,
    (_m, osList: string, inner: string) => {
      const allowed = osList.split(',').map((s) => s.trim().toLowerCase())
      return allowed.includes(activeOs) ? inner : ''
    },
  )

  const fencedTokens: string[] = []
  work = work.replace(/^```[\s\S]*?^```/gm, (block) => {
    const idx = fencedTokens.push(block) - 1
    return `\u0000FENCE_${idx}\u0000`
  })

  const placeholders = new Map<string, string>()
  let nextPh = 0
  const store = (html: string) => {
    const id = String(nextPh++)
    placeholders.set(id, html)
    return `\u0000PH_${id}\u0000`
  }

  work = work.replace(/<RefreshIcon\s*\/>/g, () => store(REFRESH_ICON_HTML))
  work = work.replace(/<Shot\s+([^<>]*?)\/>/g, (_m, attrs: string) =>
    store(renderShot(attrs, pendingPreviewUrls)),
  )
  work = work.replace(/<BridgeDiagram\s+([^<>]*?)\/>/g, (_m, attrs: string) =>
    store(renderBridgeDiagram(attrs)),
  )

  work = work.replace(
    /<(\/?)(div|span|h4|p)(\s+[^<>]*?)?>/g,
    (full, slash: string, tag: string, attrStr = '') => {
      if (slash) return store(`</${tag}>`)
      const attrs = parseAttrs(attrStr)
      const keys = Object.keys(attrs)
      if (tag === 'div') {
        const cls = (attrs.class || '').trim()
        if (keys.length === 1 && keys[0] === 'class' && ALLOWED_DIV_CLASSES.has(cls)) {
          return store(`\n<div class="${cls}">\n`)
        }
        if (keys.length === 0) return store('\n<div>\n')
        return full
      }
      if (tag === 'span') {
        const cls = (attrs.class || '').trim()
        if (keys.length === 1 && keys[0] === 'class' && ALLOWED_SPAN_CLASSES.has(cls)) {
          return store(`<span class="${cls}">`)
        }
        return full
      }
      if ((tag === 'h4' || tag === 'p') && keys.length === 0) {
        return store(`<${tag}>`)
      }
      return full
    },
  )

  work = work.replace(/(\u0000PH_\d+\u0000)/g, (tok) => {
    const id = tok.match(/\d+/)?.[0] || ''
    const val = placeholders.get(id) || ''
    if (
      val.includes('<div ') ||
      val.includes('</div>') ||
      val.includes('<figure ') ||
      val.includes('class="ss-bridge"')
    ) {
      return `\n\n${tok}\n\n`
    }
    return tok
  })

  work = work.replace(/\u0000FENCE_(\d+)\u0000/g, (_m, idx) => fencedTokens[Number(idx)] || '')

  return renderMarkdownBlocks(work, placeholders)
}

function renderMarkdownBlocks(
  input: string,
  placeholders: Map<string, string>,
): string {
  const lines = input.split(/\r?\n/)
  const out: string[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.trim()

    if (!trimmed) {
      i++
      continue
    }

    const fence = trimmed.match(/^```([a-zA-Z0-9_-]*)$/)
    if (fence) {
      const codeLines: string[] = []
      i++
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i])
        i++
      }
      if (i < lines.length) i++
      out.push(`<div class="ss-preview-code"><pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre></div>`)
      continue
    }

    const containerMatch = trimmed.match(/^:::\s*(tip|warning|info|danger|details)(?:\s+(.*))?$/)
    if (containerMatch) {
      const kind = containerMatch[1]
      const title = (containerMatch[2] || CALLOUT_DEFAULT_TITLES[kind]).trim()
      const inner: string[] = []
      let depth = 1
      i++
      while (i < lines.length) {
        const t = lines[i].trim()
        if (/^:::\s*(tip|warning|info|danger|details)\b/.test(t)) depth++
        else if (t === ':::') {
          depth--
          if (depth === 0) {
            i++
            break
          }
        }
        inner.push(lines[i])
        i++
      }
      const bodyHtml = renderMarkdownBlocks(inner.join('\n'), placeholders)
      if (kind === 'details') {
        out.push(`<details class="details custom-block"><summary>${renderInline(title, placeholders)}</summary>${bodyHtml}</details>`)
      } else {
        out.push(`<div class="${kind} custom-block"><p class="custom-block-title">${renderInline(title, placeholders)}</p>${bodyHtml}</div>`)
      }
      continue
    }

    if (/^\u0000PH_\d+\u0000$/.test(trimmed)) {
      const id = trimmed.match(/\d+/)?.[0] || ''
      out.push(placeholders.get(id) || '')
      i++
      continue
    }

    if (/^---+$/.test(trimmed)) {
      out.push('<hr />')
      i++
      continue
    }

    const headingMatch = line.match(/^(#{1,4})\s+(.*?)(?:\s*\{#[a-z0-9-]+\})?\s*$/)
    if (headingMatch) {
      const lvl = headingMatch[1].length
      out.push(`<h${lvl}>${renderInline(headingMatch[2], placeholders)}</h${lvl}>`)
      i++
      continue
    }

    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      /^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/.test(lines[i + 1])
    ) {
      const splitRow = (row: string) =>
        row
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((cell) => renderInline(cell.trim(), placeholders))

      const headers = splitRow(line)
      i += 2
      const rows: string[][] = []
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        rows.push(splitRow(lines[i]))
        i++
      }
      const thead = `<thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead>`
      const tbody = `<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody>`
      out.push(`<table>${thead}${tbody}</table>`)
      continue
    }

    if (trimmed.startsWith('>')) {
      const qLines: string[] = []
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        qLines.push(lines[i].replace(/^\s*>\s?/, ''))
        i++
      }
      out.push(`<blockquote>${renderMarkdownBlocks(qLines.join('\n'), placeholders)}</blockquote>`)
      continue
    }

    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        items.push(`<li>${renderInline(lines[i].trim().replace(/^[-*+]\s+/, ''), placeholders)}</li>`)
        i++
      }
      out.push(`<ul>${items.join('')}</ul>`)
      continue
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(`<li>${renderInline(lines[i].trim().replace(/^\d+\.\s+/, ''), placeholders)}</li>`)
        i++
      }
      out.push(`<ol>${items.join('')}</ol>`)
      continue
    }

    const pLines: string[] = [trimmed]
    i++
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^(#{1,4}\s|```|:::|---+$|>|[-*+]\s+|\d+\.\s+|\u0000PH_\d+\u0000$)/.test(lines[i].trim())
    ) {
      pLines.push(lines[i].trim())
      i++
    }
    out.push(`<p>${renderInline(pLines.join(' '), placeholders)}</p>`)
  }

  return out.join('\n')
}

function isTopLevelBlockStart(line: string, nextLine?: string): boolean {
  const t = line.trim()
  if (!t) return false
  if (/^(#{1,4}\s|```|:::|---+$|>|[-*+]\s+|\d+\.\s+)/.test(t)) return true
  if (/^<(?:PlatformOnly|Shot|BridgeDiagram|div)\b/.test(t)) return true
  if (
    line.includes('|') &&
    nextLine !== undefined &&
    /^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/.test(nextLine)
  ) {
    return true
  }
  return false
}

export function parseArticleBlocks(
  body: string,
  activeOs: PreviewOs,
  pendingPreviewUrls: Map<string, string>,
): PreviewBlock[] {
  const lines = body.split(/\r?\n/)
  const blocks: PreviewBlock[] = []
  let i = 0
  let seq = 0

  const pushBlock = (
    kind: PreviewBlockKind,
    label: string,
    startLine: number,
    endLine: number,
    rawSlice: string,
    extra?: { hiddenForOs?: boolean; osLabel?: string; html?: string },
  ) => {
    const html =
      extra?.html !== undefined
        ? extra.html
        : extra?.hiddenForOs
          ? ''
          : renderFragment(rawSlice, activeOs, pendingPreviewUrls)
    blocks.push({
      id: `blk-${seq++}-${startLine}-${endLine}`,
      kind,
      label,
      startLine,
      endLine,
      html,
      hiddenForOs: extra?.hiddenForOs,
      osLabel: extra?.osLabel,
    })
  }

  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.trim()

    if (!trimmed) {
      i++
      continue
    }

    const start = i

    // 1. Fenced code block
    if (/^```/.test(trimmed)) {
      i++
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        i++
      }
      if (i < lines.length) i++
      const end = i - 1
      pushBlock('code', 'Код', start, end, lines.slice(start, end + 1).join('\n'))
      continue
    }

    // 2. VitePress callout ::: tip|warning|info|danger|details
    const containerMatch = trimmed.match(/^:::\s*(tip|warning|info|danger|details)(?:\s+(.*))?$/)
    if (containerMatch) {
      const kind = containerMatch[1]
      const label = kind === 'warning' ? 'Блок «Важно»' : CALLOUT_LABELS[kind] || 'Блок'
      let depth = 1
      i++
      while (i < lines.length) {
        const t = lines[i].trim()
        if (/^:::\s*(tip|warning|info|danger|details)\b/.test(t)) depth++
        else if (t === ':::') {
          depth--
          if (depth === 0) {
            i++
            break
          }
        }
        i++
      }
      const end = i - 1
      pushBlock('callout', label, start, end, lines.slice(start, end + 1).join('\n'))
      continue
    }

    // 3. <PlatformOnly os="...">...</PlatformOnly>
    const platformOpen = trimmed.match(/^<PlatformOnly\s+os=["']([^"']+)["']\s*>/)
    if (platformOpen) {
      const rawOs = platformOpen[1]
      const allowed = rawOs.split(',').map((s) => s.trim().toLowerCase())
      const osLabel = formatOsList(rawOs)
      while (i < lines.length && !lines[i].includes('</PlatformOnly>')) {
        i++
      }
      if (i < lines.length) i++
      const end = i - 1
      const rawBlock = lines.slice(start, end + 1).join('\n')
      if (allowed.includes(activeOs)) {
        const innerMatch = rawBlock.match(
          /^<PlatformOnly\s+os=["'][^"']+["']\s*>([\s\S]*?)<\/PlatformOnly>\s*$/i,
        )
        const innerText = innerMatch ? innerMatch[1].trim() : rawBlock
        pushBlock('platform', osLabel, start, end, innerText, {
          hiddenForOs: false,
          osLabel,
        })
      } else {
        pushBlock('platform', osLabel, start, end, rawBlock, {
          hiddenForOs: true,
          osLabel,
          html: '',
        })
      }
      continue
    }

    // 4. <Shot ... /> (single-line or multi-line)
    if (/^<Shot\b/.test(trimmed)) {
      while (i < lines.length && !lines[i].includes('/>')) {
        i++
      }
      if (i < lines.length) i++
      const end = i - 1
      pushBlock('shot', 'Скриншот', start, end, lines.slice(start, end + 1).join('\n'))
      continue
    }

    // 5. <BridgeDiagram ... /> (single-line or multi-line)
    if (/^<BridgeDiagram\b/.test(trimmed)) {
      while (i < lines.length && !lines[i].includes('/>')) {
        i++
      }
      if (i < lines.length) i++
      const end = i - 1
      pushBlock('diagram', 'Схема маршрута', start, end, lines.slice(start, end + 1).join('\n'))
      continue
    }

    // 6. <div class="...">...</div> with nesting balance
    if (/^<div\b/.test(trimmed)) {
      const label = trimmed.includes('ss-shots-grid') ? 'Сетка фото' : 'Карточки'
      let depth = 0
      while (i < lines.length) {
        const opens = (lines[i].match(/<div\b/g) || []).length
        const closes = (lines[i].match(/<\/div>/g) || []).length
        depth += opens - closes
        i++
        if (depth <= 0) break
      }
      const end = i - 1
      pushBlock('cards', label, start, end, lines.slice(start, end + 1).join('\n'))
      continue
    }

    // 7. Heading
    if (/^#{1,4}\s+/.test(trimmed)) {
      pushBlock('heading', 'Заголовок', start, start, line)
      i++
      continue
    }

    // 8. Horizontal rule
    if (/^---+$/.test(trimmed)) {
      pushBlock('hr', 'Разделитель', start, start, line)
      i++
      continue
    }

    // 9. Table
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      /^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/.test(lines[i + 1])
    ) {
      i += 2
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        i++
      }
      const end = i - 1
      pushBlock('table', 'Таблица', start, end, lines.slice(start, end + 1).join('\n'))
      continue
    }

    // 10. Blockquote
    if (trimmed.startsWith('>')) {
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        i++
      }
      const end = i - 1
      pushBlock('quote', 'Цитата', start, end, lines.slice(start, end + 1).join('\n'))
      continue
    }

    // 11. List (unordered or ordered)
    if (/^(?:[-*+]|\d+\.)\s+/.test(trimmed)) {
      const isOrdered = /^\d+\.\s+/.test(trimmed)
      const pattern = isOrdered ? /^\d+\.\s+/ : /^[-*+]\s+/
      while (i < lines.length && pattern.test(lines[i].trim())) {
        i++
      }
      const end = i - 1
      pushBlock('list', 'Список', start, end, lines.slice(start, end + 1).join('\n'))
      continue
    }

    // 12. Paragraph (until blank line or next block start)
    i++
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !isTopLevelBlockStart(lines[i], lines[i + 1])
    ) {
      i++
    }
    const end = i - 1
    pushBlock('paragraph', 'Абзац', start, end, lines.slice(start, end + 1).join('\n'))
  }

  return blocks
}

export function renderArticlePreview(
  body: string,
  activeOs: PreviewOs,
  pendingPreviewUrls: Map<string, string>,
): string {
  return parseArticleBlocks(body, activeOs, pendingPreviewUrls)
    .filter((b) => !b.hiddenForOs)
    .map((b) => b.html)
    .join('\n')
}

export function removeBlockFromBody(body: string, startLine: number, endLine: number): string {
  const lines = body.split(/\r?\n/)
  const before = lines.slice(0, Math.max(0, startLine))
  const after = lines.slice(Math.min(lines.length, endLine + 1))

  while (before.length > 0 && before[before.length - 1].trim() === '') {
    before.pop()
  }
  while (after.length > 0 && after[0].trim() === '') {
    after.shift()
  }

  if (before.length === 0) return after.join('\n')
  if (after.length === 0) return before.join('\n')
  return `${before.join('\n')}\n\n${after.join('\n')}`
}

export function moveBlockInBody(
  body: string,
  blocks: PreviewBlock[],
  index: number,
  direction: -1 | 1,
): string {
  const targetIndex = index + direction
  if (index < 0 || index >= blocks.length || targetIndex < 0 || targetIndex >= blocks.length) {
    return body
  }

  const lines = body.split(/\r?\n/)
  const firstIdx = Math.min(index, targetIndex)
  const secondIdx = Math.max(index, targetIndex)
  const first = blocks[firstIdx]
  const second = blocks[secondIdx]

  const before = lines.slice(0, first.startLine)
  const firstText = lines.slice(first.startLine, first.endLine + 1).join('\n')
  const secondText = lines.slice(second.startLine, second.endLine + 1).join('\n')
  const after = lines.slice(second.endLine + 1)

  while (before.length > 0 && before[before.length - 1].trim() === '') {
    before.pop()
  }
  while (after.length > 0 && after[0].trim() === '') {
    after.shift()
  }

  const parts: string[] = []
  if (before.length > 0) parts.push(before.join('\n'))
  parts.push(secondText)
  parts.push(firstText)
  if (after.length > 0) parts.push(after.join('\n'))

  return parts.join('\n\n')
}
