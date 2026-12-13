<script setup lang="ts">
import { registryBinding, useRegistryPreferences, useRegistryRows } from '~/composables/useRegistryPreferences'
// templates.html → Сетка 1 (Registry): библиотека шаблонов — типы проектов, дорожные карты, месячные планы, бизнес-процессы, бриф.
import {
  TIP_MANAGE,
  TYPE_LABEL,
  WORKFLOW_DEFAULT,
  buildRoadmapCatalog,
  planToItems,
  type MonthPlan,
  type PlanDraft,
  type PlanRow,
  type ProjectType,
  type Roadmap,
  type RoadmapDirection,
  type RoadmapWork,
  type TypeColor
} from '~/types/templates'

definePageMeta({ roles: ['owner', 'seo_head', 'mgr_head'] })
useHead({ title: 'Шаблоны — SEO Control' })

const { can } = useRole()
const notify = useNotify()

const tab = ref('types')
const TABS = [
  { value: 'types', label: 'Типы проектов' },
  { value: 'roadmap', label: 'Дорожные карты' },
  { value: 'month', label: 'Месячные планы' },
  { value: 'workflows', label: 'Бизнес-процессы' },
  { value: 'brief', label: 'Бриф' }
]

const columns = [{ key: 'name', label: 'Название', required: true }, { key: 'description', label: 'Сведения' },
  ...(can('templates.manage') || can('workflows.manage') ? [{ key: 'actions', label: 'Действия' }] : [])]
const preferences = useRegistryPreferences('templates', { columns,
  mode: registryBinding(tab, '#', value => TABS.some(option => option.value === value)) })
const { pageSize, sort, visibleColumns } = preferences
const libraryError = ref('')
const librarySearch = ref('')
const show = (name: string) => name.toLowerCase().includes(librarySearch.value.trim().toLowerCase())
const types = ref<ProjectType[]>([])
const roadmaps = ref<Roadmap[]>([])
const plans = ref<MonthPlan[]>([])
const monthType = ref('')
const libraryLoaded = ref(false)
const workflowRows = ref<{ id: string; name: string; color: string; sortOrder: number; statuses: string[] }[]>([])
const workflows = computed<Record<string, string[]>>(() =>
  Object.fromEntries(workflowRows.value.map(w => [w.name, w.statuses]))
)
const flash = ref('')

const typeOptions = computed(() => types.value.map(t => ({ value: t.id, label: t.name })))
const typeOf = (id: string) => types.value.find(t => t.id === id)
const typeName = (id: string) => typeOf(id)?.name ?? ''
const counts = computed(() => Object.fromEntries(types.value.map(t => [t.id, {
  maps: roadmaps.value.filter(r => r.type === t.id).length,
  plans: plans.value.filter(p => p.type === t.id).length
}])))

interface ApiType { id: string; name: string; description: string; color: TypeColor }
interface ApiWork { id: string; title: string; hours: number; role: string }
interface ApiRoadmap { id: string; type: string; name: string; directions: { id: string; name: string; monthIndex?: number; sortOrder?: number; works: ApiWork[] }[] }
interface ApiWorkflow { id: string; name: string; color: string; sortOrder: number; statuses: string[] }
interface ApiPlanRow { id: string; roadmapTaskTemplateId: string | null; dir: string | null; title: string; role: string; hours: number }
interface ApiPlan { id: string; type: string; name: string; desc: string; month: number; rows: ApiPlanRow[] }

function asRole(role: string): 'seo' | 'pm' | 'contractor' {
  return role === 'pm' || role === 'contractor' ? role : 'seo'
}
function mapRoadmap(row: ApiRoadmap, index: number): Roadmap {
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    desc: '',
    open: index === 0,
    directions: row.directions.map(direction => ({
      id: direction.id,
      name: direction.name,
      monthIndex: direction.monthIndex,
      sortOrder: direction.sortOrder,
      works: direction.works.map(work => ({ id: work.id, title: work.title, role: asRole(work.role), hours: work.hours }))
    }))
  }
}
function mapPlanRow(typeId: string, row: ApiPlanRow): PlanRow {
  const catalog = buildRoadmapCatalog(roadmaps.value, typeId).flatMap(g => g.rows)
  const matched = row.roadmapTaskTemplateId ? catalog.find(w => w.id === row.roadmapTaskTemplateId) : undefined
  return {
    id: row.id,
    roadmapTaskTemplateId: row.roadmapTaskTemplateId,
    label: matched ? `${matched.code} · ${matched.dir}` : row.dir ? row.dir : '— Не привязано —',
    title: row.title,
    role: asRole(row.role),
    hours: row.hours
  }
}
function mapPlan(row: ApiPlan, index: number): MonthPlan {
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    month: row.month,
    desc: row.desc,
    open: index === 0,
    actions: true,
    quickAdd: true,
    rows: row.rows.map(item => mapPlanRow(row.type, item))
  }
}

