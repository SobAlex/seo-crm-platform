<script setup lang="ts">
// Однострочная sticky-шапка страницы: заголовок или ссылка назад слева, целевое действие справа.
defineProps<{
  title?: string
  /** Ссылка назад: { to: '/projects', label: 'Проекты' }. */
  back?: { to: string; label: string }
  /** Хлебные крошки: Главная / раздел / текущий экран. */
  crumbs?: { label: string; to?: string }[]
}>()
</script>

<template>
  <header
    data-app-header
    class="sticky top-0 z-30 min-h-[3.5rem] py-2 bg-canvas/80 backdrop-blur-xl border-b border-black/5 -mx-4 lg:-mx-8 -mt-6 px-4 lg:px-8 flex items-center justify-between gap-3"
  >
    <h1 v-if="crumbs?.length && title" class="sr-only">{{ title }}</h1>
    <div class="flex items-center gap-3 min-w-0">
      <NuxtLink
        v-if="back"
        :to="back.to"
        :aria-label="`Назад: ${back.label}`"
        class="inline-flex items-center gap-1 h-8 pl-1.5 pr-2.5 -ml-1.5 rounded-full text-xs font-medium text-zinc-600 hover:text-zinc-900 hover:bg-black/5 transition shrink-0"
      >
        <AppIcon name="back" class="w-4 h-4" /><span :class="crumbs?.length ? 'inline' : 'hidden sm:inline'">{{ back.label }}</span>
      </NuxtLink>
      <span
        v-if="back && (title || crumbs?.length || $slots.title)"
        class="h-4 w-px bg-black/10 shrink-0"
        :class="crumbs?.length ? 'hidden sm:inline-block' : ''"
        aria-hidden="true"
      />
      <div v-if="crumbs?.length" class="min-w-0 text-xs" :class="back ? 'hidden sm:block' : ''">
        <UBreadcrumb
          :links="crumbs"
          :ui="{
            ol: 'flex flex-wrap items-center gap-x-1 gap-y-1 min-w-0',
            li: 'flex items-center gap-1 min-w-0 max-w-full text-zinc-500',
            base: 'inline-flex items-center gap-1 min-w-0 max-w-full',
            active: 'text-zinc-900 font-medium min-w-0',
            inactive: 'hover:text-zinc-900 whitespace-nowrap shrink-0',
            icon: { base: 'w-3.5 h-3.5 shrink-0' },
            divider: { base: 'text-zinc-300 shrink-0' }
          }"
        >
          <template #default="{ link, isActive }">
            <span
              v-if="link.label"
              :class="isActive ? 'break-words sm:max-w-md sm:truncate' : 'whitespace-nowrap'"
            >{{ link.label }}</span>
          </template>
        </UBreadcrumb>
      </div>
      <slot v-else name="title">
        <h1 class="text-base font-semibold tracking-tight text-ink leading-none truncate">{{ title }}</h1>
      </slot>
    </div>
    <div v-if="$slots.actions" class="flex min-w-0 flex-wrap items-center justify-end gap-1.5 sm:gap-2.5">
      <slot name="actions" />
    </div>
  </header>
</template>
