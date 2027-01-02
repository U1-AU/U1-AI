import { BookOpen, ChevronDown } from 'lucide-react';

/** Transparent, local review before using or enabling instructions. Never executes or interprets them. */
export function CatalogInstructions({ instructions }: { instructions?: string }) {
  if (!instructions?.trim()) return null;
  return (
    <details className="cat-instructions">
      <summary><BookOpen aria-hidden="true" /> Review instructions <ChevronDown aria-hidden="true" /></summary>
      <pre className="cat-part-text custom-scroll" tabIndex={0}>{instructions}</pre>
    </details>
  );
}
