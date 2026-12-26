<script setup lang="ts">
const props = withDefaults(defineProps<{
  kind: string
  recordId: string
  archive?: boolean
}>(), { archive: false })
const emit = defineEmits<{ changed: ['archive' | 'trash'] }>()
const { confirm } = useConfirm()
const notify = useNotify()
const loading = ref(false)

async function change(operation: 'archive' | 'trash') {
  if (loading.value) return
  const trash = operation === 'trash'
  const label = trash ? 'В корзину' : 'Архивировать'
  if (!await confirm({ title: trash ? 'Переместить объект в корзину?' : 'Архивировать объект?', ok: label, toast: false })) return
  loading.value = true
  try {
    await crmFetch(`/api/lifecycle/${encodeURIComponent(props.recordId)}`, { method: 'POST', body: { kind: props.kind, operation } })
    notify(trash ? 'Объект перемещён в корзину' : 'Объект архивирован', 'success')
    emit('changed', operation)
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    loading.value = false
  }
}

const items = computed(() => [[
  { label: 'Архивировать', click: () => change('archive') },
  { label: 'Переместить в корзину', click: () => change('trash') }
]])
</script>

<template>
  <UDropdown v-if="archive" :items="items">
    <UButton color="white" size="xs" :loading="loading">Архив и корзина</UButton>
  </UDropdown>
  <UButton v-else color="white" size="xs" :loading="loading" @click="change('trash')">В корзину</UButton>
</template>
