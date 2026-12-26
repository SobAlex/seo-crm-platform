<script setup lang="ts">
definePageMeta({ layout: 'auth' })
useHead({ title: 'Вход — SEO Control' })

const { login } = useAuth()
const route = useRoute()

const form = ref<HTMLFormElement | null>(null)
const email = ref('')
const password = ref('')
const remember = ref(false)
const pending = ref(false)
const error = ref('')
const phase = ref('Проверяем данные…')
let handoffTimer: ReturnType<typeof setTimeout> | undefined
onBeforeUnmount(() => clearTimeout(handoffTimer))

async function submit() {
  if (pending.value) return
  if (!form.value?.checkValidity()) {
    form.value?.reportValidity()
    return
  }
  pending.value = true
  error.value = ''
  phase.value = 'Проверяем данные…'
  try {
    const { workspaces } = await login(email.value.trim(), password.value, remember.value)
    phase.value = 'Открываем рабочее пространство…'
    handoffTimer = setTimeout(() => {
      pending.value = false
      error.value = 'Рабочее пространство не открылось. Проверьте подключение и повторите вход.'
    }, 15_000)
    if (route.query.continue === 'workspace') {
      await navigateTo('/session/resume', { external: true })
    } else if (workspaces.length === 1) {
      await navigateTo(workspaces[0]!.href, { external: true })
    } else {
      await navigateTo('/workspaces')
      clearTimeout(handoffTimer)
      pending.value = false
    }
  } catch (err) {
    clearTimeout(handoffTimer)
    const status = (err as { statusCode?: number }).statusCode
    error.value = !status || status >= 500 ? 'Не удалось связаться с сервером. Попробуйте войти ещё раз.' : apiErrorMessage(err)
    pending.value = false
  }
}
</script>

<template>
  <div class="bg-canvas min-h-screen flex items-center justify-center p-4">
    <div class="w-full max-w-sm mx-auto">
      <div class="bg-white rounded-3xl shadow-card p-6 sm:p-8">
        <AuthBrand class="mb-6" title="Вход в кабинет" subtitle="Система управления проектами агентства" />

        <form ref="form" class="space-y-4" :aria-busy="pending" novalidate @submit.prevent="submit">
          <UiField label="Email" for="login-email">
            <UInput id="login-email" v-model="email" name="email" type="email" required autocomplete="username" placeholder="name@agency.ru" size="md" />
          </UiField>
          <UiField label="Пароль" for="login-password">
            <UInput id="login-password" v-model="password" name="password" type="password" required autocomplete="current-password" placeholder="••••••••" size="md" />
          </UiField>
          <div class="flex items-center justify-between gap-3">
            <label class="flex items-center gap-2 text-sm text-zinc-600 cursor-pointer select-none">
              <input v-model="remember" type="checkbox" name="remember" class="w-4 h-4 rounded border-zinc-300 accent-accent">
              <span>Запомнить меня</span>
            </label>
            <NuxtLink to="/forgot-password" class="text-sm text-accent hover:underline shrink-0">Забыли пароль?</NuxtLink>
          </div>
          <p v-if="pending" class="text-sm text-zinc-600" role="status" aria-live="polite">{{ phase }}</p>
          <p v-if="error" class="text-sm text-red-600" role="alert">{{ error }}</p>
          <UButton type="submit" size="md" block :loading="pending" :disabled="pending" :ui="{ rounded: 'rounded-full' }">{{ pending ? 'Выполняется вход' : 'Войти' }}</UButton>
        </form>
      </div>

      <p class="mt-5 text-center text-sm text-zinc-500">
        <NuxtLink to="/register-company" class="text-accent hover:underline">Создать новую компанию</NuxtLink>
      </p>
      <p class="mt-3 text-center">
        <NuxtLink to="/landing" class="text-sm text-zinc-500 hover:text-zinc-900 transition">← На главную лендинга</NuxtLink>
      </p>
    </div>
  </div>
</template>
