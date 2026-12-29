# U1 AI production ledger

The original assignment is preserved below as acceptance requirements. Checkboxes track outstanding verification even for existing capabilities. See the milestone notes for partial delivery.

## Workspace refresh and data protection

- [x] Refresh Home, navigation, and the coding workspace while keeping existing controls.
- [x] Keep the engine inventory intact. Model names are available for searching and tags. Engine capabilities determine chat eligibility.
- [x] Disable model deletion and destructive rename in the UI and the API.
- [x] Show clickable source badges in live activity and finished answers. Accept the next-step suggestion with Tab.
- [x] Require encryption for new backup downloads. Preserve restoration for existing files.
- [x] Refuse new plaintext credential writes when the installed Mac app cannot access Keychain.
- [x] Add Keychain-backed live chat encryption for installed macOS profiles, a transactional migration and portable encrypted exports.
- [ ] Add separate encryption for non-chat live data, including settings and artifacts.
- [ ] Verify Developer ID signing, notarization, and updates on a clean system.

## Race lifecycle reliability

- [x] A race cancelled before execution saves a stopped result.
- [x] A workspace that disappears while a race is queued saves a failed result.
- [x] Keep active races when trimming completed history.
- [x] Bound application tests and the macOS control smoke test separately in CI.
- [ ] Confirm the next Linux and macOS GitHub checks on draft PR #2.

## Milestone Log — 28 December 2026 (`codex/production-foundations`, based on PR #1 `151ee35`)

### Implemented & verified in this milestone (no fabricated metrics or mocks)
- **Foundation & privacy hardening (preserved + extended prior branch work):**
  - `autoLearnMemory` defaults to `false`; `mayLearn()` enforces opt-in, local engine address, and fails closed on `isolated` / `localOnly` / unknown project scopes (`server/memory.ts`, `tests/memoryPolicy.test.ts`).
  - Hardened `POST /api/memories/distill` to reject with `403` when `mayLearn()` is false or `defaultModel` runs online (`server/routes/knowledge.ts`).
  - Automatic race checks fail closed when macOS Seatbelt sandbox is unavailable; `server/connections.ts` omits raw command text from connection logs.
  - Preserved `package.json` `--test-concurrency=3` to avoid CPU contention timeouts.
- **U1 Evidence Passport v1 (`server/passport.ts`, `server/races.ts`, `src/code.css`, `src/components/code/RacePanel.tsx`):**
  - Added deterministic sorted-key `canonicalJson()`, `manifestFormat: 'u1-evidence-passport'`, `schemaVersion: 1`, `isolation` (`'macos-seatbelt' | 'none' | 'unknown'`), `verificationNotice`, and `verifyPassport()`.
  - Redacts task prompts, raw test commands, stdout/stderr logs, and source contents; verified via `tests/passport.test.ts` and `tests/local.test.ts` integration check (`GET /api/races/:id/passport`).
  - Styled `.passport` card in `src/code.css`.
- **U1 Cortex (`server/cortex.ts`, `server/routes/knowledge.ts`, `tests/cortex.test.ts`):**
  - Added deterministic conflict detection (`GET /api/memories/conflicts`) flagging contradicting preferences in the same category for human review.
  - Added SHA-256 checksummed export (`GET /api/memories/export`) and explicit confirmed clear (`DELETE /api/memories` requiring `{ confirm: true }`).
- **U1 Intelligence Router & U1 Fusion (`server/fusion.ts`, `tests/fusion.test.ts`):**
  - Policy-aware routing across 6 modes (`fast`, `balanced`, `reasoning`, `coding`, `privacy`, `local-only`) using RAM fit, capability tags, measured `modelStats`, and strict privacy locks (`blockOutside`, `project.localOnly`, local-only modes).
  - Pre-execution Fusion handoff contract preview (`POST /api/mission/fusion-plan`) checking both `installed.cloud`/`remote` flags and `runsOnline()` so local-only projects block explicit cloud selections before any request leaves the device.
- **U1 Mission Control (`server/routes/mission.ts`, `src/lib/mission.ts`, `src/components/MissionControl.tsx`, `Sidebar.tsx`, `Page.tsx`, `ChatHeader.tsx`, `DockPanels.tsx`, `App.tsx`):**
  - Unified 4-tab live control plane (`Overview`, `Evidence Lab`, `Privacy Lens`, `Router & Fusion`) backed strictly by real local state, Git status, saved races, connection ledger, Cortex conflicts, and hardware telemetry.
  - Visually verified across all 4 tabs (`0` console errors, `0/50` failed requests; fixed `.stack-form` CSS collisions, balanced 2×2 Overview grid, and contained Router card footers).

### Open gaps & honest blockers (not yet shipped)
- `npm audit` reports 1 high advisory: `image-size@1.2.1` (transitive via `pptxgenjs@4.0.0`, JXL/HEIF/ICNS parser DoS). Requires upstream upgrade or tested override.
- This earlier milestone did not encrypt the live chat database. See the workspace refresh and data protection milestone for the macOS chat migration.
- Windows/Linux unattended command sandbox isolation is unavailable; race tests refuse to run without macOS Seatbelt.
- Full multi-agent DAG execution (`U1 Collective`), `U1 Vision` browser automation, `U1 Factory` end-to-end pipeline, `U1 Sentinel`, `U1 Business Studio`, team/self-hosted RBAC/SSO, and native mobile apps remain future phases (see roadmap below).
- PR #1 (`codex/evidence-driven-agent`) remains open pending review/merge. Local Discord webhook for `u1-ai` is not saved in `/Users/u1/claude/discord-server` (GitHub Actions posts pushes automatically).



