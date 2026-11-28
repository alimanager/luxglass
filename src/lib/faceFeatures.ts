import type { Point } from './faceModel';

/**
 * Fine facial traits (eyebrows, eyes) read from the same 478 landmarks.
 * They feed the expert rules in fit.ts. All thresholds are provisional: they are
 * set from anatomy tables and must be calibrated on real faces with /labo (CSV export).
 */

export interface FaceFeatures {
  /** brow band height / eye width */
  browThicknessRatio: number;
  browThickness: 'fine' | 'medium' | 'thick';
  /** how far the brow peaks above the straight line head → tail, / brow length */
  browArchRatio: number;
  browArch: 'straight' | 'soft' | 'high';
  /** lower brow edge to upper eyelid, / eye width */
  browGapRatio: number;
  browGap: 'low' | 'average' | 'high';
  /** inner/outer corner tilt, degrees, >0 = outer corner higher */
  eyeTiltDeg: number;
  eyeSlant: 'down' | 'neutral' | 'up';
  eyeSet: 'close' | 'average' | 'wide';
  /** 0–1, how much darker the brows are than the skin (needs the image) */
  browContrast?: number;
  /** 0–1 overall strength of the features: heavy brows, strong jaw, contrast */
  intensity: number;

  // ---- version 2 (absent from reports made before it)
  /** nasion to subnasale / face length (hairline to chin) */
  noseLengthRatio?: number;
  noseLength?: 'court' | 'moyen' | 'long';
  /** width of the nostrils' wings / distance between the inner eye corners (≈ 1 by the rule of fifths) */
  noseWidthRatio?: number;
  noseWidth?: 'fin' | 'moyen' | 'large';
  /** angle at the corner of the jaw, degrees: small = angular, large = soft */
  jawAngleDeg?: number;
  jawLine?: 'anguleuse' | 'equilibree' | 'douce';
  /** iris colour, sampled from the pixels */
  iris?: { L: number; a: number; b: number; colour: IrisColour };
}

export type IrisColour = 'brun foncé' | 'marron' | 'noisette' | 'vert' | 'bleu ou gris';

// brow landmarks, tail (outer) → head (inner)
const BROW = {
  R: { upper: [70, 63, 105, 66, 107], lower: [46, 53, 52, 65, 55], lid: 159, outer: 33, inner: 133 },
  L: { upper: [300, 293, 334, 296, 336], lower: [276, 283, 282, 295, 285], lid: 386, outer: 263, inner: 362 },
};

const d = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

function browThickness(p: Point[], side: 'R' | 'L') {
  const b = BROW[side];
  return mean(b.upper.map((u, i) => d(p[u], p[b.lower[i]])));
}

function browArch(p: Point[], side: 'R' | 'L') {
  const b = BROW[side];
  const tail = p[b.upper[0]];
  const head = p[b.upper[4]];
  const len = d(tail, head);
  if (len < 1e-6) return 0;
  // distance of the three inner points from the tail → head chord, peak side only (above = smaller y)
  const dist = [1, 2, 3].map((i) => {
    const q = p[b.upper[i]];
    const t = ((q.x - tail.x) * (head.x - tail.x) + (q.y - tail.y) * (head.y - tail.y)) / (len * len);
    const fy = tail.y + t * (head.y - tail.y);
    return fy - q.y; // positive when the point is above the chord
  });
  return Math.max(0, Math.max(...dist)) / len;
}

function eyeTilt(p: Point[], side: 'R' | 'L') {
  const b = BROW[side];
  const o = p[b.outer];
  const i = p[b.inner];
  return (Math.atan2(i.y - o.y, Math.abs(i.x - o.x)) * 180) / Math.PI;
}

