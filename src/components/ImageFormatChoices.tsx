import { ChoiceCards } from '@/components/ui/choice-cards'
import { useWorkspaceTranslator } from '@/i18n/useWorkspaceTranslator'

export function ImageFormatChoices({
  legend,
  value,
  disabled,
  onChange,
}: {
  legend: string
  value: string
  disabled: boolean
  onChange: (value: string) => void
}) {
  const t = useWorkspaceTranslator()
  return (
    <ChoiceCards
      legend={legend}
      name="format"
      value={value}
      disabled={disabled}
      onChange={onChange}
      options={[
        {
          value: 'webp',
          label: t('imagesConvertWebPRecommended'),
          description: t('imagesConvertWebPDescription'),
        },
        {
          value: 'png',
          label: t('imagesConvertPNGLossless'),
          description: t('imagesConvertPNGDescription'),
        },
        {
          value: 'jpg',
          label: t('imagesConvertJPGCompressed'),
          description: t('imagesConvertJPGDescription'),
        },
      ]}
    />
  )
}
