export type Permission = 'ask' | 'edits' | 'auto' | 'plan';

const OPTIONS: Array<[Permission, string, string]> = [
  ['ask', 'Ask first', 'U1 asks before every edit and command.'],
  ['edits', 'Accept edits', 'U1 saves file edits without asking. It still asks before deletions, commands and hidden files.'],
  ['auto', 'Work by itself', 'U1 edits files, builds and tests without asking. It still asks before it deletes, moves or commits, goes online, or does something risky. Commands need the macOS sandbox for this.'],
  ['plan', 'Plan only', 'U1 can read files but cannot change anything.'],
];

export function PermissionPicker({
  value,
  disabled,
  onChange,
}: {
  value: Permission;
  disabled: boolean;
  onChange: (value: Permission) => void;
}) {
  return (
    <select
      className="permission"
      aria-label="What U1 may do"
      title={OPTIONS.find(([id]) => id === value)?.[2]}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value as Permission)}
    >
      {OPTIONS.map(([id, label, hint]) => (
        <option key={id} value={id} title={hint}>
          {label}
        </option>
      ))}
    </select>
  );
}
