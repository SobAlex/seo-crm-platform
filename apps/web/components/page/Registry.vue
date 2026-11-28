<script setup lang="ts">
// Сетка 1 — Full-Width Registry: шапка, двухстрочный тулбар (LayoutAppToolbar), контент на всю ширину.
defineProps<{
  title?: string
  back?: { to: string; label: string }
}>()
</script>

<template>
  <div class="space-y-6">
    <PageHeader :title="title" :back="back">
      <template v-if="$slots.title" #title><slot name="title" /></template>
      <template v-if="$slots.actions" #actions><slot name="actions" /></template>
    </PageHeader>

    <div class="w-full space-y-6">
      <LayoutAppToolbar v-if="$slots.focus || $slots.view || $slots.filters">
        <template v-if="$slots.focus" #focus><slot name="focus" /></template>
        <template v-if="$slots.view" #view><slot name="view" /></template>
        <template v-if="$slots.filters" #filters><slot name="filters" /></template>
      </LayoutAppToolbar>

      <slot />
    </div>
  </div>
</template>
