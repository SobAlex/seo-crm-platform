<script lang="ts">
export type DraftExpense = Pick<ExpenseEntry, 'description' | 'amount' | 'source' | 'category' | 'incurredOn' | 'attachment'>

export interface ExpenseEntry {
  id: string
  commentId: string | null
  description: string
  amount: string
  category: string
  source: string
  incurredOn: string
  createdAt: string
  authorId: string
  voidedAt: string | null
  attachment: { name: string; url: string } | null
}
</script>

<script setup lang="ts">
import { expenseCategories, expenseSources } from '~/types/tasks'
const props = defineProps<{ projectId: string; taskId: string }>()
const emit = defineEmits<{ changed: []; draft: [index: number, entry: DraftExpense] }>()
const { uploadFile, isUploading } = useFileUpload({ maxMb: 20 })
const notify = useNotify()
const pending = ref(false)
const draft = ref<(Omit<ExpenseEntry, 'id' | 'createdAt' | 'authorId' | 'voidedAt'> & { id?: string; voided: boolean; reason: string; requestId?: string; draftIndex?: number }) | null>(null)
const choices = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }))

function open(entry?: ExpenseEntry, voided = false, commentId?: string) {
  draft.value = {
    id: entry?.id, commentId: commentId ?? null, description: entry?.description ?? '', amount: entry?.amount ?? '', category: entry?.category ?? 'OTHER',
    source: entry?.source ?? 'PROJECT_BUDGET', incurredOn: entry?.incurredOn ?? new Date().toISOString().slice(0, 10),
    attachment: entry?.attachment ?? null, requestId: entry ? undefined : crypto.randomUUID(), voided, reason: ''
  }
}

function openDraft(index: number, entry?: DraftExpense) {
  open()
  if (draft.value) Object.assign(draft.value, entry, { draftIndex: index })
}

defineExpose({ open, openDraft })

async function attach(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  const current = draft.value
  if (!file || !current) return
  const result = await uploadFile(file)
  if (result && draft.value === current) current.attachment = { name: result.originalName, url: result.url }
}

async function save() {
  if (!draft.value || pending.value || isUploading.value) return
  pending.value = true
  try {
    const base = `/api/projects/${encodeURIComponent(props.projectId)}/budget/expenses`
    const { id, attachment, voided, reason, requestId, commentId, draftIndex, ...fields } = draft.value
    const body = { ...fields, amount: fields.amount.trim().replace(',', '.'), taskId: props.taskId }
    if (draftIndex !== undefined) {
      emit('draft', draftIndex, { ...fields, amount: body.amount, attachment })
      draft.value = null
      return
    }
    await crmFetch(id ? `${base}/${encodeURIComponent(id)}` : base, {
      method: id ? 'PATCH' : 'POST', body: id ? (voided ? { taskId: props.taskId, voided, reason }
        : { ...body, reason, attachmentUrl: attachment?.url ?? null }) : { ...body, attachmentUrl: attachment?.url, requestId, commentId: commentId ?? undefined }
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
  <UiSheet :model-value="Boolean(draft)" :title="draft?.voided ? 'Аннулировать расход' : draft?.id ? 'Изменить расход' : (draft?.commentId || draft?.draftIndex !== undefined) ? 'Добавить расход к комментарию' : 'Добавить расход'"
    :pending="pending || isUploading" :submit="draft?.voided ? 'Аннулировать' : 'Сохранить'" manual
    @update:model-value="value => { if (!value) draft = null }" @submit="save">
    <div v-if="draft" class="grid gap-3 sm:grid-cols-2">
      <template v-if="!draft.voided">
        <UiField label="Описание расхода" class="sm:col-span-2" req><UInput v-model="draft.description" maxlength="500" required /></UiField>
        <UiField label="Сумма, ₽" req><UInput v-model="draft.amount" inputmode="decimal" required /></UiField>
        <UiField label="Дата расхода" req><UInput v-model="draft.incurredOn" type="date" required /></UiField>
        <UiField label="Категория"><USelect v-model="draft.category" :options="choices(expenseCategories)" /></UiField>
        <UiField label="Источник оплаты"><USelect v-model="draft.source" :options="choices(expenseSources)" /></UiField>
        <UiField label="Подтверждение" class="sm:col-span-2">
          <input type="file" class="max-w-full text-sm" @change="attach">
          <span v-if="draft.attachment" class="flex items-center gap-1 text-xs">{{ draft.attachment.name }} <UButton color="gray" size="xs" variant="ghost" @click="draft.attachment = null">Убрать</UButton></span>
        </UiField>
      </template>
      <UiField v-if="draft.id" label="Причина" class="sm:col-span-2" req><UInput v-model="draft.reason" required /></UiField>
    </div>
  </UiSheet>
</template>
