# Searchable approvals and plugin scopes (AUD-15)

- The assistant message is the canonical proposal order. The pending store uses reverse insertion order, so neither its order nor the incoming decision array is authoritative.
- A batch must reference distinct pending IDs from the same chat and message. Approving a later item requires deciding on earlier pending items. Rejections can be made independently. A failed approved action leaves later approvals waiting.
- File and command approvals bind to their recorded workspace path; connector calls bind to a digest of connector configuration. Changed/disabled or legacy unbound connector proposals require a fresh proposal. Remote destination labels omit URL credentials and query strings.
- Remembered permission is applied only after a successful action, and requires the current scope and command policy. Background commands do not count as successful until completed; the user can grant permission again on a later completed call. Connector permission confirmation explains that the grant spans chats and arguments; outside-content protections still apply.
- Review shows actions, risk, recorded path, command, destination, arguments and available file diff. Search disables bulk approval while filtered. Installed plugins are searchable by hooks, connector scope, enabled state and component names without indexing URL credentials or private program arguments.

## Verification and boundaries

Six isolated policy regressions plus three existing outside-content policy tests passed. Type checking passes. The real HTTP integration suite includes duplicate and out-of-order submissions; CI still must verify it. Native UI interactions, connector authentication changes, filesystem identity changes via symlinks, and actual connector behavior are not established by this slice. Connector configuration fingerprints do not attest the executable binary or remote service identity. Existing permissions remain user-revocable; no broad permission migration is performed.
