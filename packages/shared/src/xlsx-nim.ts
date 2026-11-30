const MAX_ZIP_XML_FILES = 32;
const MAX_XML_ENTRY_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_DECOMPRESSED_BYTES = 10 * 1024 * 1024;

export function parseNimsFromText(text: string): string[] {
  const matches = text.match(/\b\d{6,15}\b/g) ?? [];
  return Array.from(new Set(matches));
}

function decodeUtf8Bytes(bytes: Uint8Array): string {
  const td = (globalThis as { TextDecoder?: new (label?: string) => { decode(input: Uint8Array): string } })
    .TextDecoder;
  if (td) {
    return new td('utf-8').decode(bytes);
  }
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += String.fromCharCode(bytes[i]!);
  }
  return out;
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function extractTagText(fragment: string): string {
  const parts: string[] = [];
  const tRegex = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi;
  let match: RegExpExecArray | null = tRegex.exec(fragment);
  while (match) {
    parts.push(decodeXmlEntities(match[1] ?? ''));
    match = tRegex.exec(fragment);
  }
  return parts.join('');
}

function parseSharedStrings(xml: string): string[] {
  const list: string[] = [];
  const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/gi;
  let match: RegExpExecArray | null = siRegex.exec(xml);
  while (match) {
    list.push(extractTagText(match[1] ?? ''));
    match = siRegex.exec(xml);
  }
  return list;
}

function collectNimsFromSheetXml(
  xml: string,
  sharedStrings: readonly string[],
  target: Set<string>
): void {
  const cellRegex = /<c\b([^>]*)>([\s\S]*?)<\/c>/gi;
  let match: RegExpExecArray | null = cellRegex.exec(xml);
  while (match) {
    const attrs = match[1] ?? '';
    const inner = match[2] ?? '';
    const typeMatch = attrs.match(/\bt=["']([^"']+)["']/i);
    const cellType = typeMatch?.[1] ?? '';

    let cellValue = '';
    if (cellType === 'inlineStr') {
      cellValue = extractTagText(inner);
    } else {
      const vMatch = inner.match(/<v\b[^>]*>([\s\S]*?)<\/v>/i);
      const raw = decodeXmlEntities((vMatch?.[1] ?? '').trim());
      if (cellType === 's') {
        const idx = Number.parseInt(raw, 10);
        cellValue = Number.isInteger(idx) && idx >= 0 ? (sharedStrings[idx] ?? '') : '';
      } else {
        cellValue = raw;
      }
    }

    for (const nim of parseNimsFromText(cellValue)) {
      target.add(nim);
    }
    match = cellRegex.exec(xml);
  }
}

export async function extractNimsFromXlsxBytes(
  bytes: Uint8Array,
  inflateRaw: (compressed: Uint8Array) => Promise<Uint8Array>
): Promise<string[]> {
  if (bytes.length < 22) {
    throw new Error('File XLSX terlalu kecil atau rusak');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const minEocd = Math.max(0, bytes.length - 65557);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= minEocd; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Header ZIP XLSX tidak ditemukan');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  if (cdOffset >= bytes.length) {
    throw new Error('Struktur Central Directory XLSX tidak valid');
  }

  let cursor = cdOffset;
  let xmlFilesProcessed = 0;
  let totalDecompressedBytes = 0;
  let sharedStringsXml: string | null = null;
  const sheetXmls: string[] = [];

  for (let entry = 0; entry < totalEntries && cursor + 46 <= bytes.length; entry += 1) {
    if (view.getUint32(cursor, true) !== 0x02014b50) {
      break;
    }
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);

    const fileName = decodeUtf8Bytes(
      bytes.subarray(cursor + 46, cursor + 46 + nameLen)
    );
    cursor += 46 + nameLen + extraLen + commentLen;

    const isSharedStrings = fileName === 'xl/sharedStrings.xml';
    const isWorksheet = /^xl\/worksheets\/sheet\d+\.xml$/i.test(fileName);
    if (!isSharedStrings && !isWorksheet) {
      continue;
    }

    xmlFilesProcessed += 1;
    if (
      xmlFilesProcessed > MAX_ZIP_XML_FILES ||
      compressedSize > MAX_XML_ENTRY_BYTES ||
      uncompressedSize > MAX_XML_ENTRY_BYTES
    ) {
      throw new Error('Ukuran atau jumlah worksheet XLSX melebihi batas aman');
    }

    if (
      localHeaderOffset + 30 > bytes.length ||
      view.getUint32(localHeaderOffset, true) !== 0x04034b50
    ) {
      throw new Error('Local file header XLSX tidak valid');
    }

    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > bytes.length) {
      throw new Error('Data worksheet XLSX terpotong');
    }

    const compressedSlice = bytes.subarray(dataStart, dataEnd);
    let rawBytes: Uint8Array;
    if (method === 0) {
      rawBytes = compressedSlice;
    } else if (method === 8) {
      rawBytes = await inflateRaw(compressedSlice);
    } else {
      throw new Error(`Metode kompresi ZIP XLSX tidak didukung (${method})`);
    }

    totalDecompressedBytes += rawBytes.byteLength;
    if (totalDecompressedBytes > MAX_TOTAL_DECOMPRESSED_BYTES) {
      throw new Error('Total ukuran data XML XLSX melebihi batas aman');
    }

    const xmlText = decodeUtf8Bytes(rawBytes);
    if (isSharedStrings) {
      sharedStringsXml = xmlText;
    } else {
      sheetXmls.push(xmlText);
    }
  }

  const sharedStrings = sharedStringsXml ? parseSharedStrings(sharedStringsXml) : [];
  const nims = new Set<string>();
  for (const sheetXml of sheetXmls) {
    collectNimsFromSheetXml(sheetXml, sharedStrings, nims);
  }
  return Array.from(nims);
}