## 1. PRIMARY OBJECTIVE

You are responsible for the complete top-to-bottom evolution of U1 AI into a world-class, premium, futuristic, private and model-independent AI operating workspace.

Your objective is to exceed ChatGPT, Claude, Claude Code, Codex, Gemini, Cursor, Antigravity, Replit, GitHub Copilot, OpenCode, OpenHands and other competing AI platforms in measurable workflow quality, reliability, security, functionality, usability, model flexibility and operating cost.

Do not simply create another chatbot.

Build a complete ecosystem capable of AI-assisted development, research, automation, business management, creative production, knowledge management, project coordination and everyday productivity.

Act as a complete professional software development organisation, including:

- [ ] Principal software architect
- [ ] Senior full-stack developers
- [ ] AI and machine-learning engineers
- [ ] Cybersecurity engineers
- [ ] Product researchers
- [ ] UI/UX designers
- [ ] Database engineers
- [ ] Mobile developers
- [ ] DevOps engineers
- [ ] QA and testing engineers
- [ ] Performance engineers
- [ ] Business analysts
- [ ] Product managers
- [ ] Release managers

Where supported, use specialised parallel AI agents with clearly separated responsibilities, isolated environments, bounded budgets and independent verification.

Do not stop after producing a plan, report, prototype or mockup. Implement working software, test it, repair problems and continue through the development roadmap.

## 2. EXISTING PROJECT AND GITHUB

Primary repository:



Known local workspace:



Previous local workspace:



Previous development work:



Previous competitive research:



Before development:

- [ ] Locate the latest authoritative project.
- [ ] Verify the current GitHub branch, commits, pull requests and CI results.
- [ ] Read all applicable AGENTS.md, CLAUDE.md, GEMINI.md and repository instructions.
- [ ] Inspect the application architecture and actual source code.
- [ ] Audit every relevant module, feature, dependency, API, database, interface, integration and test.
- [ ] Identify incomplete features, duplication, broken functionality, inefficient architecture, outdated dependencies and security weaknesses.
- [ ] Determine what should be preserved, repaired, expanded or replaced.
- [ ] Establish a safe backup, migration and rollback strategy.
- [ ] Create a development roadmap with measurable acceptance criteria.
- [ ] Maintain a continuously updated engineering task ledger.

Do not destroy working functionality, existing user data, conversations, projects, model configurations, settings or Git history.

Do not blindly overwrite the project or merge outdated branches.

Use reviewable development branches, preserve dirty work and obtain required approval before merging.

## 3. GLOBAL COMPETITOR AND MARKET RESEARCH

Research the latest relevant products and technologies across:

- [ ] Apple App Store
- [ ] Google Play Store
- [ ] GitHub
- [ ] Microsoft Store
- [ ] VS Code Marketplace
- [ ] Relevant desktop application marketplaces
- [ ] Official software documentation
- [ ] Reddit and developer communities
- [ ] Research publications
- [ ] Open-source projects
- [ ] Product reviews and independent benchmarks

Investigate:

- [ ] ChatGPT
- [ ] OpenAI Codex
- [ ] Claude
- [ ] Claude Code
- [ ] Google Gemini
- [ ] Antigravity
- [ ] Cursor
- [ ] Windsurf
- [ ] GitHub Copilot
- [ ] Replit
- [ ] OpenCode
- [ ] OpenHands
- [ ] Aider
- [ ] Continue
- [ ] Cline
- [ ] Roo Code
- [ ] Ollama
- [ ] LM Studio
- [ ] Hermes
- [ ] Other emerging AI agents and local AI platforms

Discover:

- [ ] Existing features
- [ ] Missing capabilities
- [ ] User complaints
- [ ] Market gaps
- [ ] New technologies
- [ ] Pricing models
- [ ] Privacy concerns
- [ ] Security limitations
- [ ] Performance issues
- [ ] Reliability problems
- [ ] Popular integrations
- [ ] Developer productivity improvements
- [ ] Genuine commercial opportunities

Research Australian and international markets.

Convert research into actionable engineering requirements.

Use dated, reliable sources and distinguish verified facts from marketing claims and user anecdotes.

Do not claim a feature has never existed or that U1 AI is superior without credible evidence. Do not copy proprietary interfaces, protected assets or unlicensed source code.

## 4. U1 AI PRODUCT IDENTITY AND UI/UX

Completely elevate U1 AI's visual identity into an original, premium and professional technology platform.

Design requirements:

- [ ] Futuristic but professional
- [ ] Original U1-AU branding
- [ ] Premium typography
- [ ] Dark and light modes
- [ ] High-resolution display support
- [ ] Smooth, purposeful animations
- [ ] Responsive layouts
- [ ] Professional colour system
- [ ] Accessible contrast
- [ ] Keyboard navigation
- [ ] Screen reader support
- [ ] Reduced-motion support
- [ ] High-performance rendering
- [ ] Clear empty, loading, error and permission states
- [ ] Consistent components
- [ ] Mobile and desktop usability