export function computeFeatures(p: Point[], extra: { eyeSpacingRatio: number; jawRatio: number }): FaceFeatures {
  const eyeWidth = (d(p[33], p[133]) + d(p[362], p[263])) / 2;
  const safe = eyeWidth > 1e-6 ? eyeWidth : 1;

  const browThicknessRatio = mean([browThickness(p, 'R'), browThickness(p, 'L')]) / safe;
  const browArchRatio = mean([browArch(p, 'R'), browArch(p, 'L')]);
  const gap = (side: 'R' | 'L') => {
    const b = BROW[side];
    const browBottom = mean(b.lower.slice(1, 4).map((i) => p[i].y));
    return Math.max(0, p[b.lid].y - browBottom);
  };
  const browGapRatio = mean([gap('R'), gap('L')]) / safe;
  const eyeTiltDeg = mean([eyeTilt(p, 'R'), eyeTilt(p, 'L')]);

  const f: FaceFeatures = {
    browThicknessRatio,
    browThickness: browThicknessRatio < 0.13 ? 'fine' : browThicknessRatio > 0.22 ? 'thick' : 'medium',
    browArchRatio,
    browArch: browArchRatio < 0.07 ? 'straight' : browArchRatio > 0.14 ? 'high' : 'soft',
    browGapRatio,
    browGap: browGapRatio < 0.3 ? 'low' : browGapRatio > 0.5 ? 'high' : 'average',
    eyeTiltDeg,
    eyeSlant: eyeTiltDeg < 2 ? 'down' : eyeTiltDeg > 7 ? 'up' : 'neutral',
    eyeSet: extra.eyeSpacingRatio < 0.92 ? 'close' : extra.eyeSpacingRatio > 1.1 ? 'wide' : 'average',
    intensity: 0,
  };
  f.intensity = featureIntensity(f, extra.jawRatio);
  Object.assign(f, noseAndJaw(p));
  return f;
}

const angleAt = (a: Point, o: Point, b: Point) => {
  const v1 = [a.x - o.x, a.y - o.y];
  const v2 = [b.x - o.x, b.y - o.y];
  const cos = (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(v1[0], v1[1]) * Math.hypot(v2[0], v2[1]) || 1);
  return (Math.acos(clamp(cos, -1, 1)) * 180) / Math.PI;
};

/**
 * Version 2 measurements from landmarks only. Provisional thresholds, to calibrate on real faces
 * in /labo: nose ≈ a third of the face; alar width ≈ inner-canthal distance; jaw corner 115–140°.
 */
export function noseAndJaw(p: Point[]): Pick<FaceFeatures, 'noseLengthRatio' | 'noseLength' | 'noseWidthRatio' | 'noseWidth' | 'jawAngleDeg' | 'jawLine'> {
  const faceLength = d(p[10], p[152]);
  const noseLengthRatio = faceLength > 1e-6 ? d(p[168], p[2]) / faceLength : 0;
  const canthal = d(p[133], p[362]);
  const noseWidthRatio = canthal > 1e-6 ? d(p[98], p[327]) / canthal : 0;
  // corner of the jaw (172 / 397) between the side of the face at cheek level and the chin
  const jawAngleDeg = (angleAt(p[234], p[172], p[152]) + angleAt(p[454], p[397], p[152])) / 2;
  return {
    noseLengthRatio,
    noseLength: noseLengthRatio < 0.3 ? 'court' : noseLengthRatio > 0.37 ? 'long' : 'moyen',
    noseWidthRatio,
    noseWidth: noseWidthRatio < 0.9 ? 'fin' : noseWidthRatio > 1.12 ? 'large' : 'moyen',
    jawAngleDeg,
    jawLine: jawAngleDeg < 124 ? 'anguleuse' : jawAngleDeg > 136 ? 'douce' : 'equilibree',
  };
}

