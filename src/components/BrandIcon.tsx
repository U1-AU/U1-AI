import { useEffect, useState, type ReactNode } from 'react';
import { BRAND_SLUGS, brandOf, loadBrand } from '../lib/brands';

interface Props {
  /** A model id, a company, a connector's name, address or command: the first that fits a company decides. */
  of: Array<string | undefined | null> | string | undefined;
  /** Explicit verified bundled source mark. Never an external URL. */
  slug?: string;
  size?: number;
  /** Shown when no company's logo fits, such as one of U1's own skills */
  fallback?: ReactNode;
  className?: string;
}

/** The company's own logo, at icon size, beside the thing it makes. */
export function BrandIcon({ of, slug: sourceMark, size = 18, fallback = null, className }: Props) {
  const slug = sourceMark ? (BRAND_SLUGS.has(sourceMark) ? sourceMark : undefined) : brandOf(...(Array.isArray(of) ? of : [of]));
  const [loaded, setLoaded] = useState<{ slug: string; svg: string }>();
  useEffect(() => {
    let live = true;
    if (slug) void loadBrand(slug).then((svg) => {
      if (live && svg) setLoaded({ slug, svg });
    }).catch(() => { /* Retain the fallback if the asset cannot be loaded. */ });
    return () => { live = false; };
  }, [slug]);
  if (!slug) return <>{fallback}</>;
  const svg = loaded?.slug === slug ? loaded.svg : '';
  return (
    <span
      className={['brand-icon', className].filter(Boolean).join(' ')}
      data-brand={slug}
      aria-hidden="true"
      style={{ width: size, height: size }}
    >
      {svg ? <span className="brand-icon-art" dangerouslySetInnerHTML={{ __html: svg }} /> : fallback}
    </span>
  );
}
