<script setup lang="ts">
import TimeLedger, { type DraftTime, type TimeEntry } from './TimeLedger.vue'
import ExpenseEditor, { type DraftExpense, type ExpenseEntry } from './ExpenseEditor.vue'
import { fmtH } from '~/types/task'
import { expenseCategories, expenseSources } from '~/types/tasks'

const props = defineProps<{ taskId: string; projectId?: string; busy?: boolean }>()
const emit = defineEmits<{ changed: []; cancel: [] }>()
const timeEditor = ref<InstanceType<typeof TimeLedger> | null>(null)
const expenseEditor = ref<InstanceType<typeof ExpenseEditor> | null>(null)
const timeEntries = ref<DraftTime[]>([])
const expenses = ref<DraftExpense[]>([])

function addTime() {
  if (timeEntries.value.length < 20) timeEditor.value?.openDraft(timeEntries.value.length)
}
function addExpense() {
  if (expenses.value.length < 20) expenseEditor.value?.openDraft(expenses.value.length)
}
function editTime(index: number, entry: DraftTime) { timeEntries.value[index] = entry }
function editExpense(index: number, entry: DraftExpense) { expenses.value[index] = entry }
function clear() { timeEntries.value = []; expenses.value = [] }
function payload() {
  return {
    timeEntries: timeEntries.value,
    expenses: expenses.value.map(({ attachment, ...entry }) => ({ ...entry, attachmentUrl: attachment?.url }))
  }
}
watch(() => props.taskId, clear)
defineExpose({
  addTime, addExpense, clear, payload,
  openTime: (entry?: TimeEntry, voided?: boolean, commentId?: string) => timeEditor.value?.open(entry, voided, commentId),
  openExpense: (entry?: ExpenseEntry, voided?: boolean, commentId?: string) => expenseEditor.value?.open(entry, voided, commentId)
})
</script>

<template>
  <div v-if="timeEntries.length || expenses.length" class="mt-2 rounded-xl border border-zinc-200 px-3 py-2">
    <div class="flex items-center justify-between gap-2">
      <p class="text-xs font-medium">К черновику комментария</p>
      <UButton size="xs" variant="link" color="gray" :disabled="busy" @click="clear(); emit('cancel')">Отменить черновик</UButton>
    </div>
    <ul class="divide-y divide-zinc-100 text-xs">
      <li v-for="(entry, index) in timeEntries" :key="'time-' + index" class="flex flex-wrap items-center gap-2 py-1">
        <span class="grow break-words">Затрачено {{ fmtH(entry.hours) }}<template v-if="entry.comment"> · {{ entry.comment }}</template></span>
        <UButton size="xs" variant="link" color="gray" :disabled="busy" @click="timeEditor?.openDraft(index, entry)">Изменить</UButton>
        <UButton size="xs" variant="link" color="gray" :disabled="busy" @click="timeEntries.splice(index, 1)">Убрать</UButton>
      </li>
      <li v-for="(entry, index) in expenses" :key="'expense-' + index" class="flex flex-wrap items-center gap-2 py-1">
        <span class="grow break-words">Расход {{ Number(entry.amount).toLocaleString('ru-RU') }} ₽ · {{ entry.description }} · {{ expenseCategories[entry.category] }} · {{ expenseSources[entry.source] }}</span>
        <UButton size="xs" variant="link" color="gray" :disabled="busy" @click="expenseEditor?.openDraft(index, entry)">Изменить</UButton>
        <UButton size="xs" variant="link" color="gray" :disabled="busy" @click="expenses.splice(index, 1)">Убрать</UButton>
      </li>
    </ul>
  </div>
  <TimeLedger ref="timeEditor" :task-id="taskId" @draft="editTime" @changed="emit('changed')" />
  <ExpenseEditor v-if="projectId" ref="expenseEditor" :project-id="projectId" :task-id="taskId" @draft="editExpense" @changed="emit('changed')" />
</template>
