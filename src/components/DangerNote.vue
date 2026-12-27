<script setup lang="ts">
import AppIcon from './AppIcon.vue'

/**
 * Says that what follows cannot be undone (docs/specs/released/eliminare-movimenti-conto.md). The danger is in
 * the icon and in the words, not only in the color.
 */
defineProps<{
  title: string
}>()
</script>

<template>
  <div class="danger-note" role="note">
    <AppIcon name="warning" class="danger-note__icon" />
    <div class="danger-note__text">
      <p class="danger-note__title type-body-strong">
        {{ title }}
      </p>
      <p class="danger-note__detail type-body">
        <slot />
      </p>
    </div>
  </div>
</template>

<style scoped>
.danger-note {
  display: flex;
  gap: 0.75rem;
  padding: 0.875rem;
  background: var(--color-card);
  border: 1px solid var(--color-danger);
  border-radius: var(--rounded);
}

.danger-note__icon {
  flex-shrink: 0;
  color: var(--color-danger);
}

.danger-note__text {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  min-width: 0;
  overflow-wrap: anywhere;
}

.danger-note__title,
.danger-note__detail {
  margin: 0;
}

.danger-note__title {
  color: var(--color-danger);
}
</style>
