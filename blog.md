*This is a submission for the [Sentry Agent Tracing Challenge](https://dev.to/challenges/sentry-2026-12-02).*

## What I Built

I built and authored all four applications in this comparison. I used Sentry not as a model bake-off, but to see how useful observability changes when a unit of work is an agent run, an editor scan, a prediction workflow, or a real-time user interaction.

- **HumanLayer** is a multi-agent governance application. A Next.js client calls a Python/FastAPI backend; agent orchestration, PostgreSQL, Redis, and Celery create request and worker boundaries. The measured workload used the security agent, Ollama `gemma2:2b`, and a policy-retrieval tool.
- **Docgrity for VS Code** is an editor-hosted extension. It scans Markdown locally and can call the user's selected model through VS Code's `vscode.lm` API. The measured workload used deterministic no-agent mode; documents did not go to a Docgrity server and no model was called.
- **Project Haven** is an offline-capable bushfire-preparedness platform. An Express gateway fronts domain services, RabbitMQ, PostgreSQL, local Ollama, and a Python/XGBoost sidecar. FFDI is deterministic and XGBoost is conventional ML; neither is GenAI.
- **PaceMate** is an Elm practice client backed by Elixir/Phoenix channels. Its backend calls local Ollama `phi3`, stores session state in SQLite, and switches to rule-based feedback when the provider is unavailable.

The experiments use synthetic content. They measure Sentry delivery and application-path outcomes, not production traffic, user content, comparative quality, or cost.

## Demo

The live dashboard is available at [ai-observability-lab.vercel.app](https://ai-observability-lab.vercel.app/). It serves a static frontend and a Vercel API that queries Sentry with a server-side service-account token and returns aggregate metrics and span evidence only; the token and raw event payloads are not exposed to the browser. The local dashboard also runs with `npm run dashboard` after the Sentry CLI is authenticated. The native [Sentry business dashboard](https://org-e1.sentry.io/dashboard/7013500/) has 14 verified widgets and remains visible only to organization members; it is not the public demo.

## Code

- [HumanLayer](https://github.com/ujjavala/HumanLayer)
- [Docgrity for VS Code](https://github.com/ujjavala/docgrity-vscode)
- [Project Haven](https://github.com/ujjavala/project-haven)
- [PaceMate](https://github.com/ujjavala/GitHub-Copilot-CLI-Challenge-PaceMate)
- [Dashboard, exact workload records, and methodology](https://github.com/ujjavala/ai-observability-lab/blob/main/README.md)

These links identify the application repositories. The lab records and dashboard code in this submission are available in this repository; application-repository instrumentation changes remain under owner-controlled publication.

## How I Traced My Agent with Sentry

I traced the actual boundaries that explain work. The same counter name does not mean the same unit, and a span count does not replace a custom metric.

| Application boundary | Sentry instrumentation | What it lets a team ask |
|---|---|---|
| **HumanLayer — API request → agent orchestration → model/tool calls → workers and stores** | Python Sentry spans show agent decisions, provider model calls, and tools. Custom AI-request metrics are queried separately. Model-span usage is recorded only when the provider reports it. | How many agent decisions, model attempts, and policy-tool calls occurred? What usage did the provider report? The exact 100-call window had 100 spans of each kind even though its custom `aobs.ai.requests` metric query returned no series. |
| **Docgrity — VS Code extension host → local scan → optional `vscode.lm` request** | `@sentry/node` 10.57.0 creates a scan transaction and bounded metadata; separate custom metrics count scan operations. Collection requires Docgrity opt-in, VS Code telemetry consent, and a configured DSN. | How many scans, documents, candidate pairs, and findings were seen? The API exposes no provider token usage. A no-agent scan should have no model-request metric. |
| **Project Haven — gateway → prediction service → FFDI and XGBoost stages / queues** | `@sentry/node` 10.57.0 traces prediction, FFDI, and ML inference separately; custom metrics group by operation. The measured prediction path does not emit GenAI attempts. | Did an HTTP weather request reach each stage? Which stage owns latency or failure? Were fallbacks selected? Operation p95s must remain grouped. This setup does not prove trace continuity through every queue/service. |
| **PaceMate — Phoenix channel → speech analysis → local Ollama → rule-based fallback / storage** | Elixir Sentry/OpenTelemetry spans distinguish the outer analysis result from the provider attempt; custom metrics count attempts, operation duration, and real fallback selection. | Did the app return feedback even when the provider failed? What was connection-failure time versus end-to-end analysis time? In the 100-call run, all provider attempts failed but all outer operations completed through fallback. |

Privacy is opt-in and application-specific. Telemetry uses low-cardinality allowlisted attributes; prompts, speech, documents, coordinates, identifiers, bodies, and raw exception text are excluded. The browser receives aggregate summaries only. Token counts are never inferred from request size or model identity.

## What the Traces Showed

### Four bounded 100-workload runs

These runs were completed at different times and are not an aligned benchmark. The exact UTC windows and query details are in [the workload record](https://github.com/ujjavala/ai-observability-lab/blob/main/experiments/workloads.json) and [machine-readable Sentry result](https://github.com/ujjavala/ai-observability-lab/blob/main/results/exact-workloads-2026-12-26.json).

| Application | Harness result | Sentry Explore result | Business/operations interpretation |
|---|---|---|---|
| **HumanLayer** — 2026-12-25 23:35–2026-12-26 00:00 UTC | 100 security-agent invocations; 100 application results; concurrency 4. | 100 `security` agent spans, 100 `gemma2:2b` model spans, 100 `retrieve_security_policy` tool spans. Model-span usage: **108,542 input** and **101,227 output tokens**. Model p95: **65,427.12 ms** ($n=100$). Exact-window `aobs.ai.requests`: no series. | Sentry contains the real agent/model/tool evidence even though the old metric-only view—and its `sentry.environment:development` metric filter—did not. The provider-reported usage is not a cost estimate. |
| **Docgrity** — 2026-12-26 01:13–01:14 UTC | 100 successful no-agent scans; 700 documents, 500 candidate pairs, 200 findings; zero model calls. | 100 successful scan spans (p95 **78.49145 ms**, $n=100$) and 100 scan-operation metric increments (p95 **78.30748 ms**, $n=100$). | The extension host can measure scan throughput and findings without a server or model request. VS Code's language-model API does not expose provider tokens. |
| **Project Haven** — 2026-12-26 00:39:32–00:39:38 UTC | 100 real `POST /weather` requests; all 100 returned HTTP 202. | 100 each of `haven.prediction`, `haven.ffdi`, and `haven.ml.inference`; each stage's failure rate was 0. Span p95s: **41.2575 ms**, **0.58794 ms**, **6.2395334 ms**. Operation metric p95s: **41.17829 ms**, **0.40850002 ms**, **6.0727496 ms**, respectively. | The prior “only FFDI” view used a narrow operation filter and showed one result. Grouping by `operation` now exposes prediction and XGBoost too. These are service/ML measures, not GenAI attempts. |
| **PaceMate** — 2026-12-26 00:42:59–00:46:15 UTC | 100 speech-analysis calls returned application-level results through the rule-based fallback. | 100 `text_completion phi3` spans marked `internal_error`; 100 `pacemate.speech_analysis` spans marked `ok`; 100 provider attempts, 100 operation observations, and 100 fallbacks. Provider p95 **2,004.405 ms**; operation p95 **2,007.9094 ms**. No token usage was returned. | A completed user-facing path does not imply a successful provider call. The provider p95 is failed-connection time, not inference latency. |

### Rolling 24-hour business signals

The live rolling snapshot was captured at **2026-12-26 02:38:24.449 UTC**. It includes workload and separate smoke/control activity, so its totals are not the exact runs above. Full returned fields are in [the rolling record](https://github.com/ujjavala/ai-observability-lab/blob/main/results/rolling-24h-2026-12-26.json).

| Application | Sentry's rolling aggregates | Important caveat |
|---|---|---|
| **HumanLayer** | 103 agent spans, 102 model-call spans, 101 tool spans; 109,630 input and 102,230 output tokens reported on model spans. | One broad `aobs.ai.requests` metric observation is not the 100-call count. Do not equate the metric row and span rows. |
| **Docgrity** | 205 scan spans, 204 operation increments, 406 findings, 1,117 documents, 1,015 candidate pairs. Span p95: 80.018936 ms ($n=205$); metric p95: 76.21037 ms ($n=204$). | The datasets count independently; the rolling period contains more than the isolated 100-scan run. |
| **Project Haven** | Operation counts: fire prediction 100, FFDI 103, XGBoost 100, briefing workflow 1. Per-operation p95s: 41.17829, 0.9219041, 6.0727496, and 1.349791 ms. | Do not compute a combined p95. Spans and custom metric group counts also differ. |
| **PaceMate** | 102 provider attempts, all 102 failed; 102 fallbacks; 101 operation-metric samples. | The model-provider connection remained unavailable in the rolling sample; provider time is not inference performance. |

### Why the first dashboard looked incomplete

HumanLayer's custom metrics do not carry the `sentry.environment` dimension, so filtering metrics by `sentry.environment:development` removed them. The 100-call workload is visible as real agent, model, and tool spans, with provider-reported token usage on model spans. The old dashboard queried only custom metrics and therefore hid that workload evidence.

Haven's first query filtered only `operation:ffdi_calculation`, so it omitted `fire_prediction` and `xgboost_prediction`; its metric query also had no environment dimension and the UI presented one row rather than every operation group. The updated data layer queries spans and metrics separately, removes the unsupported environment filter, and retains each operation row. In a broader rolling window, 102 FFDI spans and 103 FFDI metric observations are both valid dataset-specific counts—not values to force into agreement.

The dashboard suppresses p95 values below 100 samples, but passing that threshold is not a statistical guarantee. These experiments do not claim relative speed, model quality, cost, or production reliability. No token count or cost is guessed, and missing series are not rendered as zero.

## Traces and Screenshots

Sentry Explore returned aggregate evidence for all four application projects. The [public Vercel dashboard](https://ai-observability-lab.vercel.app/) displays live aggregate data; the [exact workload records](https://github.com/ujjavala/ai-observability-lab/blob/main/experiments/workloads.json) and [rolling snapshot](https://github.com/ujjavala/ai-observability-lab/blob/main/results/rolling-24h-2026-12-26.json) preserve the UTC windows, filters, sample counts, and caveats. No event payloads are included. No screenshots are attached; the native Sentry dashboard is organization-only.

## Bonus

The integrations did not have equal difficulty. Most surprises were observability gaps rather than defects in the Sentry SDK, and tracing helped separate a broken provider from a healthy fallback instead of flattening both into “success.”

| Project | Integration difficulty and why | What the integration surfaced | What changed / how it was resolved |
|---|---|---|---|
| **HumanLayer — High** | Python agent orchestration crosses API, async model-provider, tool, and worker boundaries. The shared inference seam was the right place to instrument, but automatic provider spans could duplicate calls or capture content, so they needed to be disabled and scrubbed. | The original metric-only dashboard looked empty for the 100-call run. Its `sentry.environment:development` filter targeted a dimension the custom metrics did not emit; the agent, model, and tool spans were present. We also found that missing provider token fields had been represented as `0`, which confused “not reported” with a genuine zero. | Query spans and metrics independently, remove the unsupported environment filter, and preserve absent series as `no-data`. Change token fields to optional values and emit token metrics only when the provider reports them. A stale local dashboard process was also serving the old response shape; restarting it showed the current live evidence. |
| **Docgrity for VS Code — High** | The extension runs in VS Code’s shared Extension Host, where another extension may already own Sentry or OpenTelemetry globals. Sentry must remain off by default, respect VS Code telemetry consent, and never replace another extension’s client or propagate a trace to a model provider. | The measured no-agent scan correctly produced scan evidence but no model-call evidence. The `vscode.lm` API does not expose provider token usage, so that value cannot be recovered from this path. No application defect was confirmed by this run. | Add explicit opt-in and client/provider ownership checks, disable default integrations, and allowlist scan/model metadata. Keep token usage unavailable instead of estimating it. |
| **Project Haven — Medium** | TypeScript made the shared helper and tests straightforward, but the measured request crosses a gateway and prediction service, with queues and a Python/XGBoost sidecar outside the same process boundary. Stage names and trace continuity therefore needed careful scoping. | The first dashboard query showed FFDI but hid prediction and XGBoost because it grouped on a narrow operation filter. This was a query/reporting gap, not evidence that the stages had not run. The gateway test also exercised an upstream HTTP failure and confirmed that its failure stage could be reported without recording a response body. | Query all three prediction stages separately and retain every operation group; keep p95 values per operation rather than combining them. No production application defect was established, and the dashboard does not claim end-to-end continuity through every queue. |
| **PaceMate — Medium** | The instrumentation seam was concentrated in one Elixir/Phoenix backend, but the user-facing result is a composition of a provider call, rule-based fallback, and session handling. One outer “success” would hide the state of the inner provider. | The live 100-call run showed **100 failed Ollama attempts** while all **100 speech-analysis operations returned through the rule-based fallback**. Sentry exposed a real provider-availability problem that the successful outer result alone concealed; no provider token usage was returned. | Add distinct provider-attempt and application spans plus explicit fallback metrics. The fallback was working as designed, so it was not removed or relabeled as an AI success. The run established that Ollama requests failed, but did not establish the underlying cause or prove the provider issue was fixed; privacy filtering intentionally excludes raw exception text. |

Across the four apps, Sentry helped identify two kinds of “hidden errors”: missing or misleading observability (HumanLayer and Haven) and an operational failure masked by intended fallback behavior (PaceMate). For Docgrity, it validated the scan boundary and its limits rather than revealing a bug. We fixed the query and token-reporting mistakes, made the app boundaries explicit, and left genuine provider failure visible instead of hiding it. 

The next step is to use these measures in per-application dashboards and alerts with meaningful baselines and verified sample windows—not to compare unlike p95s as a leaderboard. Keep trace propagation work scoped to real service boundaries and keep sensitive content out of telemetry.

#sentrychallenge