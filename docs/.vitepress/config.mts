import fsSync from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import matter from 'gray-matter'
import sharp from 'sharp'
import { defineConfig } from 'vitepress'
import { SITE_META } from './site-meta.mjs'

interface CatalogItem {
  slug: string
  title: string
  description: string
  icon?: string
  accent?: string
}

interface CatalogGroup {
  title: string
  sidebarTitle?: string
  columns?: number
  tile?: boolean
  items: CatalogItem[]
}

interface CatalogData {
  cta: {
    slug: string
    sidebarGroup: string
    title: string
    description: string
  }
  groups: CatalogGroup[]
}

const CATALOG_PATH = fileURLToPath(new URL('../catalog.json', import.meta.url))
const catalog: CatalogData = JSON.parse(fsSync.readFileSync(CATALOG_PATH, 'utf8'))

const sidebarGroups = [
  {
    text: catalog.cta.sidebarGroup,
    items: [{ text: catalog.cta.title, link: `/${catalog.cta.slug}/` }],
  },
  ...catalog.groups.map((group) => ({
    text: group.sidebarTitle || group.title,
    items: group.items.map((item) => ({
      text: item.title,
      link: `/${item.slug}/`,
    })),
  })),
]

const VIRTUAL_IMAGE_DIMS_ID = 'virtual:image-dimensions'
const RESOLVED_VIRTUAL_IMAGE_DIMS_ID = '\0' + VIRTUAL_IMAGE_DIMS_ID
const PUBLIC_IMAGES_DIR = fileURLToPath(new URL('../public/images', import.meta.url))

async function collectImageDimensions(dir: string, rootDir: string, acc: Record<string, { width: number; height: number }>) {
  let entries
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      await collectImageDimensions(full, rootDir, acc)
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.webp')) {
      try {
        const meta = await sharp(full).metadata()
        if (meta.width && meta.height) {
          const rel = path.relative(rootDir, full).replace(/\\/g, '/')
          acc[`/images/${rel}`] = { width: meta.width, height: meta.height }
        }
      } catch {
        // Ignore unreadable image files
      }
    }
  }
}

function imageDimensionsPlugin() {
  return {
    name: 'ss-image-dimensions',
    resolveId(id: string) {
      if (id === VIRTUAL_IMAGE_DIMS_ID) return RESOLVED_VIRTUAL_IMAGE_DIMS_ID
      return null
    },
    async load(id: string) {
      if (id !== RESOLVED_VIRTUAL_IMAGE_DIMS_ID) return null
      const dims: Record<string, { width: number; height: number }> = {}
      await collectImageDimensions(PUBLIC_IMAGES_DIR, PUBLIC_IMAGES_DIR, dims)
      return `export default ${JSON.stringify(dims)}`
    },
  }
}

const VIRTUAL_EDITOR_DATA_ID = 'virtual:editor-data'
const RESOLVED_VIRTUAL_EDITOR_DATA_ID = '\0' + VIRTUAL_EDITOR_DATA_ID
const DOCS_ROOT_DIR = fileURLToPath(new URL('..', import.meta.url))
const REPO_ROOT_DIR = fileURLToPath(new URL('../..', import.meta.url))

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

