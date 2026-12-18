/** Center, size and clockwise baseline angle in the rendered image. */
export interface OCRBox {
  x: number
  y: number
  width: number
  height: number
  angle: number
}

export interface OCRLine extends OCRBox {
  text: string
}

/** Keep columns such as prices with their labels even on a tilted receipt. */
export function readingOrder(lines: OCRLine[]) {
  const angles = lines
    .filter((line) => line.width > 3 * line.height)
    .map((line) => line.angle)
    .sort((a, b) => a - b)
  const tilt = angles[Math.floor(angles.length / 2)] ?? 0
  const cos = Math.cos(tilt)
  const sin = Math.sin(tilt)
  const across = (line: OCRLine) => line.x * cos + line.y * sin
  const down = (line: OCRLine) => line.y * cos - line.x * sin
  const rows: OCRLine[][] = []
  for (const line of lines.toSorted((a, b) => down(a) - down(b))) {
    const row = rows.at(-1)
    if (
      row &&
      down(line) - down(row[0]) <= Math.min(row[0].height, line.height) / 2
    )
      row.push(line)
    else rows.push([line])
  }
  return rows.map((row) => row.sort((a, b) => across(a) - across(b)))
}
