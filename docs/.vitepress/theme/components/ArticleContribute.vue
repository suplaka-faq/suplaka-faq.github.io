<script setup lang="ts">
import { computed } from 'vue'
import { useData } from 'vitepress'
import { SITE_META } from '../../site-meta.mjs'

const { page } = useData()

const hasRepo = computed(() => Boolean(SITE_META.repoUrl))

const articleSlug = computed(() =>
  page.value.relativePath
    .replace(/\\/g, '/')
    .replace(/\/index\.md$/, '')
    .replace(/\.md$/, ''),
)

const editHref = computed(() => {
  if (articleSlug.value && articleSlug.value !== 'index' && articleSlug.value !== 'editor') {
    return `/editor/?article=${encodeURIComponent(articleSlug.value)}`
  }
  return '/editor/'
})

const issueHref = computed(() => {
  if (!SITE_META.repoUrl) return ''
  const title = encodeURIComponent(`[Правка]: ${page.value.title || page.value.relativePath}`)
  return `${SITE_META.repoUrl}/issues/new?template=fix-article.yml&title=${title}`
})
</script>

<template>
  <div class="ss-contribute-bar">
    <a :href="editHref" class="ss-contrib-link">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 20h9M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
      </svg>
      <span>Предложить правку этой страницы</span>
    </a>

    <a v-if="hasRepo" :href="issueHref" target="_blank" rel="noopener noreferrer" class="ss-contrib-link is-muted">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 8v4M12 16h.01" />
      </svg>
      <span>Сообщить об ошибке</span>
    </a>
  </div>
</template>

<style scoped>
.ss-contribute-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 18px;
  margin: 28px 0 16px;
  padding-top: 16px;
  border-top: 1px solid var(--vp-c-divider);
}

.ss-contrib-link {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ss-accent-text);
  text-decoration: none;
  transition: opacity 0.16s ease, color 0.16s ease;
}

.ss-contrib-link.is-muted {
  color: var(--vp-c-text-2);
  font-weight: 500;
}

.ss-contrib-link:hover {
  color: var(--vp-c-brand-2);
  text-decoration: underline;
  text-underline-offset: 3px;
}

.ss-contrib-link svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>
