<script setup lang="ts">
// Карточки ролей ([data-role-cards] в renderMatrix() прототипа).
import { ROLES, ROLE_INFO } from '@crm/access'
import { ROLE_TONES } from '~/composables/useRole'
const descriptions = {
  owner: 'Управляет компанией, ролями, тарифом и рабочими объектами.',
  seo_head: 'Управляет SEO-работой, SEO-командой и допустимыми назначениями подрядчиков.',
  mgr_head: 'Управляет клиентской работой, менеджерами и приглашениями клиентов.',
  seo_specialist: 'Работает с назначенными проектами, задачами, планом и материалами отчёта.',
  account_manager: 'Ведёт клиентские карточки и работает с назначенными проектами.',
  contractor: 'Работает с назначенными задачами и ведёт собственные трудозатраты.',
  client: 'Просматривает свою карточку портала, отчёты и адресованные согласования.'
}
</script>

<template>
  <ul class="grid grid-cols-1 sm:grid-cols-2 gap-3">
    <li v-for="r in ROLES" :key="r" class="rounded-2xl bg-white shadow-card p-4">
      <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium" :class="ROLE_TONES[r]">{{ ROLE_INFO[r].name }}</span>
      <p class="text-sm text-zinc-600 mt-2">{{ descriptions[r] }}</p>
    </li>
  </ul>
</template>
