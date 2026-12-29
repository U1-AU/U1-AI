import { useEffect, useState, type ReactNode } from 'react';
import { brandOf, loadBrand } from '../lib/brands';

interface Props {
  /** A model id, a company, a connector's name, address or command: the first that fits a company decides. */
  of: Array<string | undefined | null> | string | undefined;
  size?: number;
  /** Shown when no company's logo fits, such as one of U1's own skills */
  fallback?: ReactNode;
  className?: string;
}

/** The company's own logo, at icon size, beside the thing it makes. */
export function BrandIcon({ of, size = 18, fallback = null, className }: Props) {
  const slug = brandOf(...(Array.isArray(of) ? of : [of]));
  const [svg, setSvg] = useState('');
  useEffect(() => {
    let live = true;
    setSvg('');
    if (slug) void loadBrand(slug).then((text) => live && setSvg(text));
    return () => { live = false; };
  }, [slug]);
  if (!slug) return <>{fallback}</>;
  return (
    <span
      className={['brand-icon', className].filter(Boolean).join(' ')}
      data-brand={slug}
      aria-hidden="true"
      style={{ width: size, height: size }}
      // The files are this app's own, checked in under src/assets/brands.
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