async function refreshLibrary() {
  libraryError.value = ''
  const openMapIds = new Set(roadmaps.value.filter(r => r.open).map(r => r.id))
  const openPlanIds = new Set(plans.value.filter(p => p.open).map(p => p.id))
  try {
    const [typeRows, mapRows, planRows, wfRows] = await Promise.all([
      crmFetch<ApiType[]>('/api/templates/types', { credentials: 'include' }),
      crmFetch<ApiRoadmap[]>('/api/templates/roadmaps', { credentials: 'include' }),
      crmFetch<ApiPlan[]>('/api/templates/plans', { credentials: 'include' }),
      crmFetch<ApiWorkflow[]>('/api/templates/workflows', { credentials: 'include' })
    ])
    types.value = typeRows.map(row => ({ id: row.id, name: row.name, color: row.color, desc: row.description }))
    roadmaps.value = mapRows.map((row, idx) => ({
      ...mapRoadmap(row, idx),
      open: openMapIds.size ? openMapIds.has(row.id) : idx === 0
    }))
    plans.value = planRows.map((row, idx) => ({
      ...mapPlan(row, idx),
      open: openPlanIds.size ? openPlanIds.has(row.id) : idx === 0
    }))
    workflowRows.value = wfRows
    if (!types.value.some(type => type.id === monthType.value)) monthType.value = types.value[0]?.id ?? ''
  } catch (error) {
    if (!libraryLoaded.value) {
      types.value = []
      roadmaps.value = []
      plans.value = []
      workflowRows.value = []
    }
    libraryError.value = apiErrorMessage(error)
  } finally {
    libraryLoaded.value = true
  }
}

