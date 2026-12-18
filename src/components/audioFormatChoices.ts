import type { Translator } from '@/i18n/messages'

export function audioFormatChoices<T extends 'aac' | 'm4a'>(
  t: Translator,
  compact: T,
) {
  return [
    {
      value: 'mp3' as const,
      label: 'MP3',
      description: t('mediaMp3Description'),
    },
    {
      value: compact,
      label: compact.toUpperCase(),
      description: t(
        compact === 'aac' ? 'mediaAacDescription' : 'mediaM4aDescription',
      ),
    },
    {
      value: 'wav' as const,
      label: 'WAV',
      description: t('mediaWavDescription'),
    },
  ]
}
