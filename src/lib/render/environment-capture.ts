/**
 * A scene's light as an environment map: a cube rendered from one point with everything the scene has (its lights, its
 * shadows, its screens), unwrapped to an equirectangular image in linear HDR and written as a Radiance .hdr. The Overline
 * Node makes these in its browser at full size; the game lights the scene with one in place of a generic studio
 * environment, so glossy things reflect the actual room. The .hdr is written flat (no run-length coding), which every
 * Radiance reader takes.
 */
import * as THREE from "three";

const UNWRAP = /* glsl */ `
uniform samplerCube cube;
varying vec2 vUv;
void main() {
  float lon = (vUv.x - 0.5) * 6.283185307;
  float lat = (vUv.y - 0.5) * 3.141592654;
  // three's equirectangular convention (equirectUv: u = atan(z, x) / 2pi + 0.5, v = asin(y) / pi + 0.5), the one its
  // loaders and PMREM read; a cube render target is sampled unflipped
  vec3 dir = vec3(cos(lon) * cos(lat), sin(lat), sin(lon) * cos(lat));
  gl_FragColor = vec4(textureCube(cube, dir).rgb, 1.0);
}`;

/**
 * Renders `scene` from `at` into an equirectangular float image `width`×`width/2` (rgb per pixel, linear, row 0 at the
 * top). `hide` is hidden for the capture (things that shouldn't see themselves, like the car the map is for).
 */
export function captureEquirect(renderer: THREE.WebGLRenderer, scene: THREE.Scene, at: THREE.Vector3, width: number, hide: THREE.Object3D[] = []): { rgb: Float32Array; width: number; height: number } {
  const height = width / 2;
  const face = Math.max(64, Math.min(2048, THREE.MathUtils.ceilPowerOfTwo(Math.round(width / 3))));
  const cubeRT = new THREE.WebGLCubeRenderTarget(face, { type: THREE.HalfFloatType, generateMipmaps: false });
  const cam = new THREE.CubeCamera(0.05, 200, cubeRT);
  cam.position.copy(at);
  scene.add(cam);
  const was = hide.map((o) => o.visible);
  hide.forEach((o) => (o.visible = false));
  const tone = renderer.toneMapping;
  const target = renderer.getRenderTarget();
  renderer.toneMapping = THREE.NoToneMapping;
  try {
    cam.update(renderer, scene);
  } finally {
    hide.forEach((o, i) => (o.visible = was[i]));
    scene.remove(cam);
  }
  const out = new THREE.WebGLRenderTarget(width, height, { type: THREE.FloatType, format: THREE.RGBAFormat, depthBuffer: false });
  const mat = new THREE.ShaderMaterial({
    uniforms: { cube: { value: cubeRT.texture } },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: UNWRAP,
    depthTest: false,
    depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  const flat = new THREE.Scene();
  flat.add(quad);
  const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  renderer.setRenderTarget(out);
  renderer.render(flat, ortho);
  const rgba = new Float32Array(width * height * 4);
  renderer.readRenderTargetPixels(out, 0, 0, width, height, rgba);
  renderer.setRenderTarget(target);
  renderer.toneMapping = tone;
  cubeRT.dispose();
  out.dispose();
  mat.dispose();
  quad.geometry.dispose();
  // GL reads bottom row first: flip so row 0 is the top (the .hdr's -Y order)
  const rgb = new Float32Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    const src = (height - 1 - y) * width * 4;
    const dst = y * width * 3;
    for (let x = 0; x < width; x++) {
      rgb[dst + x * 3] = rgba[src + x * 4];
      rgb[dst + x * 3 + 1] = rgba[src + x * 4 + 1];
      rgb[dst + x * 3 + 2] = rgba[src + x * 4 + 2];
    }
  }
  return { rgb, width, height };
}

/** A float rgb image as a Radiance .hdr (RGBE, flat scanlines) */
export function encodeHdr(rgb: Float32Array, width: number, height: number): Uint8Array {
  const head = new TextEncoder().encode(`#?RADIANCE\n# Overline environment capture\nFORMAT=32-bit_rle_rgbe\n\n-Y ${height} +X ${width}\n`);
  const out = new Uint8Array(head.length + width * height * 4);
  out.set(head, 0);
  let o = head.length;
  for (let i = 0; i < width * height; i++) {
    const r = Math.max(0, rgb[i * 3]), g = Math.max(0, rgb[i * 3 + 1]), b = Math.max(0, rgb[i * 3 + 2]);
    const m = Math.max(r, g, b);
    if (!(m > 1e-32) || !Number.isFinite(m)) {
      o += 4;
      continue;
    }
    const e = Math.ceil(Math.log2(m) + 1e-9);
    const scale = 256 / 2 ** e;
    out[o] = Math.min(255, Math.floor(r * scale));
    out[o + 1] = Math.min(255, Math.floor(g * scale));
    out[o + 2] = Math.min(255, Math.floor(b * scale));
    out[o + 3] = Math.max(0, Math.min(255, e + 128));
    o += 4;
  }
  return out;
}

/** A .hdr's pixels back as floats (for checks; the game itself loads with three's loader) */
export function decodeHdr(buf: Uint8Array): { rgb: Float32Array; width: number; height: number } {
  const text = new TextDecoder("latin1").decode(buf.subarray(0, Math.min(buf.length, 512)));
  const m = /\n-Y (\d+) \+X (\d+)\n/.exec(text);
  if (!text.startsWith("#?RADIANCE") || !m) throw new Error("not a Radiance image");
  const height = Number(m[1]), width = Number(m[2]);
  const start = text.indexOf(m[0]) + m[0].length;
  const rgb = new Float32Array(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    const o = start + i * 4;
    const e = buf[o + 3];
    if (!e) continue;
    const f = 2 ** (e - 136);
    rgb[i * 3] = buf[o] * f;
    rgb[i * 3 + 1] = buf[o + 1] * f;
    rgb[i * 3 + 2] = buf[o + 2] * f;
  }
  return { rgb, width, height };
}

export function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
