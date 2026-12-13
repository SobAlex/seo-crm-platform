<script setup lang="ts">
// Вкладка «Бриф»: шаблон вопросов агентства в PostgreSQL, копируется в бриф нового клиента.
import { TIP_MANAGE, newId } from '~/types/templates'

type FieldType = 'TEXT' | 'CHECKBOX' | 'RADIO'

interface BriefQuestionRow {
  id: string
  question: string
  description: string
  fieldType: FieldType
  options: { id: string; value: string }[]
  isRequired: boolean
}

const { can } = useRole()
const notify = useNotify()
const { confirm } = useConfirm()

const FIELD_TYPES = [
  { value: 'TEXT', label: 'Свободный текст' },
  { value: 'CHECKBOX', label: 'Несколько вариантов' },
  { value: 'RADIO', label: 'Один вариант' }
]

const normalizeFieldType = (value?: string | null): FieldType => {
  if (value === 'CHECKBOX') return 'CHECKBOX'
  if (value === 'RADIO' || value === 'SELECT') return 'RADIO'
  return 'TEXT'
}

const FIELD_HINTS: Record<FieldType, string> = {
  TEXT: 'Клиент увидит текстовое поле для свободного ответа',
  CHECKBOX: 'Клиент увидит чекбоксы и сможет отметить несколько вариантов',
  RADIO: 'Клиент увидит радиокнопки и сможет выбрать только один вариант'
}

const questions = ref<BriefQuestionRow[]>([])
const templates = ref<{ id: string; title: string }[]>([])
const templateId = ref('')
const templateTitle = ref('Шаблон брифа агентства')
const loading = ref(true)
const saving = ref(false)
const list = ref<HTMLElement | null>(null)

async function loadBrief(id?: string) {
  loading.value = true
  try {
    templates.value = await crmFetch<typeof templates.value>('/api/templates/briefs')
    templateId.value = id ?? templates.value[0]?.id ?? ''
    if (!templateId.value) {
      templateTitle.value = ''
      questions.value = []
      return
    }
    const res = await crmFetch<{
      id: string
      title: string
      questions: { id: string; question: string; description: string; fieldType: string; options: string[]; isRequired: boolean }[]
    }>('/api/templates/briefs/' + templateId.value, { credentials: 'include' })
    templateTitle.value = res.title || 'Шаблон брифа агентства'
    questions.value = res.questions.map(q => ({
      id: q.id,
      question: q.question,
      description: q.description || '',
      fieldType: normalizeFieldType(q.fieldType),
      options: (q.options || []).map(value => ({ id: newId('o'), value })),
      isRequired: Boolean(q.isRequired)
    }))
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    loading.value = false
  }
}

onMounted(() => loadBrief())

