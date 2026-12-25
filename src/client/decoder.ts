/** Reads barcodes from video frames, all on this device. */
export type Decoder = (frame: HTMLCanvasElement) => Promise<string | null>;

type Detector = { detect(source: CanvasImageSource): Promise<{ rawValue: string }[]> };
type DetectorClass = { new (options: { formats: string[] }): Detector; getSupportedFormats(): Promise<string[]> };

const needed = ['code_128', 'qr_code'];
const wanted = [...needed, 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_39'];

/** The browser's own reader when it knows our labels, else a bundled one. */
export async function loadDecoder(): Promise<{ kind: 'browser' | 'bundled'; decode: Decoder }> {
  const Native = (globalThis as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
  if (Native) {
    const formats = await Native.getSupportedFormats().catch((): string[] => []);
    if (needed.every((format) => formats.includes(format))) {
      const detector = new Native({ formats: wanted.filter((format) => formats.includes(format)) });
      return { kind: 'browser', decode: async (frame) => (await detector.detect(frame))[0]?.rawValue ?? null };
    }
  }
  const [{ prepareZXingModule, readBarcodes }, { default: wasmUrl }] = await Promise.all([
    import('zxing-wasm/reader'),
    import('zxing-wasm/reader/zxing_reader.wasm?url')
  ]);
  await prepareZXingModule({ overrides: { locateFile: () => wasmUrl }, fireImmediately: true });
  return {
    kind: 'bundled',
    async decode(frame) {
      const pixels = frame.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, frame.width, frame.height);
      const [result] = await readBarcodes(pixels, { formats: ['Code128', 'QRCode', 'EAN13', 'EAN8', 'UPCA', 'UPCE', 'Code39'], tryHarder: true, maxNumberOfSymbols: 1 });
      return result?.isValid ? result.text : null;
    }
  };
}