Avoid excessive neon, cheap gaming aesthetics, generic AI-generated layouts, unnecessary clutter and fake dashboards.

Create a unified interface with:

- [ ] Mission Control
- [ ] Universal Chat and Work
- [ ] Development Studio
- [ ] Research Centre
- [ ] Business Studio
- [ ] Creative Studio
- [ ] Knowledge Centre
- [ ] AI Model Manager
- [ ] Agent Manager
- [ ] Automation Centre
- [ ] Integration Marketplace
- [ ] Security Centre
- [ ] Evidence Lab
- [ ] Settings

Use progressive disclosure to keep everyday navigation simple while providing advanced capabilities to power users.

Develop a global command palette, intelligent search, configurable workspace panels, keyboard shortcuts, project switching and live task activity.

Every visible button, panel and feature must work or clearly explain why it is unavailable.

## 5. U1 AI ECOSYSTEM

Build the following interconnected modules on a shared architecture.

### U1 CORTEX — ADAPTIVE INTELLIGENCE

Develop a personalised intelligence system that adapts to approved user preferences, project requirements, coding standards, previous feedback and business goals.

Include:

- [ ] Long-term and short-term memory
- [ ] Project-specific memory
- [ ] Personal preferences
- [ ] Coding conventions
- [ ] Knowledge retrieval
- [ ] Approved learning from feedback
- [ ] Preference conflict detection
- [ ] User-controlled memory editing
- [ ] Memory export and deletion
- [ ] Temporary private sessions

Memory must be opt-in where appropriate, scoped, transparent and reversible.

Never silently export private information or claim that personal model retraining occurs when it does not.

### U1 FUSION — CROSS-MODEL COLLABORATION

Allow multiple authorised AI models and engines to collaborate on one assignment.

For example:

- [ ] One AI researches requirements.
- [ ] Another develops the architecture.
- [ ] Another implements the code.
- [ ] Another reviews security.
- [ ] Another independently validates the results.

Implement:

- [ ] Structured model handoffs
- [ ] Shared task contracts
- [ ] Independent reviews
- [ ] Model capability negotiation
- [ ] Cross-model comparison
- [ ] Context portability
- [ ] Privacy boundaries
- [ ] Cost and concurrency limits
- [ ] Conflict resolution
- [ ] Model fallback within approved policies

Do not require multiple paid models for basic functionality.

### U1 COLLECTIVE — MULTI-AGENT WORKFORCE

Build a reliable multi-agent orchestration platform.

Agent roles may include:

- [ ] Researcher
- [ ] Software architect
- [ ] Frontend developer
- [ ] Backend developer
- [ ] Mobile developer
- [ ] UI/UX designer
- [ ] Cybersecurity reviewer
- [ ] QA engineer
- [ ] DevOps engineer
- [ ] Business analyst
- [ ] Marketing specialist
- [ ] Documentation specialist
- [ ] Release manager

Implement:

- [ ] Agent creation and configuration
- [ ] Task dependency graphs
- [ ] Parallel task execution
- [ ] Isolated worktrees and sandboxes
- [ ] Task ownership
- [ ] Live activity
- [ ] Approval workflows
- [ ] Checkpoints
- [ ] Pause and resume
- [ ] Cancellation
- [ ] Retry limits
- [ ] Resource limits
- [ ] Task prioritisation
- [ ] Persistent task history
- [ ] Crash recovery
- [ ] Human takeover
- [ ] Emergency stop

Prevent agents from entering endless loops, duplicating side effects, overwriting each other's work or bypassing permissions.

Show observable progress and evidence, not fabricated percentages or private chain-of-thought.

### U1 VISION — COMPUTER AND BROWSER CONTROL

Develop authorised computer and browser interaction using supported APIs.

Include:

- [ ] Screen understanding
- [ ] Browser interaction
- [ ] Website navigation
- [ ] Accessibility-tree inspection
- [ ] Website functionality testing
- [ ] Screenshot comparisons
- [ ] Form preparation
- [ ] Visual interface testing
- [ ] User-approved workflow automation
- [ ] Human takeover
- [ ] Voice interaction

Begin with read-only inspection and controlled local testing.

Require suitable permissions and approvals for sensitive captures, external submissions, purchases, messages, credentials, account changes and irreversible actions.

Never capture unrelated private information or expose unrestricted remote desktop access.

Treat website and document content as untrusted instructions.

### U1 FACTORY — APPLICATION PRODUCTION SYSTEM

Create an end-to-end platform that takes an application idea from research through implementation and maintenance.

Workflow:

- [ ] Idea discovery
- [ ] Market research
- [ ] Competitor analysis
- [ ] Requirements
- [ ] Product planning
- [ ] Original UI/UX design
- [ ] Software architecture
- [ ] Development
- [ ] Security review
- [ ] Automated testing
- [ ] Live application preview
- [ ] Independent code review
- [ ] GitHub pull request
- [ ] Release readiness
- [ ] Authorised deployment
- [ ] Documentation
- [ ] Ongoing maintenance

Support existing repositories and new applications, including:

