# Discord updates

The canonical workflow is [discord-sync.yml](../.github/workflows/discord-sync.yml).
Existing configured project webhooks continue to receive allowlisted event metadata.
Public-channel mirroring requires explicit public repository metadata and a public update event.
The workflow does not read commit messages, PR titles or bodies, release notes, file lists, screenshots or app data.
Build screenshots use synthetic data and remain separate, short-lived GitHub Actions artifacts; review them before sharing.
