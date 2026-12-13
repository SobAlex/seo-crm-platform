export type RegistrySort = { key: string; direction: 'asc' | 'desc' }
export type RegistryPreset = { name: string; filters: Record<string, string> }
export interface RegistrySettings {
  columns?: string[]
  widths?: Record<string, number>
  sort?: RegistrySort
  pageSize?: number
  mode?: string
  filters?: Record<string, string>
  presets?: RegistryPreset[]
}
export interface RegistryColumn { key: string; label: string; required?: boolean }
interface Binding {
  get: () => string
  set: (value: string) => void
  url?: string
  accepts?: (value: string) => boolean
}
export const registryBinding = (target: Ref<string>, url?: string, accepts?: Binding['accepts']): Binding => ({
  get: () => target.value, set: value => { target.value = value }, url, accepts
})

export function useRegistryPreferences(screen: string, config: {
  columns: RegistryColumn[]
  filters?: Record<string, Binding>
  mode?: Binding
  defaultPageSize?: number
}) {
  const route = useRoute()
  const notify = useNotify()
  const base = '/api/preferences/registry/' + screen
  const initialFilters = Object.fromEntries(Object.entries(config.filters ?? {}).map(([key, field]) => [key, field.get()]))
  const initialMode = config.mode?.get()
  const allowed = ref<string[]>(config.columns.map(column => column.key))
  const columns = ref<string[]>([])
  const widths = ref<Record<string, number>>({})
  const sort = ref<RegistrySort>()
  const pageSize = ref(config.defaultPageSize ?? 10)
  const presets = ref<RegistryPreset[]>([])
  const ready = ref(false)
  const isDefault = ref(true)
  const error = ref('')
  const visibleColumns = computed(() => {
    const selected = isDefault.value ? allowed.value : columns.value
    const mandatory = config.columns.filter(column => column.required).map(column => column.key)
    return [...new Set([...mandatory, ...selected])].filter(key => allowed.value.includes(key))
  })
  let timer: ReturnType<typeof setTimeout> | undefined
  let writes = Promise.resolve()
  let loading = false
  let savedFilters: Record<string, string> = {}
  let savedMode: string | undefined
  let suppress = false

  function applyFilters(values: Record<string, string>, useUrl: boolean) {
    Object.entries(config.filters ?? {}).forEach(([key, field]) => {
      const explicit = useUrl && field.url ? route.query[field.url] : undefined
      const candidate = typeof explicit === 'string' && (!field.accepts || field.accepts(explicit)) ? explicit : values[key]
      field.set(typeof candidate === 'string' && (!field.accepts || field.accepts(candidate)) ? candidate : initialFilters[key])
    })
  }

  async function apply(data: RegistrySettings, knownColumns: string[], useUrl = true) {
    suppress = true
    try {
      allowed.value = knownColumns
      isDefault.value = !data.columns
      columns.value = data.columns ?? []
      widths.value = data.widths ?? {}
      sort.value = data.sort
      pageSize.value = data.pageSize ?? config.defaultPageSize ?? 10
      presets.value = data.presets ?? []
      savedFilters = { ...data.filters }
      savedMode = data.mode
      applyFilters(savedFilters, useUrl)
      if (config.mode && initialMode !== undefined) {
        const explicit = useUrl && config.mode.url ? config.mode.url === '#' ? route.hash.slice(1) : route.query[config.mode.url] : undefined
        const mode = typeof explicit === 'string' && (!config.mode.accepts || config.mode.accepts(explicit)) ? explicit : data.mode
        config.mode.set(mode ?? initialMode)
      }
      await nextTick()
    } finally { suppress = false }
  }

  async function load() {
    if (loading) return
    loading = true
    error.value = ''
    try {
      const result = await crmFetch<{ settings: RegistrySettings; columns: string[] }>(base)
      await apply(result.settings, result.columns)
      ready.value = true
    } catch (failure) {
      await apply({}, allowed.value)
      error.value = apiErrorMessage(failure)
    } finally { loading = false }
  }

  function save() {
    clearTimeout(timer)
    timer = undefined
    if (!ready.value || suppress) return writes
    const body: RegistrySettings = { columns: isDefault.value ? undefined : visibleColumns.value,
      widths: { ...widths.value }, sort: sort.value, pageSize: pageSize.value, mode: savedMode,
      filters: { ...savedFilters }, presets: presets.value.map(preset => ({ name: preset.name, filters: { ...preset.filters } })) }
    writes = writes.then(async () => {
      try {
        await crmFetch(base, { method: 'PUT', body })
        error.value = ''
      } catch (failure) { error.value = apiErrorMessage(failure) }
    })
    return writes
  }

  function queueSave() {
    if (!ready.value || suppress) return
    clearTimeout(timer)
    timer = setTimeout(save, 250)
  }

  const filters = computed(() => Object.fromEntries(Object.entries(config.filters ?? {}).map(([key, field]) => [key, field.get()])))
  watch(filters, (value, previous) => {
    if (!ready.value || suppress) return
    for (const [key, field] of Object.entries(config.filters ?? {})) {
      if (value[key] === previous[key]) continue
      if (!field.accepts || field.accepts(value[key])) savedFilters[key] = value[key]
    }
    queueSave()
  })
  if (config.mode) watch(config.mode.get, mode => {
    if (!ready.value || suppress) return
    savedMode = mode
    queueSave()
  })
  watch([pageSize, sort], queueSave)

  async function reset() {
    clearTimeout(timer)
    await writes
    try {
      await crmFetch(base, { method: 'DELETE' })
      await apply({}, allowed.value, false)
      error.value = ''
    } catch (failure) { notify(apiErrorMessage(failure), 'error') }
  }

  function setColumns(keys: string[], visibleWidths: Record<string, number>) {
    isDefault.value = false
    columns.value = keys
    widths.value = visibleWidths
    queueSave()
  }
  function savePreset(name: string) {
    const filterValues = Object.fromEntries(Object.entries(config.filters ?? {}).flatMap(([key, field]) => {
      const value = field.get()
      return !field.accepts || field.accepts(value) ? [[key, value]] : []
    }))
    presets.value = [...presets.value.filter(preset => preset.name !== name), { name, filters: filterValues }].slice(-8)
    queueSave()
  }
  function setPreset(name: string) {
    const preset = presets.value.find(row => row.name === name)
    if (preset) applyFilters(preset.filters, false)
  }
  function removePreset(name: string) {
    presets.value = presets.value.filter(row => row.name !== name)
    queueSave()
  }
  function changeSort(key: string) {
    sort.value = { key, direction: sort.value?.key === key && sort.value.direction === 'asc' ? 'desc' : 'asc' }
  }
  onMounted(load)
  onBeforeUnmount(() => { if (timer !== undefined) void save() })

  const supportedColumns = computed(() => config.columns.filter(column => allowed.value.includes(column.key)))
  return { supportedColumns, visibleColumns, widths, pageSize, sort, ready, error, presets, reset, retry: load, save,
    changeSort, setColumns, savePreset, setPreset, removePreset }
}

