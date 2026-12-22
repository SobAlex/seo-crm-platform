<script setup lang="ts">
// Полноэкранный внутренний корпоративный мессенджер (/chat): использует общее ядро useChat(),
// CommonFeedMessage и CommonRichComposer без дублирования логики.
import { fmtChatMsgTime, type ChatPeer, type ChatFeedMessage, type ChatRoomRow } from '~/composables/useChat'
import { isChatPath } from '~/composables/useChatWidget'
import { initialsOf, type CommentDraft } from '~/types/task'

definePageMeta({ roles: ['owner', 'seo_head', 'mgr_head', 'account_manager', 'seo_specialist', 'contractor'] })
useHead({ title: 'Чат — SEO Control' })

const route = useRoute()
const router = useRouter()
const notify = useNotify()
const { highlightedCommentId, focusHashComment } = useCommentHighlight()
const { activeRoomId: widgetRoomId, openWidget, consumeReturnPath } = useChatWidget()
const {
  fetchPeers,
  fetchRooms,
  openDirectRoom,
  createGroupRoom,
  updateGroupRoom,
  fetchRoomMessages,
  sendRoomMessage,
  removeRoomMessage,
  notifyChatRefresh
} = useChat()

const rooms = ref<ChatRoomRow[]>([])
const peers = ref<ChatPeer[]>([])
const roomsLoaded = ref(false)
const activeRoomId = ref('')
const messages = ref<ChatFeedMessage[]>([])
const historyCursor = ref<string | null>(null)
const nextOlder = ref<string | null>(null)
const unsent = shallowRef<{ roomId: string; draft: CommentDraft } | null>(null)
const sending = ref(false)
const { confirm } = useConfirm()
const messagesLoading = ref(false)
const messageError = ref('')
const search = ref('')
const feedEl = ref<HTMLElement | null>(null)

const dmOpen = ref(false)
const dmSearch = ref('')
const groupCreateOpen = ref(false)
const groupEditOpen = ref(false)
const groupTitle = ref('')
const groupMembers = ref<string[]>([])
const groupSaving = ref(false)

let pollTimer: ReturnType<typeof setInterval> | null = null

const activeRoom = computed(() => rooms.value.find(r => r.id === activeRoomId.value) ?? null)

const filteredRooms = computed(() => {
  const q = search.value.trim().toLowerCase()
  if (!q) return rooms.value
  return rooms.value.filter(r =>
    r.title.toLowerCase().includes(q)
    || (r.lastMessage?.preview || '').toLowerCase().includes(q)
    || r.members.some(m => m.name.toLowerCase().includes(q))
  )
})

const quickPeers = computed(() => {
  const q = search.value.trim().toLowerCase()
  if (!q) return []
  return peers.value.filter(p => p.name.toLowerCase().includes(q)).slice(0, 5)
})

const filteredDmPeers = computed(() => {
  const q = dmSearch.value.trim().toLowerCase()
  return q ? peers.value.filter(p => p.name.toLowerCase().includes(q)) : peers.value
})

function scrollToBottom() {
  nextTick(() => {
    const apply = () => { if (feedEl.value) feedEl.value.scrollTop = feedEl.value.scrollHeight }
    apply()
    requestAnimationFrame(apply)
  })
}

async function loadPeersList() {
  try { peers.value = await fetchPeers() } catch { /* ignore */ }
}

async function loadRooms(selectFirst = false) {
  try {
    const list = await fetchRooms()
    rooms.value = list
    roomsLoaded.value = true
    if (selectFirst && !activeRoomId.value) {
      const requestedRoom = String(route.query.room || '').trim()
      const initialRoom = [requestedRoom, widgetRoomId.value || '']
        .find(id => id && list.some(r => r.id === id))
        || list[0]?.id
      if (initialRoom) await selectRoom(initialRoom)
    }
  } catch (error) {
    roomsLoaded.value = true
    notify(apiErrorMessage(error), 'error')
  }
}

