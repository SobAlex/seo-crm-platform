<script setup lang="ts">
// Окно «Редактировать дорожную карту» (#roadmap-edit-modal в project.html).
const open = defineModel<boolean>({ required: true })
const props = defineProps<{ projectName?: string }>()

const form = ref({ name: '', description: '' })
</script>

<template>
  <UiSheet
    v-model="open"
    title="Редактировать дорожную карту"
    submit="Сохранить"
    submit-toast="Направления и шаблоны карт редактируются в разделе «Шаблоны»"
  >
    <UiField label="Проект"><UInput :model-value="projectName || 'Проект'" disabled /></UiField>
    <UiField label="Название карты"><UInput v-model="form.name" required /></UiField>
    <UiField label="Описание"><UTextarea v-model="form.description" :rows="2" resize /></UiField>
    <div class="rounded-xl border border-black/5 p-3 bg-zinc-50">
      <p class="text-xs text-zinc-500">Направления и работы редактируются прямо в карточке проекта.</p>
    </div>
  </UiSheet>
</template>
