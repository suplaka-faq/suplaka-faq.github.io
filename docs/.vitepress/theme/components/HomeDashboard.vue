<script setup lang="ts">
import PlatformSwitcher from './PlatformSwitcher.vue'
import { usePlatform } from '../composables/usePlatform'
import catalog from '../../../catalog.json'

const { isAutoDetected } = usePlatform()
</script>

<template>
  <div class="ss-home">
    <header class="ss-hero">
      <h1>База знаний сообщества</h1>
      <p class="ss-hero-sub">
        Неофициальная справка<a
          class="ss-fn-ref"
          href="#ss-unofficial-note"
          aria-label="Сноска: неофициальный материал"
        >*</a> от пользователей: диагностика подключения, скорость, пинг, маршрутизация
        и обращение в поддержку. Сверяйте пункты меню с актуальной версией клиента и консоли.
      </p>

      <div class="ss-hero-os">
        <span class="ss-os-label">Ваше устройство</span>
        <PlatformSwitcher />
        <span v-if="isAutoDetected" class="ss-os-auto">определено автоматически</span>
      </div>
    </header>

    <div id="ss-unofficial-note" class="ss-disclaimer">
      <strong><span class="ss-fn-mark" aria-hidden="true">*</span> Неофициальный материал.</strong>
      Эта база знаний составлена участниками сообщества и не относится к официальной команде StealthSurf.
      Актуальные тарифы и статус серверов проверяйте в консоли и на
      <a href="https://to.stealthsurf.io/status" target="_blank" rel="noopener noreferrer">странице статуса</a>.
    </div>

    <a class="ss-card ss-card-cta" :href="`/${catalog.cta.slug}/`">
      <div class="ss-card-body">
        <strong>{{ catalog.cta.title }}</strong>
        <small>{{ catalog.cta.description }}</small>
      </div>
      <span class="ss-card-arrow" aria-hidden="true">→</span>
    </a>

    <template v-for="group in catalog.groups" :key="group.title">
      <h2 class="ss-group-title">{{ group.title }}</h2>
      <div class="ss-cards" :class="group.columns === 3 ? 'ss-cols-3' : 'ss-cols-2'">
        <a
          v-for="item in group.items"
          :key="item.slug"
          class="ss-card"
          :class="{ 'is-tile': group.tile, 'ss-card-help': item.accent === 'amber' }"
          :href="`/${item.slug}/`"
        >
          <span
            class="ss-card-icon"
            :class="{ 'is-amber': item.accent === 'amber' }"
            aria-hidden="true"
          >
            <svg v-if="item.icon === 'speed'" viewBox="0 0 24 24"><path d="M12 15l4-5M4.5 18a9 9 0 1 1 15 0H4.5z" /></svg>
            <svg v-else-if="item.icon === 'ping'" viewBox="0 0 24 24"><path d="M3 12h4l2.5-6 4 12 2.5-6H21" /></svg>
            <svg v-else-if="item.icon === 'code'" viewBox="0 0 24 24"><path d="M8 9l-3 3 3 3M16 9l3 3-3 3M13.5 6l-3 12" /></svg>
            <svg v-else-if="item.icon === 'route'" viewBox="0 0 24 24"><path d="M4 8h13l-3-3M20 16H7l3 3" /></svg>
            <svg v-else-if="item.icon === 'grid'" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="2" /><rect x="14" y="3" width="7" height="7" rx="2" /><rect x="3" y="14" width="7" height="7" rx="2" /><rect x="14" y="14" width="7" height="7" rx="2" /></svg>
            <svg v-else-if="item.icon === 'download'" viewBox="0 0 24 24"><path d="M12 3v12m0 0l-4-4m4 4l4-4" /><path d="M5 17v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2" /></svg>
            <svg v-else-if="item.icon === 'shield'" viewBox="0 0 24 24"><path d="M12 3l7 4v5c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V7l7-4z" /><path d="M9 12l2 2 4-4" /></svg>
            <svg v-else-if="item.icon === 'radar'" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4" /><path d="M12 12l6-6" /></svg>
            <svg v-else-if="item.icon === 'help'" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 0 1 5 .5c0 1.8-2.5 2-2.5 3.5M12 17h.01" /></svg>
            <svg v-else-if="item.icon === 'chat'" viewBox="0 0 24 24"><path d="M6 4h12a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-5l-4.5 3.5V17H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z" /></svg>
            <svg v-else-if="item.icon === 'book'" viewBox="0 0 24 24"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" /></svg>
            <svg v-else-if="item.icon === 'wrench'" viewBox="0 0 24 24"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" /></svg>
            <svg v-else-if="item.icon === 'globe'" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14.5 14.5 0 0 1 0 18M12 3a14.5 14.5 0 0 0 0 18" /></svg>
            <svg v-else-if="item.icon === 'zap'" viewBox="0 0 24 24"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" /></svg>
            <svg v-else viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M12 10v6M12 7h.01" /></svg>
          </span>
          <div class="ss-card-body">
            <strong>{{ item.title }}</strong>
            <small>{{ item.description }}</small>
          </div>
        </a>
      </div>
    </template>

    <section class="ss-home-contrib" aria-label="Участие в базе знаний">
      <div class="ss-home-contrib-body">
        <strong>Помогите улучшить базу знаний</strong>
        <small>Поправьте устаревший шаг или предложите новую статью во встроенном редакторе — изменения публикуются после проверки.</small>
      </div>
      <div class="ss-home-contrib-actions">
        <a class="ss-home-contrib-btn is-primary" href="/editor/?new=1">Предложить статью</a>
        <a class="ss-home-contrib-btn" href="/editor/">Открыть редактор</a>
      </div>
    </section>
  </div>
