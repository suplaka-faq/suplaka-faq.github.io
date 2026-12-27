<script setup lang="ts">
import { computed } from 'vue'

export interface BridgeNode {
  title: string
  sub?: string
}

const props = defineProps<{
  nodesJson: string
}>()

const parsedNodes = computed<BridgeNode[]>(() => {
  try {
    const data = JSON.parse(props.nodesJson)
    if (!Array.isArray(data)) return []
    return data
      .filter((item): item is BridgeNode => item && typeof item.title === 'string')
      .map((item) => ({
        title: item.title,
        sub: typeof item.sub === 'string' ? item.sub : undefined,
      }))
  } catch {
    return []
  }
})
</script>

<template>
  <div class="ss-bridge" role="list">
    <template v-for="(node, idx) in parsedNodes" :key="idx">
      <div class="ss-bridge-node" role="listitem">
        <strong>{{ node.title }}</strong>
        <small v-if="node.sub">{{ node.sub }}</small>
      </div>
      <span v-if="idx < parsedNodes.length - 1" class="ss-bridge-arrow" aria-hidden="true">→</span>
    </template>
  </div>
</template>

<style scoped>
.ss-bridge {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 16px 0;
}

.ss-bridge-node {
  flex: 1;
  padding: 12px 14px;
  border-radius: 14px;
  border: 1px solid var(--vp-c-border);
  background: var(--ss-surface);
  text-align: center;
}

.ss-bridge-node strong {
  display: block;
  font-size: 14px;
  font-weight: 700;
  color: var(--vp-c-text-1);
}

.ss-bridge-node small {
  display: block;
  margin-top: 2px;
  font-size: 12.5px;
  color: var(--vp-c-text-2);
}

.ss-bridge-arrow {
  flex: none;
  font-size: 18px;
  font-weight: 800;
  color: var(--ss-accent-text);
}

@media (max-width: 640px) {
  .ss-bridge {
    flex-direction: column;
  }

  .ss-bridge-node {
    width: 100%;
  }

  .ss-bridge-arrow {
    transform: rotate(90deg);
  }
}
</style>
