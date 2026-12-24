<script setup lang="ts">
// client.html → Сетка 2 (Split): шапка клиента и сводка сверху, проекты / история / комментарии слева, бриф / контакты / документы справа.
import { clientMono, type ClientBriefSummary, type ClientUpdated } from '~/types/clients'
import { commentDraftToText, mapApiCommentRow, type ApiCommentPayload, type CommentDraft, type TaskComment } from '~/types/task'

definePageMeta({ roles: ['owner', 'seo_head', 'mgr_head', 'account_manager', 'seo_specialist'] })
useHead({ title: 'Клиент — SEO Control' })

const { can, user } = useRole()
const notify = useNotify()
const { confirm } = useConfirm()
const { highlightedCommentId, focusHashComment } = useCommentHighlight()

const route = useRoute()
const crumbName = ref('Клиент')
const crumbs = computed(() => [
  { label: 'Главная', to: '/' },
  { label: 'Клиенты', to: '/clients' },
  { label: crumbName.value }
])
const MANAGE_TIP = 'Управление клиентами доступно менеджерам и руководству'
const PROJECT_TIP = 'Создание проектов доступно менеджеру или руководству'
const INVITE_TIP = 'Приглашать в портал может владелец или руководитель отдела'

const client = ref({
  id: '',
  name: '',
  email: '',
  meta: ''
})
const logo = ref('')
const mono = computed(() => clientMono(client.value.name || 'Клиент', 'КЛ'))
const projects = ref<{ id: string; name: string; site: string; status: { label: string; badge: string; dot: string }; fee: string }[]>([])

interface ClientContactRow { id: string; name: string; position: string; email: string; phone: string; isPrimary: boolean }
const contacts = ref<ClientContactRow[]>([])
const contactModalOpen = ref(false)
const contactEditingId = ref<string | null>(null)
const contactForm = ref({ name: '', position: '', email: '', phone: '' })
const contactSaving = ref(false)

