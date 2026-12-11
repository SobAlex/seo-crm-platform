<script setup lang="ts">
definePageMeta({ layout: 'auth' })
useHead({ title: 'Регистрация компании — SEO Control' })
const { token, ready } = useEmailLink()
const form = reactive({ companyName: '', firstName: '', lastName: '', email: '', slug: '' })
const passwords = reactive({ password: '', repeat: '' })
const suggestions = ref<string[]>([])
const pending = ref(false)
const suggesting = ref(false)
const error = ref('')
const waiting = ref(false)
watch(token, () => { waiting.value = false })

async function suggest() {
  if (suggesting.value || !form.companyName.trim()) return
  suggesting.value = true
  error.value = ''
  try {
    const result = await crmFetch<{ suggestions: string[] }>('/api/auth/slug-suggestions', {
      method: 'POST', body: { companyName: form.companyName.trim() }
    })
    suggestions.value = result.suggestions
    if (!form.slug && result.suggestions[0]) form.slug = result.suggestions[0]
  } catch (err) {
    error.value = apiErrorMessage(err)
  } finally {
    suggesting.value = false
  }
}

async function submit() {
  if (pending.value) return
  pending.value = true
  error.value = ''
  try {
    if (token.value) {
      if (passwords.password !== passwords.repeat) {
        error.value = 'Пароли не совпадают'
        return
      }
      const result = await crmFetch<{ href: string }>('/api/auth/register-confirm', {
        method: 'POST', body: { token: token.value, password: passwords.password }
      })
      await navigateTo(result.href, { external: true })
      return
    }
    const result = await crmFetch<{ delivery?: string }>('/api/auth/register-company', {
      method: 'POST', body: { ...form, email: form.email.trim(), slug: form.slug.trim() }
    })
    if (result.delivery === 'unavailable') {
      error.value = 'Почтовый сервер не принял письмо. Попробуйте позже.'
    } else {
      waiting.value = true
    }
  } catch (err) {
    error.value = apiErrorMessage(err)
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <main class="min-h-screen flex items-center justify-center p-4">
    <div class="w-full max-w-md bg-white rounded-3xl shadow-card p-6 sm:p-8">
      <AuthBrand class="mb-6" :title="token ? 'Завершение регистрации' : 'Новая компания'" />
      <p v-if="waiting" class="text-sm text-zinc-600" role="status">Проверьте почту и откройте ссылку для завершения регистрации. Если у вас уже есть аккаунт с этим адресом, войдите в него.</p>
      <form v-else-if="ready" class="space-y-4" @submit.prevent="submit">
        <template v-if="token">
          <UiField label="Пароль" for="new-password"><UInput id="new-password" v-model="passwords.password" type="password" autocomplete="new-password" minlength="10" maxlength="72" required /></UiField>
          <UiField label="Повторите пароль" for="repeat-password"><UInput id="repeat-password" v-model="passwords.repeat" type="password" autocomplete="new-password" minlength="10" maxlength="72" required /></UiField>
        </template>
        <template v-else>
          <UiField label="Название компании" for="company-name"><UInput id="company-name" v-model="form.companyName" autocomplete="organization" required maxlength="160" @blur="suggest" /></UiField>
          <UiField label="Адрес компании" for="company-slug" hint="Латинские буквы, цифры и дефисы. Адрес сохраняется при переименовании компании.">
            <div class="flex gap-2">
              <UInput id="company-slug" v-model="form.slug" autocomplete="off" required maxlength="63" class="flex-1" />
              <UButton type="button" color="white" :loading="suggesting" @click="suggest">Подобрать</UButton>
            </div>
          </UiField>
          <div v-if="suggestions.length" class="flex flex-wrap gap-2">
            <UButton v-for="slug in suggestions" :key="slug" type="button" color="white" size="xs" @click="form.slug = slug">{{ slug }}</UButton>
          </div>
          <div class="grid gap-3 sm:grid-cols-2">
            <UiField label="Имя" for="first-name"><UInput id="first-name" v-model="form.firstName" autocomplete="given-name" maxlength="80" required /></UiField>
            <UiField label="Фамилия" for="last-name"><UInput id="last-name" v-model="form.lastName" autocomplete="family-name" maxlength="80" required /></UiField>
          </div>
          <UiField label="Email" for="register-email"><UInput id="register-email" v-model="form.email" type="email" autocomplete="email" maxlength="254" required /></UiField>
        </template>
        <p v-if="error" role="alert" class="text-sm text-red-700">{{ error }}</p>
        <UButton type="submit" block :loading="pending" :disabled="pending">{{ token ? 'Создать компанию' : 'Подтвердить адрес по email' }}</UButton>
      </form>
      <NuxtLink to="/login" class="mt-4 inline-block text-sm text-accent hover:underline">Перейти ко входу</NuxtLink>
    </div>
  </main>
</template>
