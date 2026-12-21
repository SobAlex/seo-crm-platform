<script setup lang="ts">
// Публичная форма заполнения персонального брифа клиента по publicToken.
definePageMeta({ layout: 'public' })
useHead({ title: 'Заполнение брифа — SEO Control', meta: [{ name: 'robots', content: 'noindex, nofollow, noarchive' },
  { name: 'referrer', content: 'no-referrer' }] })
if (import.meta.server) {
  useResponseHeader('Cache-Control').value = 'private, no-store'
  useResponseHeader('Referrer-Policy').value = 'no-referrer'
  useResponseHeader('X-Robots-Tag').value = 'noindex, nofollow, noarchive'
}

type BriefFieldType = 'TEXT' | 'CHECKBOX' | 'RADIO'

interface PublicBriefQuestion {
  id: string
  question: string
  description: string
  fieldType: BriefFieldType
  options: string[]
  isRequired: boolean
  textAnswer: string
  selectedOptions: string[]
}

interface PublicBriefPayload {
  id: string
  publicToken: string
  status: 'DRAFT' | 'SENT' | 'COMPLETED'
  completedAt: string | null
  title: string
  companyName: string
  client: {
    id: string
    name: string
    contactPerson: string
    email: string
  }
  questions: PublicBriefQuestion[]
}

const route = useRoute()
const notify = useNotify()
const token = computed(() => String(route.params.token || ''))

const brief = ref<PublicBriefPayload | null>(null)
const loading = ref(true)
const loadError = ref('')
const submitting = ref(false)
const submittedNow = ref(false)

const textAnswers = ref<Record<string, string>>({})
const checkboxAnswers = ref<Record<string, Record<string, boolean>>>({})
const radioAnswers = ref<Record<string, string>>({})
const missingIds = ref<Record<string, boolean>>({})

function hydrateDraft(data: PublicBriefPayload) {
  const texts: Record<string, string> = {}
  const checks: Record<string, Record<string, boolean>> = {}
  const radios: Record<string, string> = {}
  for (const q of data.questions) {
    if (q.fieldType === 'TEXT') {
      texts[q.id] = q.textAnswer || ''
    } else if (q.fieldType === 'CHECKBOX') {
      const map: Record<string, boolean> = {}
      const selected = new Set(q.selectedOptions || [])
      for (const opt of q.options) map[opt] = selected.has(opt)
      checks[q.id] = map
    } else {
      radios[q.id] = q.selectedOptions?.[0] || ''
    }
  }
  textAnswers.value = texts
  checkboxAnswers.value = checks
  radioAnswers.value = radios
}

async function loadBrief() {
  loading.value = true
  loadError.value = ''
  try {
    const data = await crmFetch<PublicBriefPayload>(`/api/briefs/public/${encodeURIComponent(token.value)}`)
    brief.value = data
    hydrateDraft(data)
  } catch (error) {
    loadError.value = apiErrorMessage(error)
    brief.value = null
  } finally {
    loading.value = false
  }
}

onMounted(loadBrief)

function validateRequired(data: PublicBriefPayload): boolean {
  const missing: Record<string, boolean> = {}
  for (const q of data.questions) {
    if (!q.isRequired) continue
    if (q.fieldType === 'TEXT') {
      if (!(textAnswers.value[q.id] || '').trim()) missing[q.id] = true
    } else if (q.fieldType === 'CHECKBOX') {
      const selected = Object.entries(checkboxAnswers.value[q.id] || {}).filter(([, on]) => on)
      if (!selected.length) missing[q.id] = true
    } else if (!radioAnswers.value[q.id]) {
      missing[q.id] = true
    }
  }
  missingIds.value = missing
  return Object.keys(missing).length === 0
}

