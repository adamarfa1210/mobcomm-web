import {
  extractNimsFromXlsxBytes,
  parseNimsFromText,
} from '@mobcomm/shared';

async function inflateRawBrowser(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Browser tidak mendukung ekstraksi .xlsx (DecompressionStream)');
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  await writer.write(copy);
  await writer.close();

  const out = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(out);
}

export async function extractNimsFromFile(file: File): Promise<string[]> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const isZipArchive =
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04;

  if (isZipArchive || file.name.toLowerCase().endsWith('.xlsx')) {
    return extractNimsFromXlsxBytes(bytes, inflateRawBrowser);
  }

  const text = new TextDecoder('utf-8').decode(bytes);
  return parseNimsFromText(text);
}
