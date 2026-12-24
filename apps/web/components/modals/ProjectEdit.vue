<script setup lang="ts">
// Окно «Настройки проекта» (registerModal('project-edit') в assets/modals.js).
import { KPI_DEFAULT, KPI_OPTS, monthOptions } from '~/constants/directory'
import { writeProjectKpis, type MetricKey } from '~/types/project'

interface ProjectUpdated {
  title: string
  site: string
  client: string
  type: string
  roadmap: string
  kpis: MetricKey[]
}

const props = defineProps<{ modelValue: boolean }>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  updated: [project: ProjectUpdated]
}>()

const { can, role } = useRole()
const canAssignPm = computed(() => can('project.assign_team') && role.value !== 'seo_head')
const canAssignSeo = computed(() => can('project.assign_team') && role.value !== 'mgr_head')
const notify = useNotify()
const route = useRoute()
const pending = ref(false)
const loaded = ref(false)
const loadError = ref('')
const clients = ref<{ id: string; name: string; contact: string; email: string }[]>([])
const types = ref<{ id: string; name: string }[]>([])
const roadmaps = ref<{ id: string; name: string; type: string }[]>([])
const members = ref<{ id: string; name: string; role: string }[]>([])

const now = new Date()
const curIdx = (now.getFullYear() - 2025) * 12 + now.getMonth()
const defaultStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
const STATUS_OPTIONS = [
  { value: 'ACTIVE', label: 'Активен' },
  { value: 'ON_HOLD', label: 'На паузе' },
  { value: 'ARCHIVED', label: 'В архиве' }
]

const form = ref({
  title: '', site: '', client: '', newClient: '', newInn: '', newContact: '',
  type: '', roadmap: '', start: defaultStart, status: 'ACTIVE', budget: '', rate: '', hours: '60', traffic: '', leads: '', pm: '', seo: '',
  kpis: [...KPI_DEFAULT] as string[]
})

const open = computed({
  get: () => props.modelValue,
  set: v => emit('update:modelValue', v)
})
watch(open, v => { if (v) void load() })

