// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: false },
  telemetry: false,
  ssr: true,
  modules: ['@nuxt/ui'],
  icon: {
    serverBundle: { collections: ['heroicons'] },
    clientBundle: { scan: true, icons: [
      'heroicons:chevron-down-20-solid', 'heroicons:chevron-up-20-solid', 'heroicons:chevron-left-20-solid',
      'heroicons:chevron-right-20-solid', 'heroicons:check-20-solid', 'heroicons:x-mark-20-solid',
      'heroicons:arrow-path-20-solid', 'heroicons:information-circle-20-solid'
    ] },
    fallbackToApi: false
  },
  css: ['~/assets/css/main.css'],
  tailwindcss: {
    configPath: 'tailwind.config.ts'
  },
  colorMode: {
    preference: 'light',
    fallback: 'light'
  },
  runtimeConfig: {
    apiBase: 'http://127.0.0.1:3001',
    public: {
      centralOrigin: process.env.CRM_CENTRAL_ORIGIN ?? 'https://crm.test'
    }
  },
  app: {
    head: {
      htmlAttrs: { lang: 'ru', class: 'overflow-x-hidden' },
      bodyAttrs: { class: 'bg-canvas text-ink antialiased overflow-x-hidden' },
      title: 'SEO Control',
      meta: [{ name: 'viewport', content: 'width=device-width, initial-scale=1' }]
    }
  }
})