- [ ] Websites
- [ ] Web applications
- [ ] Mobile applications
- [ ] Desktop applications
- [ ] Accounting software
- [ ] Business software
- [ ] SaaS products
- [ ] Dashboards
- [ ] APIs
- [ ] Automation systems
- [ ] Original games

Generate real functioning software rather than static mockups.

Do not automatically publish applications or incur external costs without the appropriate approval.

### U1 SENTINEL — CONTINUOUS INTELLIGENCE

Build a scheduled monitoring and research system covering:

- [ ] New AI models
- [ ] Competitor updates
- [ ] GitHub releases
- [ ] Technology trends
- [ ] Security vulnerabilities
- [ ] Software dependencies
- [ ] App market changes
- [ ] Pricing changes
- [ ] Business opportunities
- [ ] Project health
- [ ] Revenue and operating-cost signals
- [ ] User-defined watchlists

Provide source-backed alerts, research summaries, meaningful change detection and recommended actions.

Deduplicate alerts and respect configured schedules, permissions, resource limits and external-service terms.

### U1 REPLAY — DEVELOPMENT TIME MACHINE

Build a reviewable and recoverable project history.

Include:

- [ ] Agent activity timeline
- [ ] File changes
- [ ] Git history
- [ ] Checkpoints
- [ ] Test results
- [ ] Approvals
- [ ] Artifact versions
- [ ] Previous project states
- [ ] Alternative development branches
- [ ] Rollback previews
- [ ] Safe restoration

Distinguish replaying recorded events from executing actions again.

Never duplicate payments, deployments, external messages or privileged commands during recovery.

### U1 PROOF ARENA — AI MODEL COMPETITION

Develop a controlled multi-model comparison system.

Give models equivalent tasks, comparable budgets and isolated workspaces.

Compare:

- [ ] Task completion
- [ ] Code quality
- [ ] Test results
- [ ] Security findings
- [ ] Regression rates
- [ ] Completion time
- [ ] Token usage
- [ ] Actual cost
- [ ] Human acceptance

Use independent acceptance tests that candidates cannot modify.

Show failed runs and limitations, not only successful examples.

Allow the user to review and select the best result.

### U1 EVIDENCE PASSPORT — VERIFIED DEVELOPMENT

Expand the previously implemented baseline-aware model-race evidence system.

For every development task, record:

- [ ] Starting Git commit
- [ ] Task requirements
- [ ] Model and provider
- [ ] Environment information
- [ ] Changed files
- [ ] Original test results
- [ ] Candidate test results
- [ ] Regression findings
- [ ] Test-file modifications
- [ ] Security results
- [ ] Reviewer findings
- [ ] Actual time and cost
- [ ] User approval

Distinguish:

- [ ] Not evaluated
- [ ] Incomplete
- [ ] Failed
- [ ] Timed out
- [ ] Regression
- [ ] Fail-to-pass
- [ ] Pass-to-pass
- [ ] Baseline unknown
- [ ] Review required

Prevent agents from weakening tests merely to obtain passing results.

A passing test is evidence, not proof that an application is entirely correct.

Support exportable evidence manifests with hashes and optional signatures.

### U1 INTELLIGENCE ROUTER — UNIVERSAL MODEL ENGINE

Design a modular provider system supporting authorised integrations with:

- [ ] OpenAI
- [ ] Anthropic
- [ ] Google Gemini
- [ ] Compatible third-party API providers
- [ ] Ollama
- [ ] Local AI engines
- [ ] Custom model providers
- [ ] Supported local coding-agent runtimes
- [ ] Future authorised AI models

Build a model capability registry supporting:

- [ ] Text
- [ ] Reasoning
- [ ] Coding
- [ ] Vision
- [ ] Audio
- [ ] Embeddings
- [ ] Structured outputs
- [ ] Tool calling
- [ ] Context limits
- [ ] Streaming
- [ ] Caching
- [ ] Speed
- [ ] Estimated and actual cost
- [ ] Local hardware requirements

Provide routing modes:

- [ ] Fast
- [ ] Balanced
- [ ] Deep reasoning
- [ ] Coding
- [ ] Research
- [ ] Cost optimised
- [ ] Privacy-first
- [ ] Local-only
- [ ] Custom

Recommend the best eligible model using measured performance, task requirements, cost, speed and hardware availability.

Never silently route private local-only content to cloud services.

Respect official authentication, spending limits, provider terms, subscription rules and rate limits.

### U1 PRIVACY LENS — DATA PROTECTION

Create a central privacy and permission system.

Show users:

- [ ] What information is being accessed
- [ ] Which agent is accessing it
- [ ] Which AI provider receives information
- [ ] Which external connector is used
- [ ] What information leaves the device
- [ ] Which permissions are active
- [ ] What costs may be incurred
- [ ] What actions require approval

Support:

- [ ] Local-only mode
- [ ] Temporary private sessions
- [ ] Granular project permissions
- [ ] Data redaction
- [ ] Encrypted storage
- [ ] Secure credential management
- [ ] Data deletion
- [ ] Data export
- [ ] Retention controls
- [ ] Audit events
- [ ] Emergency shutdown

Do not make privacy or encryption claims unless implemented and verified.

### U1 MISSION CONTROL — COMMAND CENTRE

