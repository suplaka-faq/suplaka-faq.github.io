<script setup lang="ts">
import { SITE_META } from '../../site-meta.mjs'

const issueNewTopicUrl = SITE_META.repoUrl
  ? `${SITE_META.repoUrl}/issues/new?template=new-topic.yml`
  : ''
const contributingUrl = SITE_META.repoUrl
  ? `${SITE_META.repoUrl}/blob/${SITE_META.repoBranch}/CONTRIBUTING.md`
  : ''
</script>

<template>
  <div class="ss-about-credits">
    <p>{{ SITE_META.communityCredit }}</p>

    <div v-if="SITE_META.authorLabel" class="ss-info-card" style="margin-top: 14px;">
      <h4>Редакция и поддержка сайта</h4>
      <p>
        <a
          v-if="SITE_META.authorUrl"
          :href="SITE_META.authorUrl"
          target="_blank"
          rel="noopener noreferrer"
        >
          {{ SITE_META.authorLabel }}
        </a>
        <span v-else>{{ SITE_META.authorLabel }}</span>
      </p>
    </div>

    <div v-if="SITE_META.repoUrl" class="ss-about-actions">
      <a
        :href="contributingUrl"
        target="_blank"
        rel="noopener noreferrer"
        class="ss-about-btn is-primary"
      >
        Как внести правку
      </a>
      <a
        :href="issueNewTopicUrl"
        target="_blank"
        rel="noopener noreferrer"
        class="ss-about-btn"
      >
        Предложить новый раздел
      </a>
    </div>
  </div>
</template>

<style scoped>
.ss-about-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 16px;
}

.ss-about-btn {
  display: inline-flex;
  align-items: center;
  padding: 8px 15px;
  border-radius: 10px;
  border: 1px solid var(--vp-c-border);
  background: var(--ss-surface);
  color: var(--vp-c-text-1) !important;
  font-size: 13.5px;
  font-weight: 600;
  text-decoration: none !important;
  transition: border-color 0.18s ease, background-color 0.18s ease, transform 0.12s ease;
}

.ss-about-btn:active {
  transform: scale(0.96);
}

@media (hover: hover) {
  .ss-about-btn:hover {
    border-color: var(--ss-accent-ring);
    background: var(--ss-surface-hover);
  }
}

.ss-about-btn.is-primary {
  background: var(--ss-cta-bg);
  border-color: var(--ss-cta-bg);
  color: var(--ss-cta-text) !important;
}

@media (hover: hover) {
  .ss-about-btn.is-primary:hover {
    background: var(--ss-cta-bg-hover);
    border-color: var(--ss-cta-bg-hover);
  }
}
</style>
