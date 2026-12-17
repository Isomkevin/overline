/**
 * A small binary container for typed arrays with a JSON header, for jobs too big for JSON (a circuit's triangles for a
 * probe bake are megabytes of floats). Layout: "OVLP" · u32 header length · header JSON (UTF-8) · padding to 4 bytes ·
 * the arrays' bytes, each at a 4-byte boundary. The header names each array, its type, its offset and length.
 */

type Typed = Float32Array | Uint16Array | Uint32Array | Int32Array | Uint8Array;
const CTORS = { Float32Array, Uint16Array, Uint32Array, Int32Array, Uint8Array } as const;
type TypeName = keyof typeof CTORS;

export interface Packed {
  meta: unknown;
  arrays: Record<string, Typed>;
}

const align4 = (n: number) => (n + 3) & ~3;

export function pack(meta: unknown, arrays: Record<string, Typed>): Uint8Array {
  const entries: { name: string; type: TypeName; offset: number; length: number }[] = [];
  let at = 0;
  for (const [name, a] of Object.entries(arrays)) {
    entries.push({ name, type: a.constructor.name as TypeName, offset: at, length: a.length });
    at = align4(at + a.byteLength);
  }
  const head = new TextEncoder().encode(JSON.stringify({ meta, entries }));
  const start = align4(8 + head.byteLength);
  const out = new Uint8Array(start + at);
  out.set([0x4f, 0x56, 0x4c, 0x50], 0);
  new DataView(out.buffer).setUint32(4, head.byteLength, true);
  out.set(head, 8);
  for (const e of entries) {
    const a = arrays[e.name];
    out.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), start + e.offset);
  }
  return out;
}

export function unpack(buf: ArrayBuffer | Uint8Array): Packed {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (u8.byteLength < 8 || u8[0] !== 0x4f || u8[1] !== 0x56 || u8[2] !== 0x4c || u8[3] !== 0x50) throw new Error("not a packed job");
  const len = new DataView(u8.buffer, u8.byteOffset, u8.byteLength).getUint32(4, true);
  const { meta, entries } = JSON.parse(new TextDecoder().decode(u8.subarray(8, 8 + len))) as { meta: unknown; entries: { name: string; type: TypeName; offset: number; length: number }[] };
  const start = align4(8 + len);
  const arrays: Record<string, Typed> = {};
  for (const e of entries) {
    const C = CTORS[e.type];
    if (!C) throw new Error(`unknown array type ${e.type}`);
    const bytes = e.length * C.BYTES_PER_ELEMENT;
    if (start + e.offset + bytes > u8.byteLength) throw new Error("packed job cut short");
    // copied out, so each array is aligned and owns its memory
    const copy = u8.slice(start + e.offset, start + e.offset + bytes);
    arrays[e.name] = new C(copy.buffer);
  }
  return { meta, arrays };
}

/** A probe bake job (probe-grid.ts ProbeBakeJob) as arrays and a header */
export function packProbeJob(job: { layout: unknown; tris: Float32Array; shapes: { tris: Float32Array; matrices: Float32Array }[]; groundY: Float32Array; sun: [number, number, number] }): Uint8Array {
  const arrays: Record<string, Typed> = { tris: job.tris, groundY: job.groundY };
  job.shapes.forEach((s, i) => {
    arrays[`shape${i}.tris`] = s.tris;
    arrays[`shape${i}.matrices`] = s.matrices;
  });
  return pack({ layout: job.layout, sun: job.sun, shapes: job.shapes.length }, arrays);
}

export function unpackProbeJob(buf: ArrayBuffer | Uint8Array) {
  const { meta, arrays } = unpack(buf);
  const m = meta as { layout: unknown; sun: [number, number, number]; shapes: number };
  const shapes = Array.from({ length: m.shapes }, (_, i) => ({ tris: arrays[`shape${i}.tris`] as Float32Array, matrices: arrays[`shape${i}.matrices`] as Float32Array }));
  return { layout: m.layout, tris: arrays.tris as Float32Array, groundY: arrays.groundY as Float32Array, shapes, sun: m.sun };
}

/**
 * A key for a probe bake job: the same circuit, grid and sun (to a degree) give the same key, so the node answers from
 * what it made before. Hashes every 7th float of the triangles and all of the grid (cheap on megabytes, and a different
 * circuit or a moved object changes it), plus the build, since a change to the bake's code changes its result
 */
export function probeJobKey(job: { layout: unknown; tris: Float32Array; shapes: { tris: Float32Array; matrices: Float32Array }[]; groundY: Float32Array; sun: [number, number, number] }, build = ""): string {
  let h = 2166136261;
  const mix = (n: number) => (h = Math.imul(h ^ n, 16777619));
  const floats = (a: Float32Array, stride: number) => {
    const u = new Uint32Array(a.buffer, a.byteOffset, a.length);
    mix(a.length);
    for (let i = 0; i < u.length; i += stride) mix(u[i]);
  };
  floats(job.tris, 7);
  for (const sh of job.shapes) {
    floats(sh.tris, 7);
    floats(sh.matrices, 1);
  }
  floats(job.groundY, 1);
  const text = JSON.stringify(job.layout) + "|" + job.sun.map((v) => v.toFixed(2)).join(",") + "|" + build;
  for (let i = 0; i < text.length; i++) mix(text.charCodeAt(i));
  return `probes-${(h >>> 0).toString(36)}-${job.tris.length.toString(36)}`;
}

/** A 16-bit mono WAV from samples (what the node returns for speech) */
export function encodeWav(pcm: Float32Array, rate: number): Uint8Array {
  const out = new Uint8Array(44 + pcm.length * 2);
  const v = new DataView(out.buffer);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + pcm.length * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, Math.max(-32768, Math.min(32767, Math.round(pcm[i] * 32767))), true);
  return out;
}
