<script setup lang="ts">
// task-form.html → Сетка 3 (Form): основное, участники, сроки и оценка.
definePageMeta({ roles: ['owner', 'seo_head', 'mgr_head', 'account_manager', 'seo_specialist'], key: route => route.fullPath })
useHead({ title: 'Создать задачу — SEO Control' })

const { can, user } = useRole()
const notify = useNotify()
const { confirm } = useConfirm()
const route = useRouter().currentRoute.value

const projects = ref<{ value: string; label: string }[]>([])
const members = ref<{ value: string; label: string; role: string }[]>([])
const workflows = ref<{ id: string; name: string }[]>([])
const saving = ref(false)
const initializing = ref(true)
const loadError = ref('')

const requestId = ref('')
const parent = ref<{ id: string; title: string; projectId: string; parent: unknown }>()
const qProject = typeof route.query.project === 'string' ? route.query.project : ''
const qParent = typeof route.query.parentId === 'string' ? route.query.parentId : ''
const qMonth = typeof route.query.planMonth === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(route.query.planMonth)
  ? route.query.planMonth : undefined
const form = reactive({
  project: '',
  categoryId: '',
  title: '',
  description: '',
  reporter: '',
  executor: '',
  co: [] as string[],
  watchers: [] as string[],
  estimate: '',
  due: '',
  report: false,
  reportNote: ''
})
const dirty = computed(() => Boolean(form.title.trim() || form.description.trim() || form.estimate || form.due ||
  form.co.length || form.watchers.length || form.reportNote.trim()))
let savedTask = false
onBeforeRouteLeave(() => {
  if (saving.value && !savedTask) return false
  if (savedTask || !dirty.value) return true
  return confirm({ title: 'Выйти без сохранения задачи?', ok: 'Выйти', toast: false })
})

const workflowOptions = computed(() => [
  { value: '', label: '— Без процесса —' },
  ...workflows.value.map(w => ({ value: w.id, label: w.name }))
])

async function loadFormOptions() {
  initializing.value = true
  loadError.value = ''
  try {
    const [projectRows, people, wfRows, parentTask] = await Promise.all([
      crmFetch<Array<{ id: string; name: string }>>('/api/projects', { credentials: 'include' }),
      crmFetch<Array<{ id: string; name: string; role: string }>>('/api/members', { credentials: 'include' }),
      crmFetch<Array<{ id: string; name: string }>>('/api/templates/workflows', { credentials: 'include' }),
      qParent ? crmFetch<NonNullable<typeof parent.value>>(`/api/tasks/${encodeURIComponent(qParent)}`) : undefined
    ])
    projects.value = projectRows.map(row => ({ value: row.id, label: row.name }))
    members.value = people.filter(row => row.role !== 'client').map(row => ({ value: row.id, label: row.name, role: row.role }))
    workflows.value = wfRows
    parent.value = parentTask
    if (parentTask?.parent) throw new Error('У подзадачи нельзя создать ещё один уровень вложенности.')
    const fixedProject = parentTask?.projectId || qProject
    if (fixedProject && !projects.value.some(project => project.value === fixedProject)) {
      form.project = ''
      loadError.value = 'Проект недоступен для создания задачи.'
      return
    }
    form.project = fixedProject || projects.value[0]?.value || ''
    form.reporter ||= user.value.id
  } catch (error) {
    loadError.value = apiErrorMessage(error)
  } finally { initializing.value = false }
}
onMounted(loadFormOptions)

const descriptionFiles = ref<{ name: string; url: string }[]>([])
const attaching = ref(false)
const executors = computed(() => [{ value: '', label: 'Не назначен' }, ...members.value])
const collaborators = computed(() => members.value.filter(member => member.value !== form.executor))
const watchers = computed(() => members.value.filter(member => member.role !== 'contractor'))
watch(() => form.executor, (id) => { form.co = form.co.filter(person => person !== id) })