async function submitBrief() {
  if (!brief.value) return
  if (!validateRequired(brief.value)) {
    notify('Заполните все обязательные вопросы брифа', 'error')
    return
  }
  submitting.value = true
  try {
    const answers = brief.value.questions.map((q) => {
      if (q.fieldType === 'TEXT') {
        return { questionId: q.id, textAnswer: (textAnswers.value[q.id] || '').trim() }
      }
      if (q.fieldType === 'CHECKBOX') {
        const selectedOptions = q.options.filter(opt => Boolean(checkboxAnswers.value[q.id]?.[opt]))
        return { questionId: q.id, selectedOptions }
      }
      const chosen = radioAnswers.value[q.id]
      return { questionId: q.id, selectedOptions: chosen ? [chosen] : [] }
    })

    const updated = await crmFetch<PublicBriefPayload>(`/api/briefs/public/${encodeURIComponent(token.value)}/submit`, {
      method: 'POST',
      body: { answers }
    })
    brief.value = updated
    hydrateDraft(updated)
    submittedNow.value = true
    notify('Ответы на бриф успешно отправлены', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    submitting.value = false
  }
}

const completedAtLabel = computed(() => {
  if (!brief.value?.completedAt) return ''
  return new Date(brief.value.completedAt).toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
})
</script>

<template>
  <div class="min-h-screen bg-[#f5f5f7] py-8 sm:py-12 px-4">
    <div class="max-w-3xl mx-auto space-y-6">
      <UButton v-if="$route.query.from === 'portal'" color="white" to="/portal">В портал клиента</UButton>
      <div v-if="loading" class="bg-white rounded-2xl shadow-card p-8 text-sm text-zinc-500">
        Загрузка анкеты брифа…
      </div>

      <div v-else-if="loadError || !brief" class="bg-white rounded-2xl shadow-card p-8 space-y-3">
        <h1 class="text-lg font-semibold text-zinc-900">Анкета недоступна</h1>
        <p class="text-sm text-zinc-500">{{ loadError || 'Бриф по этой ссылке не найден.' }}</p>
      </div>

      <template v-else>
        <header class="bg-white rounded-2xl shadow-card p-6 sm:p-8 space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-xs font-medium uppercase tracking-wider text-zinc-400">{{ brief.companyName }}</span>
            <SharedStatusBadge v-if="brief.status === 'COMPLETED'" :label="`Заполнен ${completedAtLabel}`" tone="emerald" />
          </div>
          <h1 class="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-900">{{ brief.title }}</h1>
          <p class="text-sm text-zinc-500">
            Клиент: <span class="text-zinc-800 font-medium">{{ brief.client.name }}</span>
            <template v-if="brief.client.contactPerson"> · {{ brief.client.contactPerson }}</template>
          </p>
        </header>

        <div v-if="brief.status === 'COMPLETED'" class="bg-emerald-50 border border-emerald-200 rounded-2xl p-6 space-y-2">
          <h2 class="text-base font-semibold text-emerald-900">
            {{ submittedNow ? 'Спасибо! Ваши ответы сохранены.' : 'Бриф уже заполнен' }}
          </h2>
          <p class="text-sm text-emerald-800">
            Команда агентства уже получила все ответы и использует их в работе над проектом.
          </p>
        </div>

        <form v-else class="space-y-4" @submit.prevent="submitBrief">
          <section
            v-for="(q, index) in brief.questions"
            :key="q.id"
            class="bg-white rounded-2xl shadow-card p-5 sm:p-6 space-y-3"
            :class="missingIds[q.id] && 'ring-2 ring-red-400'"
          >
            <div class="space-y-1">
              <h2 class="text-sm font-semibold tracking-tight text-zinc-900">
                {{ index + 1 }}. {{ q.question }}
                <span v-if="q.isRequired" class="text-red-500 ml-0.5">*</span>
              </h2>
              <p v-if="q.description" class="text-xs text-zinc-500">{{ q.description }}</p>
            </div>

            <div v-if="q.fieldType === 'TEXT'">
              <UTextarea
                v-model="textAnswers[q.id]"
                :rows="4"
                resize
                size="md"
                :placeholder="q.description || 'Введите ваш ответ'"
                textarea-class="bg-white"
                @update:model-value="delete missingIds[q.id]"
              />
            </div>

            <div v-else-if="q.fieldType === 'CHECKBOX'" class="space-y-2.5 pt-1">
              <UCheckbox
                v-for="opt in q.options"
                :key="opt"
                v-model="checkboxAnswers[q.id]![opt]"
                :label="opt"
                @update:model-value="delete missingIds[q.id]"
              />
            </div>

            <div v-else class="pt-1">
              <URadioGroup
                v-model="radioAnswers[q.id]"
                :options="q.options.map(opt => ({ value: opt, label: opt }))"
                :ui="{ fieldset: 'space-y-2.5' }"
                @update:model-value="delete missingIds[q.id]"
              />
            </div>

            <p v-if="missingIds[q.id]" class="text-xs text-red-600">Это обязательный вопрос — заполните ответ.</p>
          </section>

          <div class="flex justify-end pt-2">
            <UButton type="submit" size="md" :loading="submitting" class="rounded-full px-6">
              Отправить ответы
            </UButton>
          </div>
        </form>
      </template>
    </div>
  </div>
</template>
