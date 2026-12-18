import { useEffect, useState } from 'react'
import type { PDFPageProxy } from 'pdfjs-dist'
import { openBrowserPDF, renderPDFPage } from '@/lib/pdf-render'
import { canvasBlob } from '@/lib/pdf-edit'
import type { Box } from '@/lib/pdf-stamp'
import {
  readPDFForm,
  type PDFFormField,
  type PDFFieldValue,
} from '@/lib/pdf-editor'
import { useWorkspaceTranslator } from '@/i18n/useWorkspaceTranslator'
import { messageFromError } from '@/i18n/MessageError'
import { renderMessage, message, type MessageText } from '@/i18n/messages'
import type { Change, Edits } from './useDocument'

interface Widget extends Box {
  name: string
  option?: string
}
export interface PreviewPage {
  page: number
  url: string
  width: number
  height: number
  widgets: Widget[]
}
interface Annotation {
  fieldName?: string
  rect?: number[]
  radioButton?: boolean
  buttonValue?: string
  hidden?: boolean
}
async function widgets(page: PDFPageProxy) {
  const viewport = page.getViewport({ scale: 1 })
  const annotations = (await page.getAnnotations({
    intent: 'display',
  })) as Annotation[]
  const fields: Widget[] = []
  for (const {
    fieldName,
    rect,
    radioButton,
    buttonValue,
    hidden,
  } of annotations) {
    if (!fieldName || !rect || hidden) continue
    const [x, y] = viewport.convertToViewportPoint(rect[0], rect[1]) as number[]
    const [right, bottom] = viewport.convertToViewportPoint(
      rect[2],
      rect[3],
    ) as number[]
    fields.push({
      name: fieldName,
      option: radioButton ? buttonValue : undefined,
      x: Math.min(x, right) / viewport.width,
      y: Math.min(y, bottom) / viewport.height,
      width: Math.abs(x - right) / viewport.width,
      height: Math.abs(y - bottom) / viewport.height,
    })
  }
  return fields
}

