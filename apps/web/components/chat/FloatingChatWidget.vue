<script setup lang="ts">
// Плавающий виджет командного чата (Apple Sheet стиль) в правом нижнем углу.
// Поддерживает список диалогов/групп, быстрое создание 1-на-1 и групповых чатов,
// переписку через единые CommonFeedMessage + CommonRichComposer и разворот в /chat.
import { fmtChatMsgTime, type ChatPeer, type ChatFeedMessage, type ChatRoomRow } from '~/composables/useChat'
import { isChatPath } from '~/composables/useChatWidget'
import { initialsOf, type CommentDraft } from '~/types/task'

const route = useRoute()
const notify = useNotify()
const { isOpen, activeRoomId, openWidget, closeWidget, rememberReturnPath } = useChatWidget()
const {
  fetchUnreadCount,
  fetchPeers,
  fetchRooms,
  openDirectRoom,
  createGroupRoom,
  fetchRoomMessages,
  sendRoomMessage,
  removeRoomMessage,
  notifyChatRefresh
} = useChat()

const isChatRoute = computed(() => isChatPath(route.path))
const panelOpen = computed(() => isOpen.value && !isChatRoute.value)

type WidgetScreen = 'list' | 'room' | 'dm' | 'group'
const screen = ref<WidgetScreen>('list')
const unreadCount = ref(0)
const rooms = ref<ChatRoomRow[]>([])
const peers = ref<ChatPeer[]>([])
const loadedRoomId = ref<string | null>(null)
const messages = ref<ChatFeedMessage[]>([])
const unsent = shallowRef<{ roomId: string; draft: CommentDraft } | null>(null)
const sending = ref(false)
const messageError = ref('')
const { confirm } = useConfirm()
const loadingRooms = ref(false)
const loadingMessages = ref(false)
const search = ref('')
const groupTitle = ref('')
const groupMembers = ref<string[]>([])
const groupSaving = ref(false)
const feedEl = ref<HTMLElement | null>(null)

let unreadTimer: ReturnType<typeof setInterval> | null = null
let activeTimer: ReturnType<typeof setInterval> | null = null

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

const filteredPeers = computed(() => {
  const q = search.value.trim().toLowerCase()
  return q ? peers.value.filter(p => p.name.toLowerCase().includes(q)) : peers.value
})

function scrollToBottom() {
  nextTick(() => {
    const apply = () => { if (feedEl.value) feedEl.value.scrollTop = feedEl.value.scrollHeight }
    apply()
    requestAnimationFrame(apply)
  })
}

async function refreshUnread() {
  if (isChatRoute.value) return
  try {
    unreadCount.value = await fetchUnreadCount()
  } catch { /* фоновый поллинг */ }
}

async function refreshRooms(silent = false) {
  if (!silent && !rooms.value.length) loadingRooms.value = true
  try {
    rooms.value = await fetchRooms()
  } catch (err) {
    if (!silent) notify(apiErrorMessage(err), 'error')
  } finally {
    loadingRooms.value = false
  }
}

async function ensurePeers() {
  if (peers.value.length) return
  try {
    peers.value = await fetchPeers()
  } catch { /* ignore */ }
}

async function enterRoom(roomId: string, silent = false) {
  if (!roomId) return
  const roomChanged = loadedRoomId.value !== roomId || screen.value !== 'room'
  if (loadedRoomId.value !== roomId) {
    messages.value = []
    messageError.value = ''
  }
  activeRoomId.value = roomId
  screen.value = 'room'
  if (!silent && roomChanged) loadingMessages.value = true
  try {
    const prevLast = messages.value[messages.value.length - 1]?.id
    const wasNearBottom = !feedEl.value
      || (feedEl.value.scrollHeight - feedEl.value.scrollTop - feedEl.value.clientHeight) < 80
    const res = await fetchRoomMessages(roomId)
    if (activeRoomId.value !== roomId || screen.value !== 'room') return
    messageError.value = ''
    const idx = rooms.value.findIndex(r => r.id === roomId)
    if (idx >= 0) rooms.value[idx] = res.room
    messages.value = res.messages
    loadedRoomId.value = roomId
    const nextLast = res.messages[res.messages.length - 1]?.id
    if (!silent || roomChanged || (nextLast !== prevLast && wasNearBottom)) {
      scrollToBottom()
    }
    notifyChatRefresh()
    await refreshUnread()
  } catch (err) {
    if (activeRoomId.value === roomId) messageError.value = apiErrorMessage(err)
  } finally {
    loadingMessages.value = false
  }
}

