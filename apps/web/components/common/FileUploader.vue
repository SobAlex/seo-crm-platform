<script setup lang="ts">
// Единая кнопка-загрузчик файлов с проверкой лимитов и отправкой в POST /api/files/upload.
import type { UploadedFilePayload } from '~/composables/useFileUpload'

const props = withDefaults(defineProps<{
  label?: string
  accept?: string
  maxMb?: number
  multiple?: boolean
  disabled?: boolean
  denyTip?: string
  buttonClass?: string
}>(), {
  label: '+ Загрузить',
  accept: '',
  maxMb: 20,
  multiple: false,
  disabled: false,
  denyTip: undefined,
  buttonClass: 'text-xs text-zinc-500 hover:text-zinc-900 transition disabled:opacity-50'
})

const emit = defineEmits<{ uploaded: [files: UploadedFilePayload[]] }>()

const inputEl = ref<HTMLInputElement | null>(null)
const { isUploading, uploadFile } = useFileUpload({ maxMb: props.maxMb, accept: props.accept })

async function onChange(e: Event) {
  const input = e.target as HTMLInputElement
  const picked = Array.from(input.files || [])
  input.value = ''
  if (!picked.length) return
  const results: UploadedFilePayload[] = []
  for (const file of picked) {
    const saved = await uploadFile(file, { maxMb: props.maxMb, accept: props.accept })
    if (saved) results.push(saved)
  }
  if (results.length) emit('uploaded', results)
}
</script>

<template>
  <span class="inline-flex items-center">
    <slot :open="() => inputEl?.click()" :uploading="isUploading">
      <button
        type="button"
        :disabled="disabled || isUploading"
        :data-deny-tip="denyTip"
        :class="buttonClass"
        @click="inputEl?.click()"
      >{{ isUploading ? 'Загрузка…' : label }}</button>
    </slot>
    <input ref="inputEl" type="file" :accept="accept" :multiple="multiple" class="sr-only" @change="onChange">
  </span>
</template>
