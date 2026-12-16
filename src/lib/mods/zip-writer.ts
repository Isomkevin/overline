/**
 * A zip of a few small files, stored (no compression): enough for a package the game makes itself, such as a team kit
 * exported to publish. zip-reader.ts reads it, as any zip tool does.
 */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export interface ZipEntry {
  path: string;
  data: Uint8Array | string;
}

/** The zip's bytes: each file stored, its CRC and sizes in the local header, then the central directory */
export function zipStored(entries: readonly ZipEntry[], date = new Date()): Uint8Array {
  const enc = new TextEncoder();
  const time = ((date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1)) & 0xffff;
  const day = (((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()) & 0xffff;
  const files = entries.map((e) => {
    const name = enc.encode(e.path.replace(/^\/+/, ""));
    const data = typeof e.data === "string" ? enc.encode(e.data) : e.data;
    return { name, data, crc: crc32(data) };
  });
  const localSize = files.reduce((n, f) => n + 30 + f.name.length + f.data.length, 0);
  const centralSize = files.reduce((n, f) => n + 46 + f.name.length, 0);
  const out = new Uint8Array(localSize + centralSize + 22);
  const v = new DataView(out.buffer);
  let o = 0;
  const offsets: number[] = [];
  for (const f of files) {
    offsets.push(o);
    v.setUint32(o, 0x04034b50, true);
    v.setUint16(o + 4, 20, true);
    v.setUint16(o + 6, 0x0800, true); // names in UTF-8
    v.setUint16(o + 8, 0, true); // stored
    v.setUint16(o + 10, time, true);
    v.setUint16(o + 12, day, true);
    v.setUint32(o + 14, f.crc, true);
    v.setUint32(o + 18, f.data.length, true);
    v.setUint32(o + 22, f.data.length, true);
    v.setUint16(o + 26, f.name.length, true);
    v.setUint16(o + 28, 0, true);
    out.set(f.name, o + 30);
    out.set(f.data, o + 30 + f.name.length);
    o += 30 + f.name.length + f.data.length;
  }
  const central = o;
  files.forEach((f, i) => {
    v.setUint32(o, 0x02014b50, true);
    v.setUint16(o + 4, 20, true);
    v.setUint16(o + 6, 20, true);
    v.setUint16(o + 8, 0x0800, true);
    v.setUint16(o + 10, 0, true);
    v.setUint16(o + 12, time, true);
    v.setUint16(o + 14, day, true);
    v.setUint32(o + 16, f.crc, true);
    v.setUint32(o + 20, f.data.length, true);
    v.setUint32(o + 24, f.data.length, true);
    v.setUint16(o + 28, f.name.length, true);
    v.setUint16(o + 30, 0, true);
    v.setUint16(o + 32, 0, true);
    v.setUint16(o + 34, 0, true);
    v.setUint16(o + 36, 0, true);
    v.setUint32(o + 38, 0, true);
    v.setUint32(o + 42, offsets[i], true);
    out.set(f.name, o + 46);
    o += 46 + f.name.length;
  });
  v.setUint32(o, 0x06054b50, true);
  v.setUint16(o + 8, files.length, true);
  v.setUint16(o + 10, files.length, true);
  v.setUint32(o + 12, o - central, true);
  v.setUint32(o + 16, central, true);
  return out;
}
