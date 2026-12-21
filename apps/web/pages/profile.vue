<script setup lang="ts">
definePageMeta({ layout: 'auth' })
useHead({ title: 'Мой профиль — SEO Control' })
const auth = useAuth()
const { token } = useEmailLink()
const notify = useNotify()
const pending = ref('')
const account = auth.account
const profile = reactive({
  firstName: account.value?.firstName ?? '', lastName: account.value?.lastName ?? '',
  phone: account.value?.phone ?? '', telegram: account.value?.telegram ?? ''
})
const passwords = reactive({ currentPassword: '', password: '' })
const email = reactive({ email: account.value?.email ?? '', currentPassword: '' })
interface SessionRow { id: string; createdAt: string; seenAt: string; expiresAt: string; current: boolean }
const { data: sessions, pending: loading, error: sessionError, refresh } = useAsyncData('global-sessions', () => crmFetch<SessionRow[]>('/api/auth/sessions'), { server: false })
const { data: workspaces } = useAsyncData('profile-workspaces', auth.workspaces, { server: false })
const portals = computed(() => (workspaces.value ?? []).filter(workspace => workspace.role === 'client'))

async function act(key: string, action: () => Promise<void>) {
  if (pending.value) return
  pending.value = key
  try { await action() } catch (err) { notify(apiErrorMessage(err), 'error') } finally { pending.value = '' }
}

function save() {
  return act('profile', async () => {
    await crmFetch('/api/auth/profile', { method: 'PUT', body: profile })
    await auth.fetchAccount()
    notify('Профиль сохранён', 'success')
  })
}

function changePassword() {
  return act('password', async () => {
    await crmFetch('/api/auth/change-password', { method: 'POST', body: passwords })
    passwords.currentPassword = ''
    passwords.password = ''
    await refresh()
    notify('Пароль изменён. Остальные сеансы завершены.', 'success')
  })
}

function changeEmail() {
  return act('email', async () => {
    const result = await crmFetch<{ delivery: string }>('/api/auth/email-change', { method: 'POST', body: email })
    email.currentPassword = ''
    if (result.delivery === 'submitted') notify('Откройте ссылку из письма в этом браузере', 'success')
    else notify('Почтовый сервер не принял письмо', 'error')
  })
}

function confirmEmail() {
  return act('confirm', async () => {
    await crmFetch('/api/auth/email-confirm', { method: 'POST', body: { token: token.value } })
    token.value = ''
    await auth.fetchAccount()
    email.email = account.value?.email ?? ''
    await refresh()
    notify('Email подтверждён', 'success')
  })
}

function revoke(id: string) {
  return act(id, async () => {
    const result = await crmFetch<{ currentRevoked: boolean }>('/api/auth/sessions/' + id, { method: 'POST' })
    if (result.currentRevoked) await navigateTo('/login', { external: true })
    else await refresh()
  })
}

function displayTime(value: string) {
  return new Intl.DateTimeFormat('ru', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value))
}
</script>