export function usePreview(file: Blob, page: number, active: boolean) {
  const [preview, setPreview] = useState<PreviewPage>()
  const [error, setError] = useState<MessageText>('')
  useEffect(() => {
    if (!active) return
    const lifetime = new AbortController()
    const { signal } = lifetime
    let url: string | undefined
    setPreview(undefined)
    setError('')
    void (async () => {
      const pdf = await openBrowserPDF(file)
      try {
        signal.throwIfAborted()
        const source = await pdf.getPage(page)
        const fields = await widgets(source)
        const { canvas, width, height } = await renderPDFPage(
          source,
          2.5,
          signal,
          2600,
        )
        try {
          const blob = await canvasBlob(canvas, 'image/png')
          signal.throwIfAborted()
          url = URL.createObjectURL(blob)
          setPreview({ url, width, height, page, widgets: fields })
        } finally {
          canvas.width = 0
        }
      } finally {
        await pdf.loadingTask.destroy()
      }
    })().catch((cause: unknown) => {
      if (!signal.aborted)
        setError(
          messageFromError(cause, message('pdfsEditThePagePreviewCouldNotBe')),
        )
    })
    return () => {
      lifetime.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [file, page, active])
  return { preview: preview?.page === page ? preview : undefined, error }
}

export function useForm(file: File) {
  const [form, setForm] = useState<Awaited<ReturnType<typeof readPDFForm>>>()
  const [error, setError] = useState<MessageText>('')
  useEffect(() => {
    let current = true
    void readPDFForm(file).then(
      (data) => {
        if (current) setForm(data)
      },
      (cause: unknown) => {
        if (current)
          setError(
            messageFromError(cause, message('pdfsEditThisPDFCouldNotBeOpened')),
          )
      },
    )
    return () => {
      current = false
    }
  }, [file])
  return { form, error }
}

export const position = ({ x, y, width, height }: Box) => ({
  left: x * 100 + '%',
  top: y * 100 + '%',
  width: width * 100 + '%',
  height: height * 100 + '%',
})

interface FieldProps {
  field: PDFFormField
  edits: Edits
  change: Change
  widget?: Widget
  disabled?: boolean
}
function Field({ field, edits, change, widget, disabled }: FieldProps) {
  const t = useWorkspaceTranslator()
  const name = field.name
  const value = Object.hasOwn(edits.values, name)
    ? edits.values[name]
    : field.value
  const set = (next: PDFFieldValue) =>
    change({ values: { ...edits.values, [name]: next } }, 'form:' + name)
  const option = widget?.option
  const choice =
    option !== undefined && !field.options?.includes(option)
      ? (field.options?.[Number(option)] ?? option)
      : option
  const props = {
    disabled: disabled === true || field.readOnly,
    'aria-label': choice ? name + ' ' + choice : name,
    title: name,
    autoComplete: 'off',
  }
  if (field.type === 'checkbox')
    return (
      <input
        {...props}
        type="checkbox"
        checked={value === true}
        onChange={(e) => set(e.target.checked)}
      />
    )
  if (choice !== undefined)
    return (
      <input
        {...props}
        type="radio"
        checked={value === choice}
        onChange={() => set(choice)}
      />
    )
  if (field.type === 'text') {
    const text = {
      ...props,
      maxLength: field.maxLength,
      value: String(value),
      onChange: (
        e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
      ) => set(e.target.value),
    }
    return field.multiline ? (
      <textarea {...text} rows={3} />
    ) : (
      <input {...text} type={field.password ? 'password' : 'text'} />
    )
  }
  return (
    <select
      {...props}
      multiple={field.multiple}
      value={
        field.multiple
          ? Array.isArray(value)
            ? value
            : [String(value)]
          : Array.isArray(value)
            ? (value[0] ?? '')
            : String(value)
      }
      onChange={(e) =>
        set(
          field.multiple
            ? Array.from(e.target.selectedOptions, (o) => o.value)
            : e.target.value,
        )
      }
    >
      {!field.multiple && (
        <option value="">{t('pdfsEditChooseAnOption')}</option>
      )}
      {field.options?.map((option) => (
        <option key={option}>{option}</option>
      ))}
    </select>
  )
}
export function FormLayer({
  fields,
  preview,
  change,
  edits,
  editable,
}: {
  fields: PDFFormField[]
  preview: PreviewPage
  change: Change
  edits: Edits
  editable: boolean
}) {
  return preview.widgets.map((widget, i) => {
    const field = fields.find((f) => f.name === widget.name)
    if (!field || (!editable && !Object.hasOwn(edits.values, widget.name)))
      return null
    return (
      <div
        key={i}
        className="pdf-widget"
        style={{
          ...position(widget),
          fontSize:
            Math.min(
              2.5,
              ((widget.height * preview.height) / preview.width) * 70,
            ) + 'cqw',
        }}
      >
        <Field
          field={field}
          widget={widget}
          change={change}
          edits={edits}
          disabled={!editable}
        />
      </div>
    )
  })
}
export function FormPanel({
  data,
  edits,
  change,
  locked,
}: {
  data: ReturnType<typeof useForm>
  edits: Edits
  change: Change
  locked: boolean
}) {
  const t = useWorkspaceTranslator()
  const [open, setOpen] = useState(false)
  if (data.error) return <p role="alert">{renderMessage(t, data.error)}</p>
  if (!data.form) return <p role="status">{t('pdfsEditReadingFormFields')}</p>
  const { fields, unsupported } = data.form
  return (
    <>
      {!!unsupported && (
        <p>
          {t('pdfsEditOtherFormFieldsCannotBeEdited', { count: unsupported })}
        </p>
      )}
      {fields.length > 0 && (
        <>
          <details
            className="pdf-form"
            onToggle={(event) => setOpen(event.currentTarget.open)}
          >
            <summary className="cursor-pointer py-2 font-semibold">
              {t('pdfsEditFormFields')} ({fields.length})
            </summary>
            {open &&
              fields.map((field) => (
                <label key={field.name}>
                  {field.name} {field.readOnly && t('pdfsEditReadOnly')}
                  <Field field={field} edits={edits} change={change} />
                </label>
              ))}
          </details>
          <label className="flex items-start gap-2 text-xs">
            <input
              type="checkbox"
              disabled={!!unsupported || locked}
              checked={locked || edits.flatten}
              onChange={(e) => change({ flatten: e.target.checked })}
            />
            {t('pdfsEditFlattenFormFieldsInTheSaved')}
          </label>
        </>
      )}
    </>
  )
}