</template>

<style scoped>
.ss-home {
  max-width: 860px;
  margin: 0 auto;
  padding: 28px 20px 64px;
}

.ss-hero {
  position: relative;
  padding: 26px 28px 22px;
  border-radius: 20px;
  border: 1px solid var(--vp-c-border);
  background:
    radial-gradient(560px circle at 96% 0%, var(--ss-glow), transparent 64%),
    linear-gradient(var(--ss-grid-line) 1px, transparent 1px) 0 0 / 56px 48px,
    linear-gradient(90deg, var(--ss-grid-line) 1px, transparent 1px) 0 0 / 56px 48px,
    var(--ss-surface-card);
}

.ss-hero h1 {
  margin: 0 0 10px;
  font-size: clamp(24px, 5.2vw, 38px);
  font-weight: 800;
  line-height: 1.15;
  letter-spacing: -0.025em;
  color: var(--vp-c-text-1);
}

.ss-hero-sub {
  margin: 0;
  max-width: 660px;
  font-size: 15.5px;
  line-height: 1.6;
  color: var(--vp-c-text-2);
}

.ss-fn-ref {
  display: inline-block;
  margin-left: 1px;
  color: var(--ss-amber);
  font-size: 0.8em;
  font-weight: 800;
  line-height: 1;
  vertical-align: super;
  text-decoration: none;
  transition: opacity 0.18s ease, transform 0.18s ease;
}

@media (hover: hover) {
  .ss-fn-ref:hover {
    opacity: 0.8;
    transform: scale(1.15);
  }
}

.ss-hero-os {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  margin-top: 20px;
  padding-top: 16px;
  border-top: 1px solid var(--vp-c-divider);
}

.ss-os-label {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--vp-c-text-1);
}

.ss-os-auto {
  font-size: 12.5px;
  color: var(--vp-c-text-3);
}

.ss-disclaimer {
  margin: 14px 0 20px;
  padding: 13px 16px;
  border-radius: 14px;
  background: var(--ss-amber-soft);
  border: 1px solid color-mix(in srgb, var(--ss-amber) 30%, transparent);
  font-size: 13.5px;
  line-height: 1.55;
  color: var(--vp-c-text-1);
  scroll-margin-top: 84px;
  transition: border-color 0.25s ease, box-shadow 0.25s ease;
}

.ss-disclaimer:target {
  border-color: var(--ss-amber);
  box-shadow: 0 0 0 3px var(--ss-amber-soft);
}

.ss-fn-mark {
  display: inline-block;
  margin-right: 1px;
  font-size: 0.9em;
  line-height: 1;
  vertical-align: 0.12em;
}

.ss-disclaimer strong {
  color: var(--ss-amber);
}

.ss-disclaimer a {
  color: var(--ss-accent-text);
  font-weight: 700;
  text-decoration: underline;
  text-underline-offset: 3px;
}

.ss-group-title {
  margin: 28px 2px 10px;
  font-size: 15px;
  font-weight: 800;
  letter-spacing: 0.01em;
  color: var(--vp-c-text-2);
}

.ss-cards {
  display: grid;
  gap: 12px;
}

