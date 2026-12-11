// Единый загрузчик файлов на POST /api/files/upload с проверкой лимитов размера и форматов.

export interface UploadedFilePayload {
  id: string
  url: string
  originalName: string
  mimeType: string
  size: number
}

export interface FileUploadOptions {
  /** Максимальный размер одного файла в МБ (по умолчанию 20 МБ, как на сервере). */
  maxMb?: number
  /** Необязательный список допустимых расширений или MIME-шаблонов (например, `.png,.jpg,image/*`). */
  accept?: string
}

function matchesAccept(file: File, accept?: string): boolean {
  if (!accept?.trim()) return true
  const tokens = accept.split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
  if (!tokens.length) return true
  const name = file.name.toLowerCase()
  const mime = (file.mimetypeCompatible || file.type || '').toLowerCase()
  return tokens.some((token) => {
    if (token.startsWith('.')) return name.endsWith(token)
    if (token.endsWith('/*')) return mime.startsWith(token.slice(0, -1))
    return mime === token
  })
}

declare global {
  interface File {
    mimetypeCompatible?: string
  }
}

export function useFileUpload(defaultOptions: FileUploadOptions = {}) {
  const notify = useNotify()
  const uploadingCount = ref(0)
  const isUploading = computed(() => uploadingCount.value > 0)

  function validateFile(file: File, options?: FileUploadOptions): boolean {
    const maxMb = options?.maxMb ?? defaultOptions.maxMb ?? 20
    if (file.size > maxMb * 1024 * 1024) {
      notify(`Файл слишком большой: «${file.name}» больше ${maxMb} МБ`, 'error')
      return false
    }
    const accept = options?.accept ?? defaultOptions.accept
    if (!matchesAccept(file, accept)) {
      notify(`Неподдерживаемый формат файла: «${file.name}»`, 'error')
      return false
    }
    return true
  }

  async function uploadFile(file: File, options?: FileUploadOptions & { fileName?: string }): Promise<UploadedFilePayload | null> {
    if (!validateFile(file, options)) return null
    uploadingCount.value += 1
    try {
      const fd = new FormData()
      fd.append('file', file, options?.fileName || file.name)
      return await crmFetch<UploadedFilePayload>('/api/files/upload', {
        method: 'POST',
        credentials: 'include',
        body: fd
      })
    } catch (error) {
      notify(apiErrorMessage(error), 'error')
      return null
    } finally {
      uploadingCount.value -= 1
    }
  }

  return { isUploading, uploadingCount, validateFile, uploadFile }
}