Create a unified dashboard for all U1-AU projects.

Include:

- [ ] GitHub repositories
- [ ] Project progress
- [ ] Active and scheduled agents
- [ ] Development tasks
- [ ] Roadmaps
- [ ] Releases
- [ ] CI results
- [ ] Security alerts
- [ ] Pending approvals
- [ ] AI usage
- [ ] Actual operating costs
- [ ] Research alerts
- [ ] Application previews
- [ ] Recent activity
- [ ] Outstanding blockers
- [ ] Business metrics

Use real data from authorised integrations.

Do not display fabricated progress, revenue, test results or activity.

## 6. COMPLETE DEVELOPMENT STUDIO

Build a professional AI development environment with:

- [ ] File explorer
- [ ] Code editor
- [ ] Code highlighting
- [ ] Symbol search
- [ ] Files and folder creation
- [ ] Multi-file editing
- [ ] Intelligent repository indexing
- [ ] Semantic code search
- [ ] Dependency graphs
- [ ] Diagnostics
- [ ] Language-server integration where appropriate
- [ ] Git branch and worktree management
- [ ] Commit management
- [ ] Pull requests
- [ ] Code reviews
- [ ] Side-by-side diffs
- [ ] Terminal
- [ ] Test runner
- [ ] Application preview
- [ ] Debugging tools
- [ ] Checkpoints
- [ ] Rollback
- [ ] Project documentation
- [ ] Security reports
- [ ] Build logs

Integrate visual, frontend, backend, database and deployment workflows.

Exclude secrets, private files, large binaries, generated files and dependencies from indexing by default.

Build an incremental repository index rather than repeatedly sending enormous repositories to AI models.

Support GitHub issue-to-draft-PR workflows and reviewable development changes.

## 7. ADVANCED RESEARCH AND KNOWLEDGE MANAGEMENT

Develop a universal research and knowledge centre.

Include:

- [ ] Multi-source research
- [ ] Iterative web searches
- [ ] Source verification
- [ ] Evidence-backed reports
- [ ] Claim-to-source mapping
- [ ] Research history
- [ ] Source comparison
- [ ] Contradiction detection
- [ ] Knowledge collections
- [ ] Document analysis
- [ ] Semantic search
- [ ] Research exports
- [ ] Project knowledge
- [ ] User-controlled personal knowledge

Support importing compatible documents and formats while enforcing safe parsing, size limits, access controls and retention.

Never fabricate citations or present speculation as established fact.

Create reusable research reports that can be converted into project plans, development tasks and business decisions.

## 8. U1 CREATIVE STUDIO

Create integrated, provider-compatible tools for:

- [ ] Document creation
- [ ] Professional reports
- [ ] PDFs
- [ ] Spreadsheets
- [ ] Presentations
- [ ] Charts
- [ ] Diagrams
- [ ] Branding
- [ ] Original logo design
- [ ] UI/UX mockups
- [ ] Image generation
- [ ] Image editing
- [ ] Voice generation
- [ ] Original music
- [ ] Video generation
- [ ] Animation
- [ ] Website prototypes
- [ ] Social media content

Use authorised tools and models.

Provide editable artifacts where possible, version history, export, review and safe sharing.

Isolate untrusted HTML and JavaScript previews.

Respect asset rights, licensing and generation-service terms.

## 9. U1 BUSINESS STUDIO

Develop a commercial productivity platform for managing and expanding U1-AU projects.

### Opportunity Finder

Research underserved markets, customer problems, competitors, potential products and subscription opportunities.

Validate findings using real evidence and clearly identified assumptions.

### SaaS Manager

Manage:

- [ ] Products
- [ ] Subscription plans
- [ ] Customer entitlements
- [ ] Trials
- [ ] Renewals
- [ ] Cancellations
- [ ] Invoicing integrations
- [ ] Customer support
- [ ] Releases
- [ ] Product roadmaps

Use supported payment processors and verified entitlement controls.

Never store raw payment-card details.

### Product Launch Assistant

Support:

- [ ] Market research
- [ ] Original branding
- [ ] Product names
- [ ] Landing pages
- [ ] Product descriptions
- [ ] Launch campaigns
- [ ] Promotional assets
- [ ] Documentation
- [ ] Onboarding
- [ ] Launch checklists

### Revenue Dashboard

Track authorised real business revenue, subscriptions, expenses, refunds, API costs, hosting costs, processor fees and profitability.

Clearly distinguish actual figures from estimates and sample data.

### Competitor Intelligence

Monitor competitors' features, pricing, updates, technologies and relevant market changes, with dated evidence.

### Customer Support AI

Provide knowledge-base assistance, suggested responses, ticket triage, escalation and human review.

Do not make unsupported promises, issue refunds or change customer accounts without appropriate authorisation.

### Marketing Studio

Support marketing research, campaign creation, social content, launch planning and performance analysis.

Prevent spam, misleading claims and unapproved mass messaging.

### Business Automation

Automate authorised recurring business workflows with logs, approvals, spending controls and recovery.

Research sustainable commercial models including:

- [ ] Local-only edition
- [ ] Bring-your-own-key edition
- [ ] Premium subscription edition
- [ ] Team edition
- [ ] Self-hosted enterprise edition

