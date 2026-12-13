<script setup lang="ts">
import { CALENDAR_KINDS, MANUAL_KINDS, localDateTime, type CalendarChoice, type CalendarEvent } from '~/types/calendar'

const props = defineProps<{
  event: CalendarEvent | null
  date: string
  projects: CalendarChoice[]
  clients: CalendarChoice[]
  employees: CalendarChoice[]
}>()
const open = defineModel<boolean>({ default: false })
const emit = defineEmits<{ saved: [] }>()
const { confirm } = useConfirm()
const saving = ref(false)
const error = ref('')
const draft = reactive({
  title: '', description: '', kind: 'MEETING', startsAt: '', durationMin: 30, remindAt: '',
  relation: '', projectId: '', clientId: '', participantIds: [] as string[]
})
const kinds = MANUAL_KINDS.map(value => ({ value, label: CALENDAR_KINDS[value] }))
const options = (rows: CalendarChoice[]) => [{ value: '', label: 'Выберите' }, ...rows.map(row => ({ value: row.id, label: row.name }))]

watch(open, visible => {
  if (!visible) return
  const event = props.event
  Object.assign(draft, {
    title: event?.title ?? '', description: event?.description ?? '', kind: event?.kind ?? 'MEETING',
    startsAt: event ? localDateTime(event.startsAt) : props.date + 'T09:00',
    durationMin: event?.durationMin ?? 30, remindAt: event?.remindAt ? localDateTime(event.remindAt) : '',
    relation: event?.projectId ? 'project' : event?.clientId ? 'client' : '',
    projectId: event?.projectId ?? '', clientId: event?.clientId ?? '', participantIds: [...(event?.participantIds ?? [])]
  })
  error.value = ''
})

async function save() {
  if (saving.value) return
  saving.value = true
  error.value = ''
  try {
    const event = props.event
    await crmFetch(event ? '/api/calendar/events/' + event.id : '/api/calendar/events', {
      method: event ? 'PUT' : 'POST',
      body: {
        title: draft.title.trim(), description: draft.description, kind: draft.kind,
        startsAt: new Date(draft.startsAt).toISOString(), durationMin: Number(draft.durationMin),
        remindAt: draft.remindAt ? new Date(draft.remindAt).toISOString() : undefined,
        projectId: draft.relation === 'project' ? draft.projectId : undefined,
        clientId: draft.relation === 'client' ? draft.clientId : undefined,
        participantIds: draft.participantIds
      }
    })
    open.value = false
    emit('saved')
  } catch (failure) { error.value = apiErrorMessage(failure) }
  finally { saving.value = false }
}

async function cancelEvent() {
  if (!props.event || saving.value) return
  if (!await confirm({ title: 'Отменить событие?', ok: 'Отменить событие', toast: false })) return
  saving.value = true
  error.value = ''
  try {
    await crmFetch('/api/calendar/events/' + props.event.id, { method: 'DELETE' })
    open.value = false
    emit('saved')
  } catch (failure) { error.value = apiErrorMessage(failure) }
  finally { saving.value = false }
}
</script>

<template>
  <UModal v-model="open">
    <form class="max-h-[85dvh] space-y-4 overflow-y-auto p-5" @submit.prevent="save">
      <h2 class="text-lg font-semibold">{{ event ? 'Редактировать событие' : 'Новое событие' }}</h2>
      <UiField label="Название"><UInput v-model="draft.title" required maxlength="200" /></UiField>
      <UiField label="Описание"><UTextarea v-model="draft.description" :rows="2" maxlength="4000" /></UiField>
      <UiField label="Тип события"><USelect v-model="draft.kind" required :options="kinds" /></UiField>
      <div class="grid gap-3 sm:grid-cols-2">
        <UiField label="Дата и время"><UInput v-model="draft.startsAt" type="datetime-local" required /></UiField>
        <UiField label="Длительность в минутах"><UInput v-model="draft.durationMin" type="number" required :min="1" :max="1440" /></UiField>
      </div>
      <UiField label="Напомнить в"><UInput v-model="draft.remindAt" type="datetime-local" :max="draft.startsAt" /></UiField>
      <UiField label="Связь"><USelect v-model="draft.relation" :options="[{ value: '', label: 'Без связи' }, { value: 'project', label: 'Проект' }, { value: 'client', label: 'Клиент' }]" /></UiField>
      <UiField v-if="draft.relation === 'project'" label="Проект"><USelect v-model="draft.projectId" required :options="options(projects)" /></UiField>
      <UiField v-if="draft.relation === 'client'" label="Клиент"><USelect v-model="draft.clientId" required :options="options(clients)" /></UiField>
      <UiField label="Участники">
        <select v-model="draft.participantIds" multiple size="4" aria-label="Участники события"
          class="w-full rounded-lg border border-zinc-300 bg-white p-2 text-sm">
          <option v-for="person in employees" :key="person.id" :value="person.id">{{ person.name }}</option>
        </select>
      </UiField>
      <p v-if="error" role="alert" class="text-sm text-red-700">{{ error }}</p>
      <div class="flex flex-wrap justify-end gap-2">
        <UButton v-if="event" color="red" variant="soft" :disabled="saving" @click="cancelEvent">Отменить событие</UButton>
        <UButton color="white" :disabled="saving" @click="open = false">Закрыть</UButton>
        <UButton type="submit" :loading="saving">Сохранить</UButton>
      </div>
    </form>
  </UModal>
</template>