async function submit() {
  if (saving.value || initializing.value || attaching.value || loadError.value) return
  if (!form.title.trim()) {
    notify('Заполните название задачи', 'error')
    return
  }
  if (!form.project) {
    notify('Выберите проект', 'error')
    return
  }
  saving.value = true
  try {
    requestId.value ||= crypto.randomUUID()
    const saved = await crmFetch<{ id: string }>('/api/tasks', {
      method: 'POST',
      credentials: 'include',
      body: {
        title: form.title.trim(),
        description: form.description.trim(),
        descriptionFiles: descriptionFiles.value.map(file => file.url),
        projectId: form.project,
        parentId: parent.value?.id,
        reporterId: form.reporter || undefined,
        planMonth: qMonth,
        categoryId: form.categoryId || undefined,
        assigneeId: form.executor || undefined,
        collaboratorIds: form.co,
        watcherIds: form.watchers,
        requestId: requestId.value,
        deadline: form.due || undefined,
        estimatedHours: form.estimate ? Number(form.estimate) : undefined,
        isInReport: form.report,
        reportNote: form.reportNote || undefined
      }
    })
    savedTask = true
    notify('Задача создана', 'success')
    await navigateTo(`/tasks/${saved.id}`)
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <PageForm :back="{ to: '/tasks', label: 'Задачи' }" :crumbs="[{ label: 'Главная', to: '/' }, { label: 'Задачи', to: '/tasks' }, { label: 'Новая задача' }]">
    <template #actions>
      <UButton type="submit" form="task-form" :loading="saving" :disabled="saving || initializing || !!loadError || !form.project">Создать</UButton>
    </template>

    <div>
      <div class="mb-6 lg:mb-8">
        <h2 class="text-2xl lg:text-3xl font-semibold tracking-tight">{{ qParent ? 'Создать подзадачу' : 'Создать задачу' }}</h2>
      </div>
      <p v-if="loadError" role="alert" class="mb-4 text-sm text-red-700">{{ loadError }} <UButton variant="link" @click="loadFormOptions">Повторить</UButton></p>
      <p v-else-if="initializing" role="status" class="mb-4 text-sm text-zinc-600">Загружаем проекты и участников…</p>

      <form id="task-form" class="flex flex-col gap-4 lg:gap-6" @submit.prevent="submit">
        <section class="bg-white rounded-2xl shadow-card p-4 lg:p-6">
          <h3 class="text-sm font-semibold tracking-tight mb-5">Основное</h3>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4 lg:gap-5">
            <UiField label="Проект" for="new-task-project" class="md:col-span-2">
              <p v-if="qProject || qParent" id="new-task-project" class="rounded-xl bg-zinc-50 px-3 py-2 text-sm text-zinc-700">{{ projects.find(project => project.value === form.project)?.label || '—' }}</p>
              <USelect v-else id="new-task-project" v-model="form.project" :options="projects" :disabled="initializing" placeholder="Выберите проект" />
            </UiField>

            <UiField label="Бизнес-процесс" opt="опционально" class="md:col-span-2">
              <USelect v-model="form.categoryId" :options="workflowOptions" />
            </UiField>

            <UiField v-if="parent" label="Родительская задача" class="md:col-span-2">
              <p class="rounded-xl bg-zinc-50 px-3 py-2 text-sm text-zinc-700">{{ parent.title }}</p>
            </UiField>
            <UiField v-if="qMonth" label="Месяц плана"><p class="text-sm text-zinc-700">{{ qMonth }}</p></UiField>

            <UiField label="Название задачи" for="new-task-title" class="md:col-span-2">
              <UInput id="new-task-title" v-model="form.title" name="title" required placeholder="Кратко и по делу" />
            </UiField>

            <UiField label="Описание задачи" for="new-task-description" class="md:col-span-2">
              <UTextarea id="new-task-description" v-model="form.description" :rows="5" resize placeholder="Что нужно сделать и когда задача считается готовой" />
            </UiField>
            <UiField label="Вложения" class="md:col-span-2">
              <TaskDescriptionFiles v-model="descriptionFiles" v-model:uploading="attaching" />
            </UiField>
          </div>
        </section>

        <section class="bg-white rounded-2xl shadow-card p-4 lg:p-6">
          <h3 class="text-sm font-semibold tracking-tight mb-5">Участники</h3>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4 lg:gap-5">
            <UiField label="Исполнитель">
              <USelect v-model="form.executor" :options="executors" placeholder="Выберите сотрудника" />
            </UiField>
            <UiField label="Соисполнители">
              <TaskPeopleSelect v-model="form.co" :options="collaborators" />
            </UiField>
            <UiField label="Наблюдатели">
              <TaskPeopleSelect v-model="form.watchers" :options="watchers" />
            </UiField>
            <UiField label="Постановщик">
              <USelect v-model="form.reporter" :options="watchers" :disabled="!can('task.assign')" />
            </UiField>
          </div>
        </section>

        <section class="bg-white rounded-2xl shadow-card p-4 lg:p-6">
          <h3 class="text-sm font-semibold tracking-tight mb-5">Сроки и оценка</h3>
          <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 lg:gap-5">
            <UiField label="Оценка, ч">
              <UInput v-model="form.estimate" type="number" step="0.25" min="0" placeholder="4,0" input-class="tabular-nums" />
            </UiField>
            <UiField label="Срок">
              <UInput v-model="form.due" type="date" />
            </UiField>
            <UiField label="Статус">
              <p class="text-sm text-zinc-600">Запланирована</p>
            </UiField>
          </div>
        </section>

        <div class="flex flex-col sm:flex-row gap-3">
          <UButton type="submit" :loading="saving" :disabled="saving || initializing || !!loadError || !form.project">{{ saving ? 'Создание…' : 'Создать' }}</UButton>
          <UButton color="white" to="/tasks" class="justify-center">Отмена</UButton>
        </div>
      </form>
    </div>
  </PageForm>
</template>
