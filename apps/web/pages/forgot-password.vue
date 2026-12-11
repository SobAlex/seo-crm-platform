<script setup lang="ts">
definePageMeta({ layout: 'auth' })
useHead({ title: 'Восстановление доступа — SEO Control' })
const email = ref('')
const pending = ref(false)
const accepted = ref(false)
const error = ref('')

async function submit() {
  if (pending.value) return
  pending.value = true
  error.value = ''
  try {
    await crmFetch('/api/auth/forgot-password', { method: 'POST', body: { email: email.value.trim() } })
    accepted.value = true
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
      <AuthBrand title="Восстановить доступ" />
      <p v-if="accepted" class="text-sm text-zinc-600" role="status">Если для этого адреса доступно восстановление, на него придёт ссылка. Проверьте входящие и папку «Спам».</p>
      <form v-else class="space-y-4" @submit.prevent="submit">
        <UiField label="Email" for="recovery-email"><UInput id="recovery-email" v-model="email" type="email" autocomplete="email" required /></UiField>
        <p v-if="error" class="text-sm text-red-700" role="alert">{{ error }}</p>
        <UButton type="submit" block :loading="pending" :disabled="pending">Запросить ссылку</UButton>
      </form>
      <NuxtLink to="/login" class="inline-block text-sm text-accent hover:underline">Вернуться ко входу</NuxtLink>
    </div>
  </main>
</template>
