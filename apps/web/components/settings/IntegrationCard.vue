<script setup lang="ts">
defineProps<{ title: string; sub: string; logo: string; tone: string }>()
</script>

<template>
  <section class="bg-white rounded-2xl shadow-card p-5 flex flex-wrap justify-between items-start gap-3">
    <div class="flex items-center gap-3 min-w-0">
      <span class="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 font-bold" :class="tone">{{ logo }}</span>
      <div class="min-w-0">
        <h3 class="text-sm font-medium">{{ title }}</h3>
        <p class="text-xs text-zinc-500">{{ sub }}</p>
      </div>
    </div>
    <SharedStatusBadge label="Ручной режим" tone="zinc" />
  </section>
</template>
