import type { ImageMaker, ImageRequest } from '../shared/types.js';

/**
 * Everyday requests from the one chat box (Wave 17). People type "make me a photo of a red fox" the
 * way they would in ChatGPT or Claude, without choosing a picture tool first. This module recognises
 * such a request and picks a picture maker for it.
 */

const MAKE = /\b(make|create|generate|draw|paint|sketch|design|render|produce|imagine|give me|show me)\b/i;
const PICTURE = /\b(image|picture|photo|photograph|pic|illustration|drawing|painting|artwork|art|logo|icon|wallpaper|poster|portrait|sticker|banner|thumbnail|cover|avatar)s?\b/i;
const NOT_A_REQUEST = /\b(describe|analy[sz]e|explain|read|what('?s| is) in|caption|transcribe|look at|check|resize|compress|convert)\b.{0,30}\b(this|the|my|attached|that)\b/i;

export function wantsPicture(text: string, hasAttachedImage = false): boolean {
  const t = text.trim();
  if (!t || t.length > 2000) return false;
  if (NOT_A_REQUEST.test(t)) return false;
  if (/^(draw|paint|sketch|imagine)\b/i.test(t)) return true;
  // "make it a photo" with a picture attached asks to change that picture, which still means a picture.
  const asked = MAKE.test(t) && PICTURE.test(t);
  if (!asked) return false;
  // A coding request that mentions an icon or a logo file is not a picture request.
  if (/\b(component|css|svg file|html|react|function|code|repo|button)\b/i.test(t) && !hasAttachedImage) return false;
  return true;
}

/** Prefers a maker on this computer, then the quick cloud model. */
export function pickPictureMaker(makers: ImageMaker[]): ImageRequest | undefined {
  const maker = makers.find((m) => m.id === 'local') ?? makers.find((m) => /flare/i.test(m.id)) ?? makers[0];
  return maker ? { maker: maker.id, shape: 'auto', quality: 'auto' } : undefined;
}

export const NO_PICTURE_MAKER =
  'To make pictures, add an OpenAI key under Models → Cloud, or open Draw Things or Stable Diffusion on this Mac. Then ask again.';
