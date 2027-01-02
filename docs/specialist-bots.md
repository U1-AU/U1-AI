# Native specialist bot presets

U1's specialist library contains original, local, editable workflow instructions. These are not cloned provider agents, model weights, professional credentials, popularity rankings, or independent background executors. They are deliberately distinct from the community source catalog.

Preset selection opens the existing bot editor. The user reviews the name, instructions, model and role before saving. The preset does not start work, grant tools, access private files, send anything, install a plugin, schedule a job, or select a paid model. On a later user-authorized task, tools remain behind U1's existing policy and review controls. When sources or tools are unavailable, the workflow must acknowledge the limitation. Domain-specific guidance is educational and review-dependent, especially financial, medical, legal, building and safety-relevant subjects.

Each entry specifies an objective, preferred evidence, available-tool requirements, a three-step task workflow, an expected deliverable, acceptance checks, and domain-specific safety limits. The runtime continues to enforce its own policy; prompts alone do not establish security or professional reliability.

Design references (public, not bundled or reproduced):
- [Anthropic: Building effective agents](https://www.anthropic.com/research/building-effective-agents) — prefer simple, composable workflows before adding autonomy.
- [OpenAI: A practical guide to building agents](https://openai.com/business/guides-and-resources/a-practical-guide-to-building-ai-agents/) — separate model, tools and instructions, and use guardrails and human review.
- [OpenAI: Evaluate agent workflows](https://developers.openai.com/api/docs/guides/agent-evals) — turn observed failures into repeatable cases and check final and intermediate results.
- [Anthropic public skills repository](https://github.com/anthropics/skills) — public example of reusable specialised instructions; not copied or installed by these presets.

Local regression tests verify distinct workflows, coverage, metadata, guardrails and offline creation. They do not establish model accuracy, autonomous output quality or comparative benchmark superiority. Actual task-level evaluations require representative inputs, authorised tools and reproducible checks.