async function startDirect(targetUserId: string) {
  try {
    const room = await openDirectRoom(targetUserId)
    if (!rooms.value.some(r => r.id === room.id)) rooms.value.unshift(room)
    search.value = ''
    await enterRoom(room.id)
  } catch (err) {
    notify(apiErrorMessage(err), 'error')
  }
}

function openCreateGroupScreen() {
  groupTitle.value = ''
  groupMembers.value = []
  screen.value = 'group'
  void ensurePeers()
}

function toggleGroupMember(uid: string) {
  groupMembers.value = groupMembers.value.includes(uid)
    ? groupMembers.value.filter(id => id !== uid)
    : [...groupMembers.value, uid]
}

async function submitGroup() {
  const title = groupTitle.value.trim()
  if (!title) return notify('Укажите название группы', 'error')
  if (!groupMembers.value.length) return notify('Выберите хотя бы одного участника', 'error')
  groupSaving.value = true
  try {
    const created = await createGroupRoom(title, groupMembers.value)
    rooms.value.unshift(created)
    await enterRoom(created.id)
    notify('Группа создана', 'success')
  } catch (err) {
    notify(apiErrorMessage(err), 'error')
  } finally {
    groupSaving.value = false
  }
}

async function removeMessage(id: string) {
  if (!activeRoomId.value || !await confirm({ title: 'Удалить своё сообщение?', ok: 'Удалить', toast: false })) return
  try {
    const roomId = activeRoomId.value
    if (!roomId) return
    await removeRoomMessage(roomId, id)
    messages.value = (await fetchRoomMessages(roomId)).messages
    await refreshRooms(true)
    notifyChatRefresh()
  } catch (error) { notify(apiErrorMessage(error), 'error') }
}

async function sendMessage(d: CommentDraft) {
  const roomId = activeRoomId.value
  if (!roomId || sending.value) return
  sending.value = true
  try {
    const msg = await sendRoomMessage(roomId, d)
    if (unsent.value?.draft === d) unsent.value = null
    if (!msg) return
    if (activeRoomId.value === roomId) {
      if (!messages.value.some(row => row.id === msg.id)) messages.value.push(msg)
      scrollToBottom()
    }
    await refreshRooms(true)
    notifyChatRefresh()
  } catch (err) {
    unsent.value = { roomId, draft: d }
    notify(apiErrorMessage(err), 'error')
  } finally {
    sending.value = false
  }
}

function backToList() {
  screen.value = 'list'
  activeRoomId.value = null
}

async function expandFullscreen() {
  const roomToOpen = screen.value === 'room' && activeRoomId.value ? activeRoomId.value : null
  activeRoomId.value = roomToOpen
  rememberReturnPath(route.fullPath)
  closeWidget()
  const target = roomToOpen
    ? `/chat?room=${encodeURIComponent(roomToOpen)}`
    : '/chat'
  await navigateTo(target)
}

function toggleWidget() {
  if (isOpen.value) {
    closeWidget()
  } else {
    openWidget(activeRoomId.value)
  }
}

function stopActivePoll() {
  if (activeTimer) {
    clearInterval(activeTimer)
    activeTimer = null
  }
}

function startActivePoll() {
  stopActivePoll()
  screen.value = activeRoomId.value ? 'room' : 'list'
  void Promise.all([refreshRooms(), ensurePeers()])
  if (activeRoomId.value) {
    void enterRoom(activeRoomId.value)
  }
  activeTimer = setInterval(() => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
    void refreshRooms(true)
    if (screen.value === 'room' && activeRoomId.value) {
      void enterRoom(activeRoomId.value, true)
    }
  }, 3000)
}

watch(panelOpen, (nowOpen) => {
  if (!nowOpen) {
    stopActivePoll()
    return
  }
  startActivePoll()
})

