<script lang="ts">
export interface ExpenseEntry {
  id: string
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
export const expenseCategories: Record<string, string> = {
  DEVELOPMENT: 'Программные работы', COPYWRITING: 'Копирайтинг', PROMOTION: 'Ссылки и продвижение',
  SERVICES: 'Платные сервисы', DESIGN: 'Дизайн', OTHER: 'Другие расходы'
}
export const expenseSources: Record<string, string> = { PROJECT_BUDGET: 'Из чека проекта', CLIENT_SEPARATE: 'Заказчик оплачивает отдельно' }
</script>

<script setup lang="ts">
const props = defineProps<{ projectId: string; taskId: string }>()
const emit = defineEmits<{ changed: [] }>()
const { uploadFile, isUploading } = useFileUpload({ maxMb: 20 })
const notify = useNotify()
const pending = ref(false)
const draft = ref<(Omit<ExpenseEntry, 'id' | 'createdAt' | 'authorId' | 'voidedAt'> & { id?: string; voided: boolean; reason: string; requestId?: string }) | null>(null)
const choices = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }))

function open(entry?: ExpenseEntry, voided = false) {
  draft.value = {
    id: entry?.id, description: entry?.description ?? '', amount: entry?.amount ?? '', category: entry?.category ?? 'OTHER',
    source: entry?.source ?? 'PROJECT_BUDGET', incurredOn: entry?.incurredOn ?? new Date().toISOString().slice(0, 10),
    attachment: entry?.attachment ?? null, requestId: entry ? undefined : crypto.randomUUID(), voided, reason: ''
  }
}

defineExpose({ open })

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
    const { id, attachment, voided, reason, requestId, ...fields } = draft.value
    const body = { ...fields, amount: fields.amount.trim().replace(',', '.'), taskId: props.taskId }
    await crmFetch(id ? `${base}/${encodeURIComponent(id)}` : base, {
      method: id ? 'PATCH' : 'POST', body: id ? (voided ? { taskId: props.taskId, voided, reason }
        : { ...body, reason, attachmentUrl: attachment?.url ?? null }) : { ...body, attachmentUrl: attachment?.url, requestId }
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
  <UiSheet :model-value="Boolean(draft)" :title="draft?.voided ? 'Аннулировать расход' : draft?.id ? 'Изменить расход' : 'Добавить расход'"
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
