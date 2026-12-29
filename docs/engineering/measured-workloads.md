# Measured model performance and safe workload profiles

## Performance evidence
- New request analytics distinguish engine-reported generation timing from client-observed streaming time, with separately weighted throughput and sample counts. Compatible servers without usage counters are marked estimated and are not ranked. Unknown, old backfilled or migrated samples are excluded from claimed measured rates.
- First streamed output (including thinking) is measured from request entry using a monotonic clock; no output means no latency observation. It is not a standardized time-to-first-visible-token measurement. CSV exports include measurement provenance and first-output milliseconds. SQLite schema changes are additive and existing records are retained.
- New aggregated chat rates require homogeneous measured timing, and only engine measurements add to the system speed chart. Historic model score cache still contains legacy observations and is not a benchmark.
- Six analytics tests cover legacy migration, known workload fixtures, first output, missing data, off switch and existing estimates.

## Workload profiles
- Quiet limits new managed chat turns to one, disables automatic second passes, and applies 4096-token context and no thinking for local Ollama where supported. Balanced caps new managed turns at two and disables automatic second passes. Focused caps new managed turns at one while preserving selected answer quality settings. Custom restores saved choices; no model is automatically unloaded. Explicit per-turn options and provider capabilities can differ.
- Settings are applied without altering saved context, effort, concurrency, permissions, budget or paid fast-mode choices. Existing turn queue is not cancelled. Explicit unload rejects a model with a managed running or queued chat and reports failure honestly.
- Unsupported or malformed OS thermal readings are unknown. U1 does not control fans or clock speed. Five workload tests cover profile overlay, unsupported platform data and changing concurrency without stopping a running turn.

## Verification limits
35 related isolated tests passed on Intel macOS Node 26.15.1. No real model tokens were generated or cloud requests made by these fixtures. Real device benchmarks, native visual review, scheduled/race/unmanaged workloads, GPU utilization, energy measurements and full CI are still pending. No installed desktop files were replaced.
