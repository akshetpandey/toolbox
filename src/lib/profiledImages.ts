import { ImageMagickProcessor } from './imagemagick'
import { hasProfile, runProfile, type EngineJobs } from './engineProfile'

export function createImageProcessor() {
  const stock = new ImageMagickProcessor()
  if (!hasProfile('magick') && !hasProfile('png')) return stock
  // Only these async methods use the isolated worker. Disposal stays with the
  // original instance, which also owns the dedicated PNG quantizer.
  function profile<M extends EngineJobs['magick']['input']['action']>(
    action: M,
  ) {
    const method = stock[action].bind(stock) as (
      ...args: Parameters<ImageMagickProcessor[M]>
    ) => ReturnType<ImageMagickProcessor[M]>
    return (async (...args: Parameters<ImageMagickProcessor[M]>) => {
      const input = { action, args } as EngineJobs['magick']['input']
      if (
        input.action === 'compressImage' &&
        (input.args[0].type.includes('png') ||
          /\.png$/iu.test(input.args[0].name))
      ) {
        const [{ file }, { quality }] = input.args
        return (await runProfile('png', { file, quality })) ?? method(...args)
      }
      return (await runProfile('magick', input)) ?? method(...args)
    }) as ImageMagickProcessor[M]
  }
  return Object.assign(stock, {
    extractMetadata: profile('extractMetadata'),
    resizeImage: profile('resizeImage'),
    previewImage: profile('previewImage'),
    transformImage: profile('transformImage'),
    removeBackgroundColor: profile('removeBackgroundColor'),
    compressToSize: profile('compressToSize'),
    convertImage: profile('convertImage'),
    compressImage: profile('compressImage'),
  })
}