async function duplicateBrief() {
  if (!templateId.value) return
  try {
    const copy = await crmFetch<{ id: string }>('/api/templates/briefs/' + templateId.value + '/duplicate', { method: 'POST' })
    await loadBrief(copy.id)
    notify('Создана копия шаблона', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}

async function archiveBrief() {
  if (!templateId.value || !await confirm({ title: 'Архивировать шаблон?', ok: 'Архивировать' })) return
  try {
    await crmFetch('/api/templates/briefs/' + templateId.value, { method: 'DELETE' })
    await loadBrief()
    notify('Шаблон архивирован', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}

function needsOptions(type: FieldType) {
  return type !== 'TEXT'
}

function onTypeChange(q: BriefQuestionRow) {
  if (needsOptions(q.fieldType) && !q.options.length) {
    q.options.push({ id: newId('o'), value: '' })
  }
}

function addOption(q: BriefQuestionRow) {
  q.options.push({ id: newId('o'), value: '' })
}

function removeOption(q: BriefQuestionRow, optId: string) {
  q.options = q.options.filter(o => o.id !== optId)
}

function addQuestion() {
  questions.value.push({
    id: newId('q'),
    question: '',
    description: '',
    fieldType: 'TEXT',
    options: [],
    isRequired: false
  })
  nextTick(() => list.value?.lastElementChild?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }))
}

async function removeQuestion(qId: string) {
  if (!(await confirm({ title: 'Удалить вопрос из шаблона брифа?' }))) return
  questions.value = questions.value.filter(q => q.id !== qId)
}

async function saveBrief() {
  if (questions.value.some(q => !q.question.trim())) {
    notify('Укажите формулировку для каждого вопроса', 'error')
    return
  }
  const normalized = questions.value.map(q => ({
    question: q.question.trim(),
    description: q.description.trim() || undefined,
    fieldType: normalizeFieldType(q.fieldType),
    options: needsOptions(q.fieldType) ? q.options.map(o => o.value.trim()).filter(Boolean) : [],
    isRequired: q.isRequired
  }))
  if (normalized.some(q => q.fieldType !== 'TEXT' && q.options.length === 0)) {
    notify('Добавьте хотя бы один вариант ответа для вопросов с выбором', 'error')
    return
  }
  saving.value = true
  try {
    const saved = await crmFetch<{
      id: string
      title: string
      questions: { id: string; question: string; description: string; fieldType: string; options: string[]; isRequired: boolean }[]
    }>('/api/templates/briefs' + (templateId.value ? '/' + templateId.value : ''), {
      method: templateId.value ? 'PUT' : 'POST',
      credentials: 'include',
      body: {
        title: templateTitle.value.trim() || 'Шаблон брифа агентства',
        questions: normalized
      }
    })
    await loadBrief(saved.id)
    notify('Шаблон брифа сохранён', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div>
    <div class="mb-4 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
      <div class="min-w-0">
        <h2 class="text-sm font-semibold tracking-tight text-ink">Шаблон брифа агентства</h2>
      </div>
      <AccessGate :allowed="can('brief.manage')" :tip="TIP_MANAGE">
        <UButton size="xs" class="rounded-full px-4 shrink-0" :loading="saving" :disabled="!can('brief.manage') || loading" @click="saveBrief">Сохранить шаблон</UButton>
      </AccessGate>
    </div>
    <div v-if="!loading" class="mb-4 flex flex-wrap items-end gap-2">
      <UiField label="Шаблон">
        <USelect :model-value="templateId" :options="[{ value: '', label: 'Новый шаблон' }, ...templates.map(item => ({ value: item.id, label: item.title }))]"
          :disabled="saving" @update:model-value="value => loadBrief(String(value))" />
      </UiField>
      <UiField label="Название"><UInput v-model="templateTitle" :disabled="!can('brief.manage')" /></UiField>
      <template v-if="templateId && can('brief.manage')">
        <UButton color="white" :disabled="saving" @click="duplicateBrief">Дублировать</UButton>
        <UButton color="white" :disabled="saving" @click="archiveBrief">В архив</UButton>
      </template>
    </div>
    <p v-if="loading" class="px-4 py-8 rounded-2xl bg-white shadow-card text-sm text-zinc-500">Загрузка шаблона брифа…</p>
    <div v-else ref="list" class="flex flex-col gap-4">
      <section v-for="(q, n) in questions" :key="q.id" class="bg-white rounded-2xl shadow-card p-4 lg:p-6 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="text-sm font-semibold tracking-tight">Вопрос {{ n + 1 }}</h3>
          <div class="flex items-center gap-3">
            <label class="inline-flex items-center gap-1.5 text-xs text-zinc-600 cursor-pointer">
              <UCheckbox v-model="q.isRequired" />
              <span>Обязательный</span>
            </label>
            <USelect v-model="q.fieldType" :options="FIELD_TYPES" size="xs" aria-label="Тип ответа" @update:model-value="onTypeChange(q)" />
            <TemplatesAct :allowed="can('brief.manage')" :tip="TIP_MANAGE" class="text-xs text-zinc-500 hover:text-red-600 transition" @click="removeQuestion(q.id)">Удалить</TemplatesAct>
          </div>
        </div>
        <div>
          <label class="block text-xs font-medium text-zinc-500 mb-1.5" :for="q.id">Формулировка</label>
          <UInput :id="q.id" v-model="q.question" size="md" placeholder="Текст вопроса" />
        </div>
        <div>
          <label class="block text-xs font-medium text-zinc-500 mb-1.5" :for="`${q.id}-desc`">Пояснение</label>
          <UInput :id="`${q.id}-desc`" v-model="q.description" size="sm" placeholder="Подсказка для клиента (необязательно)" />
        </div>
        <template v-if="needsOptions(q.fieldType)">
          <p class="text-xs text-zinc-500 pt-1">Варианты ответа</p>
          <div class="space-y-2">
            <div v-for="o in q.options" :key="o.id" class="flex items-center gap-2">
              <UInput v-model="o.value" size="md" class="flex-1 min-w-0" placeholder="Вариант ответа" aria-label="Вариант ответа" />
              <button type="button" class="text-xs text-zinc-400 hover:text-red-600 transition shrink-0" @click="removeOption(q, o.id)">Удалить</button>
            </div>
          </div>
          <div>
            <button type="button" class="text-xs font-medium text-zinc-600 hover:text-zinc-900 transition" @click="addOption(q)">+ Добавить вариант</button>
          </div>
        </template>
        <p class="text-xs text-zinc-500 pt-1">{{ FIELD_HINTS[q.fieldType] }}</p>
      </section>
    </div>
    <button type="button" class="w-full mt-4 px-4 py-3 rounded-2xl border border-dashed border-zinc-300 text-sm text-zinc-500 hover:text-zinc-900 hover:border-zinc-400 transition" @click="addQuestion">+ Добавить вопрос</button>
  </div>
</template>
