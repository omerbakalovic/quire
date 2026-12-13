/**
 * Turn packs (docs/customization.md, 5.4): a page-turn style is a manifest and
 * one SkSL function that draws the old page over the new one for a progress
 * from 0 to 1. The built-ins use the same format as an imported pack would, so
 * nothing about them is special. Kept free of React so it can be tested.
 */
export type TurnParam = { key: string; type: "number"; min: number; max: number; step: number; default: number };

export type TurnPack = {
  id: string;
  name: string;
  author: string;
  licence: string;
  format: 1;
  /** True when a drag can drive progress (curl, flip). Not used yet. */
  drag: boolean;
  /** True when the shader also needs the new page as an image. Not used yet. */
  needsNewPage: boolean;
  easing: "linear" | "easeOut" | "easeInOut";
  /** How long this style takes against the page-turn length setting: a burn needs longer than a fade to be seen. 1 when missing. */
  pace?: number;
  params: TurnParam[];
  sksl: string;
};

/**
 * Every pack gets these uniforms, in this order, then its own parameters:
 * the old page as `page`, `progress` (0 to 1, eased), `direction` (1 forward,
 * -1 back, already mirrored for right-to-left books), and the canvas `size`.
 */
export const COMMON_UNIFORMS = `uniform shader page;
uniform float progress;
uniform float direction;
uniform float2 size;
`;

/** The old page fades out over the new one. */
const FADE: TurnPack = {
  id: "fade",
  name: "Fade",
  author: "Quire",
  licence: "MIT",
  format: 1,
  drag: false,
  needsNewPage: false,
  easing: "easeOut",
  params: [],
  sksl: `half4 main(float2 xy) {
  return page.eval(xy) * half(1.0 - progress);
}`,
};

/**
 * The old page slides off toward the side it is turned from, with a soft
 * shadow on the new page along its edge.
 */
const SLIDE: TurnPack = {
  id: "slide",
  name: "Slide",
  author: "Quire",
  licence: "MIT",
  format: 1,
  drag: false,
  needsNewPage: false,
  easing: "easeInOut",
  params: [{ key: "shadow", type: "number", min: 0, max: 1, step: 0.1, default: 0.4 }],
  sksl: `uniform float shadow;

half4 main(float2 xy) {
  // Forward, the old page leaves to the left; back, to the right.
  float shift = progress * size.x * direction;
  float2 from = float2(xy.x + shift, xy.y);
  if (from.x >= 0.0 && from.x <= size.x) return page.eval(from);
  // Just past the old page's edge, a shadow falls on the new page.
  float edge = direction > 0.0 ? size.x - shift : -shift;
  float gap = abs(xy.x - edge);
  float strength = shadow * (1.0 - progress) * clamp(1.0 - gap / 28.0, 0.0, 1.0);
  return half4(0.0, 0.0, 0.0, half(strength * 0.5));
}`,
};


/**
 * The old page curls away like paper round a cylinder, lifting from the
 * bottom corner on the side it is turned from. The curled part shows the
 * back of the page, which lets a little of its text through, mirrored; the
 * new page underneath gets a soft shadow beside the curl.
 */
const CURL: TurnPack = {
  id: "curl",
  name: "Curl",
  author: "Quire",
  licence: "MIT",
  format: 1,
  drag: true,
  needsNewPage: false,
  easing: "easeInOut",
  pace: 1.5,
  params: [
    { key: "radius", type: "number", min: 0.04, max: 0.2, step: 0.01, default: 0.09 },
    { key: "shadow", type: "number", min: 0, max: 1, step: 0.1, default: 0.5 },
    { key: "seeThrough", type: "number", min: 0, max: 0.4, step: 0.02, default: 0.12 },
  ],
  sksl: `uniform float radius;
uniform float shadow;
uniform float seeThrough;

const float PI = 3.14159265;

bool inside(float2 p) {
  return p.x >= 0.0 && p.y >= 0.0 && p.x <= size.x && p.y <= size.y;
}

half4 main(float2 xy) {
  // u runs toward the edge that lifts: right for a forward turn, left for a back one, tilted so the bottom corner leads.
  float2 dir = normalize(float2(direction, 0.22));
  float r = max(8.0, size.x * radius);
  float c0 = dot(float2(0.0, 0.0), dir);
  float c1 = dot(float2(size.x, 0.0), dir);
  float c2 = dot(float2(0.0, size.y), dir);
  float c3 = dot(size, dir);
  float hi = max(max(c0, c1), max(c2, c3));
  float lo = min(min(c0, c1), min(c2, c3));
  // The fold line travels from the lifting edge until the whole page has gone past the far edge.
  float axis = mix(hi, lo - r - 2.0, progress);
  float u = dot(xy, dir);
  float d = u - axis;
  half4 paper = page.eval(float2(4.0, 4.0));

  // The back of the page lies on top: round the cylinder, then flat beyond it.
  float backU = d >= 0.0 ? axis + r * (PI - asin(min(d / r, 1.0))) : axis + PI * r - d;
  float2 back = xy + dir * (backU - u);
  if (d <= r && inside(back)) {
    half4 ink = page.eval(back);
    half3 col = mix(paper.rgb, ink.rgb, half(seeThrough));
    // Lit where it faces up, a little darker as it turns down into the curl.
    float light = d >= 0.0 ? 0.82 + 0.18 * sqrt(max(0.0, 1.0 - d / r)) : 1.0;
    return half4(col * half(light), 1.0);
  }
  if (d >= 0.0 && d <= r) {
    float frontU = axis + r * asin(min(d / r, 1.0));
    float2 front = xy + dir * (frontU - u);
    if (inside(front)) {
      half4 ink = page.eval(front);
      float shade = 1.0 - 0.45 * (d / r);
      return half4(ink.rgb * half(shade), ink.a);
    }
  }
  if (d > 0.0) {
    // The new page, with the curl's shadow falling on it.
    float gap = max(0.0, d - r * 0.6);
    float strength = shadow * 0.45 * clamp(1.0 - gap / (r * 1.6), 0.0, 1.0) * (1.0 - progress * 0.6);
    return half4(0.0, 0.0, 0.0, half(strength));
  }
  // The old page, still flat.
  return page.eval(xy);
}`,
};