function editorDataPlugin() {
  return {
    name: 'ss-editor-data',
    resolveId(id: string) {
      if (id === VIRTUAL_EDITOR_DATA_ID) return RESOLVED_VIRTUAL_EDITOR_DATA_ID
      return null
    },
    async load(id: string) {
      if (id !== RESOLVED_VIRTUAL_EDITOR_DATA_ID) return null

      // 1. Articles from docs/<slug>/index.md (excluding home and editor itself)
      const articles: Array<{
        slug: string
        title: string
        ogTitle: string
        description: string
        ogCategory: string
        body: string
      }> = []

      const docEntries = await fs.readdir(DOCS_ROOT_DIR, { withFileTypes: true })
      for (const entry of docEntries) {
        if (!entry.isDirectory()) continue
        if (entry.name.startsWith('.') || entry.name === 'public' || entry.name === 'editor') continue
        const mdPath = path.join(DOCS_ROOT_DIR, entry.name, 'index.md')
        try {
          const raw = await fs.readFile(mdPath, 'utf8')
          const parsed = matter(raw, SAFE_MATTER_OPTIONS)
          articles.push({
            slug: entry.name,
            title: String(parsed.data.title || ''),
            ogTitle: String(parsed.data.ogTitle || ''),
            description: String(parsed.data.description || ''),
            ogCategory: String(parsed.data.ogCategory || 'Справка'),
            body: parsed.content.replace(/^\r?\n/, ''),
          })
        } catch {
          // Ignore folders without index.md
        }
      }
      articles.sort((a, b) => a.slug.localeCompare(b.slug))

      // 2. Catalog
      let catalogData: CatalogData = catalog
      try {
        catalogData = JSON.parse(await fs.readFile(CATALOG_PATH, 'utf8'))
      } catch {
        // Fallback to startup catalog
      }

      // 3. Domain allowlist
      let allowlist = { allowedPrefixes: [] as string[], exactUrls: [] as string[] }
      try {
        const rawAllow = JSON.parse(
          await fs.readFile(path.join(REPO_ROOT_DIR, 'scripts', 'allowed-domains.json'), 'utf8'),
        )
        allowlist = {
          allowedPrefixes: Array.isArray(rawAllow.allowedPrefixes) ? rawAllow.allowedPrefixes : [],
          exactUrls: Array.isArray(rawAllow.exactUrls) ? rawAllow.exactUrls : [],
        }
      } catch {
        // Keep empty allowlist on error
      }

      // 4. AI prompt block from AI_PROMPT.md
      let gptPrompt = ''
      try {
        const promptMd = await fs.readFile(path.join(REPO_ROOT_DIR, 'AI_PROMPT.md'), 'utf8')
        const m = promptMd.match(/````markdown\r?\n([\s\S]*?)\r?\n````/)
        gptPrompt = m ? m[1].trim() : promptMd.trim()
      } catch {
        gptPrompt = ''
      }

      // 5. Existing WebP images per slug
      const existingImages: Record<string, string[]> = {}
      const dims: Record<string, { width: number; height: number }> = {}
      await collectImageDimensions(PUBLIC_IMAGES_DIR, PUBLIC_IMAGES_DIR, dims)
      for (const webPath of Object.keys(dims)) {
        const match = webPath.match(/^\/images\/([^/]+)\//)
        if (!match) continue
        const slug = match[1]
        if (!existingImages[slug]) existingImages[slug] = []
        existingImages[slug].push(webPath)
      }
      for (const slug of Object.keys(existingImages)) {
        existingImages[slug].sort()
      }

      return `export default ${JSON.stringify({
        articles,
        catalog: catalogData,
        allowlist,
        gptPrompt,
        existingImages,
        repoUrl: SITE_META.repoUrl,
        repoBranch: SITE_META.repoBranch,
      })}`
    },
  }
}

function escapeHtml(text: string): string {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function getPageSlug(relativePath: string): string {
  const normalized = relativePath.replace(/\\/g, '/')
  if (normalized === 'index.md') return 'home'
  return normalized.replace(/\/index\.md$/, '').replace(/\.md$/, '')
}

function getPageRoute(relativePath: string): string {
  const slug = getPageSlug(relativePath)
  return slug === 'home' ? '/' : `/${slug}/`
}

const footerCopyright = SITE_META.authorLabel
  ? SITE_META.authorUrl
    ? `Неофициальный материал сообщества · <a href="${escapeHtml(SITE_META.authorUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(SITE_META.authorLabel)}</a>`
    : `Неофициальный материал сообщества · ${escapeHtml(SITE_META.authorLabel)}`
  : 'Неофициальный материал сообщества · не относится к официальному сервису'

export default defineConfig({
  lang: 'ru-RU',
  title: SITE_META.siteTitle,
  titleTemplate: ':title — Community FAQ',
  description: SITE_META.defaultDescription,
  cleanUrls: true,
  appearance: 'dark',
  lastUpdated: false,
  scrollOffset: 96,

  vite: {
    plugins: [imageDimensionsPlugin(), editorDataPlugin()],
    resolve: {
      alias: [
        {
          find: /^.*\/VPNavBarSearch\.vue$/,
          replacement: fileURLToPath(
            new URL('./theme/components/VPNavBarSearch.vue', import.meta.url),
          ),
        },
        {
          find: /^.*\/VPLocalSearchBox\.vue$/,
          replacement: fileURLToPath(
            new URL('./theme/components/VPLocalSearchBox.vue', import.meta.url),
          ),
        },
        {
          find: /^.*\/VPLocalNavOutlineDropdown\.vue$/,
          replacement: fileURLToPath(
            new URL('./theme/components/VPLocalNavOutlineDropdown.vue', import.meta.url),
          ),
        },
        {
          find: /^.*\/VPNavBarHamburger\.vue$/,
          replacement: fileURLToPath(
            new URL('./theme/components/VPNavBarHamburger.vue', import.meta.url),
          ),
        },
      ],
    },
  },

  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }],
    ['meta', { name: 'referrer', content: 'no-referrer' }],
    ['meta', { name: 'robots', content: 'noindex, nofollow, noarchive, nosnippet, noimageindex' }],
    ['meta', { name: 'googlebot', content: 'noindex, nofollow, noimageindex' }],
    ['meta', { name: 'yandex', content: 'noindex, nofollow, noimageindex' }],
    ['meta', { name: 'theme-color', content: '#090909' }],
  ],

  transformHead({ pageData }) {
    const isNotFound = pageData.isNotFound || pageData.relativePath === '404.md'
    const slug = isNotFound ? 'home' : getPageSlug(pageData.relativePath)
    const route = isNotFound ? '/' : getPageRoute(pageData.relativePath)
    const fm = pageData.frontmatter || {}
    const title = fm.ogTitle || pageData.title || SITE_META.siteTitle
    const description = fm.description || pageData.description || SITE_META.defaultDescription
    const ogImage = `${SITE_META.siteUrl}/og/${slug}.png`
    const ogUrl = `${SITE_META.siteUrl}${route}`

    return [
      ['meta', { property: 'og:type', content: slug === 'home' ? 'website' : 'article' }],
      ['meta', { property: 'og:locale', content: 'ru_RU' }],
      ['meta', { property: 'og:site_name', content: SITE_META.ogSiteName }],
      ['meta', { property: 'og:title', content: title }],
      ['meta', { property: 'og:description', content: description }],
      ['meta', { property: 'og:url', content: ogUrl }],
      ['meta', { property: 'og:image', content: ogImage }],
      ['meta', { property: 'og:image:type', content: 'image/png' }],
      ['meta', { property: 'og:image:width', content: '1200' }],
      ['meta', { property: 'og:image:height', content: '630' }],
      ['meta', { name: 'twitter:card', content: 'summary_large_image' }],
      ['meta', { name: 'twitter:title', content: title }],
      ['meta', { name: 'twitter:description', content: description }],
      ['meta', { name: 'twitter:image', content: ogImage }],
    ]
  },

  markdown: {
    attrs: {
      allowedAttributes: ['id'],
    },
    frontmatter: {
      grayMatterOptions: {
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
      },
    },
    container: {
      tipLabel: 'Совет',
      warningLabel: 'Важно',
      dangerLabel: 'Внимание',
      infoLabel: 'Справка',
      detailsLabel: 'Подробнее',
    },
  },

  themeConfig: {
    siteTitle: SITE_META.siteTitle,

    nav: [
      { text: 'Главная', link: '/' },
      { text: 'Не работает', link: '/troubleshooting/' },
      { text: 'Статус серверов', link: 'https://to.stealthsurf.io/status' },
      { text: 'О проекте', link: '/about/' },
    ],

    sidebar: sidebarGroups,

    outline: {
      level: [2, 3],
      label: 'На этой странице',
    },

    docFooter: {
      prev: 'Назад',
      next: 'Далее',
    },

    darkModeSwitchLabel: 'Оформление',
    lightModeSwitchTitle: 'Переключить на светлую тему',
    darkModeSwitchTitle: 'Переключить на тёмную тему',
    sidebarMenuLabel: 'Разделы',
    externalLinkIcon: true,

    search: {
      provider: 'local',
      options: {
        translations: {
          button: {
            buttonText: 'Поиск',
            buttonAriaLabel: 'Поиск по базе знаний',
          },
          modal: {
            displayDetails: 'Показать подробности',
            resetButtonTitle: 'Сбросить поиск',
            backButtonTitle: 'Закрыть поиск',
            noResultsText: 'Ничего не найдено по запросу',
            footer: {
              selectText: 'выбрать',
              selectKeyAriaLabel: 'Enter',
              navigateText: 'перейти',
              navigateUpKeyAriaLabel: 'Стрелка вверх',
              navigateDownKeyAriaLabel: 'Стрелка вниз',
              closeText: 'закрыть',
              closeKeyAriaLabel: 'Escape',
            },
          },
        },
      },
    },

    footer: {
      message: 'Актуальные условия и статусы проверяйте в официальной консоли.',
      copyright: footerCopyright,
    },
  },
})
