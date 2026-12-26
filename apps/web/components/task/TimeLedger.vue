<script lang="ts">
export interface DraftTime { hours: number; loggedAt?: string; comment: string }

export interface TimeEntry {
  id: string
  userId: string | null
  requestId: string | null
  commentId: string | null
  hours: number
  loggedAt: string
  createdAt: string
  comment: string | null
  canCorrect: boolean
  user: { firstName: string; lastName: string } | null
}
</script>

<script setup lang="ts">
const props = defineProps<{ taskId: string }>()
const emit = defineEmits<{ changed: []; draft: [index: number, entry: DraftTime] }>()
const url = computed(() => '/api/tasks/' + encodeURIComponent(props.taskId) + '/time')
const pending = ref(false)
const notify = useNotify()
const draft = ref<{ id?: string; hours: string; date: string; originalDate?: string; comment: string; reason: string; requestId?: string; commentId?: string; voided?: boolean; draftIndex?: number } | null>(null)

function open(entry?: TimeEntry, voided = false, commentId?: string) {
  draft.value = {
    id: entry?.id, commentId, hours: entry ? String(entry.hours) : '',
    date: (entry?.loggedAt ?? new Date().toISOString()).slice(0, 10), originalDate: entry?.loggedAt.slice(0, 10),
    comment: entry?.comment ?? '', reason: '', requestId: entry ? undefined : crypto.randomUUID(), voided
  }
}

function openDraft(index: number, entry?: DraftTime) {
  open()
  if (!draft.value) return
  draft.value.draftIndex = index
  if (entry) {
    draft.value.hours = String(entry.hours)
    draft.value.date = entry.loggedAt ?? draft.value.date
    draft.value.comment = entry.comment
  }
}

defineExpose({ open, openDraft })

async function save() {
  if (!draft.value || pending.value) return
  pending.value = true
  try {
    const { id, hours, date, originalDate, comment, reason, requestId, commentId, voided, draftIndex } = draft.value
    const body = { hours: voided ? 0 : Number(hours), loggedAt: date === originalDate ? undefined : date, comment }
    if (draftIndex !== undefined) {
      emit('draft', draftIndex, body)
      draft.value = null
      return
    }
    await crmFetch(id ? `${url.value}/${encodeURIComponent(id)}` : url.value, {
      method: id ? 'PATCH' : 'POST', body: id ? { ...body, reason } : { ...body, requestId, commentId }
    })
    draft.value = null
    emit('changed')
  } catch (failure) {
    notify(apiErrorMessage(failure), 'error')
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <UiSheet :model-value="Boolean(draft)" :title="draft?.voided ? 'Аннулировать время' : draft?.id ? 'Изменить запись времени' : (draft?.commentId || draft?.draftIndex !== undefined) ? 'Добавить время к комментарию' : 'Списать время'"
    :pending="pending" :submit="draft?.voided ? 'Аннулировать' : 'Сохранить'" manual
    @update:model-value="value => { if (!value) draft = null }" @submit="save">
    <div v-if="draft" class="grid gap-3 sm:grid-cols-2">
      <template v-if="!draft.voided">
        <UiField label="Часы" req><UInput v-model="draft.hours" type="number" min="0" max="999999.99" step="0.01" required /></UiField>
        <UiField label="Дата работы" req><UInput v-model="draft.date" type="date" required /></UiField>
        <UiField label="Комментарий" class="sm:col-span-2"><UInput v-model="draft.comment" /></UiField>
      </template>
      <UiField v-if="draft.id" label="Причина корректировки" class="sm:col-span-2" req><UInput v-model="draft.reason" required /></UiField>
    </div>
  </UiSheet>
</template>