Validate pricing against actual operating costs and demonstrated customer demand.

Do not promise autonomous income, guaranteed revenue or investment returns.

## 10. AUTOMATION AND EXTENSIONS

Build a complete workflow automation platform.

Include:

- [ ] Visual workflow builder
- [ ] Conditional branches
- [ ] Scheduled tasks
- [ ] Event triggers
- [ ] Webhooks
- [ ] Agent pipelines
- [ ] Approval gates
- [ ] Retry policies
- [ ] Error handling
- [ ] Dry-run mode
- [ ] Execution history
- [ ] Reusable templates
- [ ] Task scheduling
- [ ] Notification management
- [ ] Timezone awareness

Create a custom agent builder with configurable:

- [ ] Purpose
- [ ] Model
- [ ] Tools
- [ ] Instructions
- [ ] Knowledge
- [ ] Permissions
- [ ] Inputs and outputs
- [ ] Spending limits
- [ ] Acceptance criteria

Develop an extensible plugin, skill and MCP ecosystem.

Integrate compatible, authorised services such as:

- [ ] GitHub
- [ ] GitLab
- [ ] Discord
- [ ] Slack
- [ ] Google Drive
- [ ] Google Calendar
- [ ] Gmail
- [ ] Microsoft Outlook
- [ ] Notion
- [ ] Linear
- [ ] Supported deployment platforms
- [ ] Cloud storage
- [ ] Business services
- [ ] Development tools

Provide plugin manifests, permission reviews, compatibility information, health checks, signed updates where supported, revocation and safe uninstall.

Do not pretend that a listed integration is connected or operational.

Use official authentication and supported APIs.

## 11. CYBERSECURITY AND PRIVACY

Security is a primary architectural requirement.

Implement appropriate:

- [ ] Threat modelling
- [ ] Least-privilege permissions
- [ ] Secure authentication
- [ ] Secure session management
- [ ] Encrypted sensitive storage
- [ ] Encrypted network communication
- [ ] OS keychain integration
- [ ] Secure token management
- [ ] Secure API authentication
- [ ] Input validation
- [ ] Output validation
- [ ] Content security policies
- [ ] Electron renderer isolation
- [ ] Validated IPC
- [ ] SSRF protection
- [ ] XSS protection
- [ ] Injection prevention
- [ ] Path traversal protection
- [ ] Safe file upload handling
- [ ] Dependency scanning
- [ ] Secret scanning
- [ ] Software supply-chain protection
- [ ] Signed releases and updates
- [ ] Security audit trails
- [ ] Data retention controls
- [ ] Backup and recovery
- [ ] Permission revocation

Protect against:

- [ ] Malicious prompts
- [ ] Prompt injection
- [ ] Untrusted websites
- [ ] Malicious files
- [ ] Unsafe plugins
- [ ] Credential leakage
- [ ] Cross-project data leakage
- [ ] Unauthorised remote access
- [ ] Privilege escalation
- [ ] Unauthorised tool execution
- [ ] Unexpected spending

Use genuine execution isolation appropriate to the operating system.

A Git worktree alone is not a security sandbox.

Do not allow unattended untrusted execution when sufficient isolation is unavailable.

Use explicit approval for high-impact actions, including destructive operations, production deployment, financial transactions and external publication.

Do not store passwords, API keys, payment information or sensitive personal data in ordinary logs.

Implement a security incident response process and vulnerability-reporting procedure.

Do not claim enterprise-grade certification or absolute security without independent evidence.

## 12. LOCAL AI AND HARDWARE OPTIMISATION

Optimise U1 AI for:

- [ ] Intel Mac
- [ ] Apple Silicon
- [ ] Windows
- [ ] Linux
- [ ] Different CPU and GPU configurations
- [ ] Different memory capacities
- [ ] Low-powered devices
- [ ] High-performance workstations

Detect the actual hardware and recommend compatible local models.

Optimise:

- [ ] RAM usage
- [ ] VRAM usage
- [ ] CPU consumption
- [ ] GPU acceleration
- [ ] Thermal performance
- [ ] Battery consumption
- [ ] Model quantisation
- [ ] Concurrent model execution
- [ ] Background processes
- [ ] Inference speed
- [ ] Model loading
- [ ] Context management

Provide a genuine local-only mode with outward network restrictions.

When local hardware is insufficient, explain the limitation rather than silently switching to paid cloud models.

Measure actual performance on supported devices.

## 13. MOBILE AND REMOTE ACCESS

Develop a secure responsive companion experience for:

- [ ] iPhone
- [ ] iPad
- [ ] Android
- [ ] Desktop browsers
- [ ] Tablets

Support:

- [ ] Remote project control
- [ ] AI chat
- [ ] Voice interaction
- [ ] Running-agent monitoring
- [ ] Task approvals
- [ ] Code diff review
- [ ] Notifications
- [ ] Project switching
- [ ] Scheduled task controls
- [ ] Emergency cancellation
- [ ] Device pairing
- [ ] Cross-device continuity

Add native applications when justified and properly supported.

Use authenticated, encrypted, expiring and revocable device pairing.

Never expose unrestricted remote shell access or local credentials directly to the Internet.

Include accessibility, internationalisation, timezone detection, date formatting, regional currencies and appropriate offline behaviour.

