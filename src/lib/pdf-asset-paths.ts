const builtAssetBase: unknown = import.meta.env.TOOLBOX_PDF_ASSETS

export const pdfAssetsBase =
  typeof builtAssetBase === 'string' ? builtAssetBase : '/pdf-engines/'
