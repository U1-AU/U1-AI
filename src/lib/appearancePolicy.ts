export type VisualMode = 'hidden' | 'static' | 'animated';
export interface AppearancePreferences {
  reduceMotion?: boolean;
  highContrast?: boolean;
}
export const effectiveMotion = (preference: boolean | undefined, system: boolean): boolean => preference === true || system;
export const effectiveContrast = (preference: boolean | undefined, system: boolean): boolean => preference === true || system;

/** Hidden effects must neither animate nor redraw. Reduced motion is always static. */
export function visualMode(visible: boolean, intersecting: boolean, reducedMotion: boolean): VisualMode {
  if (!visible || !intersecting) return 'hidden';
  return reducedMotion ? 'static' : 'animated';
}
export function contrastRatio(a: string, b: string): number {
  const luminance = (color: string) => {
    const channels = color.replace('#', '').match(/.{2}/g)?.map((v) => Number.parseInt(v, 16) / 255);
    if (!channels || channels.length !== 3 || channels.some((v) => !Number.isFinite(v))) throw new Error('Expected six-digit hex color');
    const linear = channels.map((s) => s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4);
    return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  };
  const values = [luminance(a), luminance(b)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}
