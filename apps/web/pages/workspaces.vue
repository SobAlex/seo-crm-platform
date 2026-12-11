<script setup lang="ts">
definePageMeta({ layout: 'auth' })
useHead({ title: 'Рабочие пространства — SEO Control' })

const auth = useAuth()
const route = useRoute()
const { data: companies, pending, error, refresh } = await useAsyncData('workspace-choices', auth.workspaces)
const signingOut = ref(false)
const logoutError = ref('')

async function signOut() {
  if (signingOut.value) return
  signingOut.value = true
  try {
    await auth.logout()
  } catch (err) {
    logoutError.value = apiErrorMessage(err)
  } finally {
    signingOut.value = false
  }
}
</script>

<template>
  <main class="min-h-screen flex items-center justify-center p-4">
    <div class="w-full max-w-xl bg-white rounded-3xl shadow-card p-6 sm:p-8 space-y-5">
      <AuthBrand title="Рабочие пространства" :subtitle="auth.account.value?.email" />
      <p v-if="route.query.unavailable" role="alert" class="text-sm text-red-700">Переход недоступен. Выберите компанию из списка.</p>
      <p v-if="pending" role="status" class="text-sm text-zinc-500">Загружаем компании…</p>
      <div v-else-if="error" class="space-y-3">
        <p role="alert" class="text-sm text-red-700">Не удалось загрузить список компаний.</p>
        <UButton color="white" @click="refresh()">Повторить</UButton>
      </div>
      <p v-else-if="!companies?.length" class="text-sm text-zinc-600">У этого аккаунта нет действующих членств. Если вы ожидаете доступ, обратитесь к администратору компании.</p>
      <ul v-else class="divide-y divide-zinc-100">
        <li v-for="company in companies" :key="company.slug" class="py-3 flex flex-wrap items-center justify-between gap-3">
          <div class="min-w-0">
            <p class="font-semibold break-words">{{ company.name }}</p>
            <p class="text-sm text-zinc-500">{{ dbRoleLabel(company.role) }} · Доступ открыт</p>
          </div>
          <UButton :to="company.href" external>Открыть</UButton>
        </li>
      </ul>
      <p v-if="logoutError" role="alert" class="text-sm text-red-700">{{ logoutError }}</p>
      <div class="flex flex-wrap gap-2 border-t border-zinc-100 pt-4">
        <UButton color="white" to="/profile">Мой профиль</UButton>
        <UButton color="white" :loading="signingOut" @click="signOut">Выйти</UButton>
      </div>
    </div>
  </main>
</template>
