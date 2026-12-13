<script setup lang="ts">
const props = defineProps<{ taskId: string; canLog: boolean }>()
const emit = defineEmits<{ changed: [] }>()

interface Entry {
  id: string
  hours: number
  loggedAt: string
  comment: string | null
  canCorrect: boolean
  user: { firstName: string; lastName: string } | null
}
const entries = ref<Entry[]>([])
const error = ref('')
const loading = ref(true)
const pending = ref(false)
const today = new Date().toISOString().slice(0, 10)
const draft = reactive({ hours: '', date: today, comment: '', requestId: '' })
const correction = ref<{ entryId: string; hours: string; reason: string } | null>(null)
const url = computed(() => '/api/tasks/' + encodeURIComponent(props.taskId) + '/time')
const notify = useNotify()

async function load() {
  loading.value = true
  error.value = ''
  try {
    entries.value = await crmFetch<Entry[]>(url.value)
  } catch (failure) {
    entries.value = []
    error.value = apiErrorMessage(failure)
  } finally {
    loading.value = false
  }
}
onMounted(load)
defineExpose({ refresh: load })

async function save() {
  if (pending.value) return
  pending.value = true
  try {
    if (correction.value) {
      await crmFetch(url.value + '/' + encodeURIComponent(correction.value.entryId), {
        method: 'PATCH', body: { hours: Number(correction.value.hours), reason: correction.value.reason }
      })
      correction.value = null
    } else {
      draft.requestId ||= crypto.randomUUID()
      await crmFetch(url.value, {
        method: 'POST', body: { hours: Number(draft.hours), loggedAt: draft.date, comment: draft.comment, requestId: draft.requestId }
      })
      Object.assign(draft, { hours: '', date: today, comment: '', requestId: '' })
    }
    await load()
    emit('changed')
  } catch (failure) {
    notify(apiErrorMessage(failure), 'error')
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <section class="rounded-2xl bg-white shadow-card p-5 space-y-3">
    <h3 class="text-sm font-semibold">Журнал времени</h3>
    <p v-if="loading" role="status" class="text-sm text-zinc-500">Загружаем записи…</p>
    <p v-else-if="error" role="alert" class="text-sm text-red-700">{{ error }}</p>
    <p v-else-if="!entries.length" class="text-sm text-zinc-500">Записей пока нет.</p>
    <ul v-else class="divide-y divide-zinc-100 text-sm">
      <li v-for="entry in entries" :key="entry.id" class="py-2 space-y-1">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span>{{ entry.user ? [entry.user.firstName, entry.user.lastName].join(' ').trim() : 'Автор неизвестен' }} · {{ fmtDate(entry.loggedAt) }}</span>
          <span class="font-medium">{{ entry.hours }} ч</span>
        </div>
        <p v-if="entry.comment" class="text-zinc-600 break-words">{{ entry.comment }}</p>
        <UButton v-if="entry.canCorrect" color="white" size="xs"
          @click="correction = { entryId: entry.id, hours: String(entry.hours), reason: '' }">Корректировать</UButton>
      </li>
    </ul>
    <form v-if="correction" class="grid gap-3 sm:grid-cols-2" @submit.prevent="save">
      <UiField label="Часы" req><UInput v-model="correction.hours" type="number" min="0" step="0.01" required /></UiField>
      <UiField label="Причина корректировки" req><UInput v-model="correction.reason" required /></UiField>
      <div class="flex gap-2">
        <UButton type="submit" :loading="pending">Сохранить</UButton>
        <UButton color="white" @click="correction = null">Отмена</UButton>
      </div>
    </form>
    <form v-else-if="canLog && !error" class="grid gap-3 sm:grid-cols-2" @submit.prevent="save">
      <UiField label="Часы" req><UInput v-model="draft.hours" type="number" min="0" step="0.01" required /></UiField>
      <UiField label="Дата работы" req><UInput v-model="draft.date" type="date" required /></UiField>
      <UiField label="Комментарий" class="sm:col-span-2"><UInput v-model="draft.comment" /></UiField>
      <div><UButton type="submit" :loading="pending">Списать время</UButton></div>
    </form>
  </section>
</template>
