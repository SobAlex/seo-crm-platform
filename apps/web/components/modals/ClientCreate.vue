<script setup lang="ts">
// Окно «Новый клиент»: создание клиента и автономной копии персонального брифа из шаблона агентства.
import type { ClientBriefSummary, ClientForm, DirectoryClient } from '~/types/clients'

const props = defineProps<{ modelValue: boolean }>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  created: [client: DirectoryClient]
}>()

const { can } = useRole()
const notify = useNotify()

const blank = (): ClientForm => ({ name: '', inn: '', city: '', contact: '', post: '', email: '', phone: '', logo: '' })
const form = ref(blank())
const createBrief = ref(true)
const templateQuestionsCount = ref(0)
const templateLoading = ref(false)
const fields = ref<{ check: () => boolean } | null>(null)

const open = computed({
  get: () => props.modelValue,
  set: v => emit('update:modelValue', v)
})

async function loadBriefTemplateStatus() {
  templateLoading.value = true
  try {
    const tpl = await crmFetch<{ questions?: unknown[] }>('/api/templates/brief', { credentials: 'include' })
    const count = Array.isArray(tpl.questions) ? tpl.questions.length : 0
    templateQuestionsCount.value = count
    createBrief.value = count > 0
  } catch {
    templateQuestionsCount.value = 0
    createBrief.value = false
  } finally {
    templateLoading.value = false
  }
}

watch(open, (v) => {
  if (!v) return
  form.value = blank()
  void loadBriefTemplateStatus()
})

const pending = ref(false)

async function submit() {
  if (fields.value && !fields.value.check()) return
  const f = form.value
  const name = String(f.name ?? '').trim()
  const contact = String(f.contact ?? '').trim()
  const email = String(f.email ?? '').trim()
  if (!name || !contact || !email) {
    notify('Заполните название компании, контактное лицо и email', 'error')
    return
  }
  pending.value = true
  try {
    const withBrief = Boolean(createBrief.value && templateQuestionsCount.value > 0)
    const saved = await crmFetch<{
      id: string
      slug: string
      name: string
      inn: string | null
      city: string | null
      contactPerson: string
      contactPosition: string
      email: string
      phone: string
      brief: ClientBriefSummary
    }>('/api/clients', {
      method: 'POST',
      credentials: 'include',
      body: {
        name,
        contactPerson: contact,
        email,
        phone: String(f.phone ?? '').trim(),
        inn: String(f.inn ?? '').trim(),
        city: String(f.city ?? '').trim(),
        contactPosition: String(f.post ?? '').trim(),
        status: 'LEAD',
        createBrief: withBrief
      }
    })
    const c: DirectoryClient = {
      id: saved.slug || saved.id,
      name: saved.name,
      inn: saved.inn || '',
      city: saved.city || '',
      contact: saved.contactPerson,
      post: saved.contactPosition || '',
      email: saved.email,
      phone: saved.phone || '',
      brief: saved.brief
    }
    if (f.logo) {
      try { localStorage.setItem(`seo_client_logo_${c.id}`, f.logo) } catch { /* ignore */ }
    }
    emit('created', c)
    open.value = false
    notify(
      saved.brief?.publicToken
        ? `Клиент ${c.name} создан — персональный бриф сформирован`
        : `Клиент ${c.name} создан`,
      'success'
    )
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <UiSheet
    v-model="open"
    title="Новый клиент"
    subtitle="Реквизиты, контакт и персональный бриф"
    size="lg"
    :submit="pending ? 'Создание…' : 'Создать клиента'"
    :submit-allowed="can('client.manage') && !pending"
    submit-tip="Управление клиентами доступно менеджерам и руководству"
    manual
    @submit="submit"
  >
    <ClientsFields ref="fields" v-model="form" logo-id="new" />
    <div class="pt-1">
      <label class="flex items-start gap-2.5 text-sm" :class="templateQuestionsCount === 0 || templateLoading ? 'text-zinc-400 cursor-not-allowed' : 'cursor-pointer'">
        <UCheckbox v-model="createBrief" :disabled="templateLoading || templateQuestionsCount === 0" class="mt-0.5" />
        <span>
          <span class="block text-zinc-800" :class="(templateQuestionsCount === 0 && !templateLoading) && 'text-zinc-400'">Создать персональный бриф из шаблона агентства</span>
          <span v-if="!templateLoading && templateQuestionsCount === 0" class="block text-xs text-zinc-400 mt-0.5">В шаблонах агентства пока не добавлены вопросы брифа</span>
          <span v-else-if="!templateLoading && templateQuestionsCount > 0" class="block text-xs text-zinc-400 mt-0.5">Вопросов в шаблоне: {{ templateQuestionsCount }} · сохранится независимая копия</span>
        </span>
      </label>
    </div>
  </UiSheet>
</template>