onMounted(refreshLibrary)
// ---------- Типы проектов ----------
const typeOpen = ref(false)
const typeEditOpen = ref(false)
const editType = ref<ProjectType | null>(null)
async function onTypeCreated(t: { name: string; desc: string; color: TypeColor }) {
  try {
    const saved = await crmFetch<ApiType>('/api/templates/types', {
      method: 'POST', credentials: 'include', body: { name: t.name, description: t.desc, color: t.color }
    })
    types.value.push({ id: saved.id, name: saved.name, color: saved.color || t.color, desc: saved.description })
    notify(`Тип проекта «${saved.name}» создан`, 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}
function openTypeEdit(t: ProjectType) {
  editType.value = t
  typeEditOpen.value = true
}
async function onTypeSaved(t: ProjectType) {
  try {
    await crmFetch(`/api/templates/types/${t.id}`, {
      method: 'PUT', credentials: 'include', body: { name: t.name, description: t.desc, color: t.color }
    })
    typeEditOpen.value = false
    await refreshLibrary()
    notify(`Тип проекта «${t.name}» сохранён`, 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}
async function removeType(id: string) {
  try {
    await crmFetch(`/api/templates/types/${id}`, { method: 'DELETE', credentials: 'include' })
    types.value = types.value.filter(t => t.id !== id)
    roadmaps.value = roadmaps.value.filter(r => r.type !== id)
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}

// ---------- Дорожные карты ----------
const roadmapOpen = ref(false)
const roadmapEditOpen = ref(false)
const directionOpen = ref(false)
const workOpen = ref(false)
const target = ref<{
  roadmap: Roadmap
  dirId?: string
  direction?: RoadmapDirection | null
  work?: { dirId: string; item: RoadmapWork } | null
} | null>(null)

async function duplicateRoadmap(rm: Roadmap) {
  try {
    const copy = await crmFetch<ApiRoadmap>(`/api/templates/roadmaps/${rm.id}/duplicate`, { method: 'POST', credentials: 'include' })
    const mapped = { ...mapRoadmap(copy, 0), open: true, ring: true }
    roadmaps.value.splice(roadmaps.value.indexOf(rm) + 1, 0, mapped)
    notify(`Создана копия: ${mapped.name}`, 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}

async function duplicateTemplate(kind: 'types' | 'stages' | 'works' | 'workflows', id: string) {
  try {
    await crmFetch(`/api/templates/${kind}/${id}/duplicate`, { method: 'POST', credentials: 'include' })
    await refreshLibrary()
    notify('Создана копия', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}
function openRoadmapEdit(rm: Roadmap) {
  target.value = { roadmap: rm }
  roadmapEditOpen.value = true
}
async function onRoadmapSaved(patch: { type: string; name: string; desc: string }) {
  if (!target.value) return
  try {
    await crmFetch(`/api/templates/roadmaps/${target.value.roadmap.id}`, {
      method: 'PUT', credentials: 'include', body: { projectTypeId: patch.type, name: patch.name }
    })
    roadmapEditOpen.value = false
    await refreshLibrary()
    notify('Дорожная карта сохранена', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}
async function removeRoadmap(rm: Roadmap) {
  try {
    await crmFetch(`/api/templates/roadmaps/${rm.id}`, { method: 'DELETE', credentials: 'include' })
    roadmaps.value = roadmaps.value.filter(r => r.id !== rm.id)
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}
async function removeDirection(rm: Roadmap, dirId: string) {
  try {
    await crmFetch(`/api/templates/stages/${dirId}`, { method: 'DELETE', credentials: 'include' })
    rm.directions = rm.directions.filter(d => d.id !== dirId)
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}
async function removeWork(rm: Roadmap, dirId: string, workId: string) {
  try {
    await crmFetch(`/api/templates/works/${workId}`, { method: 'DELETE', credentials: 'include' })
    const d = rm.directions.find(x => x.id === dirId)
    if (d) d.works = d.works.filter(w => w.id !== workId)
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}
function openDirection(rm: Roadmap) {
  target.value = { roadmap: rm, direction: null }
  directionOpen.value = true
}
function openDirectionEdit(rm: Roadmap, dir: RoadmapDirection) {
  target.value = { roadmap: rm, direction: dir }
  directionOpen.value = true
}
async function onDirectionAdded(name: string) {
  const roadmap = target.value?.roadmap
  if (!roadmap || !name) return
  try {
    await crmFetch(`/api/templates/roadmaps/${roadmap.id}/stages`, {
      method: 'POST', credentials: 'include', body: { title: name }
    })
    directionOpen.value = false
    await refreshLibrary()
    notify('Направление добавлено в карту', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}
async function onDirectionUpdated(dirId: string, payload: { title: string; sortOrder: number }) {
  if (!target.value?.roadmap) return
  try {
    await crmFetch(`/api/templates/roadmaps/directions/${dirId}`, {
      method: 'PATCH', credentials: 'include', body: payload
    })
    directionOpen.value = false
    await refreshLibrary()
    notify('Направление обновлено', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}
function openWork(rm: Roadmap, dir: RoadmapDirection) {
  target.value = { roadmap: rm, dirId: dir.id, work: null }
  workOpen.value = true
}
function openWorkEdit(rm: Roadmap, dirId: string, item: RoadmapWork) {
  target.value = { roadmap: rm, dirId, work: { dirId, item } }
  workOpen.value = true
}
async function onWorkAdded(dirId: string, work: { title: string; role: 'seo' | 'pm' | 'contractor'; hours: number }) {
  if (!work.title) return
  try {
    await crmFetch(`/api/templates/stages/${dirId}/works`, {
      method: 'POST', credentials: 'include', body: work
    })
    workOpen.value = false
    await refreshLibrary()
    notify('Работа добавлена в направление', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}
async function onWorkUpdated(workId: string, payload: { stageId: string; title: string; role: 'seo' | 'pm' | 'contractor'; hours: number }) {
  if (!target.value?.roadmap) return
  try {
    await crmFetch(`/api/templates/roadmaps/works/${workId}`, {
      method: 'PATCH', credentials: 'include', body: payload
    })
    workOpen.value = false
    await refreshLibrary()
    notify('Работа обновлена', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}
async function onRoadmapCreated(rm: { type: string; name: string; desc: string; directions: RoadmapDirection[] }) {
  try {
    const saved = await crmFetch<{ id: string }>('/api/templates/roadmaps', {
      method: 'POST', credentials: 'include', body: { projectTypeId: rm.type, name: rm.name }
    })
    const directions: RoadmapDirection[] = []
    for (const direction of rm.directions) {
      const stage = await crmFetch<{ id: string }>(`/api/templates/roadmaps/${saved.id}/stages`, {
        method: 'POST', credentials: 'include', body: { title: direction.name }
      })
      const works = []
      for (const work of direction.works) {
        const created = await crmFetch<{ id: string; title: string; role: string; hours: number }>(`/api/templates/stages/${stage.id}/works`, {
          method: 'POST', credentials: 'include', body: { title: work.title, role: work.role, hours: work.hours }
        })
        works.push({ id: created.id, title: created.title, role: asRole(created.role), hours: created.hours })
      }
      directions.push({ id: stage.id, name: direction.name, works })
    }
    roadmaps.value.unshift({ id: saved.id, type: rm.type, name: rm.name, desc: rm.desc, open: true, ring: true, codes: true, directions })
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}

// ---------- Бизнес-процессы ----------
const workflowOpen = ref(false)
const workflowTargetId = ref('')
const workflowName = ref('')
const workflowFormOpen = ref(false)
const editingWorkflow = ref<ApiWorkflow | null>(null)

function openWorkflow(wfOrName: ApiWorkflow | string) {
  const wf = typeof wfOrName === 'string'
    ? workflowRows.value.find(w => w.name === wfOrName)
    : wfOrName
  workflowTargetId.value = wf?.id ?? ''
  workflowName.value = wf?.name ?? (typeof wfOrName === 'string' ? wfOrName : '')
  workflowOpen.value = true
}
function openWorkflowCreate() {
  editingWorkflow.value = null
  workflowFormOpen.value = true
}
function openWorkflowEdit(wf: ApiWorkflow) {
  editingWorkflow.value = wf
  workflowFormOpen.value = true
}
async function onWorkflowCreated(payload: { name: string; color: string }) {
  try {
    await crmFetch<ApiWorkflow>('/api/templates/workflows', {
      method: 'POST', credentials: 'include', body: { name: payload.name, color: payload.color }
    })
    workflowFormOpen.value = false
    await refreshLibrary()
    flash.value = payload.name
    notify(`Бизнес-процесс «${payload.name}» создан`, 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}
async function onWorkflowUpdated(id: string, payload: { name: string; color: string; sortOrder: number }) {
  try {
    await crmFetch<ApiWorkflow>(`/api/templates/workflows/${id}`, {
      method: 'PATCH', credentials: 'include', body: payload
    })
    workflowFormOpen.value = false
    await refreshLibrary()
    flash.value = payload.name
    notify(`Бизнес-процесс «${payload.name}» обновлён`, 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}
async function removeWorkflow(wf: ApiWorkflow) {
  try {
    await crmFetch(`/api/templates/workflows/${wf.id}`, { method: 'DELETE', credentials: 'include' })
    await refreshLibrary()
    notify(`Бизнес-процесс «${wf.name}» удалён`, 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}
async function onWorkflowSaved(statuses: string[]) {
  const name = workflowName.value
  const existing = workflowRows.value.find(w => w.id === workflowTargetId.value || w.name === name)
  try {
    if (existing) {
      await crmFetch<ApiWorkflow>(`/api/templates/workflows/${existing.id}`, {
        method: 'PUT', credentials: 'include', body: { name: existing.name, statuses }
      })
    } else {
      await crmFetch<ApiWorkflow>('/api/templates/workflows', {
        method: 'POST', credentials: 'include', body: { name, statuses }
      })
    }
    workflowOpen.value = false
    await refreshLibrary()
    flash.value = name
    notify(`Этапы процесса «${name}» сохранены`, 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}

// ---------- Месячные планы ----------
const monthOptions = computed(() => typeOptions.value)
const monthPlans = computed(() => plans.value.filter(p => p.type === monthType.value))
const planLink = computed(() => {
  const typeMaps = roadmaps.value.filter(r => r.type === monthType.value)
  const mapName = typeMaps[0]?.name ?? 'нет дорожной карты'
  return `Тип проекта: ${typeName(monthType.value) || 'не выбран'} · Карта: ${mapName}`
})

const monthOpen = ref(false)
const monthEditOpen = ref(false)
const editPlan = ref<{ id: string; draft: PlanDraft } | null>(null)

async function duplicatePlan(p: MonthPlan) {
  try {
    const copy = await crmFetch<ApiPlan>(`/api/templates/plans/${p.id}/duplicate`, {
      method: 'POST',
      credentials: 'include'
    })
    const mapped = { ...mapPlan(copy, 0), open: true, ring: true }
    plans.value.splice(plans.value.indexOf(p) + 1, 0, mapped)
    notify(`Создана копия: ${mapped.name}`, 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}
function openPlanEdit(p: MonthPlan) {
  editPlan.value = { id: p.id, draft: { type: p.type, name: p.name, desc: p.desc, items: planToItems(p, roadmaps.value) } }
  monthEditOpen.value = true
}
async function onPlanSaved(d: PlanDraft) {
  const id = editPlan.value?.id
  if (!id) return
  try {
    await crmFetch<ApiPlan>(`/api/templates/plans/${id}`, {
      method: 'PUT',
      credentials: 'include',
      body: {
        projectTypeId: d.type,
        name: d.name,
        description: d.desc,
        items: d.items.map(it => ({
          roadmapTaskTemplateId: it.roadmapTaskTemplateId ?? null,
          title: it.title,
          role: it.role,
          hours: it.hours
        }))
      }
    })
    monthEditOpen.value = false
    await refreshLibrary()
    notify(`План «${d.name}» сохранён`, 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}
async function onPlanCreated(d: PlanDraft) {
  try {
    const saved = await crmFetch<ApiPlan>('/api/templates/plans', {
      method: 'POST',
      credentials: 'include',
      body: {
        projectTypeId: d.type,
        name: d.name,
        description: d.desc || '',
        items: d.items.map(it => ({
          roadmapTaskTemplateId: it.roadmapTaskTemplateId ?? null,
          title: it.title,
          role: it.role,
          hours: it.hours
        }))
      }
    })
    plans.value.unshift({ ...mapPlan(saved, 0), open: true, ring: true })
    monthType.value = d.type
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}
async function removePlan(p: MonthPlan) {
  try {
    await crmFetch(`/api/templates/plans/${p.id}`, { method: 'DELETE', credentials: 'include' })
    plans.value = plans.value.filter(x => x.id !== p.id)
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}
async function addPlanRow(p: MonthPlan, row: PlanRow) {
  try {
    const saved = await crmFetch<ApiPlanRow>(`/api/templates/plans/${p.id}/items`, {
      method: 'POST',
      credentials: 'include',
      body: {
        roadmapTaskTemplateId: row.roadmapTaskTemplateId ?? null,
        title: row.title,
        role: row.role,
        hours: row.hours
      }
    })
    p.rows.push(mapPlanRow(p.type, saved))
    notify('Задача добавлена в план', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}
async function removeRow(p: MonthPlan, rowId: string) {
  try {
    await crmFetch(`/api/templates/plan-items/${rowId}`, { method: 'DELETE', credentials: 'include' })
    p.rows = p.rows.filter(r => r.id !== rowId)
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}
const typeRows = computed(() => types.value.filter(row => show(row.name)))
const mapRows = computed(() => roadmaps.value.filter(row => show(row.name)))
const planRows = computed(() => monthPlans.value.filter(row => show(row.name)))
const processRows = computed(() => workflowRows.value.filter(row => show(row.name)))
const typesView = useRegistryRows(typeRows, pageSize, sort, row => row.name)
const mapsView = useRegistryRows(mapRows, pageSize, sort, row => row.name)
const plansView = useRegistryRows(planRows, pageSize, sort, row => row.name)
const workflowsView = useRegistryRows(processRows, pageSize, sort, row => row.name)
</script>

<template>
  <PageRegistry title="Шаблоны">
    <template #focus>
      <UiSegmented v-model="tab" :options="TABS" :hash="true" aria-label="Библиотека шаблонов" />
    </template>

    <template #filters>
      <UInput v-if="tab !== 'brief'" v-model="librarySearch" type="search" aria-label="Поиск шаблонов" placeholder="Поиск по названию" />
      <UButton v-if="tab !== 'brief'" color="white" size="xs" @click="preferences.changeSort('name')">По названию {{ sort?.direction === 'asc' ? '↑' : '↓' }}</UButton>
      <UButton v-if="librarySearch && tab !== 'brief'" color="white" size="xs" @click="librarySearch = ''">Сбросить поиск</UButton>
      <UiRegistryOptions :preferences="preferences" />
    </template>
    <p v-if="libraryError" role="alert" class="text-sm text-red-700">{{ libraryError }} <UButton variant="link" @click="refreshLibrary">Повторить</UButton></p>
    <p v-else-if="!libraryLoaded && tab !== 'brief'" role="status" class="text-sm text-zinc-500">Загружаем шаблоны…</p>

    <!-- ============ ТИПЫ ПРОЕКТОВ ============ -->
    <div v-show="tab === 'types'">
      <TemplatesTypesPanel :types="typesView.paged.value" :counts="counts" :show-description="visibleColumns.includes('description')" :show-actions="visibleColumns.includes('actions')" @create="typeOpen = true" @edit="openTypeEdit" @remove="removeType"
        @duplicate="duplicateTemplate('types', $event)" />
      <UiRegistryPager v-if="typeRows.length" v-model:page="typesView.page.value" v-model:size="pageSize"
        :count="typesView.paged.value.length" :total="typeRows.length" :start="typesView.start.value" :pages="typesView.pages.value" />
    </div>

    <!-- ============ ДОРОЖНЫЕ КАРТЫ ============ -->
    <div v-show="tab === 'roadmap'">
      <div class="flex flex-col gap-4">
        <p v-if="libraryLoaded && !mapRows.length" class="px-4 py-8 rounded-2xl bg-white shadow-card text-sm text-zinc-500">Нет дорожных карт</p>
        <TemplatesRoadmapCard
          v-for="rm in mapsView.paged.value"
          :key="rm.id"
          :roadmap="rm"
          :color="typeOf(rm.type)?.color ?? 'violet'"
          :label="TYPE_LABEL[rm.type] ?? typeName(rm.type)"
          @duplicate="duplicateRoadmap(rm)"
          @edit="openRoadmapEdit(rm)"
          @remove="removeRoadmap(rm)"
          @edit-direction="openDirectionEdit(rm, $event)"
          @remove-direction="removeDirection(rm, $event)"
          @duplicate-direction="duplicateTemplate('stages', $event)"
          @edit-work="(dirId, w) => openWorkEdit(rm, dirId, w)"
          @remove-work="(dirId, workId) => removeWork(rm, dirId, workId)"
          @duplicate-work="duplicateTemplate('works', $event)"
          @add-work="openWork(rm, $event)"
          @add-direction="openDirection(rm)"
          @workflow="openWorkflow"
        />
        <TemplatesAct :allowed="can('templates.manage')" :tip="TIP_MANAGE" block class="w-full px-4 py-3 rounded-2xl border border-dashed border-zinc-300 text-sm text-zinc-500 hover:text-zinc-900 hover:border-zinc-400 transition" @click="roadmapOpen = true">+ Создать дорожную карту</TemplatesAct>
      </div>
      <UiRegistryPager v-if="mapRows.length" v-model:page="mapsView.page.value" v-model:size="pageSize"
        :count="mapsView.paged.value.length" :total="mapRows.length" :start="mapsView.start.value" :pages="mapsView.pages.value" />
    </div>

    <!-- ============ МЕСЯЧНЫЕ ПЛАНЫ ============ -->
    <div v-show="tab === 'month'">
      <div class="mb-6">
        <div class="text-xs font-medium text-zinc-500 mb-3">Тип проекта</div>
        <div class="overflow-x-auto">
          <UiSegmented v-model="monthType" :options="monthOptions" size="md" aria-label="Тип проекта" />
        </div>
        <div class="mt-3 flex flex-wrap items-center gap-2">
          <span class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-zinc-100 text-xs font-medium text-zinc-600">{{ planLink }}</span>
          <span class="text-xs text-zinc-500">План собирается из работ карты. У задачи указан участник, который её выполняет.</span>
        </div>
      </div>

      <div class="flex flex-col gap-4">
        <p v-if="libraryLoaded && !planRows.length" class="px-4 py-8 rounded-2xl bg-white shadow-card text-sm text-zinc-500">Нет месячных планов</p>
        <TemplatesMonthPlanCard
          v-for="p in plansView.paged.value"
          :key="p.id"
          :plan="p"
          :type-name="typeName(p.type)"
          :roadmaps="roadmaps"
          @duplicate="duplicatePlan(p)"
          @edit="openPlanEdit(p)"
          @remove="removePlan(p)"
          @remove-row="removeRow(p, $event)"
          @add-row="addPlanRow(p, $event)"
        />
      </div>
      <TemplatesAct :allowed="can('templates.manage')" :tip="TIP_MANAGE" block class="w-full mt-4 px-4 py-3 rounded-2xl border border-dashed border-zinc-300 text-sm text-zinc-500 hover:text-zinc-900 hover:border-zinc-400 transition" @click="monthOpen = true">+ Создать месячный план</TemplatesAct>
      <UiRegistryPager v-if="planRows.length" v-model:page="plansView.page.value" v-model:size="pageSize"
        :count="plansView.paged.value.length" :total="planRows.length" :start="plansView.start.value" :pages="plansView.pages.value" />
    </div>

    <!-- ============ БИЗНЕС-ПРОЦЕССЫ ============ -->
    <div v-show="tab === 'workflows'">
      <TemplatesWorkflowsPanel
        :workflows="workflowsView.paged.value"
        :flash="flash"
        @create="openWorkflowCreate"
        @edit="openWorkflowEdit"
        @configure="openWorkflow"
        @remove="removeWorkflow"
        @duplicate="duplicateTemplate('workflows', $event)"
      />
      <UiRegistryPager v-if="processRows.length" v-model:page="workflowsView.page.value" v-model:size="pageSize"
        :count="workflowsView.paged.value.length" :total="processRows.length" :start="workflowsView.start.value" :pages="workflowsView.pages.value" />
    </div>

    <!-- ============ БРИФ ============ -->
    <div v-show="tab === 'brief'">
      <TemplatesBriefPanel />
    </div>

    <TemplatesTypeModal v-model="typeOpen" @created="onTypeCreated" />
    <TemplatesTypeEditModal v-model="typeEditOpen" :type="editType" @saved="onTypeSaved" />
    <TemplatesRoadmapModal v-model="roadmapOpen" :type-options="typeOptions" @created="onRoadmapCreated" />
    <TemplatesRoadmapEditModal v-model="roadmapEditOpen" :roadmap="target?.roadmap ?? null" :type-options="typeOptions" @saved="onRoadmapSaved" />
    <TemplatesDirectionModal
      v-model="directionOpen"
      :roadmap-name="target?.roadmap.name ?? ''"
      :direction="target?.direction ?? null"
      @added="onDirectionAdded"
      @updated="onDirectionUpdated"
    />
    <TemplatesWorkModal
      v-model="workOpen"
      :roadmap-name="target?.roadmap.name ?? ''"
      :directions="target?.roadmap.directions ?? []"
      :direction-id="target?.dirId"
      :work="target?.work ?? null"
      @added="onWorkAdded"
      @updated="onWorkUpdated"
    />
    <TemplatesMonthModal v-model="monthOpen" :type-options="typeOptions" :roadmaps="roadmaps" :type="monthType" @created="onPlanCreated" />
    <TemplatesMonthEditModal v-model="monthEditOpen" :type-options="typeOptions" :roadmaps="roadmaps" :plan="editPlan?.draft ?? null" @saved="onPlanSaved" />
    <TemplatesWorkflowModal v-model="workflowOpen" :name="workflowName" :statuses="workflows[workflowName] ?? WORKFLOW_DEFAULT" @saved="onWorkflowSaved" />
    <TemplatesWorkflowFormModal v-model="workflowFormOpen" :workflow="editingWorkflow" @created="onWorkflowCreated" @updated="onWorkflowUpdated" />
  </PageRegistry>
</template>