function storedKpis(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

async function load() {
  loaded.value = false
  loadError.value = ''
  try {
    const [clientRows, typeRows, mapRows, people, project] = await Promise.all([
      crmFetch<Array<{ id: string; name: string; contactPerson: string; email: string }>>('/api/clients', { credentials: 'include' }),
      crmFetch<Array<{ id: string; name: string }>>('/api/templates/types', { credentials: 'include' }),
      crmFetch<Array<{ id: string; name: string; type: string }>>('/api/templates/roadmaps', { credentials: 'include' }),
      crmFetch<Array<{ id: string; name: string; role: string }>>('/api/members', { credentials: 'include' }),
      crmFetch<{ name: string; domain: string | null; status: string; monthlyBudget: number | null; ratePerHour: number | null; monthlyHoursLimit: number | null; targetKpis: unknown; pmId: string | null; seoId: string | null; roadmapTemplateId: string | null; client: { id: string } | null; projectType: { id: string } | null; plan: { targetTraffic: number; targetLeads: number } | null; startDate: string | null }>(`/api/projects/${route.params.id}`, { credentials: 'include' })
    ])
    clients.value = clientRows.map(row => ({ id: row.id, name: row.name, contact: row.contactPerson, email: row.email }))
    types.value = typeRows
    roadmaps.value = mapRows
    members.value = people
    const start = project.startDate ? project.startDate.slice(0, 7) : form.value.start
    form.value = {
      ...form.value,
      title: project.name,
      site: project.domain || '',
      client: project.client?.id || '',
      type: project.projectType?.id || '',
      start,
      status: project.status || 'ACTIVE',
      budget: project.monthlyBudget != null ? String(project.monthlyBudget) : '',
      rate: project.ratePerHour != null ? String(project.ratePerHour) : '',
      hours: project.monthlyHoursLimit != null ? String(project.monthlyHoursLimit) : '',
      traffic: project.plan ? String(project.plan.targetTraffic) : '',
      leads: project.plan ? String(project.plan.targetLeads) : '',
      pm: project.pmId || '',
      seo: project.seoId || '',
      kpis: storedKpis(project.targetKpis),
      roadmap: project.roadmapTemplateId ?? roadmaps.value.find(item => item.type === (project.projectType?.id || ''))?.id ?? ''
    }
    loaded.value = true
  } catch (error) {
    loadError.value = apiErrorMessage(error)
  }
}

const clientOptions = computed(() => clients.value.map(c => ({ value: c.id, label: c.name })))
const typeOptions = computed(() => types.value.map(t => ({ value: t.id, label: t.name })))
const roadmapOptions = computed(() => roadmaps.value.filter(r => r.type === form.value.type).map(r => ({ value: r.id, label: r.name })))
const startOptions = monthOptions(Math.max(0, curIdx - 12), curIdx + 12)
const pmOptions = computed(() => members.value.filter(p => p.role === 'account_manager' || p.role === 'mgr_head' || p.role === 'owner').map(p => ({ value: p.id, label: p.name })))
const seoOptions = computed(() => members.value.filter(p => p.role === 'seo_specialist' || p.role === 'seo_head' || p.role === 'owner').map(p => ({ value: p.id, label: p.name })))

const clientInfo = computed(() => {
  const c = clients.value.find(x => x.id === form.value.client)
  return c ? `${c.contact}${c.email ? ` · ${c.email}` : ''}` : 'Контакты подтянутся из карточки клиента'
})
const roadmapInfo = computed(() => 'Смена карты не удаляет уже созданные задачи')

watch(() => form.value.type, () => {
  if (!roadmapOptions.value.some(o => o.value === form.value.roadmap)) form.value.roadmap = roadmapOptions.value[0]?.value ?? ''
})

async function submit() {
  if (!loaded.value || pending.value) return
  const f = form.value
  if (!f.kpis.length) {
    notify('Отметьте хотя бы одну метрику проекта', 'error')
    return
  }
  pending.value = true
  try {
    await crmFetch(`/api/projects/${route.params.id}`, {
      method: 'PUT',
      credentials: 'include',
      body: {
        name: f.title.trim(),
        siteUrl: f.site.trim(),
        clientId: f.client || undefined,
        projectTypeId: f.type || undefined,
        status: f.status,
        budgetMonthly: f.budget !== '' ? Number(f.budget) : undefined,
        ratePerHour: f.rate !== '' ? Number(f.rate) : undefined,
        hoursLimit: f.hours ? Number(f.hours) : undefined,
        targetTraffic: f.traffic ? Number(f.traffic) : 0,
        targetLeads: f.leads ? Number(f.leads) : 0,
        startMonth: f.start,
        kpis: writeProjectKpis(f.kpis),
        pmId: canAssignPm.value ? f.pm || undefined : undefined,
        seoId: canAssignSeo.value ? f.seo || undefined : undefined
      }
    })
    emit('updated', {
      title: f.title,
      site: f.site,
      client: clientOptions.value.find(o => o.value === f.client)?.label ?? '',
      type: typeOptions.value.find(o => o.value === f.type)?.label ?? '',
      roadmap: roadmapOptions.value.find(o => o.value === f.roadmap)?.label ?? '',
      kpis: writeProjectKpis(f.kpis)
    })
    open.value = false
    notify('Настройки проекта сохранены', 'success')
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
    title="Настройки проекта"
    :subtitle="[form.title || 'Проект', form.site].filter(Boolean).join(' · ')"
    size="lg"
    :submit="pending ? 'Сохранение…' : 'Сохранить'"
    :submit-allowed="can('project.settings.update') && loaded && !pending"
    :submit-tip="TIP_TEAM"
    manual
    @submit="submit"
  >
    <p v-if="loadError" role="alert" class="text-sm text-red-700">{{ loadError }} <UButton variant="link" @click="load">Повторить</UButton></p>
    <p v-else-if="!loaded" role="status" class="text-sm text-zinc-500">Загружаем настройки…</p>
    <template v-else>
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <UiField label="Название проекта" req><UInput v-model="form.title" required /></UiField>
      <UiField label="Сайт" req><UInput v-model="form.site" required inputmode="url" /></UiField>
    </div>
    <UiField label="Клиент" req :hint="clientInfo">
      <USelect v-model="form.client" :options="clientOptions" required />
    </UiField>
    <div v-if="form.client === '__new'" class="rounded-2xl border border-zinc-200 p-4 space-y-3">
      <div class="text-xs font-medium text-zinc-900">Новый клиент</div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <UiField label="Компания" req><UInput v-model="form.newClient" required placeholder="ООО «Бета»" /></UiField>
        <UiField label="ИНН" req><UInput v-model="form.newInn" required inputmode="numeric" placeholder="10 или 12 цифр" /></UiField>
      </div>
      <UiField label="Контактное лицо" opt="можно позже"><UInput v-model="form.newContact" placeholder="Имя и фамилия" /></UiField>
    </div>
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <UiField label="Тип проекта" req><USelect v-model="form.type" :options="typeOptions" required /></UiField>
      <UiField label="Дорожная карта" req :hint="roadmapInfo">
        <USelect v-model="form.roadmap" :options="roadmapOptions" placeholder="Без смены карты" />
      </UiField>
    </div>
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
      <UiField label="Старт работ"><USelect v-model="form.start" :options="startOptions" /></UiField>
      <UiField label="Статус"><USelect v-model="form.status" :options="STATUS_OPTIONS" /></UiField>
      <UiField v-if="can('finance.fee.view')" label="Чек в месяц, ₽"><UInput v-model="form.budget" type="number" min="0" step="1000" /></UiField>
      <UiField v-if="can('finance.fee.view')" label="Ставка, ₽/ч"><UInput v-model="form.rate" type="number" min="0" step="100" placeholder="2 500" /></UiField>
      <UiField label="Целевой трафик"><UInput v-model="form.traffic" type="number" min="0" step="100" /></UiField>
      <UiField label="Целевые лиды"><UInput v-model="form.leads" type="number" min="0" step="1" /></UiField>
      <UiField label="Лимит часов"><UInput v-model="form.hours" type="number" min="1" /></UiField>
    </div>
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <UiField label="Ответственный менеджер"><USelect v-model="form.pm" :options="pmOptions" placeholder="Выберите" :disabled="!canAssignPm" /></UiField>
      <UiField label="Ответственный SEO-специалист"><USelect v-model="form.seo" :options="seoOptions" placeholder="Выберите" :disabled="!canAssignSeo" /></UiField>
    </div>
    <div class="mb-4">
      <label class="block text-xs font-medium text-zinc-500 mb-2">Метрики проекта для клиента и отчётов</label>
      <div class="space-y-2 bg-zinc-50 p-3 rounded-xl border border-zinc-200/80">
        <label v-for="k in KPI_OPTS" :key="k.id" class="flex items-center gap-2.5 text-xs text-zinc-700 cursor-pointer">
          <input v-model="form.kpis" type="checkbox" :value="k.id" class="w-4 h-4 rounded border-zinc-300 text-accent focus:ring-accent accent-accent">
          <span class="font-medium">{{ k.label }}</span>
        </label>
      </div>
      <p class="text-[11px] text-zinc-400 mt-1">Отмеченные показатели выводятся в портале клиента и попадают в ежемесячные отчёты.</p>
    </div>
    </template>
  </UiSheet>
</template>
