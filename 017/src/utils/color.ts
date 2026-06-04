import type { RGB } from '@/types';

export const rgbToHex = (rgb: RGB): string => {
  return '#' + rgb.map(c => {
    const hex = Math.round(Math.max(0, Math.min(255, c))).toString(16);
    return hex.length === 1 ? '0' + hex : hex;
  }).join('');
};

export const hexToRgb = (hex: string): RGB => {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result ? [
    parseInt(result[1], 16),
    parseInt(result[2], 16),
    parseInt(result[3], 16)
  ] : [0, 0, 0];
};

export const rgbToString = (rgb: RGB): string => {
  return `rgb(${Math.round(rgb[0])}, ${Math.round(rgb[1])}, ${Math.round(rgb[2])})`;
};

export const rgbToRgbaString = (rgb: RGB, alpha: number): string => {
  return `rgba(${Math.round(rgb[0])}, ${Math.round(rgb[1])}, ${Math.round(rgb[2])}, ${alpha})`;
};

export const mixColors = (color1: RGB, color2: RGB, ratio: number): RGB => {
  const t = Math.max(0, Math.min(1, ratio));
  return [
    color1[0] * (1 - t) + color2[0] * t,
    color1[1] * (1 - t) + color2[1] * t,
    color1[2] * (1 - t) + color2[2] * t,
  ];
};

export const hslToRgb = (h: number, s: number, l: number): RGB => {
  let r, g, b;

  if (s === 0) {
    r = g = b = l;
  } else {
    const hue2rgb = (p: number, q: number, t: number) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1/6) return p + (q - p) * 6 * t;
      if (t < 1/2) return q;
      if (t < 2/3) return p + (q - p) * (2/3 - t) * 6;
      return p;
    };

    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1/3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1/3);
  }

  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
};

export const getLuminance = (rgb: RGB): number => {
  const [r, g, b] = rgb.map(c => c / 255);
  return 0.299 * r + 0.587 * g + 0.114 * b;
};

export const getContrastColor = (rgb: RGB): RGB => {
  return getLuminance(rgb) > 0.5 ? [0, 0, 0] : [255, 255, 255];
};
