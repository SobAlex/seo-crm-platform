<script setup lang="ts">
// settings.html → Сетка 1 (Registry): табы Общие / Интеграции / Роли и доступ / Биллинг (#hash), окна интеграций и оплаты.
import { ENUM_TO_SERVICE, INT_DEFAULT, SERVICES, SERVICE_TO_ENUM, useCompanyIntegrations, type ServiceId } from '~/types/settings'

definePageMeta({ roles: ['owner', 'seo_head', 'mgr_head', 'account_manager', 'seo_specialist'] })
useHead({ title: 'Настройки компании — SEO Control' })

const { can, hasRole } = useRole()
const notify = useNotify()
const { confirm } = useConfirm()

const profileOk = computed(() => can('company.profile.manage'))
const intOk = computed(() => can('integrations.manage'))
const billingOk = computed(() => can('company.billing.manage'))

// Табы: недоступный роли таб остаётся, но выключен с подсказкой; открывается первый доступный.
const tabOptions = computed(() => [
  { value: 'general', label: 'Общие', disabled: !profileOk.value, tip: TIP_SYSTEM },
  { value: 'integrations', label: 'Интеграции', disabled: !intOk.value, tip: TIP_SYSTEM },
  { value: 'roles', label: 'Роли и доступ', disabled: !hasRole(['owner', 'seo_head', 'mgr_head']), tip: TIP_SYSTEM },
  { value: 'billing', label: 'Биллинг', disabled: !billingOk.value, tip: TIP_SYSTEM }
])
const tab = ref(tabOptions.value.find(o => !o.disabled)?.value ?? 'general')

// Общие
const companyLoaded = ref(false)
const company = ref({
  name: '',
  inn: '',
  city: '',
  email: '',
  address: '',
  title: 'SEO Control — кабинет агентства',
  description: 'Проекты, задачи, приёмка и отчёты клиенту в одном кабинете.',
  social: 'Агентство ведёт SEO в SEO Control: видно, что принять и что горит.'
})

onMounted(async () => {
  try {
    const me = await crmFetch<{
      companyName: string
      companyInn: string | null
      companyCity: string | null
      companyAddress: string | null
      companyEmail: string | null
    }>('/api/auth/me', { credentials: 'include' })
    company.value.name = me.companyName || ''
    company.value.inn = me.companyInn || ''
    company.value.city = me.companyCity || ''
    company.value.address = me.companyAddress || ''
    company.value.email = me.companyEmail || ''
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    companyLoaded.value = true
  }
})

