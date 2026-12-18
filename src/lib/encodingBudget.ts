// Both encoders use the same budget. Actual output bytes decide whether the
// result fits, as codec rate control and container overhead vary.
export function encodingBudget(
  maxBytes: number,
  duration: number,
  hasAudio: boolean,
) {
  const totalKbps = ((maxBytes * 0.94 - 8192) * 8) / duration / 1000
  const audioKbps = hasAudio
    ? Math.min(128, Math.max(32, Math.floor(totalKbps / 5)))
    : 0
  return {
    audioKbps,
    videoKbps: Math.min(25_000, Math.floor(totalKbps - audioKbps)),
  }
}

export function maxVideoSide(videoKbps: number) {
  if (videoKbps < 150) return 320
  if (videoKbps < 400) return 640
  return videoKbps < 900 ? 960 : 1920
}
