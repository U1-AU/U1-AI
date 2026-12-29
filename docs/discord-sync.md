# Discord updates

The canonical workflow is [discord-sync.yml](../.github/workflows/discord-sync.yml).
Existing configured project webhooks continue to receive allowlisted event metadata.
Public-channel mirroring requires explicit public repository metadata and a public update event.
The workflow does not read commit messages, PR titles or bodies, release notes, file lists, screenshots or app data.
Build screenshots use synthetic data via [build-update.yml](../.github/workflows/build-update.yml) and remain separate, short-lived GitHub Actions artifacts; review them before sharing.

## Operational boundaries & rollback

- Local macOS helper scripts referenced in repo instructions (`/Users/u1/.../log-update.mjs`) are optional and non-blocking when running in remote Linux CI/cloud environments; GitHub Actions remains the authoritative remote delivery path.
- Never attach `.env*`, tokens, webhook URLs, databases, user chats, or private screenshots to Discord notifications.
- Rollback: revert `.github/workflows/discord-sync.yml` or remove the repository webhook secrets to disable delivery immediately without affecting application builds.