async function saveCompany() {
  if (!company.value.name.trim()) {
    notify('Укажите название компании', 'error')
    return
  }
  try {
    const saved = await crmFetch<{ companyName: string }>('/api/auth/company', {
      method: 'PUT',
      credentials: 'include',
      body: {
        name: company.value.name.trim(),
        inn: company.value.inn.trim(),
        city: company.value.city.trim(),
        address: company.value.address.trim(),
        email: company.value.email.trim()
      }
    })
    company.value.name = saved.companyName || company.value.name
    notify('Профиль компании сохранён', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}
const logoInput = ref<HTMLInputElement | null>(null)
const { uploadFile: uploadLogoFile } = useFileUpload({ maxMb: 1, accept: 'image/png,image/svg+xml' })
async function onLogo(e: Event) {
  const input = e.target as HTMLInputElement
  const f = input.files?.[0]
  input.value = ''
  if (!f) return
  const uploaded = await uploadLogoFile(f)
  if (uploaded) notify('Логотип «' + uploaded.originalName + '» загружен', 'success')
}

// Интеграции
const integrations = useCompanyIntegrations()
const SEO_TIP = 'SEO-интеграции доступны владельцу и руководителю SEO'
const CRM_TIP = 'CRM и телефония доступны владельцу и руководителю менеджеров'
const CARDS: { id: ServiceId; title: string; sub: string; roles: string[]; tip: string }[] = [
  { id: 'yandex', title: 'Яндекс', sub: 'Метрика и Вебмастер', roles: ['owner', 'seo_head'], tip: SEO_TIP },
  { id: 'google', title: 'Google Search Console', sub: 'Показы, клики и индексация', roles: ['owner', 'seo_head'], tip: SEO_TIP },
  { id: 'callibri', title: 'Callibri', sub: 'Коллтрекинг', roles: ['owner', 'mgr_head'], tip: CRM_TIP },
  { id: 'amocrm', title: 'amoCRM', sub: 'Лиды из CRM', roles: ['owner', 'mgr_head'], tip: CRM_TIP }
]

const wizardOpen = ref(false)
const oauthOpen = ref(false)
const oauthService = ref<ServiceId>('yandex')
function connect(id: ServiceId) {
  oauthService.value = id
  oauthOpen.value = true
}
async function disconnect(id: ServiceId) {
  const title = CARDS.find(c => c.id === id)!.title
  const ok = await confirm({
    title: `Отключить ${title}?`,
    text: 'Метрики перестанут обновляться автоматически, проекты перейдут на ручной ввод факта.',
    ok: 'Отключить'
  })
  if (!ok) return
  try {
    await crmFetch(`/api/integrations/${SERVICE_TO_ENUM[id]}`, {
      method: 'PUT',
      credentials: 'include',
      body: { status: 'DISCONNECTED', config: {} }
    })
    integrations.value = { ...integrations.value, [id]: { status: 'off', account: '', projects: 0 } }
    notify(`${title} отключён`, 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}

async function loadIntegrations() {
  try {
    const rows = await crmFetch<{ service: string; status: string; config?: { account?: string; projectsCount?: number } }[]>('/api/integrations', { credentials: 'include' })
    const next = structuredClone(INT_DEFAULT)
    for (const r of rows) {
      const key = ENUM_TO_SERVICE[r.service]
      if (!key) continue
      next[key] = {
        status: r.status === 'CONNECTED' ? 'connected' : r.status === 'ERROR' ? 'expired' : 'off',
        account: r.config?.account ?? '',
        projects: Number(r.config?.projectsCount ?? 0)
      }
    }
    integrations.value = next
  } catch { /* ignore */ }
}

onMounted(() => {
  void loadIntegrations()
  void loadBilling()
})

interface BillingCurrent {
  plan: 'TRIAL' | 'START' | 'PRO' | 'AGENCY'
  planCode: string | null
  planVersion: number | null
  status: 'ACTIVE' | 'PAST_DUE' | 'CANCELED' | 'EXPIRED'
  expiresAt: string | null
  projectsUsed: number
  maxProjects: number | null
  membersUsed: number
  membersReserved: number
  membersAvailable: number | null
  maxMembers: number | null
  invoices: { id: string; amount: number; status: string; description: string; paidAt: string | null; createdAt: string }[]
}

const billing = ref<BillingCurrent | null>(null)
const billingLoading = ref(false)
const billingError = ref('')
const planNames = { TRIAL: 'Пробный тариф', START: 'Старт', PRO: 'Про', AGENCY: 'Агентство' }
const planTitle = computed(() => {
  if (!billing.value) return ''
  if (billing.value.planCode === 'internal-test') return 'Внутренний тестовый тариф'
  return planNames[billing.value.plan]
})
const billingStatus = { ACTIVE: 'Активна', PAST_DUE: 'Просрочена', CANCELED: 'Отменена', EXPIRED: 'Истекла' }

function usage(used: number, maximum: number | null) {
  return maximum === null ? `${used} · без лимита` : `${used} из ${maximum}`
}

async function loadBilling() {
  if (!billingOk.value) return
  billingLoading.value = true
  billingError.value = ''
  try {
    billing.value = await crmFetch<BillingCurrent>('/api/billing/current')
  } catch (err) {
    billingError.value = apiErrorMessage(err)
  } finally {
    billingLoading.value = false
  }
}
</script>

<template>
  <PageRegistry title="Настройки компании">
    <template #actions>
      <AccessGate :allowed="profileOk" :tip="TIP_SYSTEM">
        <UButton :disabled="!profileOk || !companyLoaded" :data-deny-tip="TIP_SYSTEM" @click="saveCompany">Сохранить настройки</UButton>
      </AccessGate>
    </template>

    <template #focus>
      <UiSegmented v-model="tab" :options="tabOptions" :hash="true" aria-label="Настройки компании" />
    </template>

    <!-- ОБЩИЕ -->
    <div v-show="tab === 'general'" class="space-y-6">
      <section class="bg-white rounded-2xl shadow-card p-6 space-y-4">
        <div class="flex items-start gap-4">
          <span class="w-10 h-10 rounded-full bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" /></svg>
          </span>
          <div class="min-w-0">
            <h3 class="text-sm font-semibold tracking-tight">Изолированное рабочее пространство</h3>
            <p class="text-sm text-zinc-500 mt-1">Данные компании <strong class="text-zinc-900 font-medium">{{ company.name || 'вашей компании' }}</strong> (клиенты, проекты, задачи, отчёты, интеграции) полностью отделены от других агентств в сервисе. Сотрудники, подрядчики и клиенты видят только это пространство.</p>
            <div class="mt-3 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-zinc-100 text-xs text-zinc-600 font-mono">romashka.seo-control.app</div>
          </div>
        </div>
      </section>

      <section class="bg-white rounded-2xl shadow-card p-6 space-y-4">
        <h3 class="text-sm font-semibold tracking-tight mb-5">Профиль компании</h3>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4 lg:gap-5">
          <div class="md:col-span-2 flex items-center gap-4">
            <span class="w-16 h-16 rounded-2xl bg-zinc-900 text-white text-xl font-semibold flex items-center justify-center shrink-0">РМ</span>
            <div>
              <AccessGate :allowed="profileOk" :tip="TIP_SYSTEM">
                <UButton color="white" class="rounded-full" :disabled="!profileOk" @click="logoInput?.click()">Загрузить логотип</UButton>
              </AccessGate>
              <input ref="logoInput" type="file" accept="image/png,image/svg+xml" class="hidden" @change="onLogo">
              <div class="text-xs text-zinc-500 mt-1.5">PNG или SVG, до 1 МБ</div>
            </div>
          </div>
          <UiField label="Название компании" class="md:col-span-2"><UInput v-model="company.name" :disabled="!profileOk" /></UiField>
          <UiField label="ИНН"><UInput v-model="company.inn" :disabled="!profileOk" input-class="tabular-nums" /></UiField>
          <UiField label="Город"><UInput v-model="company.city" :disabled="!profileOk" /></UiField>
          <UiField label="Контактный email компании" class="md:col-span-2"><UInput v-model="company.email" type="email" :disabled="!profileOk" /></UiField>
          <UiField label="Юридический адрес" class="md:col-span-2"><UInput v-model="company.address" placeholder="г. Москва, ул. Пушкина, д. 10, офис 42" :disabled="!profileOk" /></UiField>
        </div>
      </section>

      <section class="bg-zinc-100/80 rounded-2xl p-4 lg:p-6">
        <h3 class="text-sm font-semibold tracking-tight mb-1">Посадочная страница</h3>
        <p class="text-xs text-zinc-500 mb-5">Тексты публичной страницы агентства. Кабинет после входа их не показывает.</p>
        <div class="grid grid-cols-1 gap-4 lg:gap-5">
          <UiField label="Title"><UInput v-model="company.title" :disabled="!profileOk" /></UiField>
          <UiField label="Description"><UTextarea v-model="company.description" :rows="3" resize :disabled="!profileOk" /></UiField>
          <UiField label="Текст для соцсетей"><UTextarea v-model="company.social" :rows="2" resize :disabled="!profileOk" /></UiField>
        </div>
      </section>

      <div class="flex flex-col sm:flex-row gap-3">
        <AccessGate :allowed="profileOk" tip="Профиль компании может менять только владелец">
          <UButton :disabled="!profileOk || !companyLoaded" data-deny-tip="Профиль компании может менять только владелец" @click="saveCompany">Сохранить</UButton>
        </AccessGate>
      </div>
    </div>

    <!-- ИНТЕГРАЦИИ -->
    <div v-show="tab === 'integrations'" class="space-y-6">
      <div class="mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <p class="text-sm text-zinc-500">Подключите аккаунты, чтобы метрики приходили в проекты и отчёты автоматически. Без интеграций можно вести факт вручную.</p>
        <AccessGate :allowed="intOk" :tip="TIP_SYSTEM">
          <UButton class="shrink-0 self-start sm:self-auto" :disabled="!intOk" :data-deny-tip="TIP_SYSTEM" @click="wizardOpen = true">+ Подключить сервис</UButton>
        </AccessGate>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        <SettingsIntegrationCard
          v-for="c in CARDS"
          :id="c.id"
          :key="c.id"
          :title="c.title"
          :sub="c.sub"
          :logo="SERVICES[c.id].logo"
          :tone="SERVICES[c.id].tone"
          :auth="SERVICES[c.id].auth"
          :allowed="intOk && hasRole(c.roles)"
          :tip="c.tip"
          @connect="connect"
          @disconnect="disconnect"
        />
      </div>

      <div class="bg-white rounded-2xl border border-dashed border-zinc-300 p-4 lg:p-5">
        <div class="text-xs text-zinc-500">
          После подключения аккаунтов вы сможете привязывать счётчики и домены к конкретным проектам — в разделе «Источники» внутри каждого проекта. Если интеграция отключена, проекты автоматически переходят на ручной ввод факта.
        </div>
      </div>
    </div>

    <!-- РОЛИ И ДОСТУП -->
    <div v-if="tab === 'roles'" class="space-y-6">
      <div class="mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <p class="text-sm text-zinc-500">Регламент безопасности компании: зелёная точка — право разрешено, серый прочерк — запрещено. Команду и приглашения ведите в разделе «Сотрудники».</p>
      </div>

      <SettingsRoleCards />

      <SettingsPermMatrix />

      <section class="bg-white rounded-2xl shadow-card p-6 space-y-4">
        <h3 class="text-sm font-semibold tracking-tight mb-3">Принципы доступа</h3>
        <ul class="space-y-3 text-sm text-zinc-600">
          <li class="flex gap-3"><span class="w-1.5 h-1.5 rounded-full bg-zinc-500 mt-2 shrink-0" /><span><strong class="text-zinc-900 font-medium">Компании изолированы.</strong> Агентства не видят данные друг друга: проекты, клиентов, сотрудников и отчёты.</span></li>
          <li class="flex gap-3"><span class="w-1.5 h-1.5 rounded-full bg-zinc-500 mt-2 shrink-0" /><span><strong class="text-zinc-900 font-medium">Три уровня сотрудников.</strong> Владелец делает всё. Оба руководителя делают всё, кроме профиля, тарифа, смены ролей и удаления компании. SEO-специалист и менеджер проекта делают то же, кроме шаблонов и интеграций. Роли внутри уровня равны.</span></li>
          <li class="flex gap-3"><span class="w-1.5 h-1.5 rounded-full bg-zinc-500 mt-2 shrink-0" /><span><strong class="text-zinc-900 font-medium">Клиент только смотрит.</strong> Ему доступны результаты, дорожная карта и уже принятые отчёты. Внутренние задачи, часы, ставки и состав команды скрыты. Ничего не редактирует и отчёт не согласовывает.</span></li>
          <li class="flex gap-3"><span class="w-1.5 h-1.5 rounded-full bg-zinc-500 mt-2 shrink-0" /><span><strong class="text-zinc-900 font-medium">Подрядчик видит назначенные задачи.</strong> Может менять статус, комментировать и вести свои часы. Проекты, клиенты, отчёты, люди и деньги ему закрыты.</span></li>
          <li class="flex gap-3"><span class="w-1.5 h-1.5 rounded-full bg-zinc-500 mt-2 shrink-0" /><span><strong class="text-zinc-900 font-medium">Владелец может сам быть руководителем SEO.</strong> Это подпись состава компании, права от этого не меняются: у владельца они уже полные. Отдельного входа «Руководитель SEO» тогда нет.</span></li>
        </ul>
      </section>
    </div>

    <!-- БИЛЛИНГ -->
    <div v-if="tab === 'billing' && billingOk" class="space-y-6">
      <p v-if="billingLoading" role="status" class="text-sm text-zinc-500">Загружаем подписку…</p>
      <p v-else-if="billingError" role="alert" class="text-sm text-red-700">{{ billingError }}</p>
      <template v-else-if="billing">
        <section class="rounded-2xl border border-zinc-100 bg-white p-6 space-y-4">
          <div class="flex flex-wrap items-center gap-3">
            <h2 class="text-xl font-semibold">{{ planTitle }}</h2>
            <SharedStatusBadge :label="billingStatus[billing.status]" :tone="billing.status === 'ACTIVE' ? 'emerald' : 'red'" />
          </div>
          <p class="text-sm text-zinc-600">{{ billing.expiresAt ? 'Окончание периода ' + fmtDate(billing.expiresAt) : 'Без срока окончания' }}</p>
          <dl class="grid gap-4 sm:grid-cols-2 text-sm">
            <div><dt class="text-zinc-500">Активные проекты</dt><dd class="font-medium">{{ usage(billing.projectsUsed, billing.maxProjects) }}</dd></div>
            <div>
              <dt class="text-zinc-500">Места сотрудников</dt>
              <dd class="font-medium">{{ usage(billing.membersUsed + billing.membersReserved, billing.maxMembers) }}</dd>
              <dd class="text-zinc-500">
                Активных {{ billing.membersUsed }} · по приглашениям {{ billing.membersReserved }}
                <template v-if="billing.membersAvailable !== null"> · свободно {{ billing.membersAvailable }}</template>
              </dd>
            </div>
          </dl>
        </section>
        <section class="rounded-2xl border border-zinc-100 bg-white p-6 space-y-3">
          <h2 class="font-semibold">История счетов</h2>
          <p v-if="!billing.invoices.length" class="text-sm text-zinc-500">Счетов пока нет.</p>
          <ul v-else class="divide-y divide-zinc-100">
            <li v-for="invoice in billing.invoices" :key="invoice.id" class="py-3 flex flex-wrap justify-between gap-2 text-sm">
              <span>{{ fmtDate(invoice.paidAt ?? invoice.createdAt) }} · {{ invoice.description }}</span>
              <span>{{ fmtMoney(invoice.amount) }} · {{ invoice.status === 'PAID' ? 'Оплачен' : invoice.status }}</span>
            </li>
          </ul>
        </section>
      </template>
    </div>

    <ModalsIntegration v-model="wizardOpen" />
    <ModalsIntegrationOauth v-model="oauthOpen" :service="oauthService" />
  </PageRegistry>
</template>
