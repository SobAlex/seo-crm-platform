<script setup lang="ts">
definePageMeta({ layout: 'auth' })
useHead({ title: 'Приглашение — SEO Control' })

const { token, ready } = useEmailLink()
const auth = useAuth()
const form = reactive({ firstName: '', lastName: '', password: '' })
const pending = ref(false)
const loading = ref(true)
const error = ref('')

interface Invitation {
  email: string
  companyName: string
  role: string
  firstName: string | null
  lastName: string | null
  mode: 'create' | 'login' | 'accept' | 'continue' | 'switch' | 'verify'
}

const invite = ref<Invitation>()
const action = computed(() => ({
  create: 'Создать пароль и войти',
  login: 'Войти и принять',
  accept: 'Принять приглашение',
  continue: invite.value?.role === 'client' ? 'Открыть портал клиента' : 'Перейти в рабочее пространство',
  switch: 'Выйти и продолжить',
  verify: 'Подтвердить адрес'
}[invite.value?.mode ?? 'login']))

async function inspectLink() {
  loading.value = true
  invite.value = undefined
  error.value = ''
  const linkToken = token.value
  try {
    if (!linkToken) {
      error.value = 'Откройте ссылку из письма с приглашением.'
      return
    }
    const result = await crmFetch<Invitation>('/api/auth/invitation', {
      method: 'POST',
      body: { token: linkToken }
    })
    if (linkToken !== token.value) return
    invite.value = result
    form.firstName = result.firstName ?? ''
    form.lastName = result.lastName ?? ''
  } catch (err) {
    if (linkToken === token.value) error.value = apiErrorMessage(err)
  } finally {
    if (linkToken === token.value) loading.value = false
  }
}

watch([ready, token], () => {
  if (ready.value) {
    form.password = ''
    void inspectLink()
  }
})

async function submit() {
  const invitation = invite.value
  if (pending.value || !invitation) return
  const linkToken = token.value
  pending.value = true
  error.value = ''
  try {
    if (invitation.mode === 'switch') {
      await auth.logout({ redirect: false })
      await inspectLink()
      return
    }
    if (invitation.mode === 'login') {
      await auth.login(invitation.email, form.password)
      await inspectLink()
      if (token.value !== linkToken || invite.value?.mode !== 'accept') return
    }
    const body = invitation.mode === 'create'
      ? { token: linkToken, firstName: form.firstName.trim(), lastName: form.lastName.trim() || undefined, password: form.password }
      : { token: linkToken }
    const accepted = await crmFetch<{ href: string }>('/api/auth/register-by-invite', { method: 'POST', body })
    await navigateTo(accepted.href, { external: true })
  } catch (err) {
    error.value = apiErrorMessage(err)
  } finally {
    form.password = ''
    pending.value = false
  }
}
</script>

<template>
  <main class="min-h-screen flex items-center justify-center p-4">
    <div class="w-full max-w-md bg-white rounded-3xl shadow-card p-6 sm:p-8 space-y-4">
      <AuthBrand title="Приглашение в компанию" :subtitle="invite?.companyName" />
      <p v-if="loading" role="status" class="text-sm text-zinc-500">Проверяем ссылку…</p>
      <p v-if="error" role="alert" class="text-sm text-red-700">{{ error }}</p>
      <template v-if="invite">
        <p class="text-sm text-zinc-600">{{ invite.email }} · {{ dbRoleLabel(invite.role) }}</p>
        <div v-if="invite.mode === 'verify'" class="space-y-3">
          <p class="text-sm">Подтвердите адрес приглашения через восстановление доступа, затем снова откройте ссылку из письма.</p>
          <UButton block to="/forgot-password">{{ action }}</UButton>
        </div>
        <form v-else class="space-y-4" @submit.prevent="submit">
          <p v-if="invite.mode === 'switch'" class="text-sm">
            Сейчас открыт другой аккаунт. Чтобы продолжить с адресом приглашения, завершите текущий сеанс.
          </p>
          <template v-if="invite.mode === 'create'">
            <UiField label="Имя" for="invite-name"><UInput id="invite-name" v-model="form.firstName" autocomplete="given-name" required /></UiField>
            <UiField label="Фамилия" for="invite-last"><UInput id="invite-last" v-model="form.lastName" autocomplete="family-name" /></UiField>
            <UiField label="Новый пароль" for="invite-new-password"><UInput id="invite-new-password" v-model="form.password" type="password" autocomplete="new-password" minlength="10" required /></UiField>
          </template>
          <template v-else-if="invite.mode === 'login'">
            <UiField label="Пароль" for="invite-password"><UInput id="invite-password" v-model="form.password" type="password" autocomplete="current-password" required /></UiField>
            <NuxtLink to="/forgot-password" class="text-sm text-accent hover:underline">Восстановить пароль</NuxtLink>
          </template>
          <p v-else-if="invite.mode === 'continue'" class="text-sm">Вы уже приняли это приглашение.</p>
          <UButton type="submit" block :loading="pending" :disabled="pending">{{ action }}</UButton>
        </form>
      </template>
      <NuxtLink v-else-if="!loading" to="/login" class="inline-block text-sm text-accent hover:underline">Перейти ко входу</NuxtLink>
    </div>
  </main>
</template>
