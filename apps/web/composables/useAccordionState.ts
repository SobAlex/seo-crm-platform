export function useAccordionState(section: string) {
  const { user } = useAuth()
  const storageKey = computed(() => `crm:accordion:${user.value?.companyId}:${user.value?.id}:${section}`)
  const opened = useState<string[]>(`accordion:${section}`, () => [])
  const ready = ref(false)

  function load() {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(storageKey.value) || '[]')
      opened.value = Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : []
    } catch { opened.value = [] }
  }
  onMounted(() => { load(); ready.value = true })
  watch(storageKey, () => { if (ready.value) load() })

  function toggle(id: string, event: Event) {
    if (!ready.value) return
    const isOpen = (event.currentTarget as HTMLDetailsElement).open
    if (isOpen === opened.value.includes(id)) return
    opened.value = isOpen ? [...opened.value, id] : opened.value.filter(value => value !== id)
    try { localStorage.setItem(storageKey.value, JSON.stringify(opened.value)) } catch { /* storage can be unavailable */ }
  }
  return { isOpen: (id: string) => opened.value.includes(id), toggle }
}
