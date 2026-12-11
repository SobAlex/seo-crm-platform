<script setup lang="ts">
// Совместимость со ссылкой /brief?client=... или /brief?id=... → перенаправляет на /brief/[id].
definePageMeta({ roles: ['owner', 'seo_head', 'mgr_head', 'account_manager', 'seo_specialist', 'client'] })
useHead({ title: 'Ответы на бриф — SEO Control' })

const route = useRoute()

onMounted(async () => {
  const briefId = String(route.query.id || '').trim()
  if (briefId) {
    await navigateTo(`/brief/${encodeURIComponent(briefId)}`, { replace: true })
    return
  }
  const clientKey = String(route.query.client || '').trim()
  if (clientKey) {
    try {
      const client = await crmFetch<{ brief?: { id?: string | null } }>(`/api/clients/${encodeURIComponent(clientKey)}`, { credentials: 'include' })
      if (client.brief?.id) {
        await navigateTo(`/brief/${encodeURIComponent(client.brief.id)}`, { replace: true })
        return
      }
    } catch { /* ignore */ }
  }
  await navigateTo('/clients', { replace: true })
})
</script>

<template>
  <PageForm title="Ответы на бриф" :back="{ to: '/clients', label: 'Клиенты' }">
    <div class="bg-white rounded-2xl shadow-card p-6 text-sm text-zinc-500">Переход к ответам клиента…</div>
  </PageForm>
</template>