async function selectRoom(roomId: string, silent = false, cursor?: string | null) {
  if (!roomId) return
  const roomChanged = activeRoomId.value !== roomId
  activeRoomId.value = roomId
  if (roomChanged || cursor !== undefined) historyCursor.value = cursor ?? null
  if (roomChanged) { messages.value = []; messageError.value = '' }
  if (!silent && roomChanged) messagesLoading.value = true
  try {
    const prevCount = messages.value.length
    const prevLastId = messages.value[messages.value.length - 1]?.id
    const wasNearBottom = !feedEl.value
      || (feedEl.value.scrollHeight - feedEl.value.scrollTop - feedEl.value.clientHeight) < 80

    const requested = historyCursor.value
    const res = await fetchRoomMessages(roomId, requested)
    if (activeRoomId.value !== roomId || historyCursor.value !== requested) return
    messageError.value = ''
    nextOlder.value = res.before
    const idx = rooms.value.findIndex(r => r.id === roomId)
    if (idx >= 0) rooms.value[idx] = res.room
    messages.value = res.messages

    const nextLastId = res.messages[res.messages.length - 1]?.id
    if (route.hash.startsWith('#comment-') && roomChanged) {
      await focusHashComment()
    } else if (roomChanged || (nextLastId !== prevLastId && (wasNearBottom || res.messages.length > prevCount))) {
      scrollToBottom()
    }
    notifyChatRefresh()
  } catch (error) {
    if (activeRoomId.value === roomId) messageError.value = apiErrorMessage(error)
  } finally {
    if (!silent) messagesLoading.value = false
  }
}

async function openDirect(targetUserId: string) {
  try {
    const room = await openDirectRoom(targetUserId)
    if (!rooms.value.some(r => r.id === room.id)) rooms.value.unshift(room)
    dmOpen.value = false
    dmSearch.value = ''
    await selectRoom(room.id)
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  }
}

function openCreateGroup() {
  groupTitle.value = ''
  groupMembers.value = []
  groupCreateOpen.value = true
}

function openEditGroup() {
  if (!activeRoom.value || activeRoom.value.type !== 'GROUP') return
  groupTitle.value = activeRoom.value.title
  groupMembers.value = activeRoom.value.members.map(m => m.userId)
  groupEditOpen.value = true
}

function toggleGroupMember(uid: string) {
  groupMembers.value = groupMembers.value.includes(uid)
    ? groupMembers.value.filter(id => id !== uid)
    : [...groupMembers.value, uid]
}

