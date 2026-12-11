<script setup lang="ts">
definePageMeta({ layout: 'auth' })
useHead({ title: 'Новый пароль — SEO Control' })
const { token, ready } = useEmailLink()
const form = reactive({ password: '', repeat: '' })
const pending = ref(false)
const done = ref(false)
const error = ref('')

async function submit() {
  if (pending.value) return
  if (form.password !== form.repeat) {
    error.value = 'Пароли не совпадают'
    return
  }
  pending.value = true
  error.value = ''
  try {
    await crmFetch('/api/auth/reset-password', { method: 'POST', body: { token: token.value, password: form.password } })
    done.value = true
  } catch (err) {
    error.value = apiErrorMessage(err)
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <main class="min-h-screen flex items-center justify-center p-4">
    <div class="w-full max-w-sm bg-white rounded-3xl shadow-card p-6 sm:p-8 space-y-5">
      <AuthBrand title="Установить новый пароль" />
      <p v-if="done" role="status" class="text-sm">Пароль изменён. Войдите с новым паролем.</p>
      <form v-else-if="ready && token" class="space-y-4" @submit.prevent="submit">
        <UiField label="Пароль" for="reset-password"><UInput id="reset-password" v-model="form.password" type="password" autocomplete="new-password" minlength="10" maxlength="72" required /></UiField>
        <UiField label="Повторите пароль" for="reset-repeat"><UInput id="reset-repeat" v-model="form.repeat" type="password" autocomplete="new-password" minlength="10" maxlength="72" required /></UiField>
        <p v-if="error" role="alert" class="text-sm text-red-700">{{ error }}</p>
        <UButton type="submit" block :loading="pending" :disabled="pending">Сохранить пароль</UButton>
      </form>
      <p v-else-if="ready" role="alert" class="text-sm text-red-700">Откройте ссылку восстановления из письма.</p>
      <div class="flex flex-wrap gap-3 text-sm text-accent">
        <NuxtLink to="/login" class="hover:underline">Вход</NuxtLink>
        <NuxtLink to="/forgot-password" class="hover:underline">Запросить новую ссылку</NuxtLink>
      </div>
    </div>
  </main>
</template>
