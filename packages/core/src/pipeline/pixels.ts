/** RGBA pixels, shaped like ImageData so the codecs accept it. */
export interface Pixels {
  data: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
}

export function hasAlpha(img: Pixels): boolean {
  const { data } = img;
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return true;
  return false;
}

/** "#ffffff" or "#fff" → [r, g, b]. Invalid values fall back to white. */
export function parseHexColor(hex: string | undefined): [number, number, number] {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex ?? '');
  if (!m?.[1]) return [255, 255, 255];
  const v = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
  return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16)) as [number, number, number];
}

/** Composites transparent pixels over a solid background, in place (for JPG and BMP). */
export function flattenAlpha(img: Pixels, background: string | undefined): void {
  const [r, g, b] = parseHexColor(background);
  const { data } = img;
  for (let i = 0; i < data.length; i += 4) {
    const a = (data[i + 3] ?? 255) / 255;
    if (a === 1) continue;
    data[i] = Math.round((data[i] ?? 0) * a + r * (1 - a));
    data[i + 1] = Math.round((data[i + 1] ?? 0) * a + g * (1 - a));
    data[i + 2] = Math.round((data[i + 2] ?? 0) * a + b * (1 - a));
    data[i + 3] = 255;
  }
}
