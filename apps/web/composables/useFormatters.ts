// Единые форматтеры чисел, валют, дат и размеров файлов (Single Source of Truth).

export function fmtMoney(value: number | string | null | undefined, empty = '—', suffix = ' ₽'): string {
  if (value == null || value === '') return empty
  const num = Number(value)
  if (!Number.isFinite(num)) return empty
  return num.toLocaleString('ru-RU') + suffix
}

export function fmtNumber(value: number | string | null | undefined, empty = '—', suffix = ''): string {
  if (value == null || value === '') return empty
  const num = Number(value)
  if (!Number.isFinite(num)) return empty
  return num.toLocaleString('ru-RU') + suffix
}

export function fmtDate(iso: string | Date | null | undefined, empty = '—'): string {
  if (!iso) return empty
  const d = iso instanceof Date ? iso : new Date(iso)
  return Number.isNaN(d.getTime()) ? empty : d.toLocaleDateString('ru-RU')
}

export function fmtShortDate(iso: string | Date | null | undefined, empty = ''): string {
  if (!iso) return empty
  const d = iso instanceof Date ? iso : new Date(iso)
  if (Number.isNaN(d.getTime())) return empty
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`
}

export function fmtFileSize(bytes?: number | null): string {
  if (bytes == null) return ''
  return bytes >= 1048576
    ? (bytes / 1048576).toFixed(1).replace('.', ',') + ' МБ'
    : Math.max(1, Math.round(bytes / 1024)) + ' КБ'
}

export function useFormatters() {
  return { fmtMoney, fmtNumber, fmtDate, fmtShortDate, fmtFileSize }
}