export function useRegistryRows<T>(rows: Ref<T[]>, pageSize: Ref<number>, sort: Ref<RegistrySort | undefined>,
  sortValue?: (row: T, key: string) => string | number | null | undefined,
) {
  const page = ref(1)
  const ordered = computed(() => {
    const order = sort.value
    if (!sortValue || !order) return rows.value
    return [...rows.value].sort((a, b) => {
      const left = sortValue(a, order.key)
      const right = sortValue(b, order.key)
      if (left == null) return right == null ? 0 : 1
      if (right == null) return -1
      const comparison = typeof left === 'number' && typeof right === 'number'
        ? left - right : String(left).localeCompare(String(right), 'ru', { numeric: true, sensitivity: 'base' })
      return order.direction === 'asc' ? comparison : -comparison
    })
  })
  const pages = computed(() => pageSize.value ? Math.max(1, Math.ceil(ordered.value.length / pageSize.value)) : 1)
  const start = computed(() => pageSize.value ? (page.value - 1) * pageSize.value : 0)
  const paged = computed(() => pageSize.value ? ordered.value.slice(start.value, start.value + pageSize.value) : ordered.value)
  watch([rows, pageSize, sort], () => { page.value = 1 })
  return { ordered, paged, page, pages, start }
}

export function useRegistryContext(screen: string, query: Ref<string>, page: Ref<number>, pages: Ref<number>, loaded: Ref<boolean>) {
  const route = useRoute()
  const auth = useAuth()
  const saved = useState<Record<string, { query: string; page: number }>>('registry-navigation', () => ({}))
  const key = computed(() => [auth.user.value?.companyId, auth.user.value?.id, screen].join('/'))
  let active = false
  watch(loaded, async ready => {
    if (!ready || active || !import.meta.client) return
    const previous = saved.value[key.value]
    if (previous && !Object.keys(route.query).length) {
      query.value = previous.query
      await nextTick()
      page.value = Math.min(previous.page, pages.value)
    }
    active = true
  }, { immediate: true })
  onBeforeUnmount(() => {
    if (active && auth.user.value) saved.value[key.value] = { query: query.value, page: page.value }
  })
}
