# Backup export consent (AUD-03, U1-0138)

- The API and direct export primitive now require a valid password unless the caller explicitly chooses plaintext. Missing, ambiguous, mistyped or blank input fails before data is collected.
- The user interface defaults to a required password, previews the included data categories, and separates plaintext export behind a clear warning and affirmative confirmation.
- Successful export responses are marked no-store. The existing encrypted format and legacy plaintext restore support are unchanged.
- Two dependency-free policy tests passed on Node 26.15.1 (macOS x64). The integration tests cover encrypted export format, cross-profile restoration, wrong passwords, rollback, interrupted restore, archive allowlists and the new denial cases.
- Full integration CI and live interface verification remain pending. No actual profile or backup was accessed.
