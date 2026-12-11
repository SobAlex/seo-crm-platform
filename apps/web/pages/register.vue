<script setup lang="ts">
definePageMeta({ layout: 'auth' })
useHead({ title: 'Приглашение — SEO Control' })
const { token, ready } = useEmailLink()
const auth = useAuth()
const form = reactive({ firstName: '', lastName: '', password: '' })
const loginPassword = ref('')
const mode = ref<'login' | 'register'>('login')
const pending = ref(false)
const loading = ref(true)
const error = ref('')
const invite = ref<{ email: string; companyName: string; role: string; firstName: string | null; lastName: string | null }>()
const matching = computed(() => auth.account.value?.email === invite.value?.email && !!auth.account.value?.emailVerifiedAt)

watch([ready, token], async () => {
  loading.value = true
  error.value = ""
  try {
    if (!token.value) {
      error.value = 'Откройте ссылку из письма с приглашением.'
      return
    }
    invite.value = await crmFetch('/api/auth/invitation', { method: 'POST', body: { token: token.value } })
    form.firstName = invite.value?.firstName ?? ''
    form.lastName = invite.value?.lastName ?? ''
    await auth.fetchAccount()
  } catch (err) {
    error.value = apiErrorMessage(err)
  } finally {
    loading.value = false
  }
})

async function submit() {
  if (pending.value || !invite.value) return
  pending.value = true
  error.value = ''
  try {
    if (!matching.value && mode.value === 'login') {
      await auth.login(invite.value.email, loginPassword.value)
      await auth.fetchAccount()
      if (!matching.value) {
        error.value = 'Подтвердите email в профиле и снова откройте ссылку приглашения.'
        return
      }
    }
    const body = matching.value ? { token: token.value } : {
      token: token.value, firstName: form.firstName.trim(), lastName: form.lastName.trim() || undefined, password: form.password
    }
    const accepted = await crmFetch<{ href: string }>('/api/auth/register-by-invite', { method: 'POST', body })
    await navigateTo(accepted.href, { external: true })
  } catch (err) {
    error.value = apiErrorMessage(err)
  } finally {
    pending.value = false
  }
}

async function switchAccount() {
  try { await auth.logout({ redirect: false }) } catch (err) { error.value = apiErrorMessage(err) }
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
        <div v-if="auth.account.value && !matching" class="space-y-2">
          <p class="text-sm">Вы вошли как {{ auth.account.value.email }}. Для принятия нужен подтверждённый адрес приглашения.</p>
          <UButton color="white" @click="switchAccount">Сменить аккаунт</UButton>
          <UButton color="white" to="/profile">Открыть профиль</UButton>
        </div>
        <form v-else class="space-y-4" @submit.prevent="submit">
          <template v-if="!matching">
            <template v-if="mode === 'register'">
              <UiField label="Имя" for="invite-name"><UInput id="invite-name" v-model="form.firstName" autocomplete="given-name" required /></UiField>
              <UiField label="Фамилия" for="invite-last"><UInput id="invite-last" v-model="form.lastName" autocomplete="family-name" /></UiField>
              <UiField label="Новый пароль" for="invite-new-password"><UInput id="invite-new-password" v-model="form.password" type="password" autocomplete="new-password" minlength="10" required /></UiField>
            </template>
            <UiField v-else label="Пароль" for="invite-password"><UInput id="invite-password" v-model="loginPassword" type="password" autocomplete="current-password" required /></UiField>
          </template>
          <UButton type="submit" block :loading="pending" :disabled="pending">{{ matching ? 'Принять приглашение' : mode === 'login' ? 'Войти и принять' : 'Создать аккаунт и принять' }}</UButton>
          <UButton v-if="!matching" type="button" color="white" :disabled="pending" @click="mode = mode === 'login' ? 'register' : 'login'">{{ mode === 'login' ? 'У меня ещё нет аккаунта' : 'У меня есть аккаунт' }}</UButton>
        </form>
      </template>
      <NuxtLink to="/login" class="inline-block text-sm text-accent hover:underline">Перейти ко входу</NuxtLink>
    </div>
  </main>
</template>
