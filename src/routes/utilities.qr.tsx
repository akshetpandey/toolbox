import { reportToolError } from '@/lib/reportToolError'
import { WorkspaceAction, Preview } from '@/components/WorkspaceSlots'
import { renderMessage, message } from '@/i18n/messages'
import type { MessageText } from '@/i18n/messages'
import { messageFromError } from '@/i18n/MessageError'
import { useWorkspaceTranslator as useTranslator } from '@/i18n/useWorkspaceTranslator'
import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { ResultCard, useToolResult } from '@/components/ResultCard'
import { Card, CardContent } from '@/components/ui/card'
import { Input, Label } from '@/components/ui'
import { useFileOperation } from '@/contexts/FileOperation'
import { useProcessing } from '@/contexts/ProcessingContext'
import {
  invalidateWorkspaceState,
  useWorkspaceState,
} from '@/hooks/useWorkspaceState'
import { generateQRCode, qrPayload, type QRSettings } from '@/lib/qr'
import { downloadBlob } from '@/lib/shared'

export const Route = createFileRoute('/utilities/qr')({ component: QRCodePage })

const defaults: QRSettings = {
  type: 'url',
  content: '',
  ssid: '',
  password: '',
  security: 'WPA',
  hidden: false,
  format: 'png',
  errorCorrectionLevel: 'M',
  showCaption: false,
}

