import type { RGB, PaintMode, PigmentProps } from '@/types';

export function subtractiveMix(c1: RGB, c2: RGB, d1: number, d2: number): RGB {
  const r1 = c1[0] / 255, g1 = c1[1] / 255, b1 = c1[2] / 255;
  const r2 = c2[0] / 255, g2 = c2[1] / 255, b2 = c2[2] / 255;

  const cy1 = 1 - r1, mg1 = 1 - g1, yl1 = 1 - b1;
  const cy2 = 1 - r2, mg2 = 1 - g2, yl2 = 1 - b2;

  const total = d1 + d2;
  const w1 = total > 0 ? d1 / total : 0.5;
  const w2 = total > 0 ? d2 / total : 0.5;

  const cy = cy1 * w1 + cy2 * w2;
  const mg = mg1 * w1 + mg2 * w2;
  const yl = yl1 * w1 + yl2 * w2;

  return [
    (1 - cy) * 255,
    (1 - mg) * 255,
    (1 - yl) * 255
  ];
}

export function watercolorMix(
  existingR: number, existingG: number, existingB: number, existingD: number,
  newR: number, newG: number, newB: number, newAmount: number,
  granulation: number, paperAbsorption: number, paperRoughness: number
): { r: number; g: number; b: number; d: number } {
  const seepRate = 0.3 + paperAbsorption * 0.5;
  const seepAmount = newAmount * seepRate;

  const granEffect = 1.0 + (paperRoughness - 0.5) * granulation;
  const effectiveSeep = seepAmount * granEffect;

  const totalD = existingD + effectiveSeep;
  const w1 = totalD > 0 ? existingD / totalD : 0.5;
  const w2 = totalD > 0 ? effectiveSeep / totalD : 0.5;

  const r = existingR * w1 + newR * w2;
  const g = existingG * w1 + newG * w2;
  const b = existingB * w1 + newB * w2;
  const d = Math.min(1, existingD + effectiveSeep * 0.7);

  return { r, g, b, d };
}

export function oilMix(
  existingR: number, existingG: number, existingB: number, existingD: number,
  newR: number, newG: number, newB: number, newAmount: number,
  stackingWeight: number, opacity: number
): { r: number; g: number; b: number; d: number } {
  const coverage = newAmount * opacity * stackingWeight;
  const t = Math.min(1, coverage);

  const r = existingR * (1 - t) + newR * t;
  const g = existingG * (1 - t) + newG * t;
  const b = existingB * (1 - t) + newB * t;
  const d = Math.min(1, existingD + newAmount * 0.5);

  return { r, g, b, d };
}

export function mixPaint(
  existingR: number, existingG: number, existingB: number, existingD: number,
  color: RGB, amount: number,
  mode: PaintMode, pigment: PigmentProps,
  paperAbsorption: number, paperRoughness: number
): { r: number; g: number; b: number; d: number } {
  if (mode === 'watercolor') {
    return watercolorMix(
      existingR, existingG, existingB, existingD,
      color[0], color[1], color[2], amount,
      pigment.granulation, paperAbsorption, paperRoughness
    );
  } else {
    return oilMix(
      existingR, existingG, existingB, existingD,
      color[0], color[1], color[2], amount,
      pigment.stackingWeight, pigment.opacity
    );
  }
}