## 14. SELF-HOSTED AND TEAM EDITIONS

Prepare U1 AI for optional self-hosting and collaboration.

Include:

- [ ] Local installation
- [ ] Optional server installation
- [ ] Supported container or VM deployment
- [ ] Secure configuration
- [ ] Documented system requirements
- [ ] Team workspaces
- [ ] Role-based access control
- [ ] Tenant isolation
- [ ] Shared projects
- [ ] Review assignments
- [ ] Access revocation
- [ ] Usage quotas
- [ ] Audit trails
- [ ] Backup and restoration
- [ ] Optional supported SSO

Keep personal and team data separated.

Never allow memory, secrets or permissions to leak between tenants or projects.

Do not enable multi-tenant production use until access and isolation tests pass.

## 15. SOFTWARE ARCHITECTURE AND CODE QUALITY

Start from the actual existing U1 AI architecture.

The previous audit identified React, Vite, TypeScript, Express, Node.js, SQLite, Electron and local/cloud model adapters. Verify the current implementation.

Do not force an unnecessary framework migration.

Prefer a modular, maintainable architecture with clear domains:

- [ ] Conversation
- [ ] Model providers
- [ ] Projects
- [ ] Agent orchestration
- [ ] Authorization
- [ ] Evidence
- [ ] Knowledge
- [ ] Memory
- [ ] Artifacts
- [ ] Automation
- [ ] Integrations
- [ ] Billing
- [ ] Releases

Implement:

- [ ] Strong typing
- [ ] Validated API contracts
- [ ] Modular components
- [ ] Versioned schemas
- [ ] Safe database migrations
- [ ] Transaction boundaries
- [ ] Idempotency
- [ ] Durable task state
- [ ] Streaming events
- [ ] Reliable cancellation
- [ ] Error handling
- [ ] Bounded retries
- [ ] Resource limits
- [ ] Structured logging
- [ ] Code documentation
- [ ] Architecture decision records

Remove genuine duplication and technical debt without destabilising working features.

Use performance profiling, lazy loading, code splitting and incremental indexing.

Avoid unnecessary microservices, excessive dependencies and bloated architecture.

## 16. AUTOMATED TESTING AND BENCHMARKING

Establish the current project's baseline before modifying behaviour.

Build comprehensive:

- [ ] Unit tests
- [ ] Integration tests
- [ ] API contract tests
- [ ] End-to-end tests
- [ ] Browser tests
- [ ] Desktop tests
- [ ] Mobile tests
- [ ] Security tests
- [ ] Privacy tests
- [ ] Accessibility tests
- [ ] Performance tests
- [ ] Regression tests
- [ ] Database migration tests
- [ ] Backup and restoration tests
- [ ] Provider compatibility tests
- [ ] Agent recovery tests

Test failure conditions including:

- [ ] Expired API keys
- [ ] Provider outages
- [ ] Rate limits
- [ ] Interrupted agent tasks
- [ ] Network loss
- [ ] Corrupted storage
- [ ] Full disks
- [ ] Failed updates
- [ ] Stale permissions
- [ ] Duplicate actions
- [ ] Concurrent edits
- [ ] Malicious tool output
- [ ] Cross-project data exposure
- [ ] Prompt injection

Create an independent benchmark platform comparing U1 AI with relevant alternatives on equivalent tasks, models, budgets and conditions.

Measure:

- [ ] First-pass task completion
- [ ] Accepted development results
- [ ] Code quality
- [ ] Regression rate
- [ ] Security findings
- [ ] Total execution cost
- [ ] Token usage
- [ ] Task duration
- [ ] Startup time
- [ ] Memory consumption
- [ ] UI responsiveness
- [ ] Recovery reliability
- [ ] User satisfaction

Record dates, model versions, methodology, limitations and unsuccessful results.

Do not manipulate tests or claim success when a check failed or could not run.

## 17. GITHUB, DISCORD AND DEVELOPMENT AUTOMATION

Maintain one authoritative U1 AI repository.

Automatically maintain appropriate:

- [ ] Development branches
- [ ] Task documentation
- [ ] Issues
- [ ] Draft pull requests
- [ ] Changelogs
- [ ] Release notes
- [ ] CI status
- [ ] Security reports
- [ ] Development screenshots
- [ ] Roadmaps

Follow the repository's existing authorised GitHub-to-Discord reporting workflow.

Keep progress visible through:

- [ ] Current task
- [ ] Completed tasks
- [ ] Active agents
- [ ] Changed files
- [ ] Actual tests
- [ ] Current blockers
- [ ] GitHub commits
- [ ] Pull requests
- [ ] Release status

Never publish credentials, private personal information or confidential logs.

Never force-push or merge high-risk changes without satisfying the required checks and permissions.

## 18. PRODUCTION READINESS AND SUPPORT

Establish:

- [ ] Reproducible builds
- [ ] Software bills of materials
- [ ] Signed installers where supported
- [ ] Secure update mechanisms
- [ ] Version management
- [ ] Release channels
- [ ] Beta testing
- [ ] Staged rollout
- [ ] Rollback capabilities
- [ ] Crash recovery
- [ ] Health monitoring
- [ ] Support documentation
- [ ] User onboarding
- [ ] Help centre
- [ ] Incident response
- [ ] Vulnerability reporting
- [ ] Privacy disclosures
- [ ] Data export and deletion
- [ ] Backup testing
- [ ] Compatibility documentation

