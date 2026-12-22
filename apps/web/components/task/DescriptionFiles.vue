<script setup lang="ts">
const files = defineModel<{ name: string; url: string }[]>({ required: true })
const uploading = defineModel<boolean>('uploading', { required: true })
const { uploadFile } = useFileUpload({ maxMb: 20 })
const notify = useNotify()

async function add(event: Event) {
  const input = event.target as HTMLInputElement
  const selected = Array.from(input.files ?? [])
  input.value = ''
  if (selected.length + files.value.length > 20) { notify('Можно прикрепить до 20 файлов', 'warning'); return }
  uploading.value = true
  try {
    for (const file of selected) {
      const result = await uploadFile(file)
      if (result) files.value = [...files.value, { name: result.originalName, url: result.url }]
    }
  } finally { uploading.value = false }
}
</script>

<template>
  <div class="flex flex-wrap items-center gap-2">
    <CommonFileChip v-for="file in files" :key="file.url" :file="file" removable @remove="files = files.filter(item => item.url !== file.url)" />
    <label class="cursor-pointer text-xs text-accent hover:underline">
      {{ uploading ? 'Загрузка…' : 'Прикрепить файл' }}
      <input type="file" multiple class="sr-only" :disabled="uploading" @change="add">
    </label>
  </div>
</template>
