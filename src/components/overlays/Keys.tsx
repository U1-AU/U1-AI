/** Keyboard keys drawn as small caps of glass. `keys` is the keys in order with spaces between, such as "⌘ K". */
export function Keys({ keys, className }: { keys: string; className?: string }) {
  const parts = keys.split(' ').filter(Boolean);
  if (!parts.length) return null;
  return (
    <span className={['ov-keys', className].filter(Boolean).join(' ')}>
      {parts.map((part, index) => (
        <kbd key={part + index} className="ov-kbd">
          {part}
        </kbd>
      ))}
    </span>
  );
}