.ss-cols-2 {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.ss-cols-3 {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.ss-card {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 16px 18px;
  border-radius: 18px;
  border: 1px solid var(--vp-c-border);
  background: var(--ss-surface-card);
  color: var(--vp-c-text-1);
  text-decoration: none;
  transition: border-color 0.18s ease, transform 0.16s ease, background-color 0.18s ease, box-shadow 0.18s ease;
}

.ss-card:active {
  transform: scale(0.985);
}

@media (hover: hover) {
  .ss-card:hover {
    border-color: var(--ss-accent-ring);
    background: var(--ss-surface-hover);
    transform: translateY(-2px);
  }
}

.ss-card.is-tile {
  flex-direction: column;
  align-items: flex-start;
  gap: 12px;
}

.ss-card-body {
  flex: 1;
  min-width: 0;
}

.ss-card-body strong {
  display: block;
  font-size: 15.5px;
  font-weight: 700;
  line-height: 1.3;
  color: var(--vp-c-text-1);
}

.ss-card-body small {
  display: block;
  margin-top: 4px;
  font-size: 13px;
  line-height: 1.45;
  color: var(--vp-c-text-2);
}

.ss-card-icon {
  flex: none;
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 11px;
  background: var(--vp-c-brand-soft);
  color: var(--ss-accent-text);
}

.ss-card-icon.is-amber {
  background: var(--ss-amber-soft);
  color: var(--ss-amber);
}

.ss-card-icon svg {
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.ss-card-arrow {
  flex: none;
  font-size: 20px;
  font-weight: 700;
  color: var(--ss-accent-text);
  transition: transform 0.18s ease;
}

@media (hover: hover) {
  .ss-card:hover .ss-card-arrow {
    transform: translateX(4px);
  }
}

/* Primary CTA Card */
.ss-card-cta {
  padding: 22px 24px;
  background: var(--ss-cta-bg);
  border-color: var(--ss-cta-bg);
  color: var(--ss-cta-text);
}

@media (hover: hover) {
  .ss-card-cta:hover {
    background: var(--ss-cta-bg-hover);
    border-color: var(--ss-cta-bg-hover);
  }
}

.ss-card-cta strong {
  font-size: clamp(20px, 3vw, 25px);
  font-weight: 800;
  color: var(--ss-cta-text);
}

.ss-card-cta small {
  font-size: 14px;
  color: var(--ss-cta-text);
  opacity: 0.9;
}

.ss-card-cta .ss-card-arrow {
  font-size: 24px;
  color: var(--ss-cta-text);
}

.ss-card-help {
  border-color: color-mix(in srgb, var(--ss-amber) 45%, var(--vp-c-border));
}

@media (hover: hover) {
  .ss-card-help:hover {
    border-color: var(--ss-amber);
  }
}

@media (max-width: 720px) {
  .ss-home {
    padding: 18px 14px 48px;
  }

  .ss-hero {
    padding: 20px 18px;
  }

  .ss-cols-2,
  .ss-cols-3 {
    grid-template-columns: 1fr;
  }

  .ss-card.is-tile {
    flex-direction: row;
    align-items: center;
  }

  .ss-home-contrib {
    flex-direction: column;
    align-items: flex-start;
  }

  .ss-home-contrib-actions {
    width: 100%;
  }

  .ss-home-contrib-btn {
    flex: 1;
    justify-content: center;
  }
}

.ss-home-contrib {
  margin-top: 28px;
  padding: 18px 20px;
  border-radius: 18px;
  border: 1px solid var(--vp-c-border);
  background: var(--ss-surface-card);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px 20px;
}

.ss-home-contrib-body {
  min-width: 0;
}

.ss-home-contrib-body strong {
  display: block;
  font-size: 15px;
  font-weight: 700;
  color: var(--vp-c-text-1);
}

.ss-home-contrib-body small {
  display: block;
  margin-top: 4px;
  font-size: 13px;
  line-height: 1.5;
  color: var(--vp-c-text-2);
}

.ss-home-contrib-actions {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.ss-home-contrib-btn {
  height: 36px;
  padding: 0 14px;
  border-radius: 10px;
  border: 1px solid var(--vp-c-border);
  background: var(--vp-c-bg);
  color: var(--vp-c-text-1);
  font-size: 13.5px;
  font-weight: 600;
  text-decoration: none;
  display: inline-flex;
  align-items: center;
  white-space: nowrap;
  transition: border-color 0.16s ease, background-color 0.16s ease;
}

@media (hover: hover) {
  .ss-home-contrib-btn:hover {
    border-color: var(--ss-accent-ring);
    background: var(--ss-surface-hover);
  }
}

.ss-home-contrib-btn.is-primary {
  background: var(--ss-cta-bg);
  border-color: var(--ss-cta-bg);
  color: var(--ss-cta-text);
  font-weight: 700;
}

@media (hover: hover) {
  .ss-home-contrib-btn.is-primary:hover {
    background: var(--ss-cta-bg-hover);
    border-color: var(--ss-cta-bg-hover);
  }
}

@media (max-width: 520px) {
  .ss-hero-os {
    gap: 10px 12px;
  }

  .ss-os-auto {
    flex-basis: 100%;
    margin-top: -4px;
  }
}
</style>
