/** The part of jpeg-js's decoder that we use. */
export default class JpegImage {
  static resetMaxMemoryUsage(bytes: number): void;
  opts: { tolerantDecoding?: boolean; maxResolutionInMP?: number; colorTransform?: boolean };
  width: number;
  height: number;
  adobe: { transformCode: number } | null;
  parse(data: Uint8Array): void;
  /** One byte per component and pixel. With 4 components: amounts of ink, Adobe files too. */
  getData(width: number, height: number): Uint8Array;
}
