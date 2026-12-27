import fs from 'node:fs/promises'
import path from 'node:path'
import matter from 'gray-matter'
import { Resvg } from '@resvg/resvg-js'

const DOCS_DIR = path.resolve(process.cwd(), 'docs')
const OUT_DIR = path.join(DOCS_DIR, 'public', 'og')
const FONT_ROOT = path.resolve(process.cwd(), 'node_modules/@expo-google-fonts/onest')

const FONT_FILES = [
  path.join(FONT_ROOT, '400Regular/Onest_400Regular.ttf'),
  path.join(FONT_ROOT, '500Medium/Onest_500Medium.ttf'),
  path.join(FONT_ROOT, '700Bold/Onest_700Bold.ttf'),
  path.join(FONT_ROOT, '800ExtraBold/Onest_800ExtraBold.ttf'),
]

const SAFE_MATTER_OPTIONS = {
  engines: {
    js: () => {
      throw new Error('JavaScript frontmatter engine is disabled for security.')
    },
    javascript: () => {
      throw new Error('JavaScript frontmatter engine is disabled for security.')
    },
    coffee: () => {
      throw new Error('CoffeeScript frontmatter engine is disabled for security.')
    },
  },
}

function escapeXml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function wrapLines(text, maxChars, maxLines) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean)
  const lines = []
  let current = ''
  let i = 0

  while (i < words.length) {
    const word = words[i]
    const next = current ? `${current} ${word}` : word
    if (next.length <= maxChars || !current) {
      current = next
      i++
    } else {
      lines.push(current)
      current = ''
      if (lines.length === maxLines) break
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current)
  }

  // If there are remaining words, trim trailing punctuation and append ellipsis
  if (i < words.length && lines.length > 0) {
    let last = lines[lines.length - 1].replace(/[,:;—–-]+$/, '').trim()
    if (last.length > maxChars - 1) {
      last = last.slice(0, maxChars - 2).trim()
    }
    lines[lines.length - 1] = `${last}…`
  }

  return lines
}

function buildOgSvg({ title, description, category }) {
  const titleLines = wrapLines(title, 28, 3)
  const descLines = wrapLines(description, 72, 2)

  const titleStartY = titleLines.length === 1 ? 290 : titleLines.length === 2 ? 255 : 230
  const titleLineHeight = 68
  const descStartY = titleStartY + titleLines.length * titleLineHeight + 28

  const titleTspans = titleLines
    .map(
      (line, idx) =>
        `<tspan x="88" y="${titleStartY + idx * titleLineHeight}">${escapeXml(line)}</tspan>`,
    )
    .join('')

  const descTspans = descLines
    .map(
      (line, idx) =>
        `<tspan x="88" y="${descStartY + idx * 36}">${escapeXml(line)}</tspan>`,
    )
    .join('')

  const kickerText = escapeXml((category || 'База знаний').toUpperCase())

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <radialGradient id="glow" cx="92%" cy="10%" r="60%">
      <stop offset="0%" stop-color="#4299ff" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="#090909" stop-opacity="0"/>
    </radialGradient>
    <pattern id="grid" width="56" height="48" patternUnits="userSpaceOnUse">
      <path d="M 56 0 L 0 0 0 48" fill="none" stroke="#ffffff" stroke-opacity="0.045" stroke-width="1"/>
    </pattern>
  </defs>

  <rect width="1200" height="630" fill="#090909"/>
  <rect width="1200" height="630" fill="url(#grid)"/>
  <rect width="1200" height="630" fill="url(#glow)"/>

  <!-- Outer subtle frame -->
  <rect x="28" y="28" width="1144" height="574" rx="26" fill="#151618" fill-opacity="0.82" stroke="#ffffff" stroke-opacity="0.1" stroke-width="1.5"/>
  <!-- Left accent bar -->
  <rect x="28" y="84" width="6" height="462" rx="3" fill="#529ef4"/>

  <!-- Section kicker -->
  <text x="88" y="122" font-family="Onest" font-size="19" font-weight="700" fill="#529ef4" letter-spacing="1.6">${kickerText}</text>

  <!-- Title -->
  <text font-family="Onest" font-size="56" font-weight="800" fill="#f2f3f5">${titleTspans}</text>

  <!-- Description -->
  <text font-family="Onest" font-size="24" font-weight="400" fill="#b4b6c2">${descTspans}</text>

  <!-- Footer bar -->
  <line x1="88" y1="518" x2="1112" y2="518" stroke="#ffffff" stroke-opacity="0.09" stroke-width="1.5"/>
  <text x="88" y="562" font-family="Onest" font-size="22" font-weight="700" fill="#f2f3f5">Community FAQ</text>
  <text x="1112" y="562" text-anchor="end" font-family="Onest" font-size="19" font-weight="500" fill="#8b8e9b">Неофициальная справка от пользователей</text>
</svg>`
}

async function collectMarkdownFiles(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true })
  const results = []
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue
    if (entry.name.startsWith('.') || entry.name === 'public') continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...(await collectMarkdownFiles(full)))
    } else if (entry.name.endsWith('.md')) {
      results.push(full)
    }
  }
  return results
}

function getSlug(absFile) {
  const rel = path.relative(DOCS_DIR, absFile).replace(/\\/g, '/')
  if (rel === 'index.md') return 'home'
  return rel.replace(/\/index\.md$/, '').replace(/\.md$/, '')
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true })
  const mdFiles = await collectMarkdownFiles(DOCS_DIR)

  for (const file of mdFiles) {
    const raw = await fs.readFile(file, 'utf8')
    const { data } = matter(raw, SAFE_MATTER_OPTIONS)
    const slug = getSlug(file)
    const title = data.ogTitle || data.title || 'База знаний сообщества'
    const description =
      data.description ||
      'Неофициальная база знаний сообщества: диагностика, скорость, пинг, маршрутизация и обращение в поддержку.'
    const category = data.ogCategory || 'База знаний'

    const svg = buildOgSvg({ title, description, category })
    const resvg = new Resvg(svg, {
      fitTo: { mode: 'width', value: 1200 },
      font: {
        fontFiles: FONT_FILES,
        loadSystemFonts: false,
        defaultFontFamily: 'Onest',
      },
    })
    const pngData = resvg.render()
    const pngBuffer = pngData.asPng()
    const outPath = path.join(OUT_DIR, `${slug}.png`)
    await fs.mkdir(path.dirname(outPath), { recursive: true })
    await fs.writeFile(outPath, pngBuffer)
    console.log(`  ✓ og/${slug}.png (${(pngBuffer.length / 1024).toFixed(1)} KB)`)
  }

  console.log(`\nGenerated ${mdFiles.length} Open Graph PNG cards in docs/public/og/.`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