async function createGroup() {
  const title = groupTitle.value.trim()
  if (!title) return notify('Укажите название группы', 'error')
  if (!groupMembers.value.length) return notify('Выберите хотя бы одного участника', 'error')
  groupSaving.value = true
  try {
    const created = await createGroupRoom(title, groupMembers.value)
    rooms.value.unshift(created)
    groupCreateOpen.value = false
    await selectRoom(created.id)
    notify('Группа создана', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    groupSaving.value = false
  }
}

async function updateGroup() {
  if (!activeRoom.value) return
  const title = groupTitle.value.trim()
  if (!title) return notify('Укажите название группы', 'error')
  groupSaving.value = true
  try {
    const updated = await updateGroupRoom(activeRoom.value.id, { title, memberIds: groupMembers.value })
    const idx = rooms.value.findIndex(r => r.id === updated.id)
    if (idx >= 0) rooms.value[idx] = updated
    groupEditOpen.value = false
    notify('Настройки группы сохранены', 'success')
  } catch (error) {
    notify(apiErrorMessage(error), 'error')
  } finally {
    groupSaving.value = false
  }
}

async function sendChatMessage(d: CommentDraft) {
  const roomId = activeRoomId.value
  if (!roomId || sending.value) return
  sending.value = true
  try {
    const saved = await sendRoomMessage(roomId, d)
    if (!saved) return
    if (unsent.value?.draft === d) unsent.value = null
    await selectRoom(roomId, false, null)
    scrollToBottom()
    await loadRooms(false)
    notifyChatRefresh()
  } catch (error) {
    unsent.value = { roomId, draft: d }
    notify(apiErrorMessage(error), 'error')
  } finally { sending.value = false }
}

async function removeMessage(id: string) {
  const roomId = activeRoomId.value
  if (!roomId || !await confirm({ title: 'Удалить своё сообщение для участников чата?', ok: 'Удалить', toast: false })) return
  try {
    await removeRoomMessage(roomId, id)
    await selectRoom(roomId, true)
    await loadRooms(false)
    notifyChatRefresh()
  } catch (error) { notify(apiErrorMessage(error), 'error') }
}

async function collapseToWidget() {
  openWidget(activeRoomId.value || null)
  const target = consumeReturnPath()
  if (target) {
    await navigateTo(target)
    return
  }
  const backPath = typeof window !== 'undefined' ? window.history.state?.back : null
  if (typeof backPath === 'string' && !isChatPath(backPath)) {
    router.back()
    return
  }
  await navigateTo('/')
}

async function pollTick() {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
  await loadRooms(false)
  if (activeRoomId.value) await selectRoom(activeRoomId.value, true)
}

watch(() => route.query.room, (nextRoom) => {
  const id = String(nextRoom || '').trim()
  if (id && rooms.value.some(r => r.id === id) && activeRoomId.value !== id) {
    void selectRoom(id)
  }
})

onMounted(async () => {
  await Promise.all([loadPeersList(), loadRooms(true)])
  pollTimer = setInterval(() => { void pollTick() }, 3000)
})

onBeforeUnmount(() => {
  if (pollTimer) clearInterval(pollTimer)
})
</script>

<template>
  <div class="space-y-4">
    <PageHeader title="Чат" :crumbs="[{ label: 'Главная', to: '/' }, { label: 'Чат' }]">
      <template #actions>
        <button
          type="button"
          title="Свернуть в мини-чат"
          aria-label="Свернуть в мини-чат"
          class="hidden sm:inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-white border border-zinc-200 text-xs font-medium text-zinc-700 hover:bg-zinc-50 transition shrink-0"
          @click="collapseToWidget"
        >
          <svg class="w-3.5 h-3.5 text-zinc-500" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 14h6v6M20 10h-6V4M14 10l7-7M10 14l-7 7" />
          </svg>
          <span>Свернуть в мини-чат</span>
        </button>
        <UButton color="white" class="rounded-full" @click="dmOpen = true">+ Личный чат</UButton>
        <UButton class="rounded-full" @click="openCreateGroup">+ Создать группу</UButton>
      </template>
    </PageHeader>

    <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch min-h-[calc(100vh-11rem)]">
      <aside class="lg:col-span-4 bg-white rounded-2xl shadow-card overflow-hidden flex flex-col max-h-[75dvh] lg:max-h-[calc(100dvh-11rem)]">
        <div class="p-3 border-b border-zinc-100">
          <UInput
            v-model="search"
            type="search"
            size="sm"
            placeholder="Поиск по чатам и коллегам"
            icon="i-heroicons-magnifying-glass-20-solid"
          />
        </div>

        <div class="flex-1 overflow-y-auto divide-y divide-zinc-100">
          <div v-if="quickPeers.length" class="p-2 bg-zinc-50/70">
            <div class="px-2 py-1 text-[11px] font-medium text-zinc-400 uppercase tracking-wider">Начать личный чат</div>
            <button
              v-for="p in quickPeers"
              :key="`quick-${p.id}`"
              type="button"
              class="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left hover:bg-white transition"
              @click="openDirect(p.id)"
            >
              <span class="w-8 h-8 rounded-full bg-zinc-900 text-white text-[10px] font-semibold flex items-center justify-center shrink-0">{{ initialsOf(p.name) }}</span>
              <span class="min-w-0 flex-1 text-sm font-medium text-zinc-800 truncate">{{ p.name }}</span>
              <span class="text-xs text-accent shrink-0">Написать</span>
            </button>
          </div>

          <div v-if="roomsLoaded && !filteredRooms.length" class="p-6 text-center space-y-2">
            <p class="text-sm text-zinc-500">Диалогов пока нет</p>
            <p class="text-xs text-zinc-400">Нажмите «+ Личный чат» или «+ Создать группу», чтобы начать общение.</p>
          </div>

          <button
            v-for="r in filteredRooms"
            :key="r.id"
            type="button"
            class="w-full px-3.5 py-3 flex items-start gap-3 text-left transition hover:bg-zinc-50/80"
            :class="r.id === activeRoomId && 'bg-zinc-100/80'"
            @click="selectRoom(r.id)"
          >
            <span
              class="w-10 h-10 rounded-full text-xs font-semibold flex items-center justify-center shrink-0"
              :class="r.type === 'GROUP' ? 'bg-accent/10 text-accent' : 'bg-zinc-900 text-white'"
            >
              <svg v-if="r.type === 'GROUP'" class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
              <template v-else>{{ initialsOf(r.title) }}</template>
            </span>
            <div class="min-w-0 flex-1">
              <div class="flex items-center justify-between gap-2">
                <span class="text-sm font-semibold text-zinc-900 truncate">{{ r.title }}</span>
                <span v-if="r.lastMessage" class="text-[11px] text-zinc-400 tabular-nums shrink-0">{{ fmtChatMsgTime(r.lastMessage.createdAt) }}</span>
              </div>
              <div class="flex items-center justify-between gap-2 mt-0.5">
                <p class="text-xs text-zinc-500 truncate">
                  <template v-if="r.lastMessage">
                    <span v-if="r.type === 'GROUP'" class="text-zinc-700">{{ r.lastMessage.author }}: </span>{{ r.lastMessage.preview }}
                  </template>
                  <template v-else>Сообщений пока нет</template>
                </p>
                <span
                  v-if="r.unreadCount > 0"
                  class="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 rounded-full bg-accent text-white text-[10px] font-semibold tabular-nums shrink-0"
                >{{ r.unreadCount > 99 ? '99+' : r.unreadCount }}</span>
              </div>
            </div>
          </button>
        </div>
      </aside>

      <section class="lg:col-span-8 bg-white rounded-2xl shadow-card overflow-hidden flex flex-col h-[75dvh] lg:h-[calc(100dvh-11rem)]">
        <template v-if="activeRoom">
          <header class="px-4 lg:px-6 py-3.5 border-b border-zinc-100 flex items-center justify-between gap-3 shrink-0">
            <div class="min-w-0">
              <h2 class="text-sm font-semibold tracking-tight text-zinc-900 truncate">{{ activeRoom.title }}</h2>
              <p class="text-xs text-zinc-500 truncate mt-0.5">
                <template v-if="activeRoom.type === 'GROUP'">
                  {{ activeRoom.members.length }} {{ plural(activeRoom.members.length, ['участник', 'участника', 'участников']) }} · {{ activeRoom.members.map(m => m.name).join(', ') }}
                </template>
                <template v-else>Личный диалог</template>
              </p>
            </div>
            <UButton
              v-if="activeRoom.type === 'GROUP'"
              color="white"
              size="xs"
              class="rounded-full shrink-0"
              @click="openEditGroup"
            >Настройки группы</UButton>
          </header>

          <div ref="feedEl" class="flex-1 overflow-y-auto overscroll-contain [scrollbar-width:thin]">
            <div v-if="messageError && activeRoomId" class="p-2 text-xs text-red-700" role="alert">
              {{ messageError }} <UButton variant="link" size="xs" @click="selectRoom(activeRoomId)">Повторить</UButton>
            </div>
            <div v-if="messagesLoading" class="p-6 text-xs text-zinc-400">Загрузка сообщений…</div>
            <div v-else-if="!messages.length" class="p-8 text-center text-sm text-zinc-400">
              Напишите первое сообщение или вставьте ссылку на комментарий из карточки клиента или задачи
            </div>
            <div v-if="nextOlder || historyCursor" class="flex gap-2 p-3">
              <UButton v-if="nextOlder" color="white" size="xs" @click="selectRoom(activeRoomId, false, nextOlder)">Более ранние</UButton>
              <UButton v-if="historyCursor" color="white" size="xs" @click="selectRoom(activeRoomId, false, null)">К последним</UButton>
            </div>
            <ul v-if="!messagesLoading && messages.length" class="space-y-2 p-3">
              <CommonFeedMessage
                v-for="m in messages"
                :key="m.id"
                :c="m" :chat-side="m.mine ? 'right' : 'left'"
                :highlighted="highlightedCommentId === m.id"
                :can-remove="m.canRemove" @remove="removeMessage"
              />
            </ul>
          </div>

          <div v-if="unsent?.roomId === activeRoomId" role="alert" class="flex items-center gap-2 px-4 py-2 text-sm text-red-700">
            Сообщение не отправлено
            <UButton color="white" size="xs" :loading="sending" @click="sendChatMessage(unsent.draft)">Повторить</UButton>
          </div>
          <CommonRichComposer
            :can-write="!sending && unsent?.roomId !== activeRoomId"
            :show-report-toggle="false"
            :show-time="false"
            :submit-on-enter="true"
            placeholder="Написать сообщение… Скриншот через ⌘V / Ctrl+V"
            @send="sendChatMessage"
          />
        </template>

        <div v-else class="flex-1 flex flex-col items-center justify-center p-8 text-center">
          <p class="text-sm font-medium text-zinc-700">Выберите чат слева или создайте новый</p>
          <p class="text-xs text-zinc-400 mt-1">Здесь можно обсуждать задачи, делиться файлами и ссылками на комментарии клиентов.</p>
        </div>
      </section>
    </div>

    <UiSheet v-model="dmOpen" title="Новый личный чат" subtitle="Выберите сотрудника компании" size="md">
      <div class="space-y-3">
        <UInput v-model="dmSearch" type="search" placeholder="Поиск сотрудника…" icon="i-heroicons-magnifying-glass-20-solid" />
        <p v-if="!filteredDmPeers.length" class="text-xs text-zinc-500 py-4 text-center">Подходящие сотрудники не найдены</p>
        <ul v-else class="divide-y divide-zinc-100 border border-zinc-200 rounded-2xl overflow-hidden">
          <li v-for="p in filteredDmPeers" :key="p.id">
            <button type="button" class="w-full px-4 py-3 flex items-center gap-3 hover:bg-zinc-50 transition text-left" @click="openDirect(p.id)">
              <span class="w-9 h-9 rounded-full bg-zinc-900 text-white text-xs font-semibold flex items-center justify-center shrink-0">{{ initialsOf(p.name) }}</span>
              <div class="min-w-0 flex-1">
                <div class="text-sm font-medium text-zinc-900 truncate">{{ p.name }}</div>
                <div class="text-xs text-zinc-500">{{ p.role }}</div>
              </div>
              <span class="text-xs font-medium text-accent">Открыть</span>
            </button>
          </li>
        </ul>
      </div>
    </UiSheet>

    <UiSheet
      v-model="groupCreateOpen"
      title="Создать групповой чат"
      subtitle="Обсуждение проекта или направления с коллегами"
      :submit="groupSaving ? 'Создание…' : 'Создать группу'"
      :submit-allowed="!groupSaving"
      manual
      @submit="createGroup"
    >
      <UiField label="Название группы" req>
        <UInput v-model="groupTitle" required placeholder="Например, SEO-команда «Альфа»" />
      </UiField>
      <div class="space-y-2">
        <label class="block text-xs font-medium text-zinc-500">Участники</label>
        <div class="max-h-60 overflow-y-auto rounded-2xl border border-zinc-200 divide-y divide-zinc-100">
          <label v-for="p in peers" :key="p.id" class="flex items-center gap-3 px-3.5 py-2.5 text-sm cursor-pointer hover:bg-zinc-50">
            <input type="checkbox" :checked="groupMembers.includes(p.id)" class="w-4 h-4 rounded border-zinc-300 text-accent focus:ring-accent accent-accent" @change="toggleGroupMember(p.id)">
            <span class="font-medium text-zinc-800">{{ p.name }}</span>
          </label>
        </div>
      </div>
    </UiSheet>

    <UiSheet
      v-model="groupEditOpen"
      title="Настройки группы"
      subtitle="Название и состав участников"
      :submit="groupSaving ? 'Сохранение…' : 'Сохранить'"
      :submit-allowed="!groupSaving"
      manual
      @submit="updateGroup"
    >
      <UiField label="Название группы" req>
        <UInput v-model="groupTitle" required />
      </UiField>
      <div class="space-y-2">
        <label class="block text-xs font-medium text-zinc-500">Участники</label>
        <div class="max-h-60 overflow-y-auto rounded-2xl border border-zinc-200 divide-y divide-zinc-100">
          <label v-for="p in peers" :key="p.id" class="flex items-center gap-3 px-3.5 py-2.5 text-sm cursor-pointer hover:bg-zinc-50">
            <input type="checkbox" :checked="groupMembers.includes(p.id)" class="w-4 h-4 rounded border-zinc-300 text-accent focus:ring-accent accent-accent" @change="toggleGroupMember(p.id)">
            <span class="font-medium text-zinc-800">{{ p.name }}</span>
          </label>
        </div>
      </div>
    </UiSheet>
  </div>
</template>