/**
 * The old page burns away from the corner on the side it is turned from: a
 * ragged front with a glowing rim and a charred band behind it, and the new
 * page underneath where it has burned through.
 */
const BURN: TurnPack = {
  id: "burn",
  name: "Burn",
  author: "Quire",
  licence: "MIT",
  format: 1,
  drag: false,
  needsNewPage: false,
  easing: "linear",
  pace: 3,
  params: [
    { key: "roughness", type: "number", min: 0, max: 0.6, step: 0.05, default: 0.3 },
    { key: "glow", type: "number", min: 0, max: 1, step: 0.1, default: 1 },
  ],
  sksl: `uniform float roughness;
uniform float glow;

float hash(float2 p) {
  return fract(sin(dot(p, float2(127.1, 311.7))) * 43758.5453);
}

float noise(float2 p) {
  float2 i = floor(p);
  float2 f = fract(p);
  float2 s = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + float2(1.0, 0.0));
  float c = hash(i + float2(0.0, 1.0));
  float d = hash(i + float2(1.0, 1.0));
  return mix(mix(a, b, s.x), mix(c, d, s.x), s.y);
}

float fbm(float2 p) {
  float v = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    v += amp * noise(p);
    p *= 2.0;
    amp *= 0.5;
  }
  return v;
}

half4 main(float2 xy) {
  // The fire starts at the bottom corner on the side the page is turned from.
  float2 origin = float2(direction > 0.0 ? size.x : 0.0, size.y);
  float dist = length(xy - origin) / length(size);
  float field = dist + (fbm(xy / size.x * 5.0) - 0.5) * roughness;
  // The front sweeps past the far corner, ragged edge and all.
  float front = mix(-0.1, 1.0 + roughness * 0.5 + 0.12, progress);
  float e = field - front;
  if (e < 0.0) return half4(0.0);
  half4 ink = page.eval(xy);
  if (e < 0.015) {
    // The glowing rim: white-yellow at the flame, orange behind it.
    half3 hot = mix(half3(1.0, 0.95, 0.6), half3(1.0, 0.45, 0.05), half(e / 0.015));
    half3 col = mix(half3(0.12, 0.05, 0.02), hot, half(glow));
    return half4(col, 1.0);
  }
  if (e < 0.07) {
    // Charred paper, browning into the page.
    float k = (e - 0.015) / 0.055;
    half3 char = half3(0.1, 0.06, 0.03);
    half3 scorch = mix(half3(0.45, 0.28, 0.1), ink.rgb, half(k));
    return half4(mix(char, scorch, half(sqrt(k))), 1.0);
  }
  return ink;
}`,
};

export const BUILT_IN_PACKS: readonly TurnPack[] = [FADE, SLIDE, CURL, BURN];

export function packFor(id: string): TurnPack | null {
  return BUILT_IN_PACKS.find((pack) => pack.id === id) ?? null;
}

/** The whole shader source for a pack: the common uniforms, then the pack's own code. */
export function shaderSource(pack: TurnPack): string {
  return `${COMMON_UNIFORMS}\n${pack.sksl}\n`;
}

/** How long one turn of this pack lasts, in ms, for the page-turn length setting. */
export function turnMs(pack: TurnPack, durationMs: number): number {
  const pace = typeof pack.pace === "number" && pack.pace > 0 ? pack.pace : 1;
  return Math.round(durationMs * pace);
}

/** Progress after easing, for a time fraction t from 0 to 1. */
export function ease(easing: TurnPack["easing"], t: number): number {
  "worklet";
  const x = Math.min(1, Math.max(0, t));
  if (easing === "linear") return x;
  if (easing === "easeOut") return 1 - (1 - x) * (1 - x);
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

/** The uniforms a pack's shader gets for one frame. Parameters missing from `values` take their defaults. */
export function uniformsFor(pack: TurnPack, frame: { progress: number; direction: 1 | -1; width: number; height: number }, values: Record<string, number> = {}) {
  const out: Record<string, number | number[]> = {
    progress: frame.progress,
    direction: frame.direction,
    size: [frame.width, frame.height],
  };
  for (const param of pack.params) {
    const value = values[param.key];
    out[param.key] = typeof value === "number" && Number.isFinite(value) ? Math.min(param.max, Math.max(param.min, value)) : param.default;
  }
  return out;
}
