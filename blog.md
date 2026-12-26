*This is a submission for the [Sentry Agent Tracing Challenge](https://dev.to/challenges/sentry-2026-12-02).*

## What I Built

When I read the Sentry Agent Tracing Challenge brief, I felt that one application would provide too narrow a view: its architecture and workload could skew the findings. I wanted to examine Sentry across different contexts—not to rank models, but to see whether the same metrics remain comparable, how trace structures differ, and how integration effort varies. I chose four of my past Dev.to hackathon submissions for the comparison.

- **HumanLayer** handles multi-agent governance. A Next.js client calls a Python/FastAPI backend, with agent orchestration, PostgreSQL, Redis, and Celery spanning request and worker paths. I tested the security agent with Ollama `gemma2:2b` and its policy-retrieval tool.
- **Docgrity for VS Code** scans Markdown in the editor and can call the user's chosen model through VS Code's `vscode.lm` API. I ran the measured workload in deterministic no-agent mode: documents stayed local, no Docgrity server received them, and no model was called.
- **Project Haven** helps people prepare for bushfires, including offline. An Express gateway fronts domain services, RabbitMQ, PostgreSQL, local Ollama, and a Python/XGBoost sidecar. FFDI is deterministic; XGBoost is conventional ML. Neither is GenAI.
- **PaceMate** is an Elm practice client backed by Elixir/Phoenix channels. Its backend calls local Ollama `phi3`, stores session state in SQLite, and falls back to rule-based feedback when the provider is unavailable.

I used synthetic content throughout. These runs measure Sentry delivery and application-path outcomes—not production traffic, real user content, comparative quality, or cost.

## Demo

Try the [live dashboard](https://ai-observability-lab.vercel.app/). Its static frontend calls a Vercel API that queries Sentry with a server-side service-account token. The API returns aggregate metrics and span evidence only; neither the token nor raw event payloads reach the browser. To run it locally, authenticate the Sentry CLI and run `npm run dashboard`. The native [Sentry business dashboard](https://org-e1.sentry.io/dashboard/7013500/) has 14 verified widgets but requires organization access; the Vercel app is the public demo.

## Code

- [HumanLayer](https://github.com/ujjavala/HumanLayer)
- [Docgrity for VS Code](https://github.com/ujjavala/docgrity-vscode)
- [Project Haven](https://github.com/ujjavala/project-haven)
- [PaceMate](https://github.com/ujjavala/GitHub-Copilot-CLI-Challenge-PaceMate)
- [Dashboard, exact workload records, and methodology](https://github.com/ujjavala/ai-observability-lab/blob/main/README.md)

Those links point to the application repositories. The dashboard and experiment records are in this repository; instrumentation changes in the application repositories remain under owner-controlled publication.

## How I Traced My Agent with Sentry

I traced work at the boundaries that matter. Metrics and spans answer different questions; their counts are not interchangeable, even when the names look similar.

| Application boundary | Sentry instrumentation | What it lets a team ask |
|---|---|---|
| **HumanLayer — API request → agent orchestration → model/tool calls → workers and stores** | Python Sentry spans capture agent decisions, provider calls, and tools. I query custom AI-request metrics separately and record model usage only when the provider reports it. | How many agent decisions, model attempts, and policy-tool calls ran? What usage did the provider report? In the exact 100-call window, each span type appeared 100 times while `aobs.ai.requests` returned no series. |
| **Docgrity — VS Code extension host → local scan → optional `vscode.lm` request** | `@sentry/node` 10.57.0 creates a scan transaction with bounded metadata; separate custom metrics count scan operations. Collection requires Docgrity opt-in, VS Code telemetry consent, and a configured DSN. | How many scans, documents, candidate pairs, and findings were recorded? The API exposes no provider token usage. In no-agent mode, there should be no model-request metric. |
| **Project Haven — gateway → prediction service → FFDI and XGBoost stages / queues** | `@sentry/node` 10.57.0 traces prediction, FFDI, and ML inference separately; custom metrics group by operation. The measured path emits no GenAI attempts. | Did the weather request reach each stage? Which stage owns the latency or failure? Did a fallback run? Keep p95s grouped by operation. This setup does not prove trace continuity across every queue or service. |
| **PaceMate — Phoenix channel → speech analysis → local Ollama → rule-based fallback / storage** | Elixir Sentry/OpenTelemetry spans separate the outer analysis result from the provider attempt. Custom metrics count attempts, operation duration, and actual fallback selection. | Did the app return feedback when the provider failed? How did connection-failure time compare with end-to-end analysis time? In the 100-call run, every provider attempt failed, but every outer operation completed through fallback. |

Telemetry is opt-in and app-specific. I allowlist low-cardinality attributes and exclude prompts, speech, documents, coordinates, identifiers, bodies, and raw exception text. The browser sees aggregate summaries only. I never infer token counts from request size or model identity.

## What the Traces Showed

### Four bounded 100-workload runs

These runs happened at different times, so they are not a head-to-head benchmark. Exact UTC windows and query details are in [the workload record](https://github.com/ujjavala/ai-observability-lab/blob/main/experiments/workloads.json) and [machine-readable Sentry result](https://github.com/ujjavala/ai-observability-lab/blob/main/results/exact-workloads-2026-12-26.json).

| Application | Harness result | Sentry Explore result | Business/operations interpretation |
|---|---|---|---|
| **HumanLayer** — 2026-12-25 23:35–2026-12-26 00:00 UTC | 100 security-agent invocations; 100 application results; concurrency 4. | 100 `security` agent spans, 100 `gemma2:2b` model spans, and 100 `retrieve_security_policy` tool spans. Model-span usage: **108,542 input** and **101,227 output tokens**. Model p95: **65,427.12 ms** ($n=100$). The exact-window `aobs.ai.requests` query returned no series. | The old metric-only view missed the real agent, model, and tool activity because its `sentry.environment:development` filter targeted a dimension those custom metrics did not have. Token usage came from the provider; it is not a cost estimate. |
| **Docgrity** — 2026-12-26 01:13–01:14 UTC | 100 successful no-agent scans; 700 documents, 500 candidate pairs, 200 findings; zero model calls. | 100 successful scan spans (p95 **78.49145 ms**, $n=100$) and 100 scan-operation metric increments (p95 **78.30748 ms**, $n=100$). | The extension host measured scan volume and findings without a server or model call. VS Code's language-model API does not expose provider token usage. |
| **Project Haven** — 2026-12-26 00:39:32–00:39:38 UTC | 100 real `POST /weather` requests; all 100 returned HTTP 202. | 100 each of `haven.prediction`, `haven.ffdi`, and `haven.ml.inference`; every stage had a 0 failure rate. Span p95s: **41.2575 ms**, **0.58794 ms**, **6.2395334 ms**. Operation metric p95s: **41.17829 ms**, **0.40850002 ms**, **6.0727496 ms**, respectively. | The first view showed only FFDI because its operation filter was too narrow. Grouping by `operation` revealed prediction and XGBoost too. These are service and ML measures, not GenAI attempts. |
| **PaceMate** — 2026-12-26 00:42:59–00:46:15 UTC | All 100 speech-analysis calls returned application-level results through the rule-based fallback. | 100 `text_completion phi3` spans marked `internal_error`; 100 `pacemate.speech_analysis` spans marked `ok`; 100 provider attempts, 100 operation observations, and 100 fallbacks. Provider p95: **2,004.405 ms**; operation p95: **2,007.9094 ms**. No token usage was returned. | The app returned results, but the provider did not succeed. Its p95 is failed-connection time—not inference latency. |

### Rolling 24-hour business signals

The rolling snapshot was captured at **2026-12-26 02:38:24.449 UTC**. It includes the workloads plus separate smoke/control activity, so these totals do not represent the exact runs above. See [the rolling record](https://github.com/ujjavala/ai-observability-lab/blob/main/results/rolling-24h-2026-12-26.json) for all returned fields.

| Application | Sentry's rolling aggregates | Important caveat |
|---|---|---|
| **HumanLayer** | 103 agent spans, 102 model-call spans, 101 tool spans; model spans reported 109,630 input and 102,230 output tokens. | The broad `aobs.ai.requests` query returned one observation, not 100 calls. Metric and span counts are separate. |
| **Docgrity** | 205 scan spans, 204 operation increments, 406 findings, 1,117 documents, and 1,015 candidate pairs. Span p95: 80.018936 ms ($n=205$); metric p95: 76.21037 ms ($n=204$). | Spans and metrics count independently. The rolling period includes more than the isolated 100-scan run. |
| **Project Haven** | Operation counts: fire prediction 100, FFDI 103, XGBoost 100, briefing workflow 1. Per-operation p95s: 41.17829, 0.9219041, 6.0727496, and 1.349791 ms. | Keep p95s separate by operation; do not combine them. Span counts and custom-metric group counts also differ. |
| **PaceMate** | 102 provider attempts, all 102 failed; 102 fallbacks; 101 operation-metric samples. | The provider connection was still failing in this rolling window. Its duration is not inference performance. |

### Why the first dashboard looked incomplete

HumanLayer's custom metrics have no `sentry.environment` dimension. Filtering on `sentry.environment:development` therefore removed them from the old dashboard, which queried metrics only. The 100-call run is visible in the agent, model, and tool spans, including provider-reported token usage on model spans.

Haven's first query filtered on `operation:ffdi_calculation`, hiding `fire_prediction` and `xgboost_prediction`. The metric query had no environment dimension, and the UI showed one row instead of every operation group. The updated data layer queries spans and metrics separately, drops the unsupported environment filter, and keeps each operation row. In the broader rolling window, 102 FFDI spans and 103 FFDI metric observations are both valid; they come from different datasets and should not be forced to match.

The dashboard hides p95 values with fewer than 100 samples. Reaching 100 samples is not, by itself, a statistical guarantee. These runs make no claims about relative speed, model quality, cost, or production reliability. I do not guess token counts or costs, and missing series are never shown as zero.

## Traces and Screenshots

Sentry Explore returned aggregate evidence for all four projects. The [public Vercel dashboard](https://ai-observability-lab.vercel.app/) shows live aggregates; the [exact workload records](https://github.com/ujjavala/ai-observability-lab/blob/main/experiments/workloads.json) and [rolling snapshot](https://github.com/ujjavala/ai-observability-lab/blob/main/results/rolling-24h-2026-12-26.json) retain the UTC windows, filters, sample counts, and caveats. No event payloads are included. There are no screenshots; the native Sentry dashboard is restricted to organization members.

## Bonus

The integrations varied in difficulty. Most surprises were observability gaps, not Sentry SDK defects. Tracing also separated a failed provider from a working fallback instead of flattening both into “success.”

| Project | Integration difficulty and why | What the integration surfaced | What changed / how it was resolved |
|---|---|---|---|
| **HumanLayer — High** | Python agent work crosses API, async provider, tool, and worker boundaries. The shared inference seam was the right place to instrument. Automatic provider spans risked duplicate calls or captured content, so we disabled and scrubbed them. | The metric-only dashboard made the 100-call run look empty: its `sentry.environment:development` filter used a dimension absent from the custom metrics. The agent, model, and tool spans were there. We also found missing provider token fields represented as `0`, conflating “not reported” with a real zero. | Query spans and metrics separately, remove the unsupported environment filter, and keep missing series as `no-data`. Make token fields optional and emit token metrics only when the provider reports them. A stale local dashboard process served the old response shape; restarting it exposed the current evidence. |
| **Docgrity for VS Code — High** | The extension shares VS Code's Extension Host, where another extension may own Sentry or OpenTelemetry globals. Sentry must stay off by default, honor VS Code telemetry consent, avoid replacing another extension's client, and never propagate traces to a model provider. | The no-agent scan produced scan evidence and no model-call evidence, as expected. The `vscode.lm` API does not expose provider token usage, so this path cannot recover it. The run did not confirm an application defect. | Require explicit opt-in and check client/provider ownership. Disable default integrations and allowlist scan/model metadata. Leave token usage unavailable rather than estimate it. |
| **Project Haven — Medium** | TypeScript made the shared helper and tests straightforward. But the measured request crosses a gateway and prediction service, queues, and a Python/XGBoost sidecar outside the same process. Stage names and trace continuity needed careful scoping. | A narrow operation filter showed FFDI but hid prediction and XGBoost. That was a query/reporting gap, not evidence that those stages had not run. A gateway test also exercised an upstream HTTP failure and confirmed the failure stage could be reported without storing a response body. | Query all three prediction stages, keep every operation group, and report p95 per operation. No production application defect was established, and the dashboard does not claim end-to-end trace continuity through every queue. |
| **PaceMate — Medium** | Instrumentation centered on one Elixir/Phoenix backend, but the user result combines a provider call, rule-based fallback, and session handling. A single outer “success” would hide the provider's state. | In the live run, **all 100 Ollama attempts failed**, while **all 100 speech-analysis operations returned through the rule-based fallback**. The successful outer result had hidden a real provider-availability problem. No provider token usage was returned. | Keep provider-attempt and application spans distinct, with explicit fallback metrics. The fallback worked as designed; we did not remove it or label it an AI success. Ollama requests failed, but the run did not identify why or prove the issue was fixed. Privacy filtering excludes raw exception text. |

Across the four apps, Sentry exposed missing or misleading telemetry in HumanLayer and Haven, and a provider failure hidden by a working fallback in PaceMate. For Docgrity, it showed what scan telemetry could—and could not—tell us; no application defect was confirmed. We corrected the query and token-reporting issues, clarified each app's boundaries, and kept the provider failure visible.

Next, these measures belong in per-app dashboards and alerts with useful baselines and verified sample windows. Unlike p95s are not a leaderboard. Trace propagation should follow real service boundaries, and sensitive content should stay out of telemetry.

#sentrychallenge