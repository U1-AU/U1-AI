/**
 * A model can put private text into an image address, and loading it would send that text out.
 * So an image in an answer is a link until the user opens it.
 */
export function MarkdownImage({ src, alt }: { src?: string | Blob; alt?: string }) {
  if (typeof src !== 'string') return null;
  if (src.startsWith('data:image/')) return <img src={src} alt={alt} />;
  return (
    <a href={src} target="_blank" rel="noreferrer">
      {alt ? `Image: ${alt}` : 'Open image'}
    </a>
  );
}
