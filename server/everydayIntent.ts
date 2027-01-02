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

/** Plain chat image requests are free/local; a paid cloud maker requires an explicit choice. */
export function pickPictureMaker(makers: ImageMaker[]): ImageRequest | undefined {
  const maker = makers.find((m) => m.id === 'local');
  return maker ? { maker: maker.id, shape: 'auto', quality: 'auto' } : undefined;
}

export const NO_PICTURE_MAKER =
  'To make pictures for free locally, open Draw Things or a Stable Diffusion-compatible engine on this computer with its HTTP API on (port 7860). Then ask again. You can also explicitly choose a paid image maker in Picture mode.';

const SITE = /\b(website|web site|site|landing page|home ?page|web page|webpage|portfolio|online store|web app)\b/i;
const BUILD = /\b(make|build|create|design|code|generate|set up|give me|spin up)\b/i;

/** "Make me a website for my cafe" asks for files to be made, so it goes to the coding agent. */
export function wantsWebsite(text: string): boolean {
  const t = text.trim();
  if (!t || t.length > 4000) return false;
  if (/\b(what|which|how|why|recommend|best|compare)\b.{0,40}\b(website|site)s?\b.*\?$/i.test(t)) return false;
  return BUILD.test(t) && SITE.test(t);
}

/** A short, safe folder name for a new website, taken from the request. */
export function websiteFolderName(text: string, now = new Date()): string {
  const about = text.match(/\bfor\s+(?:my\s+|a\s+|an\s+|the\s+)?([a-z0-9][a-z0-9 '&-]{1,40})/i)?.[1] ?? 'website';
  const slug = about.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'website';
  const stamp = now.toISOString().slice(0, 10);
  return `${slug}-${stamp}`;
}

export const WEBSITE_BRIEF =
  'Build this as a complete, modern website in this folder: an index.html with its own CSS and JavaScript files, responsive on phones, with smooth animation and no outside tracking. When it is done, say which file to open to see it.';
