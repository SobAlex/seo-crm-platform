export function useEmailLink() {
  const token = ref('')
  const ready = ref(false)

  function readLink() {
    const fragment = window.location.hash
    if (fragment.startsWith('#token=')) {
      token.value = new URLSearchParams(fragment.slice(1)).get('token') ?? ''
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
    }
    ready.value = true
  }
  onMounted(() => {
    readLink()
    window.addEventListener('hashchange', readLink)
  })
  onBeforeUnmount(() => window.removeEventListener('hashchange', readLink))
  return { token, ready }
}
