import type { OCRBox } from './ocr-layout'

/**
 * SumoOCR's detector returns a probability for each pixel inside a shrunken
 * text region. Flood fill each region and fit a rotated box along its principal
 * axis. Reuse the queue as the list of points, bounded by the detector input.
 */
export function detectBoxes(
  probabilities: Float32Array,
  width: number,
  height: number,
  scaleX: number,
  scaleY: number,
) {
  const boxes: OCRBox[] = []
  const queue = new Int32Array(width * height)
  const threshold = 0.3
  for (let start = 0; start < queue.length; start++) {
    if (probabilities[start] <= threshold) continue
    let count = 0
    let total = 0
    let sx = 0
    let sy = 0
    let sxx = 0
    let syy = 0
    let sxy = 0
    function visit(index: number) {
      const score = probabilities[index]
      if (score <= threshold) return
      probabilities[index] = 0
      total += score
      queue[count++] = index
    }
    visit(start)
    for (let head = 0; head < count; head++) {
      const i = queue[head]
      const x = i % width
      const y = Math.floor(i / width)
      sx += x
      sy += y
      sxx += x * x
      syy += y * y
      sxy += x * y
      if (x > 0) visit(i - 1)
      if (x < width - 1) visit(i + 1)
      if (y > 0) visit(i - width)
      if (y < height - 1) visit(i + width)
    }
    if (count < 9 || total / count < 0.4) continue
    const xx = sxx - (sx * sx) / count
    const yy = syy - (sy * sy) / count
    const xy = sxy - (sx * sy) / count
    // Short, nearly square regions don't provide a reliable text direction.
    const angle = xx > 2 * yy ? Math.atan2(2 * xy, xx - yy) / 2 : 0
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    let left = Infinity
    let right = -Infinity
    let top = Infinity
    let bottom = -Infinity
    for (let j = 0; j < count; j++) {
      const x = queue[j] % width
      const y = Math.floor(queue[j] / width)
      const u = x * cos + y * sin
      const v = y * cos - x * sin
      left = Math.min(left, u)
      right = Math.max(right, u)
      top = Math.min(top, v)
      bottom = Math.max(bottom, v)
    }
    const w = right - left + 1
    const h = bottom - top + 1
    if (Math.min(w, h) < 3 || total / (w * h) < 0.4) continue
    // Expand each edge by 1.6 × area / perimeter to recover the full line.
    const expansion = (1.6 * w * h) / (w + h)
    const u = (left + right) / 2
    const v = (top + bottom) / 2
    boxes.push({
      x: (u * cos - v * sin + 0.5) * scaleX,
      y: (v * cos + u * sin + 0.5) * scaleY,
      width: (w + expansion) * Math.hypot(cos * scaleX, sin * scaleY),
      height: (h + expansion) * Math.hypot(sin * scaleX, cos * scaleY),
      angle: Math.atan2(sin * scaleY, cos * scaleX),
    })
  }
  return boxes
}