watch(isChatRoute, (onChat) => {
  if (onChat) closeWidget()
})

function onChatRefreshEvent() {
  void refreshUnread()
}

onMounted(() => {
  void refreshUnread()
  if (panelOpen.value) startActivePoll()
  unreadTimer = setInterval(refreshUnread, 5000)
  window.addEventListener('chat:refresh', onChatRefreshEvent)
  window.addEventListener('focus', onChatRefreshEvent)
})

onBeforeUnmount(() => {
  if (unreadTimer) clearInterval(unreadTimer)
  stopActivePoll()
  window.removeEventListener('chat:refresh', onChatRefreshEvent)
  window.removeEventListener('focus', onChatRefreshEvent)
})
</script>

<template>
  <div v-if="!isChatRoute">
    <!-- Плавающая кнопка вызова чата -->
    <button
      type="button"
      :aria-expanded="isOpen"
      aria-label="Открыть чат команды"
      title="Чат команды"
      class="fixed bottom-20 lg:bottom-5 right-4 lg:right-5 z-40 h-12 w-12 rounded-full bg-zinc-900 text-white shadow-pop hover:scale-105 active:scale-95 transition flex items-center justify-center"
      @click="toggleWidget"
    >
      <svg v-if="!isOpen" class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
      </svg>
      <svg v-else class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" />
      </svg>
      <span
        v-if="unreadCount > 0"
        class="absolute -top-1 -right-1 min-w-[20px] h-5 px-1.5 rounded-full bg-red-500 text-white text-[10px] font-semibold tabular-nums flex items-center justify-center ring-2 ring-white"
      >{{ unreadCount > 99 ? '99+' : unreadCount }}</span>
    </button>

    <!-- Выезжающее окно чата (Apple Sheet) -->
    <Transition
      enter-active-class="transition duration-200 ease-out"
      enter-from-class="opacity-0 translate-y-3 scale-95"
      enter-to-class="opacity-100 translate-y-0 scale-100"
      leave-active-class="transition duration-150 ease-in"
      leave-from-class="opacity-100 translate-y-0 scale-100"
      leave-to-class="opacity-0 translate-y-3 scale-95"
    >
      <section
        v-if="panelOpen"
        aria-label="Чат команды"
        class="fixed bottom-36 lg:bottom-20 left-3 right-3 sm:left-auto sm:right-5 z-50 w-auto sm:w-[420px] h-[560px] max-h-[calc(100dvh-10rem)] bg-white rounded-3xl shadow-pop border border-black/10 flex flex-col overflow-hidden"
      >
        <!-- Шапка виджета -->
        <header class="px-4 py-3 border-b border-zinc-100 bg-zinc-50/70 flex items-center justify-between gap-2 shrink-0">
          <div class="flex items-center gap-2 min-w-0">
            <button
              v-if="screen !== 'list'"
              type="button"
              class="inline-flex items-center gap-1 px-2 py-1 -ml-1.5 rounded-full text-xs font-medium text-zinc-600 hover:text-zinc-900 hover:bg-black/5 transition shrink-0"
              @click="backToList"
            >
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7" /></svg>
              Назад
            </button>
            <div class="min-w-0">
              <h3 class="text-sm font-semibold tracking-tight text-zinc-900 truncate">
                {{ screen === 'room' ? (activeRoom?.title || 'Диалог') : screen === 'dm' ? 'Новый диалог' : screen === 'group' ? 'Новая группа' : 'Чат команды' }}
              </h3>
              <p v-if="screen === 'room' && activeRoom" class="text-[11px] text-zinc-500 truncate">
                {{ activeRoom.type === 'GROUP' ? `${activeRoom.members.length} участников` : 'Личный диалог' }}
              </p>
            </div>
          </div>

          <div class="flex items-center gap-1 shrink-0">
            <template v-if="screen === 'list'">
              <button
                type="button"
                class="px-2 py-1 rounded-full text-[11px] font-medium text-zinc-700 hover:bg-black/5 transition"
                @click="screen = 'dm'; void ensurePeers()"
              >+ Диалог</button>
              <button
                type="button"
                class="px-2 py-1 rounded-full text-[11px] font-medium text-accent hover:bg-accent/10 transition"
                @click="openCreateGroupScreen"
              >+ Группа</button>
            </template>
            <button
              type="button"
              title="Открыть на весь экран"
              aria-label="Открыть на весь экран"
              class="w-7 h-7 rounded-full text-zinc-500 hover:text-zinc-900 hover:bg-black/5 flex items-center justify-center transition"
              @click="expandFullscreen"
            >
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 8V4h4M20 8V4h-4M4 16v4h4M20 16v4h-4" /></svg>
            </button>
            <button
              type="button"
              title="Закрыть"
              aria-label="Закрыть чат"
              class="w-7 h-7 rounded-full text-zinc-400 hover:text-zinc-900 hover:bg-black/5 flex items-center justify-center transition"
              @click="closeWidget"
            >
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" /></svg>
            </button>
          </div>
        </header>

        <!-- Экран 1: Список диалогов и групп -->
        <template v-if="screen === 'list'">
          <div class="p-3 border-b border-zinc-100 shrink-0">
            <UInput
              v-model="search"
              type="search"
              size="xs"
              placeholder="Поиск по чатам и коллегам"
              icon="i-heroicons-magnifying-glass-20-solid"
            />
          </div>
          <div class="flex-1 overflow-y-auto divide-y divide-zinc-100 [scrollbar-width:thin]">
            <div v-if="search.trim() && filteredPeers.length" class="p-2 bg-zinc-50/70">
              <div class="px-2 py-1 text-[10px] font-medium text-zinc-400 uppercase tracking-wider">Начать диалог</div>
              <button
                v-for="p in filteredPeers.slice(0, 4)"
                :key="`peer-${p.id}`"
                type="button"
                class="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left hover:bg-white transition"
                @click="startDirect(p.id)"
              >
                <span class="w-7 h-7 rounded-full bg-zinc-900 text-white text-[10px] font-semibold flex items-center justify-center shrink-0">{{ initialsOf(p.name) }}</span>
                <span class="min-w-0 flex-1 text-xs font-medium text-zinc-800 truncate">{{ p.name }}</span>
                <span class="text-[11px] text-accent shrink-0">Написать</span>
              </button>
            </div>

            <div v-if="loadingRooms" class="p-6 text-xs text-zinc-400 text-center">Загрузка чатов…</div>
            <div v-else-if="!filteredRooms.length" class="p-6 text-center space-y-1.5">
              <p class="text-sm text-zinc-500">Диалогов пока нет</p>
              <p class="text-xs text-zinc-400">Нажмите «+ Диалог» или «+ Группа» сверху.</p>
            </div>
            <button
              v-for="r in filteredRooms"
              :key="r.id"
              type="button"
              class="w-full px-3.5 py-3 flex items-start gap-3 text-left hover:bg-zinc-50 transition"
              @click="enterRoom(r.id)"
            >
              <span
                class="w-9 h-9 rounded-full text-[11px] font-semibold flex items-center justify-center shrink-0"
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
                  <span v-if="r.lastMessage" class="text-[10px] text-zinc-400 tabular-nums shrink-0">{{ fmtChatMsgTime(r.lastMessage.createdAt) }}</span>
                </div>
                <div class="flex items-center justify-between gap-2 mt-0.5">
                  <p class="text-xs text-zinc-500 truncate">
                    <template v-if="r.lastMessage">
                      <span v-if="r.type === 'GROUP'" class="text-zinc-700">{{ r.lastMessage.author }}: </span>{{ r.lastMessage.preview }}
                    </template>
                    <template v-else>Нет сообщений</template>
                  </p>
                  <span
                    v-if="r.unreadCount > 0"
                    class="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 rounded-full bg-accent text-white text-[10px] font-semibold tabular-nums shrink-0"
                  >{{ r.unreadCount > 99 ? '99+' : r.unreadCount }}</span>
                </div>
              </div>
            </button>
          </div>
        </template>

        <!-- Быстрый выбор сотрудника 1-на-1 -->
        <template v-else-if="screen === 'dm'">
          <div class="p-3 border-b border-zinc-100 shrink-0">
            <UInput v-model="search" type="search" size="xs" placeholder="Найти сотрудника…" icon="i-heroicons-magnifying-glass-20-solid" />
          </div>
          <div class="flex-1 overflow-y-auto divide-y divide-zinc-100">
            <p v-if="!filteredPeers.length" class="p-6 text-xs text-zinc-500 text-center">Сотрудники не найдены</p>
            <button
              v-for="p in filteredPeers"
              :key="p.id"
              type="button"
              class="w-full px-4 py-3 flex items-center gap-3 hover:bg-zinc-50 transition text-left"
              @click="startDirect(p.id)"
            >
              <span class="w-8 h-8 rounded-full bg-zinc-900 text-white text-[11px] font-semibold flex items-center justify-center shrink-0">{{ initialsOf(p.name) }}</span>
              <span class="min-w-0 flex-1">
                <span class="block text-sm font-medium text-zinc-900 truncate">{{ p.name }}</span>
                <span class="block text-[11px] text-zinc-500">{{ p.role }}</span>
              </span>
              <span class="text-xs font-medium text-accent">Открыть</span>
            </button>
          </div>
        </template>

        <!-- Быстрое создание группы -->
        <template v-else-if="screen === 'group'">
          <div class="flex-1 overflow-y-auto p-4 space-y-3">
            <UiField label="Название группы" req>
              <UInput v-model="groupTitle" size="sm" placeholder="Например, Проект «Альфа»" />
            </UiField>
            <div class="space-y-1.5">
              <label class="block text-xs font-medium text-zinc-500">Участники</label>
              <div class="rounded-2xl border border-zinc-200 divide-y divide-zinc-100 max-h-64 overflow-y-auto">
                <label v-for="p in peers" :key="p.id" class="flex items-center gap-2.5 px-3 py-2 text-sm cursor-pointer hover:bg-zinc-50">
                  <input type="checkbox" :checked="groupMembers.includes(p.id)" class="w-4 h-4 rounded border-zinc-300 text-accent focus:ring-accent accent-accent" @change="toggleGroupMember(p.id)">
                  <span class="text-zinc-800 truncate">{{ p.name }}</span>
                </label>
              </div>
            </div>
          </div>
          <div class="p-3 border-t border-zinc-100 bg-zinc-50 flex justify-end gap-2 shrink-0">
            <UButton color="white" size="xs" @click="screen = 'list'">Отмена</UButton>
            <UButton size="xs" :loading="groupSaving" :disabled="groupSaving" @click="submitGroup">Создать группу</UButton>
          </div>
        </template>

        <!-- Экран 2: Активная переписка -->
        <template v-else>
          <div ref="feedEl" class="flex-1 overflow-y-auto overscroll-contain [scrollbar-width:thin]">
            <div v-if="messageError && activeRoomId" class="p-2 text-xs text-red-700" role="alert">
              {{ messageError }} <UButton variant="link" size="xs" @click="enterRoom(activeRoomId)">Повторить</UButton>
            </div>
            <div v-if="loadingMessages" class="p-6 text-xs text-zinc-400">Загрузка сообщений…</div>
            <div v-else-if="!messages.length" class="p-6 text-center text-xs text-zinc-400">
              Напишите сообщение или прикрепите файл / ссылку на комментарий
            </div>
            <ul v-else class="space-y-2 p-3">
              <CommonFeedMessage v-for="m in messages" :key="m.id" :c="m" :chat-side="m.mine ? 'right' : 'left'" :can-remove="m.canRemove" @remove="removeMessage" />
            </ul>
          </div>

          <div v-if="unsent?.roomId === activeRoomId" class="flex items-center gap-2 px-4 py-2 text-xs text-red-700" role="alert">
            Сообщение не отправлено.
            <UButton color="white" size="xs" :disabled="sending" @click="sendMessage(unsent.draft)">Повторить</UButton>
          </div>
          <CommonRichComposer
            :can-write="Boolean(activeRoomId) && !sending && unsent?.roomId !== activeRoomId"
            :show-report-toggle="false"
            :show-time="false"
            :compact="true"
            :submit-on-enter="true"
            placeholder="Сообщение… ⌘V скриншот"
            @send="sendMessage"
          />
        </template>
      </section>
    </Transition>
  </div>
</template>
