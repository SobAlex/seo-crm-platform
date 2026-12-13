<script setup lang="ts">
const props = defineProps<{ report: { id: string; title: string; clientEmail: string } }>()
const { can } = useRole()
const { confirm } = useConfirm()
const notify = useNotify()
interface Publication {
  id: string
  version: number
  publishedAt: string
  pdfRef: string | null
  clientResponse: 'APPROVED' | 'REJECTED' | null
  clientResponseComment: string | null
  clientRespondedAt: string | null
  links: { id: string; createdAt: string; revokedAt: string | null; expiresAt: string | null }[]
  deliveries: { id: string; recipient: string; channel: 'LINK' | 'PDF'; status: string; queuedAt: string; failureCode: string | null }[]
}
const base = computed(() => `/api/reports/${props.report.id}/publications`)
const releases = ref<Publication[]>([])
const contacts = ref<{ id: string; name: string; email: string | null; isPrimary: boolean }[]>([])
const selected = ref<Publication | null>(null)
const sendOpen = ref(false)
const newLink = ref<{ url: string; publicationId: string } | null>(null)
const pending = ref(false)
const deliveryStatus: Record<string, string> = {
  QUEUED: 'В очереди', SENDING: 'Отправляется', ACCEPTED: 'Принято SMTP', FAILED: 'Ошибка', DELIVERED: 'Доставлено'
}
let poll: ReturnType<typeof setTimeout> | undefined

async function load() {
  clearTimeout(poll)
  try {
    const result = await crmFetch<{ publications: Publication[]; contacts: typeof contacts.value }>(base.value)
    releases.value = result.publications
    contacts.value = result.contacts
    if (releases.value.some(version => version.deliveries.some(row => ['QUEUED', 'SENDING'].includes(row.status)))) {
      poll = setTimeout(() => void load(), 1500)
    }
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}
onMounted(load)
onBeforeUnmount(() => clearTimeout(poll))

defineExpose({ load })

async function issueLink(version: Publication) {
  pending.value = true
  try {
    const link = await crmFetch<{ url: string }>(`${base.value}/${version.id}/links`, { method: 'POST' })
    newLink.value = { ...link, publicationId: version.id }
    await load()
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    pending.value = false
  }
}

async function revokeLink(version: Publication, linkId: string) {
  if (!await confirm({ title: 'Отозвать ссылку на эту версию?', ok: 'Отозвать' })) return
  pending.value = true
  try {
    await crmFetch(`${base.value}/${version.id}/links/${linkId}`, { method: 'DELETE' })
    if (newLink.value?.publicationId === version.id) newLink.value = null
    await load()
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <section class="rounded-2xl bg-white shadow-card p-4 lg:p-6 space-y-4">
    <h2 class="text-sm font-semibold">Опубликованные версии</h2>
    <p v-if="!releases.length" class="text-sm text-zinc-500">У отчёта пока нет опубликованных версий.</p>
    <details v-for="version in releases" :key="version.id" class="rounded-xl border border-zinc-200 p-3" :open="version === releases[0]">
      <summary class="cursor-pointer text-sm font-medium">Версия {{ version.version }} · {{ fmtDate(version.publishedAt) }}</summary>
      <div v-if="version.clientResponse" class="mt-3 text-sm">
        <p>{{ version.clientResponse === 'APPROVED' ? 'Клиент согласовал' : 'Клиент отклонил' }} · {{ fmtDate(version.clientRespondedAt) }}</p>
        <p v-if="version.clientResponseComment" class="whitespace-pre-wrap break-words text-zinc-600">{{ version.clientResponseComment }}</p>
      </div>
      <div class="mt-3 flex flex-wrap gap-2">
        <UButton v-if="version.pdfRef" color="white" :to="`${base}/${version.id}/pdf`" external>Скачать PDF</UButton>
        <UButton v-if="can('report.send')" color="white" @click="selected = version; sendOpen = true">Отправить по email</UButton>
        <UButton v-if="can('report.send')" color="white" :disabled="pending" @click="issueLink(version)">Создать ссылку</UButton>
      </div>
      <p v-if="newLink?.publicationId === version.id" class="mt-3 text-sm break-all">
        <a :href="newLink.url" target="_blank" rel="noopener noreferrer" class="text-blue-700 underline">{{ newLink.url }}</a>
      </p>
      <ul v-if="version.links.length" class="mt-3 space-y-1.5 text-xs text-zinc-600">
        <li v-for="link in version.links" :key="link.id" class="flex flex-wrap items-center gap-x-2">
          <span>Ссылка от {{ fmtDate(link.createdAt) }} · {{ link.revokedAt ? 'отозвана' : link.expiresAt ? `до ${fmtDate(link.expiresAt)}` : 'срок не указан' }}</span>
          <UButton v-if="!link.revokedAt && can('report.send')" color="gray" variant="ghost" size="xs" :disabled="pending" @click="revokeLink(version, link.id)">Отозвать</UButton>
        </li>
      </ul>
      <ul v-if="version.deliveries.length" class="mt-3 space-y-1.5 text-xs text-zinc-600" aria-label="История отправки">
        <li v-for="delivery in version.deliveries" :key="delivery.id" class="break-words">
          {{ fmtDate(delivery.queuedAt) }} · {{ delivery.recipient }} · {{ delivery.channel === 'PDF' ? 'PDF' : 'ссылка' }} · {{ deliveryStatus[delivery.status] ?? delivery.status }}
          <span v-if="delivery.failureCode"> · {{ delivery.failureCode }}</span>
        </li>
      </ul>
    </details>
    <ReportsReportSendModal v-model="sendOpen" :report="report" :publication="selected" :contacts="contacts" @queued="load" />
  </section>
</template>
