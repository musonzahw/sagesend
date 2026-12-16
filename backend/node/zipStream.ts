import fs from 'fs';
import { Response } from 'express';

export interface ZipEntrySource {
  archivePath: string;
  filePath: string;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32Update(crc: number, buf: Buffer): number {
  let c = crc ^ 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function dosTimeDate(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getFullYear());
  const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  return { dosTime, dosDate };
}

async function writeChunk(res: Response, chunk: Buffer): Promise<void> {
  if (!res.write(chunk)) {
    await new Promise<void>((resolve) => res.once('drain', resolve));
  }
}

/**
 * Streams multiple local files into a single PKZIP archive (STORE mode + Data Descriptors)
 * without duplicating bytes on disk or buffering entire archives in memory.
 */
export async function streamFilesAsZip(res: Response, entries: ZipEntrySource[]): Promise<void> {
  const centralRecords: Buffer[] = [];
  let offset = 0;
  const now = new Date();
  const { dosTime, dosDate } = dosTimeDate(now);

  for (const entry of entries) {
    if (!fs.existsSync(entry.filePath)) continue;
    const cleanName = entry.archivePath.replace(/^\/+/, '') || 'file.bin';
    const nameBuf = Buffer.from(cleanName, 'utf-8');
    const localHeaderOffset = offset;

    // Local file header (30 bytes + filename), bit 3 (data descriptor) + bit 11 (UTF-8) = 0x0808
    const lfh = Buffer.alloc(30 + nameBuf.length);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(0x0808, 6);
    lfh.writeUInt16LE(0, 8); // STORE
    lfh.writeUInt16LE(dosTime, 10);
    lfh.writeUInt16LE(dosDate, 12);
    lfh.writeUInt32LE(0, 14); // CRC later
    lfh.writeUInt32LE(0, 18); // Comp size later
    lfh.writeUInt32LE(0, 22); // Uncomp size later
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);
    nameBuf.copy(lfh, 30);

    await writeChunk(res, lfh);
    offset += lfh.length;

    let crc = 0;
    let size = 0;

    const readStream = fs.createReadStream(entry.filePath, { highWaterMark: 256 * 1024 });
    for await (const raw of readStream) {
      const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
      crc = crc32Update(crc, buf);
      size += buf.length;
      await writeChunk(res, buf);
      offset += buf.length;
    }

    // Data descriptor (16 bytes)
    const dd = Buffer.alloc(16);
    dd.writeUInt32LE(0x08074b50, 0);
    dd.writeUInt32LE(crc >>> 0, 4);
    dd.writeUInt32LE(size >>> 0, 8);
    dd.writeUInt32LE(size >>> 0, 12);
    await writeChunk(res, dd);
    offset += dd.length;

    // Central directory header (46 bytes + filename)
    const cd = Buffer.alloc(46 + nameBuf.length);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0808, 8);
    cd.writeUInt16LE(0, 10);
    cd.writeUInt16LE(dosTime, 12);
    cd.writeUInt16LE(dosDate, 14);
    cd.writeUInt32LE(crc >>> 0, 16);
    cd.writeUInt32LE(size >>> 0, 20);
    cd.writeUInt32LE(size >>> 0, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt16LE(0, 34);
    cd.writeUInt16LE(0, 36);
    cd.writeUInt32LE(0, 38);
    cd.writeUInt32LE(localHeaderOffset >>> 0, 42);
    nameBuf.copy(cd, 46);
    centralRecords.push(cd);
  }

  const cdOffset = offset;
  let cdSize = 0;
  for (const cd of centralRecords) {
    await writeChunk(res, cd);
    cdSize += cd.length;
  }

  // End of central directory (22 bytes)
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(centralRecords.length, 8);
  eocd.writeUInt16LE(centralRecords.length, 10);
  eocd.writeUInt32LE(cdSize >>> 0, 12);
  eocd.writeUInt32LE(cdOffset >>> 0, 16);
  eocd.writeUInt16LE(0, 20);

  await writeChunk(res, eocd);
  res.end();
}
