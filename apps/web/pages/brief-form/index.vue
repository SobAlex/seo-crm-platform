<script setup lang="ts">
// Совместимость со старой ссылкой /brief-form?token=... → редирект на /brief-form/[token].
definePageMeta({ layout: 'public' })
useHead({ title: 'Бриф — SEO Control' })

const route = useRoute()

onMounted(async () => {
  const token = String(route.query.token || route.query.t || '').trim()
  if (token) {
    await navigateTo(`/brief-form/${encodeURIComponent(token)}`, { replace: true })
  }
})
</script>

<template>
  <div class="min-h-screen bg-[#f5f5f7] py-12 px-4">
    <div class="max-w-xl mx-auto bg-white rounded-2xl shadow-card p-8 space-y-2">
      <h1 class="text-lg font-semibold text-zinc-900">Укажите персональную ссылку на бриф</h1>
      <p class="text-sm text-zinc-500">Запросите актуальную ссылку вида <code class="text-zinc-700">/brief-form/&lt;токен&gt;</code> у менеджера агентства в карточке клиента.</p>
    </div>
  </div>
</template>