function openAddContact() {
  contactEditingId.value = null
  contactForm.value = { name: '', position: '', email: '', phone: '' }
  contactModalOpen.value = true
}
function openEditContact(c: ClientContactRow) {
  contactEditingId.value = c.id
  contactForm.value = { name: c.name, position: c.position, email: c.email, phone: c.phone }
  contactModalOpen.value = true
}
async function saveContact() {
  if (!contactForm.value.name.trim()) {
    notify('Укажите имя контакта', 'error')
    return
  }
  contactSaving.value = true
  try {
    const id = String(route.params.id)
    const body = {
      name: contactForm.value.name.trim(),
      position: contactForm.value.position.trim() || undefined,
      email: contactForm.value.email.trim() || undefined,
      phone: contactForm.value.phone.trim() || undefined
    }
    if (contactEditingId.value) {
      const saved = await crmFetch<{ id: string; name: string; position: string | null; email: string | null; phone: string | null; isPrimary: boolean }>(
        `/api/clients/${id}/contacts/${contactEditingId.value}`,
        { method: 'PUT', credentials: 'include', body }
      )
      const idx = contacts.value.findIndex(x => x.id === saved.id)
      const next: ClientContactRow = { id: saved.id, name: saved.name, position: saved.position || '', email: saved.email || '', phone: saved.phone || '', isPrimary: saved.isPrimary }
      if (idx >= 0) contacts.value[idx] = next
      notify('Контакт обновлён', 'success')
    } else {
      const saved = await crmFetch<{ id: string; name: string; position: string | null; email: string | null; phone: string | null; isPrimary: boolean }>(
        `/api/clients/${id}/contacts`,
        { method: 'POST', credentials: 'include', body }
      )
      contacts.value.push({ id: saved.id, name: saved.name, position: saved.position || '', email: saved.email || '', phone: saved.phone || '', isPrimary: saved.isPrimary })
      notify('Контакт добавлен', 'success')
    }
    contactModalOpen.value = false
    await loadClient()
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    contactSaving.value = false
  }
}
async function removeContact(contactId: string) {
  const target = contacts.value.find(c => c.id === contactId)
  if (!(await confirm({ title: 'Удалить контакт?', text: target?.name || 'Контакт будет удалён из карточки клиента', ok: 'Удалить', toast: false }))) return
  try {
    await crmFetch(`/api/clients/${route.params.id}/contacts/${contactId}`, { method: 'DELETE', credentials: 'include' })
    contacts.value = contacts.value.filter(c => c.id !== contactId)
    notify('Контакт удалён', 'success')
    await loadClient()
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}

interface ClientDocRow {
  id: string
  title: string
  originalName: string
  url: string
  size: number
  mimeType: string
  createdAt: string
  portalVisible: boolean
}
const docs = ref<ClientDocRow[]>([])

async function loadClient() {
  const id = String(route.params.id)
  try { logo.value = localStorage.getItem(`seo_client_logo_${id}`) || '' } catch { /* ignore */ }
  try {
    const row = await crmFetch<{
      id: string
      name: string
      inn: string | null
      city: string | null
      since: string
      contactPerson: string
      contactPosition: string
      email: string
      phone: string
      brief: ClientBriefSummary
      contacts: { id: string; name: string; position: string | null; email: string | null; phone: string | null; isPrimary: boolean }[]
      projects: { id: string; name: string; site: string; status: string; monthlyBudget?: number | null }[]
      documents?: ClientDocRow[]
      comments?: ApiCommentPayload[]
    }>(`/api/clients/${id}`, { credentials: 'include' })
    client.value.id = row.id
    client.value.name = row.name
    client.value.email = row.email || ''
    clientBrief.value = row.brief || { id: null, status: null, state: 'none', publicToken: null }
    crumbName.value = row.name.replace(/^ООО |^АО |^ИП /, '')
    client.value.meta = [row.inn ? `ИНН ${row.inn}` : '', row.city || '', row.since].filter(Boolean).join(' · ')
    docs.value = row.documents || []
    comments.value = (row.comments ?? []).map(c => mapApiCommentRow(c, user.value.name))
    if (row.contacts && row.contacts.length) {
      contacts.value = row.contacts.map(c => ({
        id: c.id, name: c.name, position: c.position || '', email: c.email || '', phone: c.phone || '', isPrimary: c.isPrimary
      }))
    } else if (row.contactPerson) {
      contacts.value = [{ id: 'primary', name: row.contactPerson, position: row.contactPosition || '', email: row.email, phone: row.phone || '', isPrimary: true }]
    } else {
      contacts.value = []
    }
    projects.value = row.projects.map(project => ({
      id: project.id,
      name: project.name,
      site: project.site,
      status: project.status === 'active'
        ? { label: 'Активен', badge: 'bg-emerald-50 text-emerald-700', dot: 'bg-emerald-600' }
        : { label: 'На паузе', badge: 'bg-zinc-100 text-zinc-700', dot: 'bg-zinc-500' },
      fee: Number(project.monthlyBudget) > 0 ? fmtMoney(project.monthlyBudget) : '—'
    }))
    if (route.hash.startsWith('#comment-')) {
      void focusHashComment()
    }
  } catch {
    client.value.id = ''
    client.value.name = 'Клиент не найден'
    crumbName.value = 'Не найден'
    projects.value = []
    docs.value = []
    comments.value = []
  }
}
onMounted(loadClient)

// Лента комментариев клиента из PostgreSQL (ClientComment) с файлами и deep links.
const comments = ref<TaskComment[]>([])
async function onSendComment(d: CommentDraft) {
  const text = (d.html || '').trim() || commentDraftToText(d, d.files.length ? 'Вложение' : '')
  const attachments = d.files
    .filter(f => f.url)
    .map(f => ({ name: f.name, url: f.url!, size: f.size, mimeType: f.mimeType }))
  if (!text && !attachments.length) return
  const id = client.value.id || String(route.params.id)
  try {
    const saved = await crmFetch<ApiCommentPayload>(`/api/clients/${id}/comments`, {
      method: 'POST',
      credentials: 'include',
      body: { text, attachments }
    })
    comments.value.push(mapApiCommentRow(saved, user.value.name))
    notify('Комментарий добавлен', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}

function onUpdated(c: ClientUpdated) {
  client.value.name = c.name
  if (c.logo) logo.value = c.logo
  void loadClient()
}

// Бриф клиента из PostgreSQL (ClientBrief).
const { centralUrl } = useAuth()
const clientBrief = ref<ClientBriefSummary>({ id: null, status: null, state: 'none', publicToken: null })
const briefCreating = ref(false)
const briefSendingEmail = ref(false)
const briefTemplates = ref<{ id: string; title: string }[]>([])
const briefTemplateId = ref('')
const briefRecipient = ref('')
const briefManualEmail = ref('')
const briefRequestId = ref('')
const briefContactOptions = computed(() => [{ label: 'Основной контакт', value: '' },
  ...contacts.value.filter(contact => !contact.isPrimary && contact.email).map(contact => ({ label: `${contact.name} · ${contact.email}`, value: contact.id })),
  { label: 'Ввести email вручную', value: 'manual' }
])
watch([briefRecipient, briefManualEmail, () => clientBrief.value.id], () => { briefRequestId.value = '' })
onMounted(async () => {
  if (can('client.manage')) {
    try { briefTemplates.value = await crmFetch('/api/templates/briefs') } catch { briefTemplates.value = [] }
  }
})
const primaryContact = computed(() => contacts.value.find(c => c.isPrimary) || contacts.value[0] || null)
const primaryEmail = computed(() => primaryContact.value?.email?.trim() || '')
const briefLink = computed(() =>
  clientBrief.value.publicToken ? centralUrl(`/brief-form/${clientBrief.value.publicToken}`) : ''
)
const briefCompletedLabel = computed(() => {
  if (!clientBrief.value.completedAt) return clientBrief.value.fullDate || clientBrief.value.date || ''
  return fmtDate(clientBrief.value.completedAt, '')
})

type BriefResult = { id: string; status: NonNullable<ClientBriefSummary['status']>; publicToken: string | null; revision: number }

function setBrief(result: BriefResult) {
  const state = { DRAFT: 'draft', SENT: 'sent', COMPLETED: 'filled', CLOSED: 'closed' } as const
  clientBrief.value = { ...result, state: state[result.status] }
}

async function briefCommand(command: 'send' | 'close' | 'reopen' | 'link/revoke' | 'link/replace') {
  if (!clientBrief.value.id) return
  if (command === 'close' && !await confirm({ title: 'Закрыть анкету?', ok: 'Закрыть' })) return
  if (command === 'link/revoke' && !await confirm({ title: 'Отозвать ссылку на анкету?', ok: 'Отозвать' })) return
  try {
    const result = await crmFetch<BriefResult>(`/api/briefs/${clientBrief.value.id}/${command}`, { method: 'POST' })
    setBrief(result)
  } catch (error) { notify(apiErrorMessage(error), 'error') }
}

async function copyBriefLink() {
  if (!briefLink.value) await briefCommand('send')
  if (!briefLink.value) return
  try {
    await navigator.clipboard.writeText(briefLink.value)
    notify('Ссылка на анкету скопирована', 'success')
  } catch { notify('Выделите и скопируйте ссылку в поле анкеты', 'warning') }
}

async function sendBriefByEmail() {
  if (!clientBrief.value.id || briefSendingEmail.value) return
  if (briefRecipient.value === 'manual' && !briefManualEmail.value.trim()) {
    notify('Укажите email получателя', 'error')
    return
  }
  briefSendingEmail.value = true
  briefRequestId.value ||= crypto.randomUUID()
  try {
    const result = await crmFetch<BriefResult>(`/api/briefs/${clientBrief.value.id}/send-email`, {
      method: 'POST', body: { requestId: briefRequestId.value,
        ...(briefRecipient.value === 'manual' ? { email: briefManualEmail.value } : briefRecipient.value ? { contactId: briefRecipient.value } : {}) }
    })
    setBrief(result)
    briefRequestId.value = ''
    notify('Письмо добавлено в очередь', 'success')
  } catch (error) { notify(apiErrorMessage(error), 'error') }
  finally { briefSendingEmail.value = false }
}

async function createClientBrief() {
  if (!can('client.manage')) return
  briefCreating.value = true
  try {
    const id = client.value.id || String(route.params.id)
    const created = await crmFetch<BriefResult>(`/api/briefs/client/${id}`, {
      method: 'POST', body: { templateId: briefTemplateId.value || undefined }
    })
    setBrief(created)
    notify('Создана рабочая анкета', 'success')
  } catch (error) { notify(apiErrorMessage(error), 'error') }
  finally { briefCreating.value = false }
}

async function shareDocument(document: ClientDocRow) {
  const portalVisible = !document.portalVisible
  if (portalVisible && !await confirm({ title: 'Открыть клиенту доступ к документу?', ok: 'Открыть доступ' })) return
  try {
    await crmFetch(`/api/clients/${client.value.id}/documents/${document.id}/visibility`, { method: 'PATCH', body: { portalVisible } })
    document.portalVisible = portalVisible
  } catch (error) { notify(apiErrorMessage(error), 'error') }
}

import type { UploadedFilePayload } from '~/composables/useFileUpload'

async function onDocumentsUploaded(files: UploadedFilePayload[]) {
  const id = client.value.id || String(route.params.id)
  for (const uploaded of files) {
    try {
      const saved = await crmFetch<ClientDocRow>(`/api/clients/${id}/documents`, {
        method: 'POST',
        credentials: 'include',
        body: {
          title: uploaded.originalName,
          originalName: uploaded.originalName,
          url: uploaded.url,
          mimeType: uploaded.mimeType,
          size: uploaded.size
        }
      })
      docs.value.unshift(saved)
      notify(`Документ «${saved.originalName}» загружен`, 'success')
    } catch (error) {
      notify(apiErrorMessage(error), 'error')
    }
  }
}

async function removeDoc(docId: string) {
  const target = docs.value.find(d => d.id === docId)
  if (!(await confirm({ title: 'Удалить документ?', text: target?.originalName || target?.title || 'Файл будет удалён без возможности восстановления', ok: 'Удалить', toast: false }))) return
  const id = client.value.id || String(route.params.id)
  try {
    await crmFetch(`/api/clients/${id}/documents/${docId}`, { method: 'DELETE', credentials: 'include' })
    docs.value = docs.value.filter(d => d.id !== docId)
    notify('Документ удалён', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}

// Окна.
const inviteOpen = ref(false)
const invitationsOpen = ref(false)
const invitationVersion = ref(0)
const editOpen = ref(false)
const projectOpen = ref(false)

const TD = 'md:px-3 md:py-3 lg:py-4 text-sm min-w-0 before:block before:text-[11px] before:text-zinc-500 before:mb-0.5 before:content-[attr(data-label)] md:before:hidden'
const DOC_ICON = 'M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z'
</script>

<template>
  <PageSplit :back="{ to: '/clients', label: 'Клиенты' }" :crumbs="crumbs">
    <template #title>
      <h1 :title="client.name" class="text-base font-semibold tracking-tight text-ink leading-none truncate max-w-[200px]">{{ client.name }}</h1>
    </template>

    <template #actions>
      <SharedLifecycleActions v-if="client.id && can('client.manage')" kind="client" :record-id="client.id" @changed="navigateTo('/clients')" />
      <AccessGate :allowed="can('users.invite')" :tip="INVITE_TIP">
        <UButton color="white" class="rounded-full hidden md:inline-flex" :disabled="!client.id || !can('users.invite')" :data-deny-tip="INVITE_TIP" @click="inviteOpen = true">Пригласить в портал</UButton>
      </AccessGate>
      <UButton v-if="client.id && can('users.invite')" color="white" @click="invitationsOpen = true">Приглашения</UButton>
      <AccessGate :allowed="can('client.manage')" :tip="MANAGE_TIP">
        <UButton color="white" class="rounded-full" :disabled="!can('client.manage')" :data-deny-tip="MANAGE_TIP" @click="editOpen = true">
          <span class="sm:hidden">Изменить</span><span class="hidden sm:inline">Редактировать</span>
        </UButton>
      </AccessGate>
      <AccessGate :allowed="can('project.create')" :tip="PROJECT_TIP">
        <UButton :disabled="!can('project.create')" :data-deny-tip="PROJECT_TIP" @click="projectOpen = true">+ Проект</UButton>
      </AccessGate>
    </template>

    <template #top>
      <div class="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-5">
        <div v-if="logo" class="w-14 h-14 lg:w-16 lg:h-16 rounded-2xl overflow-hidden shrink-0">
          <img :src="logo" alt="" class="w-14 h-14 lg:w-16 lg:h-16 rounded-2xl object-contain bg-white border border-zinc-200 p-1">
        </div>
        <div v-else class="w-14 h-14 lg:w-16 lg:h-16 rounded-2xl bg-zinc-900 text-white text-lg lg:text-xl font-semibold flex items-center justify-center shrink-0 overflow-hidden">{{ mono }}</div>
        <div>
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h2 class="text-2xl lg:text-3xl font-semibold tracking-tight">{{ client.name }}</h2>
            <SharedStatusBadge label="Активный" tone="emerald" />
          </div>
          <p class="text-sm text-zinc-500 mt-1">{{ client.meta }}</p>
        </div>
      </div>
    </template>

    <section id="client-projects" class="bg-white rounded-2xl shadow-card overflow-hidden scroll-mt-20">
      <div class="px-4 lg:px-6 py-4 flex items-center justify-between gap-3">
        <div class="min-w-0">
          <h3 class="text-sm font-semibold tracking-tight">Проекты клиента</h3>
          <p class="text-xs text-zinc-500 mt-0.5">{{ projects.length }} {{ plural(projects.length, ['сайт', 'сайта', 'сайтов']) }}</p>
        </div>
        <AccessGate :allowed="can('project.create')" :tip="PROJECT_TIP">
          <UButton :disabled="!can('project.create')" :data-deny-tip="PROJECT_TIP" class="gap-1.5" @click="projectOpen = true">+ Новый проект</UButton>
        </AccessGate>
      </div>
      <div class="overflow-x-auto border-t border-zinc-100">
        <table class="w-full block md:table">
          <thead class="hidden md:table-header-group">
            <tr class="border-b border-zinc-100">
              <th class="text-left text-xs font-medium text-zinc-500 px-4 lg:px-6 py-3">Проект</th>
              <th class="text-left text-xs font-medium text-zinc-500 px-3 py-3">Статус</th>
              <th class="text-right text-xs font-medium text-zinc-500 px-4 lg:px-6 py-3">Чек</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-zinc-100 block md:table-row-group">
            <tr v-for="p in projects" :key="p.id" class="hover:bg-zinc-50/50 transition grid grid-cols-2 gap-x-4 gap-y-3 p-4 md:p-0 md:table-row">
              <td class="md:px-4 lg:px-6 md:py-3 lg:py-4 col-span-2 md:col-span-1">
                <NuxtLink :to="`/projects/${p.id}`" class="text-sm font-medium hover:underline">{{ p.name }}</NuxtLink>
                <div class="text-xs text-zinc-500 mt-0.5">{{ p.site }}</div>
              </td>
              <td data-label="Статус" :class="TD">
                <SharedStatusBadge :label="p.status.label" :badge-class="p.status.badge" :dot-class="p.status.dot" />
              </td>
              <td data-label="Чек" :class="[TD, 'md:px-4 lg:px-6 md:text-right whitespace-nowrap tabular-nums']">{{ p.fee }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section id="comments" class="bg-white rounded-2xl shadow-card overflow-hidden">
      <div class="px-4 lg:px-6 py-4 flex items-center justify-between gap-3">
        <h3 class="text-sm font-semibold tracking-tight">Комментарии <span class="font-normal text-zinc-400">(история взаимодействия)</span></h3>
        <span class="text-xs text-zinc-500 shrink-0">{{ comments.length }} {{ plural(comments.length, ['сообщение', 'сообщения', 'сообщений']) }}</span>
      </div>
      <p v-if="!comments.length" class="px-4 lg:px-6 py-5 border-t border-zinc-100 text-xs text-zinc-500">Комментариев пока нет</p>
      <ul v-else class="divide-y divide-zinc-100 border-t border-zinc-100">
        <CommonFeedMessage v-for="m in comments" :key="m.id" :c="m" :highlighted="highlightedCommentId === m.id" />
      </ul>

      <CommonRichComposer
        :can-write="can('client.view')"
        :show-report-toggle="false"
        :show-time="false"
        @send="onSendComment"
      />
    </section>

    <template #aside>
      <section class="bg-white rounded-2xl shadow-card overflow-hidden">
        <div class="px-4 lg:px-6 py-4 flex items-center justify-between gap-3">
          <h3 class="text-sm font-semibold tracking-tight">Бриф клиента</h3>
        </div>
        <div class="px-4 lg:px-6 pb-5 space-y-4 border-t border-zinc-100 pt-4">
          <div v-if="clientBrief.id" class="space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <SharedStatusBadge :label="{ DRAFT: 'Черновик', SENT: 'Выдан', COMPLETED: 'Заполнен', CLOSED: 'Закрыт' }[clientBrief.status || 'DRAFT']" />
              <span class="text-xs text-zinc-500">Редакция {{ clientBrief.revision || 1 }}<template v-if="briefCompletedLabel"> · {{ briefCompletedLabel }}</template></span>
            </div>
            <UButton :to="`/brief/${clientBrief.id}`" color="white" block>Ответы и история</UButton>
            <template v-if="can('client.manage') && (clientBrief.status === 'DRAFT' || clientBrief.status === 'SENT')">
              <UInput v-if="briefLink" :model-value="briefLink" readonly aria-label="Ссылка на бриф" />
              <UiField label="Получатель"><USelect v-model="briefRecipient" :options="briefContactOptions" /></UiField>
              <UiField v-if="briefRecipient === 'manual'" label="Email"><UInput v-model="briefManualEmail" type="email" /></UiField>
              <UButton block :loading="briefSendingEmail" @click="sendBriefByEmail">Отправить на почту</UButton>
              <UButton color="white" block @click="copyBriefLink">{{ briefLink ? 'Скопировать ссылку' : 'Выдать и скопировать ссылку' }}</UButton>
              <div class="flex flex-wrap gap-2">
                <UButton v-if="briefLink" color="white" size="xs" @click="briefCommand('link/replace')">Заменить ссылку</UButton>
                <UButton v-if="briefLink" color="white" size="xs" @click="briefCommand('link/revoke')">Отозвать ссылку</UButton>
                <UButton color="white" size="xs" @click="briefCommand('close')">Закрыть</UButton>
              </div>
            </template>
            <UButton v-else-if="can('client.manage')" color="white" block @click="briefCommand('reopen')">Открыть новую редакцию</UButton>
          </div>
          <div v-else class="space-y-3">
            <p class="text-xs text-zinc-500">Персональный бриф ещё не создан.</p>
            <UiField v-if="can('client.manage') && briefTemplates.length" label="Шаблон">
              <USelect v-model="briefTemplateId" :options="[{ value: '', label: 'Шаблон по умолчанию' }, ...briefTemplates.map(item => ({ value: item.id, label: item.title }))]" />
            </UiField>
            <UButton v-if="can('client.manage')" color="white" block :loading="briefCreating" @click="createClientBrief">Создать бриф из шаблона</UButton>
          </div>
        </div>
      </section>

      <section class="bg-white rounded-2xl shadow-card overflow-hidden">
        <div class="px-4 lg:px-6 py-4 flex items-center justify-between gap-2">
          <h3 class="text-sm font-semibold tracking-tight">Контакты</h3>
          <AccessGate :allowed="can('client.manage')" :tip="MANAGE_TIP">
            <button type="button" :disabled="!can('client.manage')" class="text-xs text-zinc-500 hover:text-zinc-900 transition" @click="openAddContact">+ Контакт</button>
          </AccessGate>
        </div>
        <p v-if="!contacts.length" class="px-4 lg:px-6 py-5 border-t border-zinc-100 text-xs text-zinc-500">Контактов пока нет</p>
        <ul v-else class="divide-y divide-zinc-100 border-t border-zinc-100 text-sm">
          <li v-for="p in contacts" :key="p.id" class="p-4 lg:p-5 flex items-start justify-between gap-2">
            <div class="min-w-0">
              <div class="font-medium">{{ p.name }}</div>
              <div v-if="p.position" class="text-xs text-zinc-500 mt-0.5">{{ p.position }}</div>
              <div v-if="p.email" class="mt-2 text-sm text-zinc-700">{{ p.email }}</div>
              <div v-if="p.phone" class="text-sm text-zinc-700">{{ p.phone }}</div>
            </div>
            <div v-if="p.id !== 'primary'" class="flex items-center gap-2 shrink-0 text-xs text-zinc-400">
              <button v-if="can('client.manage')" type="button" class="hover:text-zinc-900 transition" @click="openEditContact(p)">Изм.</button>
              <button v-if="can('client.manage')" type="button" class="hover:text-red-600 transition" @click="removeContact(p.id)">Удал.</button>
            </div>
          </li>
        </ul>
      </section>

      <UiSheet
        v-model="contactModalOpen"
        :title="contactEditingId ? 'Редактировать контакт' : 'Новый контакт'"
        :submit="contactSaving ? 'Сохранение…' : 'Сохранить'"
        :submit-allowed="can('client.manage') && !contactSaving"
        manual
        @submit="saveContact"
      >
        <UiField label="Имя и фамилия" req><UInput v-model="contactForm.name" required /></UiField>
        <UiField label="Должность"><UInput v-model="contactForm.position" /></UiField>
        <UiField label="Email"><UInput v-model="contactForm.email" type="email" /></UiField>
        <UiField label="Телефон"><UInput v-model="contactForm.phone" /></UiField>
      </UiSheet>

      <section class="bg-white rounded-2xl shadow-card overflow-hidden">
        <div class="px-4 lg:px-6 py-4 flex items-center justify-between">
          <h3 class="text-sm font-semibold tracking-tight">Документы</h3>
          <AccessGate :allowed="can('client.manage')" :tip="MANAGE_TIP">
            <CommonFileUploader
              accept=".pdf,.doc,.docx,.xls,.xlsx,.txt,.csv,.png,.jpg,.jpeg,.webp,.zip"
              :disabled="!can('client.manage')"
              :deny-tip="MANAGE_TIP"
              @uploaded="onDocumentsUploaded"
            />
          </AccessGate>
        </div>
        <p v-if="!docs.length" class="px-4 lg:px-6 py-5 border-t border-zinc-100 text-xs text-zinc-500">Документы ещё не загружены</p>
        <ul v-else class="divide-y divide-zinc-100 border-t border-zinc-100 text-sm">
          <li v-for="d in docs" :key="d.id" class="px-4 lg:px-6 py-3 flex items-center gap-3">
            <svg class="w-4 h-4 text-zinc-500 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" :d="DOC_ICON" /></svg>
            <div class="min-w-0 flex-1">
              <a :href="d.url" target="_blank" :download="d.originalName" class="block truncate font-medium text-zinc-800 hover:text-accent hover:underline">{{ d.originalName || d.title }}</a>
              <div class="text-[11px] text-zinc-400 tabular-nums">{{ fmtFileSize(d.size) }}<span v-if="d.createdAt"> · {{ fmtDate(d.createdAt, '') }}</span></div>
            </div>
            <div class="flex items-center gap-2 shrink-0 text-xs text-zinc-400">
              <a :href="d.url" target="_blank" :download="d.originalName" class="hover:text-zinc-900 transition">Скачать</a>
              <UButton v-if="can('client.manage')" color="white" size="xs" @click="shareDocument(d)">{{ d.portalVisible ? 'Скрыть из портала' : 'Открыть в портале' }}</UButton>
              <button v-if="can('client.manage')" type="button" class="hover:text-red-600 transition" @click="removeDoc(d.id)">Удал.</button>
            </div>
          </li>
        </ul>
      </section>
    </template>

    <template #bottom>
      <ModalsClientInvite
        v-if="client.id"
        :key="client.id"
        v-model="inviteOpen"
        :client-id="client.id"
        :client-name="client.name"
        :prefill-email="primaryEmail || client.email"
        :prefill-contact="primaryContact?.name || ''"
        @invited="invitationVersion++"
      />
      <ModalsWorkspaceInvitations v-if="client.id" v-model="invitationsOpen" :version="invitationVersion" :client-id="client.id" />
      <ModalsClientEdit v-model="editOpen" @updated="onUpdated" />
      <ModalsProjectCreate v-model="projectOpen" :prefill-client="client.id || undefined" @created="loadClient" />
    </template>
  </PageSplit>
</template>