<template>
  <main class="mx-auto max-w-4xl p-4 sm:p-8 space-y-5">
    <header class="flex items-center justify-between gap-2 flex-wrap">
      <h1 class="text-2xl font-semibold">Мой профиль</h1>
      <div class="flex gap-2">
        <UButton color="white" to="/workspaces">Рабочие пространства</UButton>
        <UButton color="white" :loading="pending === 'logout'" @click="act('logout', async () => { await auth.logout() })">Выйти</UButton>
      </div>
    </header>
    <section v-if="portals.length" class="flex flex-wrap gap-2" aria-label="Клиентские порталы">
      <UButton v-for="portal in portals" :key="portal.slug" color="white" :to="portal.href" external>
        Портал клиента · {{ portal.name }}
      </UButton>
    </section>
    <section v-if="token" class="bg-white rounded-3xl shadow-card p-6 space-y-3">
      <h2 class="font-semibold">Подтвердить email</h2>
      <UButton :loading="pending === 'confirm'" @click="confirmEmail">Подтвердить адрес</UButton>
    </section>
    <div class="grid md:grid-cols-2 gap-4">
      <form class="bg-white rounded-3xl shadow-card p-6 space-y-4" @submit.prevent="save">
        <h2 class="font-semibold">Персональные данные</h2>
        <UiField label="Имя" for="profile-first"><UInput id="profile-first" v-model="profile.firstName" required maxlength="80" autocomplete="given-name" /></UiField>
        <UiField label="Фамилия" for="profile-last"><UInput id="profile-last" v-model="profile.lastName" maxlength="80" autocomplete="family-name" /></UiField>
        <UiField label="Телефон" for="profile-phone"><UInput id="profile-phone" v-model="profile.phone" type="tel" maxlength="50" autocomplete="tel" /></UiField>
        <UiField label="Telegram" for="profile-telegram"><UInput id="profile-telegram" v-model="profile.telegram" maxlength="80" /></UiField>
        <UButton type="submit" :loading="pending === 'profile'" :disabled="!!pending">Сохранить</UButton>
      </form>
      <div class="space-y-4">
        <form class="bg-white rounded-3xl shadow-card p-6 space-y-4" @submit.prevent="changeEmail">
          <h2 class="font-semibold">Email</h2>
          <p class="text-sm text-zinc-600">{{ account?.email }} · {{ account?.emailVerifiedAt ? 'Подтверждён' : 'Ожидает подтверждения' }}</p>
          <UiField label="Адрес для подтверждения" for="profile-email"><UInput id="profile-email" v-model="email.email" type="email" required autocomplete="email" /></UiField>
          <UiField label="Текущий пароль" for="email-password"><UInput id="email-password" v-model="email.currentPassword" type="password" required autocomplete="current-password" /></UiField>
          <UButton type="submit" :loading="pending === 'email'" :disabled="!!pending">Запросить подтверждение</UButton>
        </form>
        <form class="bg-white rounded-3xl shadow-card p-6 space-y-4" @submit.prevent="changePassword">
          <h2 class="font-semibold">Сменить пароль</h2>
          <UiField label="Текущий пароль" for="profile-password"><UInput id="profile-password" v-model="passwords.currentPassword" type="password" required autocomplete="current-password" /></UiField>
          <UiField label="Новый пароль" for="profile-new-password"><UInput id="profile-new-password" v-model="passwords.password" type="password" required minlength="10" maxlength="72" autocomplete="new-password" /></UiField>
          <UButton type="submit" :loading="pending === 'password'" :disabled="!!pending">Изменить пароль</UButton>
        </form>
      </div>
    </div>
    <section class="bg-white rounded-3xl shadow-card p-6 space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="font-semibold">Активные сеансы</h2>
        <UButton v-if="sessions?.some(row => !row.current)" color="white" :loading="pending === 'others'" :disabled="!!pending" @click="revoke('others')">Завершить остальные</UButton>
      </div>
      <p v-if="loading" role="status" class="text-sm text-zinc-500">Загружаем сеансы…</p>
      <div v-else-if="sessionError">
        <p role="alert" class="text-sm text-red-700">Не удалось загрузить сеансы.</p>
        <UButton color="white" @click="refresh()">Повторить</UButton>
      </div>
      <ul v-else class="divide-y divide-zinc-100">
        <li v-for="row in sessions" :key="row.id" class="py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
          <div>
            <p class="font-medium">{{ row.current ? 'Текущий сеанс' : 'Сеанс' }} · {{ displayTime(row.createdAt) }}</p>
            <p class="text-zinc-500">Активность {{ displayTime(row.seenAt) }} · истекает {{ displayTime(row.expiresAt) }}</p>
          </div>
          <UButton color="white" size="sm" :loading="pending === row.id" :disabled="!!pending" @click="revoke(row.id)">Завершить</UButton>
        </li>
      </ul>
    </section>
  </main>
</template>
