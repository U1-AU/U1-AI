# U1's native skill library, upstream catalog and Trend Radar

U1's first-party skill packs are included out of the box and automatically selected for relevant requests, with no extra dependency or account. Their source links identify public workflows which inspired the U1-native methods; they are not copies of those plugins or promises of identical features.

The dated upstream catalog contains **250 real, distinct SKILL.md paths from 18 public repositories/collections**, pinned to verified repository commit IDs. It includes official Anthropic and Codex sources, Ponytail, UI/UX Pro Max, Caveman, Career Ops, Taste, Matt Pocock, Superpowers, Agent Reach, Impeccable, Supabase, GitHub and RES. The collection is curated for coverage and ordered by source repository stars at capture time, not individual skill installation or a claim of official top-250 ranking. The manifest is metadata, not the upstream instructions. File-specific licenses, dependencies and permissions require review.

- Open **Plugins → Skills → From GitHub** to browse the pinned list, search by publisher or skill, and review a specific instruction file. U1 saves its source link on import and prevents repeated imports from the same reviewed pin through the catalog.
- Native workflows are already available under Skills and chat Options, with bounded task matching. They use the existing U1 tools and approval boundaries.
- Trend Radar explicitly refreshes a fixed public GitHub query for Claude-skill repositories updated in the last 30 days, ranked by stars. It shows real observed growth only after a second successful refresh; if GitHub is unavailable it labels a previous observation rather than making one up. No chat, workspace or account data is included in the search.
- The AI agents/Bots section has specialist starters for neuroscience, data science, forensic evidence, legal research, history, repository engineering, Supabase, security, design, career operations and trends. Creating a profile does not start an autonomous task or grant permissions; choose a model, review instructions, and explicitly schedule/run it.
- Upstream script bundles, dynamic shell context, external accounts, plugins and MCP are not installed or executed just because a source is listed. A human must review them and deliberately authorize any executable integration. U1's free-only model policy remains independent.

Snapshot: 2027-01-02. The exact source commits and paths are in `shared/skillCatalog.json`.
