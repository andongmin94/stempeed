// SPDX-License-Identifier: Apache-2.0
// A bounded ZIP reader/writer for the assignment workbook package.
export const maxWorkbookBytes = 1024 * 1024;
const maxExpandedBytes = 2 * 1024 * 1024;
const maxEntries = 64;
const localSignature = 0x04034b50;
const centralSignature = 0x02014b50;
const endSignature = 0x06054b50;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const crcTable = new Uint32Array(256);
for (let value = 0; value < crcTable.length; value++) {
  let crc = value;
  for (let bit = 0; bit < 8; bit++) crc = ((crc & 1) ? 0xedb88320 : 0) ^ (crc >>> 1);
  crcTable[value] = crc;
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function header(size: number): { bytes: Uint8Array<ArrayBuffer>; view: DataView<ArrayBuffer> } {
  const bytes = new Uint8Array(size);
  return { bytes, view: new DataView(bytes.buffer) };
}

/** Store the small generated XML parts without a compression dependency. */
export function writeWorkbookPackage(parts: ReadonlyMap<string, string>): ArrayBuffer {
  const local: Uint8Array<ArrayBuffer>[] = [];
  const central: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  let directoryBytes = 0;
  for (const [path, content] of parts) {
    const name = encoder.encode(path);
    const data = encoder.encode(content);
    const crc = crc32(data);
    const file = header(30);
    file.view.setUint32(0, localSignature, true);
    file.view.setUint16(4, 20, true);
    file.view.setUint16(6, 0x800, true);
    file.view.setUint16(12, 33, true); // DOS date 1980-01-01.
    file.view.setUint32(14, crc, true);
    file.view.setUint32(18, data.length, true);
    file.view.setUint32(22, data.length, true);
    file.view.setUint16(26, name.length, true);
    local.push(file.bytes, name, data);

    const index = header(46);
    index.view.setUint32(0, centralSignature, true);
    index.view.setUint16(4, 20, true);
    index.view.setUint16(6, 20, true);
    index.view.setUint16(8, 0x800, true);
    index.view.setUint16(14, 33, true);
    index.view.setUint32(16, crc, true);
    index.view.setUint32(20, data.length, true);
    index.view.setUint32(24, data.length, true);
    index.view.setUint16(28, name.length, true);
    index.view.setUint32(42, offset, true);
    central.push(index.bytes, name);
    offset += file.bytes.length + name.length + data.length;
    directoryBytes += index.bytes.length + name.length;
  }
  if (offset + directoryBytes + 22 > maxWorkbookBytes) throw new RangeError('Workbook exceeds file size limit');
  const end = header(22);
  end.view.setUint32(0, endSignature, true);
  end.view.setUint16(8, parts.size, true);
  end.view.setUint16(10, parts.size, true);
  end.view.setUint32(12, directoryBytes, true);
  end.view.setUint32(16, offset, true);
  const archive = new Uint8Array(offset + directoryBytes + end.bytes.length);
  let cursor = 0;
  for (const chunk of [...local, ...central, end.bytes]) {
    archive.set(chunk, cursor);
    cursor += chunk.length;
  }
  return archive.buffer;
}

interface Entry {
  readonly method: number;
  readonly offset: number;
  readonly length: number;
  readonly expanded: number;
  readonly crc: number;
}

function badArchive(): never { throw new TypeError('Unsupported or damaged XLSX package'); }

export function openWorkbookPackage(buffer: ArrayBuffer): {
  readonly read: (path: string) => Promise<string | undefined>;
} {
  const bytes = new Uint8Array(buffer);
  if (bytes.length > maxWorkbookBytes || bytes.length < 22) badArchive();
  const data = new DataView(buffer);
  const word = (offset: number): number => data.getUint16(offset, true);
  const dword = (offset: number): number => data.getUint32(offset, true);
  let end = bytes.length - 22;
  const earliestEnd = Math.max(0, end - 65535);
  while (end >= earliestEnd && (dword(end) !== endSignature || end + 22 + word(end + 20) !== bytes.length)) end--;
  if (end < earliestEnd || word(end + 4) || word(end + 6) || word(end + 8) !== word(end + 10)) badArchive();
  const count = word(end + 10);
  const directory = dword(end + 16);
  if (!count || count > maxEntries || directory + dword(end + 12) !== end) badArchive();

  const entries = new Map<string, Entry>();
  let cursor = directory;
  let expandedTotal = 0;
  for (let index = 0; index < count; index++) {
    if (cursor + 46 > end || dword(cursor) !== centralSignature || word(cursor + 34)) badArchive();
    const flags = word(cursor + 8);
    const method = word(cursor + 10);
    const length = dword(cursor + 20);
    const expanded = dword(cursor + 24);
    const nameLength = word(cursor + 28);
    const offset = dword(cursor + 42);
    const next = cursor + 46 + nameLength + word(cursor + 30) + word(cursor + 32);
    expandedTotal += expanded;
    if (!nameLength || next > end || (flags & 0x2041) || (method !== 0 && method !== 8) ||
        expandedTotal > maxExpandedBytes || offset + 30 > directory || dword(offset) !== localSignature ||
        word(offset + 8) !== method || word(offset + 6) !== flags) badArchive();

    const path = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    const payload = offset + 30 + word(offset + 26) + word(offset + 28);
    if (payload + length > directory || word(offset + 26) !== nameLength || entries.has(path) ||
        decoder.decode(bytes.subarray(offset + 30, offset + 30 + nameLength)) !== path) badArchive();
    entries.set(path, { method, offset: payload, length, expanded, crc: dword(cursor + 16) });
    cursor = next;
  }
  if (cursor !== end) badArchive();

  return {
    async read(path) {
      const entry = entries.get(path);
      if (!entry) return undefined;
      const input = bytes.slice(entry.offset, entry.offset + entry.length);
      let expanded = input;
      if (entry.method === 8) {
        const reader = new Blob([input]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
        expanded = new Uint8Array(entry.expanded);
        let offset = 0;
        try {
          for (;;) {
            const chunk = await reader.read();
            if (chunk.done) break;
            if (offset + chunk.value.length > expanded.length) {
              await reader.cancel();
              badArchive();
            }
            expanded.set(chunk.value, offset);
            offset += chunk.value.length;
          }
        } finally { reader.releaseLock(); }
        if (offset !== expanded.length) badArchive();
      }
      if (expanded.length !== entry.expanded || crc32(expanded) !== entry.crc) badArchive();
      return decoder.decode(expanded);
    },
  };
}
