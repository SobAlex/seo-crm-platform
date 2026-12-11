<script setup lang="ts">
// landing.html → сайт продукта без каркаса кабинета: шапка, оффер, боли, тур по экранам, тарифы, FAQ, подвал.
definePageMeta({ layout: 'auth' })
useHead({
  title: 'SEO Control — операционная система для SEO-агентств',
  meta: [{ name: 'description', content: 'Дорожные карты, приёмка задач, отчёты клиенту и загрузка команды в одном кабинете.' }]
})

const demoOpen = ref(false)

function openDemo() {
  demoOpen.value = true
}
</script>

<template>
  <div>
    <LandingHeader />
    <main>
      <LandingHero @demo="openDemo" />
      <LandingHow />
      <LandingTour />
      <LandingFaq />
    </main>
    <LandingFooter @demo="openDemo" />

    <LandingDemoModal v-model="demoOpen" />
  </div>
</template>