/** Iris colour from a ring between pupil and limbus, both eyes; highlights and lashes are skipped. */
export function irisColour(ctx: CanvasRenderingContext2D, p: Point[]): FaceFeatures['iris'] {
  const samples: [number, number, number][] = [];
  for (const [c, edge] of [[468, 469], [473, 474]] as const) {
    const r = d(p[c], p[edge]);
    if (r < 2) continue;
    for (let k = 0; k < 16; k++) {
      const t = (k / 16) * Math.PI * 2;
      // lower half of the iris, where the eyelid and the light reflections are least
      if (Math.sin(t) < -0.2) continue;
      const x = Math.round(p[c].x + Math.cos(t) * r * 0.62);
      const y = Math.round(p[c].y + Math.sin(t) * r * 0.62);
      const px = ctx.getImageData(x, y, 1, 1).data;
      const lum = 0.2126 * px[0] + 0.7152 * px[1] + 0.0722 * px[2];
      if (lum > 200 || lum < 8) continue;
      samples.push([px[0], px[1], px[2]]);
    }
  }
  if (samples.length < 4) return undefined;
  const avg = [0, 1, 2].map((i) => samples.reduce((s, q) => s + q[i], 0) / samples.length) as [number, number, number];
  const [L, a, b] = rgbToLab(...avg);
  return { L: Math.round(L), a: Math.round(a), b: Math.round(b), colour: classifyIris(L, a, b) };
}

export function classifyIris(L: number, a: number, b: number): IrisColour {
  const chroma = Math.hypot(a, b);
  const hue = (Math.atan2(b, a) * 180) / Math.PI;
  if (b < 2 || (chroma < 8 && L > 45)) return 'bleu ou gris';
  if (hue > 95 && chroma > 8) return 'vert';
  if (L < 32) return 'brun foncé';
  if (L > 45 && hue > 70) return 'noisette';
  return 'marron';
}

function rgbToLab(r: number, g: number, b: number): [number, number, number] {
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const R = lin(r);
  const G = lin(g);
  const B = lin(b);
  const X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  const Y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  const Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
}

/** 0 = delicate features, 1 = strong features. Decides how much presence a frame should have. */
export function featureIntensity(f: Pick<FaceFeatures, 'browThicknessRatio' | 'browContrast'>, jawRatio: number): number {
  const brows = clamp((f.browThicknessRatio - 0.1) / 0.16, 0, 1);
  const jaw = clamp((jawRatio - 0.74) / 0.16, 0, 1);
  const parts = [brows, jaw];
  if (f.browContrast !== undefined) parts.push(f.browContrast);
  return Math.round(mean(parts) * 100) / 100;
}

/**
 * How much darker the brows are than the cheeks, 0–1. Sampled on the brow body
 * (between the upper and lower landmarks) against the skin below the eyes.
 */
export function browContrast(ctx: CanvasRenderingContext2D, p: Point[]): number {
  const luma = (x: number, y: number, size: number) => {
    const data = ctx.getImageData(Math.round(x - size / 2), Math.round(y - size / 2), size, size).data;
    let s = 0;
    for (let k = 0; k < data.length; k += 4) s += 0.2126 * data[k] + 0.7152 * data[k + 1] + 0.0722 * data[k + 2];
    return s / (data.length / 4) / 255;
  };
  const size = Math.max(3, Math.round(d(p[234], p[454]) / 50));
  const brow = mean(
    (['R', 'L'] as const).flatMap((side) => {
      const b = BROW[side];
      return [1, 2, 3].map((i) => luma((p[b.upper[i]].x + p[b.lower[i]].x) / 2, (p[b.upper[i]].y + p[b.lower[i]].y) / 2, size));
    })
  );
  const skin = mean([50, 280].map((i) => luma(p[i].x, p[i].y, size)));
  return Math.round(clamp((skin - brow) / Math.max(skin, 0.05) / 0.6, 0, 1) * 100) / 100;
}

export const FEATURE_LABELS = {
  browThickness: { fine: 'fins', medium: 'moyens', thick: 'épais' },
  browArch: { straight: 'droits', soft: 'légèrement arqués', high: 'très arqués' },
  browGap: { low: 'bas sur les yeux', average: 'à bonne hauteur', high: 'haut perchés' },
  eyeSlant: { down: 'tombants', neutral: 'droits', up: 'relevés vers les tempes' },
  eyeSet: { close: 'rapprochés', average: 'écartés normalement', wide: 'écartés' },
  noseLength: { court: 'court', moyen: 'de longueur moyenne', long: 'long' },
  noseWidth: { fin: 'fin', moyen: 'de largeur moyenne', large: 'large' },
  jawLine: { anguleuse: 'anguleuse', equilibree: 'équilibrée', douce: 'douce' },
} as const;
