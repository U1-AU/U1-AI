import type { ImageQuality, ImageShape } from './types.js';

/** `size` is for OpenAI. `local` is for an app on this computer, which uses its own size without one. */
export const SHAPES: Record<ImageShape, { label: string; size: string; local?: [number, number]; ratio: number }> = {
  auto: { label: 'Best fit', size: 'auto', ratio: 1 },
  square: { label: 'Square', size: '1024x1024', local: [1024, 1024], ratio: 1 },
  wide: { label: 'Wide', size: '1536x1024', local: [1216, 832], ratio: 3 / 2 },
  tall: { label: 'Tall', size: '1024x1536', local: [832, 1216], ratio: 2 / 3 },
};

export const IMAGE_QUALITIES: Array<[ImageQuality, string]> = [
  ['auto', 'Automatic'],
  ['low', 'Low, cheapest'],
  ['medium', 'Medium'],
  ['high', 'High'],
  ['xhigh', 'Extra high'],
  ['max', 'Max, slowest'],
];

/** Whether a message asks for a picture, so that U1 can offer to make one. */
export const asksForImage = (text: string) =>
  /^\W*(please\s+|can you\s+|could you\s+)?(make|draw|create|generate|paint|design|sketch|give|show)\b(?=[^.?!\n]{0,80}\b(image|picture|photo|illustration|drawing|painting|logo|poster|wallpaper|icon|sticker)\b)(?![^.?!\n]{0,80}\b(html|svg|css|code|component|function|page|app|website|script|dockerfile|docker|chart|gallery|editor|viewer)\b)/i.test(text);
