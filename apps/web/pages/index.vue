<script setup lang="ts">
definePageMeta({ roles: ['owner', 'seo_head', 'mgr_head', 'account_manager', 'seo_specialist'] })
useHead({ title: 'Главная — SEO Control' })
</script>

<template>
  <PageRegistry title="Рабочий обзор">
    <WorkDashboard />
  </PageRegistry>
</template>