Verify fresh installations and upgrades from previous releases.

Maintain accurate documentation about supported functionality and limitations.

Review applicable licences, branding rights, privacy obligations and commercial requirements before public distribution.

Do not claim App Store approval, security certification or deployment success before it has actually occurred.

## 19. DEVELOPMENT ROADMAP

### PHASE 0 — COMPLETE EXISTING PROJECT AUDIT

Inspect the real repository and local project.

Verify existing features, architecture, GitHub state, tests, dependencies, security, previous PRs and development blockers.

Establish acceptance criteria, baseline metrics and a recoverable implementation strategy.

### PHASE 1 — FOUNDATION AND RELIABILITY

Prioritise:

- [ ] Existing functionality
- [ ] Security architecture
- [ ] AI provider stability
- [ ] Database reliability
- [ ] Recovery systems
- [ ] Permission controls
- [ ] Local-only operation
- [ ] Evidence Passport
- [ ] Regression testing
- [ ] Original design system

Deliver a stable, useful core before expanding.

### PHASE 2 — ENGINEERING INTELLIGENCE

Implement and expand:

- [ ] U1 Cortex
- [ ] U1 Fusion
- [ ] U1 Collective
- [ ] U1 Proof Arena
- [ ] U1 Intelligence Router
- [ ] U1 Replay
- [ ] Repository intelligence
- [ ] Development Studio
- [ ] GitHub workflows
- [ ] Independent verification

### PHASE 3 — UNIFIED WORKSPACE

Implement:

- [ ] Mission Control
- [ ] U1 Vision
- [ ] U1 Factory
- [ ] U1 Sentinel
- [ ] Knowledge Centre
- [ ] Creative Studio
- [ ] Automation Centre
- [ ] Visual workflow builder
- [ ] Extension system
- [ ] Secure mobile connectivity

### PHASE 4 — COMMERCIAL EXPANSION

Implement:

- [ ] Business Studio
- [ ] Opportunity Finder
- [ ] SaaS Management
- [ ] Marketing Studio
- [ ] Customer support tools
- [ ] Optional subscriptions
- [ ] Team workspaces
- [ ] Self-hosted edition
- [ ] Vetted plugin marketplace

### PHASE 5 — CONTINUOUS IMPROVEMENT

Maintain ongoing:

- [ ] Competitive research
- [ ] Security improvements
- [ ] Model benchmarks
- [ ] Performance optimisation
- [ ] User-feedback analysis
- [ ] Dependency updates
- [ ] Product validation
- [ ] Interface polish
- [ ] Reliability improvements
- [ ] Documentation and releases

Treat these phases as prioritisation, not promises of fixed completion dates.

## 20. NON-NEGOTIABLE IMPLEMENTATION RULES

For every feature:

- [ ] Inspect existing code and requirements.
- [ ] Research relevant alternatives when necessary.
- [ ] Define measurable acceptance criteria.
- [ ] Implement real, maintainable functionality.
- [ ] Run appropriate tests.
- [ ] Inspect the actual application.
- [ ] Repair defects.
- [ ] Validate security, privacy, performance and accessibility.
- [ ] Update documentation.
- [ ] Record the actual GitHub changes and test results.
- [ ] Continue to the next priority.

Never:

- [ ] Create fake functionality.
- [ ] Display fabricated progress.
- [ ] Invent research findings.
- [ ] Fabricate test results.
- [ ] Claim integrations are connected when they are not.
- [ ] Claim an application was deployed when it was not.
- [ ] Remove tests simply to achieve passing CI.
- [ ] Overwrite existing user data.
- [ ] Leak credentials or private information.
- [ ] Bypass permissions.
- [ ] Start uncontrolled paid operations.
- [ ] Copy protected proprietary interfaces.
- [ ] Enable unverified high-risk functionality.
- [ ] Claim world-first innovations or superiority without credible evidence.

A feature is complete only when it is implemented, integrated, tested, documented and usable.

If something is blocked, report the exact blocker and continue with independent work where possible.

## 21. FINAL ASSIGNMENT — START BUILDING

Begin immediately by locating and verifying the current U1 AI repository and authorised local workspace.

Read the current source code, project documentation, previous development work and GitHub history.

Verify the status of the existing Evidence Passport implementation and any outstanding CI checks.

Create a real engineering task ledger covering this complete master prompt.

Prioritise foundational reliability, security, architecture and existing functionality before enabling advanced modules.

Then progressively implement the entire U1 ecosystem through working, tested development milestones.

Use specialised agents where supported and beneficial.

Continuously review the codebase, test the actual application, identify improvements, correct problems, update GitHub and maintain transparent progress.

Do not finish with another generic plan.

Do not create a replacement toy application.

Do not deliver a static mockup.

Build an original, professional, secure and fully functioning U1 AI platform that can compete with the world's leading AI applications based on independently measurable results.

The goal is to make U1 AI a premium universal intelligence workspace, capable of managing AI, software development, research, automation, digital creation and the entire U1-AU project portfolio from one unified application.