function QRCodePage() {
  const t = useTranslator()
  const [settings, setSettings] = useWorkspaceState('qr.settings', defaults)
  const [error, setError] = useState<MessageText>('')
  const [preview, setPreview] = useState<{ blob: Blob; url: string } | null>(
    null,
  )
  const { isProcessing } = useProcessing()
  const begin = useFileOperation(undefined)
  const { result, setResult } = useToolResult(JSON.stringify(settings), 'qr')
  // Check the content as people type so mistakes show before downloading.
  let problem: MessageText = ''
  try {
    qrPayload(settings)
  } catch (cause) {
    problem = messageFromError(cause, message('utilitiesQrTheQRCodeCouldNotBe'))
  }
  const started =
    settings.type === 'wifi'
      ? Boolean(settings.ssid || settings.password)
      : Boolean(settings.content.trim())
  // A live preview updates shortly after each change.
  const invalid = Boolean(problem)
  useEffect(() => {
    if (invalid) {
      setPreview(null)
      return
    }
    setPreview(null)
    let url = ''
    let cancelled = false
    const timer = window.setTimeout(() => {
      void generateQRCode({ ...settings, format: 'svg' }).then(
        (blob) => {
          if (cancelled) return
          url = URL.createObjectURL(blob)
          setPreview({ blob, url })
        },
        () => {
          if (!cancelled) setPreview(null)
        },
      )
    }, 200)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      if (url) URL.revokeObjectURL(url)
    }
  }, [settings, invalid])

  function change(update: Partial<QRSettings>) {
    setError('')
    setSettings((previous) => ({ ...previous, ...update }))
  }

  async function generate() {
    if (isProcessing) return
    const operation = begin()
    setError('')
    setResult(null)
    try {
      const blob = await generateQRCode(settings)
      if (!operation.isCurrent()) return
      const filename = `qr-code.${settings.format}`
      setResult({
        blob,
        filename,
        details: [message('utilitiesQrStaticQRCodeScanTo')],
      })
      downloadBlob(blob, filename)
    } catch (cause) {
      if (operation.isCurrent()) {
        reportToolError(cause)
        setError(
          messageFromError(cause, message('utilitiesQrTheQRCodeCouldNotBe')),
        )
      }
    } finally {
      operation.finish()
    }
  }

  return (
    <>
      <Card>
        <CardContent className="p-4 sm:p-6">
          <fieldset disabled={isProcessing} className="min-w-0 space-y-4">
            <legend className="sr-only">{t('utilitiesQrCreateAQRCode')}</legend>
            <div className="space-y-2">
              <Label htmlFor="qr-type">{t('utilitiesQrCodeType')}</Label>
              <select
                id="qr-type"
                className="select-field w-full"
                value={settings.type}
                onChange={(event) =>
                  change({
                    type: event.target.value as QRSettings['type'],
                    showCaption: false,
                  })
                }
              >
                <option value="url">{t('utilitiesQrWebsiteAddress')}</option>
                <option value="text">{t('utilitiesQrText')}</option>
                <option value="wifi">{t('utilitiesQrWiFiNetwork')}</option>
              </select>
            </div>
            {settings.type === 'wifi' ? (
              <>
                <div className="space-y-2">
                  <Label htmlFor="qr-ssid">
                    {t('utilitiesQrNetworkNameSSID')}
                  </Label>
                  <Input
                    id="qr-ssid"
                    autoComplete="off"
                    value={settings.ssid}
                    maxLength={128}
                    onChange={(event) => change({ ssid: event.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="qr-security">
                    {t('utilitiesQrWiFiSecurity')}
                  </Label>
                  <select
                    id="qr-security"
                    className="select-field w-full"
                    value={settings.security}
                    onChange={(event) =>
                      change({
                        security: event.target.value as QRSettings['security'],
                        showCaption: false,
                      })
                    }
                  >
                    <option value="WPA">
                      {t('utilitiesQrWPAWPA2WPA3Personal')}
                    </option>
                    <option value="WEP">WEP</option>
                    <option value="nopass">{t('utilitiesQrNoPassword')}</option>
                  </select>
                </div>
                {settings.security !== 'nopass' && (
                  <div className="space-y-2">
                    <Label htmlFor="qr-password">
                      {t('utilitiesQrNetworkPassword')}
                    </Label>
                    <Input
                      id="qr-password"
                      type="password"
                      autoComplete="off"
                      value={settings.password}
                      maxLength={256}
                      onChange={(event) =>
                        change({ password: event.target.value })
                      }
                    />
                  </div>
                )}
                <label className="flex min-h-11 items-center gap-3 text-sm">
                  <input
                    type="checkbox"
                    checked={settings.hidden}
                    onChange={(event) =>
                      change({ hidden: event.target.checked })
                    }
                  />
                  {t('utilitiesQrHiddenNetwork')}
                </label>
                <p className="text-sm text-muted-foreground">
                  {t('utilitiesQrAnyoneWhoScansThisCodeCan')}
                </p>
              </>
            ) : (
              <div className="space-y-2">
                <Label htmlFor="qr-content">
                  {settings.type === 'url'
                    ? t('utilitiesQrWebsiteAddress')
                    : t('utilitiesQrTextToEncode')}
                </Label>
                <textarea
                  id="qr-content"
                  rows={4}
                  maxLength={2500}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={
                    settings.type === 'url'
                      ? 'https://example.com'
                      : t('utilitiesQrEnterYourText')
                  }
                  className="w-full rounded-lg border border-input bg-card p-3 text-base shadow-card"
                  value={settings.content}
                  onChange={(event) => change({ content: event.target.value })}
                />
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="qr-format">
                {t('utilitiesQrDownloadFormat')}
              </Label>
              <select
                id="qr-format"
                className="select-field w-full"
                value={settings.format}
                onChange={(event) =>
                  change({ format: event.target.value as QRSettings['format'] })
                }
              >
                <option value="png">
                  {settings.showCaption ? 'PNG' : t('utilitiesQrPNG10241024')}
                </option>
                <option value="svg">
                  {t('utilitiesQrSVGScalableForPrinting')}
                </option>
              </select>
            </div>
            <details className="space-y-3">
              <summary className="text-sm font-medium">
                {t('videosConvertAdvancedSettings')}
              </summary>
              <div className="space-y-2">
                <Label htmlFor="qr-correction">{t('qrCorrection')}</Label>
                <select
                  id="qr-correction"
                  className="select-field w-full"
                  value={settings.errorCorrectionLevel}
                  onChange={(event) =>
                    change({
                      errorCorrectionLevel: event.target
                        .value as QRSettings['errorCorrectionLevel'],
                    })
                  }
                >
                  <option value="L">L (7%)</option>
                  <option value="M">M (15%)</option>
                  <option value="Q">Q (25%)</option>
                  <option value="H">H (30%)</option>
                </select>
                <p className="text-sm text-muted-foreground">
                  {t('qrCorrectionHelp')}
                </p>
              </div>
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input
                  type="checkbox"
                  checked={settings.showCaption}
                  onChange={(e) => change({ showCaption: e.target.checked })}
                />
                {t(
                  settings.type !== 'wifi'
                    ? 'qrCaption'
                    : settings.security === 'nopass'
                      ? 'qrSsidCaption'
                      : 'qrWifiCaption',
                )}
              </label>
            </details>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {renderMessage(t, error)}
              </p>
            )}
            <WorkspaceAction
              className="w-full sm:w-auto"
              disabled={isProcessing}
              onClick={() => void generate()}
            >
              {t('utilitiesQrGenerateAndDownloadQRCode')}
            </WorkspaceAction>
          </fieldset>
          <Preview>
            <div className="flex min-w-0 justify-center">
              {preview ? (
                <img
                  src={preview.url}
                  alt={t('utilitiesQrGeneratedQRCode')}
                  className="h-auto w-full max-w-56 rounded-md bg-white shadow-card"
                />
              ) : (
                <div className="flex aspect-square w-full max-w-56 items-center justify-center rounded-md border-2 border-dashed border-border p-6">
                  <p className="text-center text-sm text-muted-foreground">
                    {started && problem
                      ? renderMessage(t, problem)
                      : t('utilitiesQrYourQRCodePreviewWillAppear')}
                  </p>
                </div>
              )}
            </div>
          </Preview>
        </CardContent>
      </Card>
      <ResultCard
        result={result}
        disabled={isProcessing}
        onReset={() => {
          invalidateWorkspaceState(['qr.', 'result.qr'])
          setError('')
        }}
      />
    </>
  )
}
