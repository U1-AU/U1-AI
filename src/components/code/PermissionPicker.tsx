export type Permission = 'ask' | 'edits' | 'auto' | 'plan';

const OPTIONS: Array<[Permission, string, string]> = [
  ['ask', 'Ask first', 'Prompts for approval before every file edit and command.'],
  ['edits', 'Accept edits', 'Applies file edits automatically. Still asks before deletions, commands, and hidden files.'],
  ['auto', 'Autonomous', 'Edits files, builds, and runs tests automatically. Still asks before deletions, moves, commits, network access, or high-risk actions. Requires the macOS sandbox.'],
  ['plan', 'Plan only', 'Plan mode allows read-only file inspection without modifying files.'],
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
      aria-label="Execution permissions"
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
